from rest_framework import generics, status, permissions, filters, parsers
from rest_framework.response import Response
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from .rbac import (
    get_client_ip,
    is_super_admin,
    log_sensitive_admin_action,
    require_rbac_permission,
)
from rest_framework_simplejwt.tokens import RefreshToken
from django.contrib.auth import authenticate
from django.contrib.auth.hashers import check_password
from django.utils import timezone
import logging
from django.conf import settings
from django.core.mail import send_mail
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import PasswordResetTokenGenerator
from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_encode, urlsafe_base64_decode
from rest_framework.decorators import throttle_classes
from rest_framework.throttling import AnonRateThrottle
from .models import User, InfluencerProfile, CompanyProfile, SellerProfile
from .serializers import (
    UserRegistrationSerializer, UserLoginSerializer, 
    UserSerializer, InfluencerProfileSerializer, CompanyProfileSerializer,
    ChangePasswordSerializer, PendingInfluencerSerializer, ApprovalActionSerializer,
    SellerProfileSerializer, PublicStorefrontSerializer
)
from .youtube_service import VideoStatsService

logger = logging.getLogger(__name__)


class EmailVerificationTokenGenerator(PasswordResetTokenGenerator):
    """Separate from default_token_generator (used for password resets) so a
    verification link can never be replayed against the password-reset endpoint.
    Hash includes is_verified, so the token naturally stops working the moment
    it's used once (is_verified flips True -> hash changes)."""
    def _make_hash_value(self, user, timestamp):
        return f"{user.pk}{user.password}{timestamp}{user.is_verified}"


email_verification_token = EmailVerificationTokenGenerator()


class PasswordResetTenMinuteTokenGenerator(PasswordResetTokenGenerator):
    """Separate instance from django's global default_token_generator. Django's
    stock check_token() reads settings.PASSWORD_RESET_TIMEOUT directly (not an
    overridable instance method), so the expiry check is reimplemented here with
    a fixed 10-minute window instead — this only affects password-reset links,
    not any other token generator (e.g. email_verification_token)."""
    RESET_TIMEOUT_SECONDS = 600  # 10 minutes

    def check_token(self, user, token):
        from django.utils.crypto import constant_time_compare
        from django.utils.http import base36_to_int

        if not (user and token):
            return False
        try:
            ts_b36, _ = token.split("-")
        except ValueError:
            return False
        try:
            ts = base36_to_int(ts_b36)
        except ValueError:
            return False

        for secret in [self.secret, *self.secret_fallbacks]:
            if constant_time_compare(self._make_token_with_timestamp(user, ts, secret), token):
                break
        else:
            return False

        if (self._num_seconds(self._now()) - ts) > self.RESET_TIMEOUT_SECONDS:
            return False
        return True


password_reset_token = PasswordResetTenMinuteTokenGenerator()


def _send_verification_email(request, user):
    uid = urlsafe_base64_encode(force_bytes(user.pk))
    token = email_verification_token.make_token(user)
    link = f"{_reset_link_base(request)}/#verify-email:{uid}.{token}"
    from .email_service import send_verification_email
    send_verification_email(user, link)


def _create_login_session(request, user, refresh):
    """Create the UserSession row for this login, embed its id as a custom
    claim on the refresh token (the access token inherits it automatically —
    see RefreshToken.access_token), and email the user if this device/IP
    combination hasn't been seen on their account before."""
    import uuid
    from .models import UserSession
    from .device_utils import parse_user_agent, get_client_ip, get_location

    ua_string = request.META.get('HTTP_USER_AGENT', '')
    device_type, browser, os_name = parse_user_agent(ua_string)
    ip_address = get_client_ip(request)

    is_new_device = not UserSession.objects.filter(
        user=user, ip_address=ip_address, browser=browser, os=os_name,
    ).exists()

    session = UserSession.objects.create(
        user=user,
        session_id=uuid.uuid4(),
        device_type=device_type,
        browser=browser,
        os=os_name,
        ip_address=ip_address,
        location=get_location(ip_address),
        user_agent=ua_string[:1000],
    )

    refresh['session_id'] = str(session.session_id)

    if is_new_device:
        try:
            from .email_service import send_new_device_login_email
            send_new_device_login_email(user, session)
        except Exception as e:
            logging.getLogger(__name__).error(f"New-device email failed for {user.email}: {e}")

    return session


def _validate_document_content(uploaded_file):
    """Sniff the actual file bytes rather than trusting the browser-reported
    content_type/filename. Returns (ok: bool, error_message: str)."""
    try:
        head = uploaded_file.read(1024)
        uploaded_file.seek(0)
    except Exception:
        return False, 'could not be read'

    if head.startswith(b'%PDF-'):
        return True, ''

    # Not a PDF signature — must be a genuine, fully-decodable image.
    try:
        from PIL import Image
        import io
        img = Image.open(io.BytesIO(head + uploaded_file.read()))
        img.verify()
        uploaded_file.seek(0)
        return True, ''
    except Exception:
        uploaded_file.seek(0)
        return False, 'is not a valid PDF or image file'


class RegisterThrottle(AnonRateThrottle):
    """Limits how fast a single IP can create accounts, to blunt bulk signup abuse."""
    scope = 'register'

    def get_rate(self):
        return '20/hour'


class LoginThrottle(AnonRateThrottle):
    """Limits credential-stuffing / brute-force login attempts per IP."""
    scope = 'login'

    def get_rate(self):
        return '30/hour'


class RegisterView(generics.CreateAPIView):
    queryset = User.objects.all()
    serializer_class = UserRegistrationSerializer
    permission_classes = [AllowAny]
    throttle_classes = [RegisterThrottle]

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        
        # Create profile based on user type
        if user.user_type == 'influencer':
            profile_data = {
                'bio': request.data.get('bio', ''),
                'category': request.data.get('category', ''),
                'preferred_platforms': request.data.get('preferred_platforms', []),
            }
            profile = InfluencerProfile.objects.create(user=user, **profile_data)
            
            # Auto-create social media accounts if handles provided
            self._auto_create_social_accounts_on_register(user, request.data)
            
        elif user.user_type == 'company':
            CompanyProfile.objects.create(user=user)
        
        # Welcome bonus: 10 reward points for new signup
        user.reward_points = 10
        user.save(update_fields=['reward_points'])

        # Send welcome email
        try:
            from .email_service import send_welcome_email
            send_welcome_email(user)
        except Exception as e:
            import logging
            logging.getLogger(__name__).error(f"Welcome email failed for {user.email}: {e}")

        # Send email verification link. Account creation itself now requires this to
        # be clicked before any login is possible — no tokens are issued here anymore.
        try:
            _send_verification_email(request, user)
        except Exception as e:
            logging.getLogger(__name__).error(f"Verification email failed for {user.email}: {e}")

        # Send welcome WhatsApp message
        try:
            from ecommerce.gupshup import notify_welcome
            notify_welcome(user)
        except Exception as e:
            import logging
            logging.getLogger(__name__).error(f"Welcome WhatsApp failed for {user.phone}: {e}")

        return Response({
            'user': UserSerializer(user).data,
            'message': 'Account created. Please check your email and verify your account before logging in.',
            'requires_verification': True,
        }, status=status.HTTP_201_CREATED)
    
    def _auto_create_social_accounts_on_register(self, user, data):
        """
        Auto-create social media accounts during registration
        """
        from social_media.models import SocialMediaAccount
        from django.utils import timezone
        import logging
        
        logger = logging.getLogger(__name__)
        
        # Handle Instagram
        instagram_handle = data.get('instagram_handle', '').strip().lstrip('@')
        if instagram_handle:
            try:
                SocialMediaAccount.objects.create(
                    user=user,
                    platform='instagram',
                    platform_user_id=instagram_handle,
                    username=instagram_handle,
                    encrypted_access_token='auto_created',
                    status='active',
                    connected_at=timezone.now()
                )
                logger.info(f"Instagram account created during registration for {user.username}")
            except Exception as e:
                logger.error(f"Failed to create Instagram account during registration: {e}")
        
        # Handle YouTube
        youtube_channel = data.get('youtube_channel', '').strip().lstrip('@')
        if youtube_channel:
            try:
                SocialMediaAccount.objects.create(
                    user=user,
                    platform='youtube',
                    platform_user_id=youtube_channel,
                    username=youtube_channel,
                    encrypted_access_token='auto_created',
                    status='active',
                    connected_at=timezone.now()
                )
                logger.info(f"YouTube account created during registration for {user.username}")
            except Exception as e:
                logger.error(f"Failed to create YouTube account during registration: {e}")

class LoginView(generics.GenericAPIView):
    serializer_class = UserLoginSerializer
    permission_classes = [AllowAny]
    throttle_classes = [LoginThrottle]

    def post(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data['user']

        if not user.is_verified:
            return Response(
                {'error': 'Please verify your email before logging in. Check your inbox for the verification link.',
                 'code': 'unverified'},
                status=status.HTTP_403_FORBIDDEN,
            )

        if user.reward_points is None:
            user.reward_points = 0
            user.save(update_fields=['reward_points'])

        refresh = RefreshToken.for_user(user)
        session = _create_login_session(request, user, refresh)

        return Response({
            'user': UserSerializer(user).data,
            'refresh': str(refresh),
            'access': str(refresh.access_token),
            'session_id': str(session.session_id),
        })

# ── Device / session management ─────────────────────────────────────────────
# Available to any authenticated account (customer, seller or admin) for their
# own sessions only — there is no cross-user management here by design.

def _current_session_id(request):
    return getattr(request, 'auth', None) and request.auth.get('session_id')


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def list_sessions(request):
    from .models import UserSession
    from .serializers import UserSessionSerializer
    sessions = UserSession.objects.filter(user=request.user)
    serializer = UserSessionSerializer(
        sessions, many=True, context={'current_session_id': _current_session_id(request)}
    )
    return Response(serializer.data)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def revoke_session(request, session_id):
    from .models import UserSession
    session = UserSession.objects.filter(user=request.user, session_id=session_id).first()
    if not session:
        return Response({'error': 'Session not found'}, status=status.HTTP_404_NOT_FOUND)
    if session.revoked:
        return Response({'message': 'That session is already logged out'})

    session.revoked = True
    session.revoked_at = timezone.now()
    session.save(update_fields=['revoked', 'revoked_at'])

    is_current = str(session.session_id) == str(_current_session_id(request))
    return Response({'message': 'Device logged out', 'was_current_device': is_current})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def revoke_other_sessions(request):
    from .models import UserSession
    current_session_id = _current_session_id(request)
    updated = UserSession.objects.filter(user=request.user, revoked=False).exclude(
        session_id=current_session_id
    ).update(revoked=True, revoked_at=timezone.now())
    return Response({'message': f'Logged out {updated} other device(s)', 'count': updated})


class ProfileView(generics.RetrieveUpdateAPIView):
    serializer_class = UserSerializer
    permission_classes = [IsAuthenticated]

    def get_object(self):
        return self.request.user

class InfluencerProfileView(generics.RetrieveUpdateAPIView):
    serializer_class = InfluencerProfileSerializer
    permission_classes = [IsAuthenticated]
    
    def get_object(self):
        profile, created = InfluencerProfile.objects.get_or_create(user=self.request.user)
        return profile
    
    def update(self, request, *args, **kwargs):
        # Log the incoming data for debugging
        import logging
        logger = logging.getLogger(__name__)
        logger.info(f"Received data: {request.data}")
        
        try:
            response = super().update(request, *args, **kwargs)
            
            # Auto-create social media accounts after successful profile update
            self._auto_create_social_accounts(request)
            
            return response
        except Exception as e:
            logger.error(f"Update error: {str(e)}")
            raise
    
    def _auto_create_social_accounts(self, request):
        """
        Automatically create or update social media account connections
        based on profile data (Instagram handle, YouTube channel)
        """
        from social_media.models import SocialMediaAccount
        from django.utils import timezone
        import logging
        
        logger = logging.getLogger(__name__)
        user = request.user
        profile = self.get_object()
        
        # Handle Instagram
        instagram_handle = request.data.get('instagram_handle') or profile.instagram_handle
        if instagram_handle:
            instagram_handle = instagram_handle.strip().lstrip('@')
            if instagram_handle:
                try:
                    account, created = SocialMediaAccount.objects.get_or_create(
                        user=user,
                        platform='instagram',
                        defaults={
                            'platform_user_id': instagram_handle,
                            'username': instagram_handle,
                            'encrypted_access_token': 'auto_created',
                            'status': 'active',
                            'connected_at': timezone.now()
                        }
                    )
                    if not created:
                        # Update existing account
                        account.username = instagram_handle
                        account.platform_user_id = instagram_handle
                        account.status = 'active'
                        account.save()
                    
                    logger.info(f"Instagram account {'created' if created else 'updated'} for user {user.username}")
                    
                    # Create initial follower history if needed
                    if created and profile.followers_count:
                        from social_media.models import FollowerHistory
                        FollowerHistory.objects.create(
                            social_account=account,
                            follower_count=profile.followers_count,
                            engagement_rate=profile.engagement_rate or 0,
                            sync_source='profile_data'
                        )
                except Exception as e:
                    logger.error(f"Failed to create Instagram account: {e}")
        
        # Handle YouTube
        youtube_channel = request.data.get('youtube_channel') or profile.youtube_channel
        if youtube_channel:
            youtube_channel = youtube_channel.strip().lstrip('@')
            if youtube_channel:
                try:
                    account, created = SocialMediaAccount.objects.get_or_create(
                        user=user,
                        platform='youtube',
                        defaults={
                            'platform_user_id': youtube_channel,
                            'username': youtube_channel,
                            'encrypted_access_token': 'auto_created',
                            'status': 'active',
                            'connected_at': timezone.now()
                        }
                    )
                    if not created:
                        # Update existing account
                        account.username = youtube_channel
                        account.platform_user_id = youtube_channel
                        account.status = 'active'
                        account.save()
                    
                    logger.info(f"YouTube account {'created' if created else 'updated'} for user {user.username}")
                    
                    # Create initial follower history if needed
                    if created and profile.followers_count:
                        from social_media.models import FollowerHistory
                        FollowerHistory.objects.create(
                            social_account=account,
                            follower_count=profile.followers_count,
                            engagement_rate=profile.engagement_rate or 0,
                            sync_source='profile_data'
                        )
                except Exception as e:
                    logger.error(f"Failed to create YouTube account: {e}")

class CompanyProfileView(generics.RetrieveUpdateAPIView):
    serializer_class = CompanyProfileSerializer
    permission_classes = [IsAuthenticated]
    
    def get_object(self):
        profile, created = CompanyProfile.objects.get_or_create(user=self.request.user)
        return profile

class InfluencerListView(generics.ListAPIView):
    queryset = InfluencerProfile.objects.all()
    serializer_class = InfluencerProfileSerializer
    permission_classes = [AllowAny]  # Allow public access for landing page
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['user__username', 'bio', 'category']
    ordering_fields = ['followers_count', 'engagement_rate', 'rate_per_post']
    ordering = ['-followers_count']  # Default ordering
    
    def get_queryset(self):
        # Only return APPROVED influencer profiles
        # This ensures only approved influencers appear on landing page and company searches
        queryset = super().get_queryset().filter(
            user__user_type='influencer',
            user__approval_status='approved'
        )
        category = self.request.query_params.get('category', None)
        if category:
            queryset = queryset.filter(category=category)
        return queryset

class InfluencerDetailView(generics.RetrieveAPIView):
    queryset = InfluencerProfile.objects.all()
    serializer_class = InfluencerProfileSerializer
    permission_classes = [AllowAny]  # Allow public access for viewing profiles
    lookup_field = 'id'
    
    def get_queryset(self):
        # Only allow viewing APPROVED influencer profiles
        # Prevents companies from accessing pending/rejected influencer data
        return super().get_queryset().filter(user__approval_status='approved')

class CompanyListView(generics.ListAPIView):
    queryset = CompanyProfile.objects.all()
    serializer_class = CompanyProfileSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['company_name', 'description', 'industry']


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def change_password(request):
    """
    Change user password
    """
    serializer = ChangePasswordSerializer(data=request.data)
    
    if serializer.is_valid():
        user = request.user
        old_password = serializer.validated_data['old_password']
        new_password = serializer.validated_data['new_password']
        
        # Check if old password is correct
        if not check_password(old_password, user.password):
            return Response({
                'old_password': ['Current password is incorrect.']
            }, status=status.HTTP_400_BAD_REQUEST)
        
        # Set new password
        user.set_password(new_password)
        user.save()
        
        return Response({
            'message': 'Password updated successfully.'
        }, status=status.HTTP_200_OK)
    
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def delete_account(request):
    """
    Delete user account
    """
    user = request.user
    password = request.data.get('password')
    
    if not password:
        return Response({
            'password': ['Password is required to delete account.']
        }, status=status.HTTP_400_BAD_REQUEST)
    
    # Verify password
    if not check_password(password, user.password):
        return Response({
            'password': ['Password is incorrect.']
        }, status=status.HTTP_400_BAD_REQUEST)
    
    # Delete the user account
    user.delete()
    
    return Response({
        'message': 'Account deleted successfully.'
    }, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def fetch_video_stats(request):
    """
    Fetch and update video statistics for the current user's profile (YouTube & Instagram)
    """
    try:
        profile = InfluencerProfile.objects.get(user=request.user)
    except InfluencerProfile.DoesNotExist:
        return Response({
            'error': 'Influencer profile not found'
        }, status=status.HTTP_404_NOT_FOUND)
    
    # Update video stats
    updated = VideoStatsService.update_profile_video_stats(profile)
    
    if updated:
        # Return updated profile data
        serializer = InfluencerProfileSerializer(profile)
        return Response({
            'message': 'Video statistics updated successfully',
            'profile': serializer.data
        }, status=status.HTTP_200_OK)
    else:
        return Response({
            'error': 'No video links found or failed to fetch statistics'
        }, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET'])
@permission_classes([AllowAny])
def get_video_stats(request):
    """
    Get video statistics for a specific URL (YouTube or Instagram)
    Query param: url (video URL)
    """
    video_url = request.query_params.get('url')
    
    if not video_url:
        return Response({
            'error': 'Video URL is required'
        }, status=status.HTTP_400_BAD_REQUEST)
    
    stats = VideoStatsService.get_stats(video_url)
    
    if stats:
        return Response(stats, status=status.HTTP_200_OK)
    else:
        return Response({
            'error': 'Failed to fetch video statistics'
        }, status=status.HTTP_400_BAD_REQUEST)


# ============================================
@api_view(['POST'])
@permission_classes([require_rbac_permission('users.create', 'users.manage', require_all=False)])
def admin_create_influencer(request):
    """
    Admin endpoint to create an influencer account with provided credentials.
    Returns the created influencer's email and password once.
    """
    username = request.data.get('username')
    email = request.data.get('email')
    password = request.data.get('password')
    if not all([username, email, password]):
        return Response({'error': 'username, email and password are required'}, status=status.HTTP_400_BAD_REQUEST)
    if User.objects.filter(username=username).exists():
        return Response({'error': 'Username already exists'}, status=status.HTTP_400_BAD_REQUEST)
    if User.objects.filter(email=email).exists():
        return Response({'error': 'Email already exists'}, status=status.HTTP_400_BAD_REQUEST)
    user = User.objects.create_user(
        username=username,
        email=email,
        password=password,
        user_type='influencer',
        approval_status='approved',
        is_approved=True,
        is_verified=True,  # admin manually vouching for this account, no email ownership proof needed
    )
    InfluencerProfile.objects.create(user=user)
    log_sensitive_admin_action(
        actor=request.user,
        target_user=user,
        target_label=f'Created influencer {user.email}',
        changes={'user_type': 'influencer'},
        ip_address=get_client_ip(request),
    )
    return Response({'email': email, 'password': password, 'message': 'Influencer created and approved'}, status=status.HTTP_201_CREATED)

@api_view(['POST'])
@permission_classes([require_rbac_permission('users.edit', 'users.manage', require_all=False)])
def admin_convert_to_influencer(request, user_id):
    """Convert an existing buyer/user to an influencer account."""
    try:
        user = User.objects.get(id=user_id)
    except User.DoesNotExist:
        return Response({'error': 'User not found'}, status=status.HTTP_404_NOT_FOUND)

    if user.user_type == 'influencer':
        return Response({'error': 'User is already an influencer'}, status=status.HTTP_400_BAD_REQUEST)

    if user.user_type == 'admin' or user.is_staff or user.is_superuser:
        return Response({'error': 'Cannot convert admin accounts'}, status=status.HTTP_400_BAD_REQUEST)

    prev_type = user.user_type
    user.user_type = 'influencer'
    user.approval_status = 'approved'
    user.is_approved = True
    user.save(update_fields=['user_type', 'approval_status', 'is_approved'])

    if not hasattr(user, 'influencer_profile'):
        InfluencerProfile.objects.create(user=user)

    log_sensitive_admin_action(
        actor=request.user,
        target_user=user,
        target_label=f'Converted {user.email} to influencer',
        changes={'user_type': {'old': prev_type, 'new': 'influencer'}},
        ip_address=get_client_ip(request),
    )

    return Response({
        'message': f'{user.username} has been converted to an approved influencer',
        'user_id': user.id,
        'username': user.username,
        'email': user.email,
        'user_type': user.user_type,
    })


# ADMIN APPROVAL SYSTEM
# ============================================

class PendingInfluencersListView(generics.ListAPIView):
    """
    List all pending influencer accounts awaiting approval
    """
    serializer_class = PendingInfluencerSerializer
    permission_classes = [require_rbac_permission('users.view', 'users.approve', 'users.manage', require_all=False)]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['username', 'email']
    ordering_fields = ['created_at', 'username']
    ordering = ['-created_at']  # Newest first
    
    def get_queryset(self):
        return User.objects.filter(
            user_type='influencer',
            approval_status='pending'
        ).select_related('influencer_profile')


class AllUsersListView(generics.ListAPIView):
    """
    List all registered users (Influencers, Buyers, Sellers, Companies)
    """
    queryset = User.objects.all().exclude(user_type='admin').select_related('influencer_profile', 'company_profile')
    serializer_class = UserSerializer
    permission_classes = [require_rbac_permission('users.view', 'customers.view', 'users.manage', require_all=False)]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['username', 'email', 'user_type']
    ordering_fields = ['created_at', 'username', 'user_type']
    ordering = ['-created_at']
    
    def get_queryset(self):
        queryset = super().get_queryset()
        user_type = self.request.query_params.get('user_type', None)
        if user_type:
            queryset = queryset.filter(user_type=user_type)
        return queryset

class AllInfluencersListView(generics.ListAPIView):
    """
    List all influencer accounts (pending, approved, rejected)
    """
    serializer_class = PendingInfluencerSerializer
    permission_classes = [require_rbac_permission('users.view', 'users.manage', require_all=False)]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['username', 'email']
    ordering_fields = ['created_at', 'username', 'approval_status']
    ordering = ['-created_at']
    
    def get_queryset(self):
        queryset = User.objects.filter(
            user_type='influencer'
        ).select_related('influencer_profile')
        
        # Filter by approval status if provided
        status_filter = self.request.query_params.get('status', None)
        if status_filter in ['pending', 'approved', 'rejected']:
            queryset = queryset.filter(approval_status=status_filter)
        
        return queryset


@api_view(['POST'])
@permission_classes([require_rbac_permission('users.approve', 'users.manage', require_all=False)])
def approve_influencer(request, user_id):
    """
    Approve a pending influencer account
    """
    from .models import ApprovalAuditLog
    from .email_service import ApprovalEmailService
    import logging
    
    logger = logging.getLogger(__name__)
    
    try:
        user = User.objects.get(id=user_id, user_type='influencer')
    except User.DoesNotExist:
        return Response({
            'error': 'Influencer not found'
        }, status=status.HTTP_404_NOT_FOUND)
    
    if user.approval_status == 'approved':
        return Response({
            'message': 'Influencer is already approved'
        }, status=status.HTTP_200_OK)
    
    # Store previous status for audit log
    previous_status = user.approval_status
    
    # Approve the influencer
    user.is_approved = True
    user.approval_status = 'approved'
    user.approved_at = timezone.now()
    user.approved_by = request.user
    user.rejection_reason = ''  # Clear any previous rejection reason
    user.save()
    
    # Create audit log
    try:
        # Get client IP address
        x_forwarded_for = request.META.get('HTTP_X_FORWARDED_FOR')
        if x_forwarded_for:
            ip_address = x_forwarded_for.split(',')[0]
        else:
            ip_address = request.META.get('REMOTE_ADDR')
        
        ApprovalAuditLog.objects.create(
            user=user,
            admin=request.user,
            action='approved',
            previous_status=previous_status,
            new_status='approved',
            reason='',
            ip_address=ip_address
        )
        logger.info(f"Audit log created for approval of {user.username}")
    except Exception as e:
        logger.error(f"Failed to create audit log: {e}")
    
    # Email sending removed as per requirements
    
    return Response({
        'message': 'Influencer approved successfully',
        'user': PendingInfluencerSerializer(user).data
    }, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([require_rbac_permission('users.approve', 'users.manage', require_all=False)])
def reject_influencer(request, user_id):
    """
    Reject a pending influencer account
    """
    from .models import ApprovalAuditLog
    from .email_service import ApprovalEmailService
    import logging
    
    logger = logging.getLogger(__name__)
    
    try:
        user = User.objects.get(id=user_id, user_type='influencer')
    except User.DoesNotExist:
        return Response({
            'error': 'Influencer not found'
        }, status=status.HTTP_404_NOT_FOUND)
    
    # Store previous status for audit log
    previous_status = user.approval_status
    
    # Reject the influencer - no rejection reason required
    user.is_approved = False
    user.approval_status = 'rejected'
    user.rejection_reason = ''  # Clear any previous rejection reason
    user.approved_at = None
    user.approved_by = None
    user.save()
    
    # Create audit log
    try:
        # Get client IP address
        x_forwarded_for = request.META.get('HTTP_X_FORWARDED_FOR')
        if x_forwarded_for:
            ip_address = x_forwarded_for.split(',')[0]
        else:
            ip_address = request.META.get('REMOTE_ADDR')
        
        ApprovalAuditLog.objects.create(
            user=user,
            admin=request.user,
            action='rejected',
            previous_status=previous_status,
            new_status='rejected',
            reason='',
            ip_address=ip_address
        )
        logger.info(f"Audit log created for rejection of {user.username}")
    except Exception as e:
        logger.error(f"Failed to create audit log: {e}")
    
    # Email sending removed as per requirements
    
    return Response({
        'message': 'Influencer rejected successfully',
        'user': PendingInfluencerSerializer(user).data
    }, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([require_rbac_permission('users.approve', 'users.manage', require_all=False)])
def bulk_approve_influencers(request):
    """
    Bulk approve multiple influencers
    Expects: { "user_ids": [1, 2, 3, ...] }
    """
    from .models import ApprovalAuditLog
    from .email_service import ApprovalEmailService
    import logging
    
    logger = logging.getLogger(__name__)
    
    user_ids = request.data.get('user_ids', [])
    
    if not user_ids or not isinstance(user_ids, list):
        return Response({
            'error': 'user_ids must be a non-empty list'
        }, status=status.HTTP_400_BAD_REQUEST)
    
    users = User.objects.filter(
        id__in=user_ids,
        user_type='influencer',
        approval_status='pending'
    )
    
    # Get client IP address
    x_forwarded_for = request.META.get('HTTP_X_FORWARDED_FOR')
    if x_forwarded_for:
        ip_address = x_forwarded_for.split(',')[0]
    else:
        ip_address = request.META.get('REMOTE_ADDR')
    
    approved_count = 0
    for user in users:
        previous_status = user.approval_status
        
        user.is_approved = True
        user.approval_status = 'approved'
        user.approved_at = timezone.now()
        user.approved_by = request.user
        user.rejection_reason = ''
        user.save()
        
        # Create audit log
        try:
            ApprovalAuditLog.objects.create(
                user=user,
                admin=request.user,
                action='approved',
                previous_status=previous_status,
                new_status='approved',
                reason='Bulk approval',
                ip_address=ip_address
            )
        except Exception as e:
            logger.error(f"Failed to create audit log for {user.username}: {e}")
        
        # Send approval email
        try:
            ApprovalEmailService.send_approval_email(user)
        except Exception as e:
            logger.error(f"Failed to send approval email to {user.email}: {e}")
        
        approved_count += 1
    
    return Response({
        'message': f'{approved_count} influencer(s) approved successfully',
        'approved_count': approved_count
    }, status=status.HTTP_200_OK)


@api_view(['DELETE'])
@permission_classes([require_rbac_permission('users.delete', 'users.manage', require_all=False)])
def delete_influencer(request, user_id):
    """
    Delete any user account. Despite the name (originally built just for
    rejected influencer applications), this is now the general-purpose
    delete action behind the admin User Management page, which lists and
    deletes users of every type — so it must not be restricted to influencers.
    """
    try:
        user = User.objects.get(id=user_id)
    except User.DoesNotExist:
        return Response({
            'error': 'User not found'
        }, status=status.HTTP_404_NOT_FOUND)

    if user.id == request.user.id:
        return Response({
            'error': 'You cannot delete your own account'
        }, status=status.HTTP_400_BAD_REQUEST)

    if (user.is_superuser or user.is_staff or user.user_type == 'admin') and not is_super_admin(request.user):
        return Response({
            'error': 'Only a Super Admin can delete admin or staff accounts.'
        }, status=status.HTTP_403_FORBIDDEN)

    from .rbac_phase3 import create_sensitive_approval_request, requires_maker_checker
    from .rbac_serializers import SensitiveActionApprovalSerializer
    if requires_maker_checker('user_delete', target_user=user):
        try:
            approval = create_sensitive_approval_request(
                requester=request.user,
                action_type='user_delete',
                target_user=user,
                payload={'user_id': user.id},
                reason=(request.data.get('reason') if isinstance(request.data, dict) else '') or f'Delete user {user.email}',
                ip_address=get_client_ip(request),
            )
        except DjangoValidationError as exc:
            return Response({'error': exc.messages[0] if hasattr(exc, 'messages') else str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {
                'status': 'pending_approval',
                'approval_required': True,
                'message': 'User/employee deletion requires second-party maker-checker approval.',
                'approval': SensitiveActionApprovalSerializer(approval).data,
            },
            status=status.HTTP_202_ACCEPTED,
        )

    username = user.username
    email = user.email
    target_type = user.user_type
    user.delete()

    log_sensitive_admin_action(
        actor=request.user,
        target_label=f'Deleted user {email}',
        changes={'deleted_user_id': user_id, 'username': username, 'user_type': target_type},
        ip_address=get_client_ip(request),
    )

    return Response({
        'message': f'User {username} deleted successfully'
    }, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([require_rbac_permission('users.manage')])
def admin_reset_password(request, user_id):
    """
    Admin endpoint to reset any user's password.
    Expects: { "new_password": "..." }
    """
    try:
        user = User.objects.get(id=user_id)
    except User.DoesNotExist:
        return Response({
            'error': 'User not found'
        }, status=status.HTTP_404_NOT_FOUND)

    if (user.is_superuser or user.is_staff or user.user_type == 'admin') and not is_super_admin(request.user):
        return Response({
            'error': 'Only a Super Admin can reset passwords for admin or staff accounts.'
        }, status=status.HTTP_403_FORBIDDEN)

    new_password = request.data.get('new_password', '').strip()

    if not new_password or len(new_password) < 6:
        return Response({
            'error': 'Password must be at least 6 characters long.'
        }, status=status.HTTP_400_BAD_REQUEST)

    # H3: Scope password-reset maker-checker approval to privileged admin/staff accounts;
    # ordinary customer password recovery/resets continue unaffected.
    from .rbac_phase3 import create_sensitive_approval_request, requires_maker_checker
    from .rbac_serializers import SensitiveActionApprovalSerializer
    if requires_maker_checker('admin_password_reset', target_user=user):
        try:
            approval = create_sensitive_approval_request(
                requester=request.user,
                action_type='admin_password_reset',
                target_user=user,
                payload={'user_id': user.id, 'new_password': new_password},
                reason=request.data.get('reason', '') or f'Reset password for privileged user {user.email}',
                ip_address=get_client_ip(request),
            )
        except DjangoValidationError as exc:
            return Response({'error': exc.messages[0] if hasattr(exc, 'messages') else str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {
                'status': 'pending_approval',
                'approval_required': True,
                'message': 'Privileged employee password reset requires second-party maker-checker approval.',
                'approval': SensitiveActionApprovalSerializer(approval).data,
            },
            status=status.HTTP_202_ACCEPTED,
        )

    user.set_password(new_password)
    user.save()

    log_sensitive_admin_action(
        actor=request.user,
        target_user=user,
        target_label=f'Admin password reset for {user.email}',
        changes={'action': 'password_reset'},
        ip_address=get_client_ip(request),
    )

    return Response({
        'message': f'Password for {user.username} ({user.email}) has been reset successfully.'
    }, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([require_rbac_permission('analytics.view', 'users.view', require_all=False)])
def approval_stats(request):
    """
    Get statistics about influencer approvals
    """
    total_influencers = User.objects.filter(user_type='influencer').count()
    pending_count = User.objects.filter(user_type='influencer', approval_status='pending').count()
    approved_count = User.objects.filter(user_type='influencer', approval_status='approved').count()
    rejected_count = User.objects.filter(user_type='influencer', approval_status='rejected').count()
    
    return Response({
        'total_influencers': total_influencers,
        'pending': pending_count,
        'approved': approved_count,
        'rejected': rejected_count
    }, status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([require_rbac_permission('analytics.view', 'analytics.manage', require_all=False)])
def platform_overview(request):
    """
    Real platform-wide stats + recent activity for the Admin Dashboard
    Overview tab — no placeholder/demo numbers.
    """
    from django.db.models import Sum
    from collaborations.models import Collaboration
    from payments.models import Payment
    from .models import ApprovalAuditLog, SellerProfile

    total_users = User.objects.exclude(user_type='admin').count()
    total_influencers = User.objects.filter(user_type='influencer').count()
    total_companies = User.objects.filter(user_type='company').count()

    seller_applications_total = SellerProfile.objects.count()
    seller_applications_pending = SellerProfile.objects.filter(verification_status='pending').count()

    from ads.models import AdCampaign
    pending_ad_requests = AdCampaign.objects.filter(status=AdCampaign.PENDING).count()
    active_ads = AdCampaign.objects.filter(status=AdCampaign.ACTIVE).count()

    now = timezone.now()
    platform_revenue_month = Payment.objects.filter(
        status='completed', created_at__year=now.year, created_at__month=now.month
    ).aggregate(total=Sum('platform_fee'))['total'] or 0

    total_collabs = Collaboration.objects.count()
    completed_collabs = Collaboration.objects.filter(status='completed').count()
    success_rate = round((completed_collabs / total_collabs) * 100, 1) if total_collabs else 0

    activities = []
    for log in ApprovalAuditLog.objects.select_related('user').order_by('-timestamp')[:5]:
        activities.append({
            'type': 'user',
            'action': f"{log.user.get_full_name() or log.user.username} {log.action}",
            'user': log.admin.username if log.admin else 'System',
            'time': log.timestamp,
            'status': 'success' if log.action == 'approved' else 'warning' if log.action == 'rejected' else 'info',
        })
    for u in User.objects.exclude(user_type='admin').order_by('-created_at')[:5]:
        activities.append({
            'type': 'user',
            'action': f'New {u.get_user_type_display()} registered',
            'user': u.username,
            'time': u.created_at,
            'status': 'success',
        })
    for p in Payment.objects.filter(status='completed').select_related('payee').order_by('-created_at')[:5]:
        activities.append({
            'type': 'payment',
            'action': 'Payment processed',
            'user': p.payee.username,
            'time': p.created_at,
            'status': 'success',
        })
    activities.sort(key=lambda a: a['time'], reverse=True)
    activities = activities[:6]
    for a in activities:
        a['time'] = a['time'].isoformat()

    return Response({
        'total_users': total_users,
        'total_influencers': total_influencers,
        'total_companies': total_companies,
        'seller_applications_total': seller_applications_total,
        'seller_applications_pending': seller_applications_pending,
        'pending_ad_requests': pending_ad_requests,
        'active_ads': active_ads,
        'platform_revenue_month': str(platform_revenue_month),
        'success_rate': success_rate,
        'recent_activities': activities,
    }, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def mark_approval_shown(request):
    """
    Mark that the approval popup has been shown to the user
    """
    user = request.user
    
    if user.user_type != 'influencer':
        return Response({
            'error': 'Only influencers can mark approval as shown'
        }, status=status.HTTP_400_BAD_REQUEST)
    
    if user.approval_status != 'approved':
        return Response({
            'error': 'User is not approved'
        }, status=status.HTTP_400_BAD_REQUEST)
    
    user.approval_shown = True
    user.save()
    
    return Response({
        'message': 'Approval popup marked as shown'
    }, status=status.HTTP_200_OK)


# ============================================
# SELLER ONBOARDING & VERIFICATION SYSTEM
# ============================================

class SellerProfileView(generics.RetrieveUpdateAPIView):
    serializer_class = SellerProfileSerializer
    permission_classes = [IsAuthenticated]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def get_object(self):
        profile, created = SellerProfile.objects.get_or_create(user=self.request.user)
        return profile

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx['request'] = self.request
        return ctx

    def post(self, request, *args, **kwargs):
        if not request.user.is_verified:
            return Response(
                {'error': 'Please verify your email address before submitting your seller application.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        profile, created = SellerProfile.objects.get_or_create(user=request.user)

        MAX_SIZE = 5 * 1024 * 1024
        ALLOWED = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg']

        kyc_file = request.FILES.get('kyc_document_file')
        bank_file = request.FILES.get('bank_document_file')

        for label, f in (('KYC', kyc_file), ('Bank', bank_file)):
            if not f:
                continue
            if f.size > MAX_SIZE:
                return Response({'error': f'{label} document must be under 5MB'}, status=status.HTTP_400_BAD_REQUEST)
            if f.content_type not in ALLOWED:
                return Response({'error': f'{label} document must be PDF, PNG, or JPG'}, status=status.HTTP_400_BAD_REQUEST)
            content_ok, content_err = _validate_document_content(f)
            if not content_ok:
                return Response({'error': f'{label} document {content_err}'}, status=status.HTTP_400_BAD_REQUEST)

        if kyc_file:
            if profile.kyc_document_file:
                profile.kyc_document_file.delete(save=False)
            profile.kyc_document_file = kyc_file

        if bank_file:
            if profile.bank_document_file:
                profile.bank_document_file.delete(save=False)
            profile.bank_document_file = bank_file

        serializer = self.get_serializer(profile, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save(user=request.user, verification_status='pending', rejection_reason=None)

        try:
            from .email_service import ApprovalEmailService
            ApprovalEmailService.send_seller_application_submitted_email(profile)
        except Exception:
            pass

        return Response(serializer.data, status=status.HTTP_200_OK)


class StorefrontView(generics.RetrieveAPIView):
    """GET /api/accounts/store/<slug>/ — public storefront page data. Approved sellers only."""
    serializer_class = PublicStorefrontSerializer
    permission_classes = [AllowAny]
    lookup_field = 'store_slug'
    lookup_url_kwarg = 'slug'

    def get_queryset(self):
        return SellerProfile.objects.filter(verification_status='approved', store_visible=True).select_related('user')


class AdminSellerStoreView(generics.RetrieveUpdateAPIView):
    """GET/PATCH /api/auth/admin/seller-store/<user_id>/ — lets an admin view and edit any
    seller's storefront (identity, look & feel, sections) on their behalf."""
    serializer_class = SellerProfileSerializer
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]
    lookup_field = 'user_id'
    lookup_url_kwarg = 'user_id'
    queryset = SellerProfile.objects.select_related('user')

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [require_rbac_permission('sellers.view', 'store_content.view', 'sellers.manage', require_all=False)()]
        return [require_rbac_permission('sellers.edit', 'store_content.edit', 'sellers.manage', require_all=False)()]


class PendingSellersListView(generics.ListAPIView):
    serializer_class = SellerProfileSerializer
    permission_classes = [require_rbac_permission('sellers.view', 'sellers.approve', 'sellers.manage', require_all=False)]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['store_name', 'user__email', 'user__username']
    ordering_fields = ['created_at', 'store_name']
    ordering = ['-created_at']

    def get_queryset(self):
        return SellerProfile.objects.filter(verification_status='pending').select_related('user')


class AllSellersListView(generics.ListAPIView):
    """
    List all seller accounts (pending, approved, rejected, suspended).
    """
    serializer_class = SellerProfileSerializer
    permission_classes = [require_rbac_permission('sellers.view', 'sellers.manage', require_all=False)]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['store_name', 'user__email', 'user__username']
    ordering_fields = ['created_at', 'store_name']
    ordering = ['-created_at']

    def get_queryset(self):
        queryset = SellerProfile.objects.all().select_related('user')
        status_filter = self.request.query_params.get('status', None)
        if status_filter in ['pending', 'approved', 'rejected', 'suspended']:
            queryset = queryset.filter(verification_status=status_filter)
        return queryset


@api_view(['POST'])
@permission_classes([require_rbac_permission('sellers.approve', 'sellers.manage', require_all=False)])
def approve_seller(request, user_id):
    from .models import ApprovalAuditLog
    from .email_service import ApprovalEmailService

    try:
        user = User.objects.get(id=user_id)
    except User.DoesNotExist:
        return Response({'error': 'User not found'}, status=status.HTTP_404_NOT_FOUND)

    try:
        profile = SellerProfile.objects.get(user=user)
    except SellerProfile.DoesNotExist:
        return Response({'error': 'Seller profile not found'}, status=status.HTTP_404_NOT_FOUND)

    if not user.is_verified:
        return Response({'error': 'This account has not verified its email address yet and cannot be approved.'},
                         status=status.HTTP_400_BAD_REQUEST)

    previous_status = profile.verification_status
    profile.verification_status = 'approved'
    profile.rejection_reason = None
    profile.save()

    user.user_type = 'seller'
    user.save(update_fields=['user_type'])

    x_forwarded = request.META.get('HTTP_X_FORWARDED_FOR')
    ip = x_forwarded.split(',')[0].strip() if x_forwarded else request.META.get('REMOTE_ADDR')
    try:
        ApprovalAuditLog.objects.create(
            user=user, admin=request.user, action='approved',
            previous_status=previous_status, new_status='approved',
            reason='', ip_address=ip,
        )
    except Exception:
        pass

    try:
        ApprovalEmailService.send_seller_approval_email(user, profile.store_name)
    except Exception:
        pass

    try:
        from ecommerce.gupshup import notify_seller_approved
        notify_seller_approved(user, profile.store_name)
    except Exception:
        pass

    return Response({
        'message': 'Seller approved successfully',
        'profile': SellerProfileSerializer(profile).data
    })


@api_view(['POST'])
@permission_classes([require_rbac_permission('sellers.approve', 'sellers.manage', require_all=False)])
def reject_seller(request, user_id):
    from .models import ApprovalAuditLog
    from .email_service import ApprovalEmailService

    try:
        user = User.objects.get(id=user_id)
    except User.DoesNotExist:
        return Response({'error': 'User not found'}, status=status.HTTP_404_NOT_FOUND)

    try:
        profile = SellerProfile.objects.get(user=user)
    except SellerProfile.DoesNotExist:
        return Response({'error': 'Seller profile not found'}, status=status.HTTP_404_NOT_FOUND)

    reason = request.data.get('rejection_reason', 'Compliance or document details verification failed.')
    previous_status = profile.verification_status
    profile.verification_status = 'rejected'
    profile.rejection_reason = reason
    profile.save()

    if user.user_type == 'seller':
        user.user_type = 'buyer'
        user.save(update_fields=['user_type'])

    x_forwarded = request.META.get('HTTP_X_FORWARDED_FOR')
    ip = x_forwarded.split(',')[0].strip() if x_forwarded else request.META.get('REMOTE_ADDR')
    try:
        ApprovalAuditLog.objects.create(
            user=user, admin=request.user, action='rejected',
            previous_status=previous_status, new_status='rejected',
            reason=reason, ip_address=ip,
        )
    except Exception:
        pass

    try:
        ApprovalEmailService.send_seller_rejection_email(user, profile.store_name, reason)
    except Exception:
        pass

    return Response({
        'message': 'Seller application rejected',
        'profile': SellerProfileSerializer(profile).data
    })


@api_view(['POST'])
@permission_classes([require_rbac_permission('sellers.manage')])
def suspend_seller(request, user_id):
    """Revoke an already-approved seller's access without deleting their application
    history. Blocks dashboard access and hides their storefront, same as a rejection,
    but is reversible via reactivate_seller and is tracked as a distinct audit action."""
    from .models import ApprovalAuditLog

    try:
        user = User.objects.get(id=user_id)
    except User.DoesNotExist:
        return Response({'error': 'User not found'}, status=status.HTTP_404_NOT_FOUND)

    try:
        profile = SellerProfile.objects.get(user=user)
    except SellerProfile.DoesNotExist:
        return Response({'error': 'Seller profile not found'}, status=status.HTTP_404_NOT_FOUND)

    reason = request.data.get('reason', 'Suspended by admin')

    from .rbac_phase3 import create_sensitive_approval_request, requires_maker_checker
    from .rbac_serializers import SensitiveActionApprovalSerializer
    if requires_maker_checker('seller_suspend', target_user=user):
        try:
            approval = create_sensitive_approval_request(
                requester=request.user,
                action_type='seller_suspend',
                target_user=user,
                payload={'user_id': user.id, 'reason': reason},
                reason=reason,
                target_label=f'Suspend seller {profile.store_name} ({user.email})',
                ip_address=get_client_ip(request),
            )
        except DjangoValidationError as exc:
            return Response({'error': exc.messages[0] if hasattr(exc, 'messages') else str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {
                'status': 'pending_approval',
                'approval_required': True,
                'message': 'Seller suspension requires second-party maker-checker approval.',
                'approval': SensitiveActionApprovalSerializer(approval).data,
            },
            status=status.HTTP_202_ACCEPTED,
        )

    previous_status = profile.verification_status
    profile.verification_status = 'suspended'
    profile.rejection_reason = reason
    profile.save()

    if user.user_type == 'seller':
        user.user_type = 'buyer'
        user.save(update_fields=['user_type'])

    x_forwarded = request.META.get('HTTP_X_FORWARDED_FOR')
    ip = x_forwarded.split(',')[0].strip() if x_forwarded else request.META.get('REMOTE_ADDR')
    try:
        ApprovalAuditLog.objects.create(
            user=user, admin=request.user, action='suspended',
            previous_status=previous_status, new_status='suspended',
            reason=reason, ip_address=ip,
        )
    except Exception:
        pass

    return Response({
        'message': 'Seller suspended',
        'profile': SellerProfileSerializer(profile).data
    })


@api_view(['POST'])
@permission_classes([require_rbac_permission('finance.edit', 'finance.manage', require_all=False)])
def set_seller_commission(request, user_id):
    """Admin-only: set or clear an individual platform commission rate (%) for a seller."""
    from decimal import Decimal, InvalidOperation

    try:
        profile = SellerProfile.objects.select_related('user').get(user_id=user_id)
    except SellerProfile.DoesNotExist:
        return Response({'error': 'Seller profile not found'}, status=status.HTTP_404_NOT_FOUND)

    old_rate = str(profile.commission_rate) if profile.commission_rate is not None else None
    raw_rate = request.data.get('commission_rate', None)
    if raw_rate is not None and str(raw_rate).strip() != '':
        try:
            rate = Decimal(str(raw_rate))
        except (InvalidOperation, ValueError, TypeError):
            return Response({'error': 'Commission rate must be a valid number'}, status=status.HTTP_400_BAD_REQUEST)
        if rate < Decimal('0') or rate > Decimal('100'):
            return Response({'error': 'Commission rate must be between 0 and 100'}, status=status.HTTP_400_BAD_REQUEST)
    else:
        rate = None

    from .rbac_phase3 import create_sensitive_approval_request, requires_maker_checker
    from .rbac_serializers import SensitiveActionApprovalSerializer
    if requires_maker_checker('seller_commission'):
        try:
            approval = create_sensitive_approval_request(
                requester=request.user,
                action_type='seller_commission',
                target_user=profile.user,
                payload={'user_id': user_id, 'commission_rate': str(rate) if rate is not None else None},
                reason=request.data.get('reason', '') or f'Update seller commission for {profile.store_name}',
                target_label=f'Seller commission ({profile.store_name}) -> {rate if rate is not None else "global default"}%',
                ip_address=get_client_ip(request),
            )
        except DjangoValidationError as exc:
            return Response({'error': exc.messages[0] if hasattr(exc, 'messages') else str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {
                'status': 'pending_approval',
                'approval_required': True,
                'message': 'Seller commission change requires second-party maker-checker approval.',
                'approval': SensitiveActionApprovalSerializer(approval).data,
            },
            status=status.HTTP_202_ACCEPTED,
        )

    if rate is None:
        profile.commission_rate = None
        profile.save(update_fields=['commission_rate'])
        log_sensitive_admin_action(
            actor=request.user,
            target_user=profile.user,
            target_label=f'Reset seller commission for {profile.store_name}',
            changes={'commission_rate': {'old': old_rate, 'new': None}},
            ip_address=get_client_ip(request),
        )
        return Response({
            'message': 'Seller commission reset to global default',
            'user_id': user_id,
            'commission_rate': None,
        })

    profile.commission_rate = rate
    profile.save(update_fields=['commission_rate'])
    log_sensitive_admin_action(
        actor=request.user,
        target_user=profile.user,
        target_label=f'Updated seller commission for {profile.store_name}',
        changes={'commission_rate': {'old': old_rate, 'new': str(rate)}},
        ip_address=get_client_ip(request),
    )
    return Response({
        'message': f'Seller commission set to {rate}%',
        'user_id': user_id,
        'commission_rate': str(rate),
    })


@api_view(['POST'])
@permission_classes([require_rbac_permission('sellers.approve', 'sellers.manage', require_all=False)])
def reactivate_seller(request, user_id):
    """Restore a suspended seller back to approved status."""
    from .models import ApprovalAuditLog

    try:
        user = User.objects.get(id=user_id)
    except User.DoesNotExist:
        return Response({'error': 'User not found'}, status=status.HTTP_404_NOT_FOUND)

    try:
        profile = SellerProfile.objects.get(user=user)
    except SellerProfile.DoesNotExist:
        return Response({'error': 'Seller profile not found'}, status=status.HTTP_404_NOT_FOUND)

    if profile.verification_status != 'suspended':
        return Response({'error': 'Seller is not currently suspended'}, status=status.HTTP_400_BAD_REQUEST)

    previous_status = profile.verification_status
    profile.verification_status = 'approved'
    profile.rejection_reason = None
    profile.save()

    user.user_type = 'seller'
    user.save(update_fields=['user_type'])

    x_forwarded = request.META.get('HTTP_X_FORWARDED_FOR')
    ip = x_forwarded.split(',')[0].strip() if x_forwarded else request.META.get('REMOTE_ADDR')
    try:
        ApprovalAuditLog.objects.create(
            user=user, admin=request.user, action='reactivated',
            previous_status=previous_status, new_status='approved',
            reason='', ip_address=ip,
        )
    except Exception:
        pass

    return Response({
        'message': 'Seller reactivated',
        'profile': SellerProfileSerializer(profile).data
    })


@api_view(['GET'])
@permission_classes([require_rbac_permission('audit_logs.view', 'sellers.view', 'sellers.manage', require_all=False)])
def seller_audit_log(request, user_id):
    from .models import ApprovalAuditLog
    from .serializers import ApprovalAuditLogSerializer
    logs = ApprovalAuditLog.objects.filter(user_id=user_id).order_by('-timestamp')
    return Response(ApprovalAuditLogSerializer(logs, many=True).data)

# ── Forgot / reset password ────────────────────────────────────────────────

class PasswordResetThrottle(AnonRateThrottle):
    """Limit reset requests per IP so the form can't be used to spam inboxes."""
    scope = 'password_reset'

    def get_rate(self):
        return '8/hour'


def _reset_link_base(request):
    """Public website address used in the emailed link. FRONTEND_URL wins unless
    it still points at localhost, in which case a trusted Origin is used."""
    base = (getattr(settings, 'FRONTEND_URL', '') or '').rstrip('/')
    if not base or 'localhost' in base or '127.0.0.1' in base:
        origin = (request.headers.get('Origin') or '').rstrip('/')
        if origin and origin in getattr(settings, 'CORS_ALLOWED_ORIGINS', []):
            return origin
    return base or 'http://localhost:3000'


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([PasswordResetThrottle])
def password_reset_request(request):
    """Email a one-time reset link. Always answers the same way, so it can't be
    used to find out which email addresses have accounts."""
    email = (request.data.get('email') or '').strip()
    generic = Response({'message': 'If an account exists for that email, a password reset link has been sent.'})
    if not email:
        return Response({'email': ['Please enter your email address.']}, status=status.HTTP_400_BAD_REQUEST)

    user = User.objects.filter(email__iexact=email, is_active=True).first()
    if not user:
        return generic

    uid = urlsafe_base64_encode(force_bytes(user.pk))
    token = password_reset_token.make_token(user)
    link = f"{_reset_link_base(request)}/#reset-password:{uid}.{token}"
    try:
        send_mail(
            subject='Reset your Collabo password',
            message=(
                f"Hi {user.first_name or 'there'},\n\n"
                "We received a request to reset the password for your Collabo account.\n"
                f"Open this link to choose a new password (valid for 10 minutes, works once):\n\n{link}\n\n"
                "If you didn't ask for this, you can ignore this email; your password won't change.\n\n"
                "- Team Collabo"
            ),
            from_email=getattr(settings, 'DEFAULT_FROM_EMAIL', None) or None,
            recipient_list=[user.email],
            fail_silently=False,
        )
    except Exception:
        logger.exception('Could not send password reset email to user id %s', user.pk)
    return generic


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([PasswordResetThrottle])
def password_reset_confirm(request):
    """Set a new password from the emailed link (uid + token)."""
    uid = request.data.get('uid') or ''
    token = request.data.get('token') or ''
    new_password = request.data.get('new_password') or ''
    bad_link = Response({'error': 'This reset link is invalid or has expired. Please request a new one.'},
                        status=status.HTTP_400_BAD_REQUEST)
    try:
        user = User.objects.get(pk=force_str(urlsafe_base64_decode(uid)), is_active=True)
    except (TypeError, ValueError, OverflowError, User.DoesNotExist):
        return bad_link
    if not password_reset_token.check_token(user, token):
        return bad_link

    try:
        validate_password(new_password, user)
    except DjangoValidationError as e:
        return Response({'error': ' '.join(e.messages)}, status=status.HTTP_400_BAD_REQUEST)

    user.set_password(new_password)
    user.save(update_fields=['password'])  # also invalidates the token (it is tied to the old hash)
    return Response({'message': 'Your password has been reset. You can now log in.'})


# ── Email verification ──────────────────────────────────────────────────────

class ResendVerificationThrottle(AnonRateThrottle):
    scope = 'resend_verification'

    def get_rate(self):
        return '5/hour'


@api_view(['POST'])
@permission_classes([AllowAny])
def verify_email(request):
    """Confirm the emailed verification link (uid + token) and mark the account verified."""
    uid = request.data.get('uid') or ''
    token = request.data.get('token') or ''
    bad_link = Response(
        {'error': 'This verification link is invalid or has expired. Please request a new one.'},
        status=status.HTTP_400_BAD_REQUEST,
    )
    try:
        user = User.objects.get(pk=force_str(urlsafe_base64_decode(uid)), is_active=True)
    except (TypeError, ValueError, OverflowError, User.DoesNotExist):
        return bad_link

    if user.is_verified:
        return Response({'message': 'Your email is already verified. You can log in.'})

    if not email_verification_token.check_token(user, token):
        return bad_link

    user.is_verified = True
    user.save(update_fields=['is_verified'])
    return Response({'message': 'Your email has been verified. You can now log in.'})


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([ResendVerificationThrottle])
def resend_verification_email(request):
    """Resend the verification link. Always answers the same way, so it can't be
    used to find out which email addresses have accounts."""
    email = (request.data.get('email') or '').strip()
    generic = Response({'message': 'If an unverified account exists for that email, a verification link has been sent.'})
    if not email:
        return Response({'email': ['Please enter your email address.']}, status=status.HTTP_400_BAD_REQUEST)

    user = User.objects.filter(email__iexact=email, is_active=True, is_verified=False).first()
    if not user:
        return generic

    try:
        _send_verification_email(request, user)
    except Exception:
        logger.exception('Could not send verification email to user id %s', user.pk)
    return generic
