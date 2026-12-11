from rest_framework import serializers
from django.contrib.auth import authenticate
from .models import User, InfluencerProfile, CompanyProfile, SellerProfile, UserSession


def check_date_of_birth(value):
    """Shared by registration and profile edit: optional, 13-110 years old."""
    if value is None:
        return None
    from django.utils import timezone
    today = timezone.localdate()
    age = today.year - value.year - ((today.month, today.day) < (value.month, value.day))
    if value > today or age < 13:
        raise serializers.ValidationError("You must be at least 13 years old.")
    if age > 110:
        raise serializers.ValidationError("Please enter a valid date of birth.")
    return value



class UserSessionSerializer(serializers.ModelSerializer):
    device_name = serializers.ReadOnlyField()
    is_current = serializers.SerializerMethodField()
    # Plain text, not serializers.IPAddressField: DRF 3.14's auto-mapped
    # IPAddressField crashes against Django 5.1's ip_address_validators()
    # (unpacking mismatch) — see ApprovalAuditLogSerializer for the same fix.
    ip_address = serializers.CharField(read_only=True)

    class Meta:
        model = UserSession
        fields = ('id', 'device_name', 'device_type', 'browser', 'os', 'ip_address',
                  'location', 'created_at', 'last_active_at', 'revoked', 'is_current')
        read_only_fields = fields

    def get_is_current(self, obj):
        current_session_id = self.context.get('current_session_id')
        return bool(current_session_id) and str(obj.session_id) == str(current_session_id)

class UserRegistrationSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)
    password_confirm = serializers.CharField(write_only=True)
    referred_by_code = serializers.CharField(write_only=True, required=False, allow_blank=True)
    agreed_to_terms = serializers.BooleanField(write_only=True, required=True)
    marketing_consent = serializers.BooleanField(write_only=True, required=False, default=False)
    # Declared explicitly (rather than left to ModelSerializer) so the model's
    # auto-added UniqueValidator doesn't reject a blank value before we can
    # normalize it to None below.
    phone = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    # Declared explicitly too, so we control the uniqueness error message
    # instead of DRF's default "user with this email already exists."
    email = serializers.EmailField()
    # Display name, not a login (email is the login and username isn't unique), so
    # allow spaces and normal punctuation: "Mohammed Maaz Hussain" must be accepted.
    username = serializers.CharField(max_length=150, trim_whitespace=True)
    date_of_birth = serializers.DateField(required=False, allow_null=True)

    class Meta:
        model = User
        fields = ('email', 'username', 'password', 'password_confirm', 'user_type', 'phone',
                  'referred_by_code', 'agreed_to_terms', 'marketing_consent', 'date_of_birth')

    def validate_date_of_birth(self, value):
        return check_date_of_birth(value)

    def validate_email(self, value):
        value = value.strip().lower()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("This email is already registered. Try logging in instead.")
        return value

    def validate_phone(self, value):
        value = (value or '').strip()
        if not value:
            return None
        if User.objects.filter(phone=value).exists():
            raise serializers.ValidationError("This mobile number is already registered. Try logging in instead.")
        return value

    def validate(self, attrs):
        if attrs['password'] != attrs['password_confirm']:
            raise serializers.ValidationError("Passwords don't match")
        if not attrs.get('agreed_to_terms'):
            raise serializers.ValidationError({'agreed_to_terms': 'You must agree to the Terms & Conditions and Privacy Policy.'})
        return attrs

    def create(self, validated_data):
        from django.utils import timezone
        validated_data.pop('password_confirm')
        referred_by_code = validated_data.pop('referred_by_code', '').strip()
        validated_data.pop('agreed_to_terms', None)
        marketing_consent = validated_data.pop('marketing_consent', False)
        password = validated_data.pop('password')
        user = User.objects.create_user(**validated_data)
        user.set_password(password)
        user.terms_accepted = True
        user.terms_accepted_at = timezone.now()
        user.marketing_consent = marketing_consent
        if referred_by_code:
            recruiter = User.objects.filter(affiliate_code=referred_by_code.upper()).first()
            if not recruiter:
                # Not a personal "Invite Friends" code — check if it's a product
                # referral link code instead (influencer review or customer
                # "Refer & Earn" link), so signing up via either link type binds
                # the new account to whoever sent it.
                from ecommerce.models import ProductReview, CustomerReferralLink
                review = ProductReview.objects.filter(referral_code=referred_by_code).first()
                if review:
                    recruiter = review.influencer
                else:
                    link = CustomerReferralLink.objects.filter(referral_code=referred_by_code).first()
                    if link:
                        recruiter = link.user
            if recruiter and recruiter.pk != user.pk:
                user.referred_by = recruiter
        user.save()
        return user

class UserLoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField()
    
    def validate(self, attrs):
        email = attrs.get('email')
        password = attrs.get('password')
        
        if email and password:
            user = authenticate(username=email, password=password)
            if not user:
                raise serializers.ValidationError('Invalid credentials')
            if not user.is_active:
                raise serializers.ValidationError('User account is disabled')
            
            # Removed approval check - influencers can login regardless of approval status
            # Warning message will be shown in the dashboard instead
            
            attrs['user'] = user
            return attrs
        else:
            raise serializers.ValidationError('Must include email and password')

class InfluencerProfileSerializer(serializers.ModelSerializer):
    user_email = serializers.EmailField(source='user.email', read_only=True)
    username = serializers.CharField(source='user.username', read_only=True)
    preferred_platforms_display = serializers.SerializerMethodField()
    
    # Override to accept both URLs and base64 data
    profile_image = serializers.CharField(allow_blank=True, required=False)
    cover_image = serializers.CharField(allow_blank=True, required=False)
    
    class Meta:
        model = InfluencerProfile
        fields = [
            'id', 'user', 'user_email', 'username', 'bio', 'category', 
            'preferred_platforms', 'preferred_platforms_display',
            'followers_count', 'engagement_rate',
            'rate_per_post', 'rate_per_story', 'rate_per_reel', 'rate_per_video',
            'instagram_handle', 'youtube_channel',
            'profile_image', 'cover_image', 'portfolio_images', 'portfolio_videos', 'website_url',
            'latest_product_review_link', 'latest_product_review_cover',
            'latest_product_review_views', 'latest_product_review_likes',
            'most_viewed_content_link', 'most_viewed_content_cover',
            'most_viewed_content_views', 'most_viewed_content_likes',
            'location', 'languages',
            'created_at', 'updated_at'
        ]
        read_only_fields = (
            'user', 'created_at', 'updated_at', 
            'followers_count', 'engagement_rate',
            'latest_product_review_views', 'latest_product_review_likes',
            'most_viewed_content_views', 'most_viewed_content_likes'
        )
    
    def validate(self, attrs):
        # Remove any TikTok/Twitter fields if they somehow get sent
        attrs.pop('tiktok_handle', None)
        attrs.pop('twitter_handle', None)
        return attrs
    
    def get_preferred_platforms_display(self, obj):
        """Return human-readable platform names"""
        platform_choices = dict(InfluencerProfile.SOCIAL_MEDIA_PLATFORMS)
        return [platform_choices.get(platform, platform) for platform in obj.preferred_platforms]

class CompanyProfileSerializer(serializers.ModelSerializer):
    user_email = serializers.EmailField(source='user.email', read_only=True)
    username = serializers.CharField(source='user.username', read_only=True)
    
    class Meta:
        model = CompanyProfile
        fields = '__all__'
        read_only_fields = ('user',)


class SellerProfileSerializer(serializers.ModelSerializer):
    user_email = serializers.EmailField(source='user.email', read_only=True)
    username = serializers.CharField(source='user.username', read_only=True)
    kyc_document_url = serializers.SerializerMethodField()
    bank_document_url = serializers.SerializerMethodField()

    class Meta:
        model = SellerProfile
        fields = '__all__'
        read_only_fields = ('user', 'verification_status', 'rejection_reason', 'commission_rate',
                            'kyc_document_file', 'bank_document_file')

    def get_kyc_document_url(self, obj):
        if obj.kyc_document_file:
            request = self.context.get('request')
            if request:
                return request.build_absolute_uri(obj.kyc_document_file.url)
            return obj.kyc_document_file.url
        return obj.kyc_document or None

    def get_bank_document_url(self, obj):
        if obj.bank_document_file:
            request = self.context.get('request')
            if request:
                return request.build_absolute_uri(obj.bank_document_file.url)
            return obj.bank_document_file.url
        return obj.bank_document or None


class PublicStorefrontSerializer(serializers.ModelSerializer):
    """Public-safe view of a SellerProfile: storefront display fields only.
    Never include tax_id, bank_*, kyc/bank documents, or rejection_reason here."""
    seller_id = serializers.IntegerField(source='user.id', read_only=True)

    class Meta:
        model = SellerProfile
        fields = ('seller_id', 'store_name', 'store_slug', 'store_logo', 'store_banner', 'store_banner_height',
                   'store_tagline', 'store_description', 'store_theme_color', 'featured_product_ids', 'store_sections')


class ApprovalAuditLogSerializer(serializers.ModelSerializer):
    admin_username = serializers.ReadOnlyField(source='admin.username', default=None)
    # Plain text, not serializers.IPAddressField: DRF 3.14's auto-mapped IPAddressField
    # crashes against Django 5.1's ip_address_validators() (unpacking mismatch), and this
    # field is read-only/display-only here anyway, so no validation is needed.
    ip_address = serializers.CharField(read_only=True)

    class Meta:
        from .models import ApprovalAuditLog
        model = ApprovalAuditLog
        fields = ('id', 'admin', 'admin_username', 'action', 'previous_status',
                  'new_status', 'reason', 'ip_address', 'timestamp')
        read_only_fields = fields


class UserSerializer(serializers.ModelSerializer):
    influencer_profile = InfluencerProfileSerializer(read_only=True)
    company_profile = CompanyProfileSerializer(read_only=True)
    seller_profile = SellerProfileSerializer(read_only=True)
    # See UserRegistrationSerializer.phone — declared explicitly so a blank
    # value can be normalized to None before the uniqueness check runs.
    phone = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    date_of_birth = serializers.DateField(required=False, allow_null=True)
    is_super_admin = serializers.SerializerMethodField()
    roles = serializers.SerializerMethodField()
    permissions = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ('id', 'email', 'username', 'user_type', 'phone', 'is_verified',
                 'created_at', 'influencer_profile', 'company_profile', 'seller_profile',
                 'approval_status', 'is_approved', 'rejection_reason', 'approval_shown',
                 'reward_points', 'affiliate_code', 'is_staff', 'date_of_birth',
                 'is_super_admin', 'roles', 'permissions')
        read_only_fields = ('id', 'created_at', 'approval_status', 'is_approved',
                           'rejection_reason', 'approval_shown', 'user_type', 'affiliate_code',
                           'is_staff', 'is_super_admin', 'roles', 'permissions')

    def get_is_super_admin(self, obj):
        from django.db.utils import OperationalError, ProgrammingError
        from .rbac import is_admin_employee, is_super_admin
        if not is_admin_employee(obj):
            return False
        try:
            return is_super_admin(obj)
        except (OperationalError, ProgrammingError):
            return bool(getattr(obj, 'is_superuser', False))

    def get_roles(self, obj):
        from django.db.utils import OperationalError, ProgrammingError
        from .rbac import get_user_roles, is_admin_employee
        if not is_admin_employee(obj):
            return []
        try:
            return [
                {
                    'id': r.id,
                    'name': r.name,
                    'slug': r.slug,
                    'is_super_admin': r.is_super_admin,
                }
                for r in get_user_roles(obj)
            ]
        except (OperationalError, ProgrammingError):
            return []

    def get_permissions(self, obj):
        from django.db.utils import OperationalError, ProgrammingError
        from .rbac import get_user_permissions, is_admin_employee
        if not is_admin_employee(obj):
            return []
        try:
            return sorted(get_user_permissions(obj))
        except (OperationalError, ProgrammingError):
            return []

    def validate_phone(self, value):
        value = (value or '').strip()
        if not value:
            return None
        qs = User.objects.filter(phone=value)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("A user with this phone number already exists.")
        return value

    def validate_date_of_birth(self, value):
        return check_date_of_birth(value)


class ChangePasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField(required=True)
    new_password = serializers.CharField(required=True, min_length=8)
    
    def validate_new_password(self, value):
        """
        Validate new password strength
        """
        if len(value) < 8:
            raise serializers.ValidationError("Password must be at least 8 characters long.")
        
        if not any(char.islower() for char in value):
            raise serializers.ValidationError("Password must contain at least one lowercase letter.")
        
        if not any(char.isupper() for char in value):
            raise serializers.ValidationError("Password must contain at least one uppercase letter.")
        
        if not any(char.isdigit() for char in value):
            raise serializers.ValidationError("Password must contain at least one number.")
        
        return value


class PendingInfluencerSerializer(serializers.ModelSerializer):
    """Serializer for pending influencer approval list"""
    influencer_profile = InfluencerProfileSerializer(read_only=True)
    
    class Meta:
        model = User
        fields = ('id', 'email', 'username', 'user_type', 'phone', 
                 'approval_status', 'created_at', 'influencer_profile')
        read_only_fields = fields


class ApprovalActionSerializer(serializers.Serializer):
    """Serializer for approval/rejection actions"""
    action = serializers.ChoiceField(choices=['approve', 'reject'], required=True)
    rejection_reason = serializers.CharField(required=False, allow_blank=True)