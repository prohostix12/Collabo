from django.contrib.auth.models import AbstractUser
from django.contrib.auth.validators import UnicodeUsernameValidator
from django.db import models
from django.utils.text import slugify

class User(AbstractUser):
    # Overridden to drop the unique constraint AbstractUser puts on username —
    # email is USERNAME_FIELD and is what has to be unique here.
    username_validator = UnicodeUsernameValidator()
    username = models.CharField(
        max_length=150,
        unique=False,
        help_text='Required. 150 characters or fewer. Letters, digits and @/./+/-/_ only.',
        validators=[username_validator],
    )

    USER_TYPES = (
        ('influencer', 'Influencer'),
        ('company', 'Company'),
        ('admin', 'Admin'),
        ('buyer', 'Buyer'),
        ('seller', 'Seller'),
    )
    
    APPROVAL_STATUS = (
        ('pending', 'Pending'),
        ('approved', 'Approved'),
        ('rejected', 'Rejected'),
    )
    
    user_type = models.CharField(max_length=20, choices=USER_TYPES)
    email = models.EmailField(unique=True)
    # null=True so multiple users can leave phone blank without tripping the
    # unique constraint (empty strings would otherwise collide with each other).
    phone = models.CharField(max_length=20, unique=True, null=True, blank=True)
    is_verified = models.BooleanField(default=False)
    
    # Approval system for influencers
    is_approved = models.BooleanField(default=False, help_text="Admin approval status for influencers")
    approval_status = models.CharField(max_length=20, choices=APPROVAL_STATUS, default='pending', help_text="Detailed approval status")
    approved_at = models.DateTimeField(null=True, blank=True, help_text="Timestamp when approved by admin")
    approved_by = models.ForeignKey('self', null=True, blank=True, on_delete=models.SET_NULL, related_name='approved_users', help_text="Admin who approved this user")
    rejection_reason = models.TextField(blank=True, help_text="Reason for rejection (if applicable)")
    approval_shown = models.BooleanField(default=False, help_text="Whether approval popup has been shown to user")
    reward_points = models.IntegerField(default=0, help_text="Accumulated customer reward points")
    affiliate_code = models.CharField(max_length=12, unique=True, null=True, blank=True, help_text="Unique code for recruiting other affiliates")
    referred_by = models.ForeignKey('self', null=True, blank=True, on_delete=models.SET_NULL, related_name='downline', help_text="Who recruited this user as an affiliate")

    # Saved bank details for referral wallet cash withdrawals — collected once on the
    # first withdrawal request, then reused automatically for every request after that.
    wallet_bank_account_name = models.CharField(max_length=200, blank=True)
    wallet_bank_account_number = models.CharField(max_length=30, blank=True)
    wallet_bank_ifsc = models.CharField(max_length=15, blank=True)

    # Consent capture at registration
    terms_accepted = models.BooleanField(default=False, help_text="Agreed to Terms & Conditions and Privacy Policy at signup")
    terms_accepted_at = models.DateTimeField(null=True, blank=True)
    marketing_consent = models.BooleanField(default=False, help_text="Opted in to promotional emails/SMS")
    date_of_birth = models.DateField(null=True, blank=True, help_text="Optional; only used to group ad clicks into age buckets for reporting")

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = ['username', 'user_type']

    def save(self, *args, **kwargs):
        # Auto-generate affiliate_code for new users
        if not self.affiliate_code:
            import uuid
            self.affiliate_code = uuid.uuid4().hex[:8].upper()

        # Auto-set approval status for all users (influencer approval system removed)
        self.is_approved = True
        self.approval_status = 'approved'

        super().save(*args, **kwargs)


class ApprovalAuditLog(models.Model):
    """Audit log for tracking all approval actions"""
    ACTION_TYPES = (
        ('approved', 'Approved'),
        ('rejected', 'Rejected'),
        ('pending', 'Set to Pending'),
        ('suspended', 'Suspended'),
        ('reactivated', 'Reactivated'),
    )
    
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='approval_logs', help_text="The influencer whose status was changed")
    admin = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name='admin_actions', help_text="Admin who performed the action")
    action = models.CharField(max_length=20, choices=ACTION_TYPES, help_text="Type of action performed")
    previous_status = models.CharField(max_length=20, blank=True, help_text="Status before the change")
    new_status = models.CharField(max_length=20, help_text="Status after the change")
    reason = models.TextField(blank=True, help_text="Reason for rejection or notes")
    ip_address = models.GenericIPAddressField(null=True, blank=True, help_text="IP address of admin")
    timestamp = models.DateTimeField(auto_now_add=True, help_text="When the action was performed")
    
    class Meta:
        ordering = ['-timestamp']
        verbose_name = 'Approval Audit Log'
        verbose_name_plural = 'Approval Audit Logs'
    
    def __str__(self):
        return f"{self.admin.username if self.admin else 'System'} {self.action} {self.user.username} at {self.timestamp}"

class InfluencerProfile(models.Model):
    CATEGORY_CHOICES = (
        ('fashion', 'Fashion'),
        ('beauty', 'Beauty'),
        ('fitness', 'Fitness'),
        ('food', 'Food'),
        ('travel', 'Travel'),
        ('tech', 'Technology'),
        ('lifestyle', 'Lifestyle'),
        ('gaming', 'Gaming'),
    )
    
    SOCIAL_MEDIA_PLATFORMS = (
        ('instagram', 'Instagram'),
        ('youtube', 'YouTube')
    )
    
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='influencer_profile')
    bio = models.TextField(max_length=500, blank=True)
    category = models.CharField(max_length=20, choices=CATEGORY_CHOICES, blank=True)
    preferred_platforms = models.JSONField(default=list, blank=True, help_text="List of preferred social media platforms")
    followers_count = models.PositiveIntegerField(default=0)
    engagement_rate = models.DecimalField(max_digits=5, decimal_places=2, default=0.00)
    
    # Rates and Costs
    rate_per_post = models.DecimalField(max_digits=10, decimal_places=2, default=0.00, help_text="Rate for a single post")
    rate_per_story = models.DecimalField(max_digits=10, decimal_places=2, default=0.00, help_text="Rate for a story")
    rate_per_reel = models.DecimalField(max_digits=10, decimal_places=2, default=0.00, help_text="Rate for a reel/short video")
    rate_per_video = models.DecimalField(max_digits=10, decimal_places=2, default=0.00, help_text="Rate for a full video")
    
    # Social Media Handles
    instagram_handle = models.CharField(max_length=100, blank=True)
    youtube_channel = models.CharField(max_length=100, blank=True)
    
    # Media and Links
    profile_image = models.TextField(blank=True, help_text="Profile picture URL or base64 data")
    cover_image = models.TextField(blank=True, help_text="Banner/cover image URL or base64 data")
    portfolio_images = models.JSONField(default=list, blank=True, help_text="List of portfolio image URLs or base64 data")
    portfolio_videos = models.JSONField(default=list, blank=True, help_text="List of portfolio video URLs or base64 data")
    website_url = models.URLField(blank=True, help_text="Personal website or portfolio")
    latest_product_review_link = models.URLField(blank=True, help_text="Link to latest product review")
    latest_product_review_cover = models.TextField(blank=True, help_text="Cover image URL or base64 data for latest product review")
    latest_product_review_views = models.PositiveIntegerField(default=0, help_text="View count for latest product review")
    latest_product_review_likes = models.PositiveIntegerField(default=0, help_text="Like count for latest product review")
    most_viewed_content_link = models.URLField(blank=True, help_text="Link to most viewed content")
    most_viewed_content_cover = models.TextField(blank=True, help_text="Cover image URL or base64 data for most viewed content")
    most_viewed_content_views = models.PositiveIntegerField(default=0, help_text="View count for most viewed content")
    most_viewed_content_likes = models.PositiveIntegerField(default=0, help_text="Like count for most viewed content")
    
    # Additional Details
    location = models.CharField(max_length=100, blank=True, help_text="City, Country")
    languages = models.JSONField(default=list, blank=True, help_text="Languages spoken")
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    def __str__(self):
        return f"{self.user.username} - {self.category}"

class CompanyProfile(models.Model):
    INDUSTRY_CHOICES = (
        ('fashion', 'Fashion'),
        ('beauty', 'Beauty'),
        ('tech', 'Technology'),
        ('food', 'Food & Beverage'),
        ('fitness', 'Fitness'),
        ('travel', 'Travel'),
        ('automotive', 'Automotive'),
        ('finance', 'Finance'),
    )
    
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='company_profile')
    company_name = models.CharField(max_length=200)
    description = models.TextField(max_length=1000)
    industry = models.CharField(max_length=20, choices=INDUSTRY_CHOICES)
    website = models.URLField(blank=True)
    company_size = models.CharField(max_length=50, blank=True)
    location = models.CharField(max_length=200, blank=True)
    logo = models.URLField(blank=True)
    
    # Payment tracking
    pending_payment = models.DecimalField(max_digits=12, decimal_places=2, default=0.00, help_text="Total pending payments for completed campaigns")
    total_spend = models.DecimalField(max_digits=12, decimal_places=2, default=0.00, help_text="Total amount spent on paid campaigns")
    
    def __str__(self):
        return self.company_name


class SellerProfile(models.Model):
    VERIFICATION_STATUS = (
        ('pending', 'Pending'),
        ('approved', 'Approved'),
        ('rejected', 'Rejected'),
        ('suspended', 'Suspended'),
    )

    SHIPPING_METHODS = (
        ('', 'Not set'),
        ('seller_managed', 'Seller-managed shipping'),
        ('marketplace_managed', 'Marketplace-managed shipping'),
        ('hybrid', 'Hybrid fulfilment'),
    )

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='seller_profile')
    store_name = models.CharField(max_length=200, unique=True)
    store_slug = models.SlugField(max_length=220, unique=True, blank=True, null=True, help_text="Storefront URL: /store/<slug>")
    store_logo = models.TextField(blank=True, default='', help_text="Store logo image URL or base64 data")
    store_banner = models.TextField(blank=True, default='', help_text="Store banner image URL or base64 data")
    store_banner_height = models.PositiveIntegerField(default=208, help_text="Storefront banner height in pixels, freely set by the seller")
    store_visible = models.BooleanField(default=True, db_default=True, help_text="Seller switch: show the public storefront page at /store/<slug>")
    store_tagline = models.CharField(max_length=200, blank=True, default='')
    store_description = models.TextField(blank=True, default='')
    store_theme_color = models.CharField(max_length=20, blank=True, default='#f97316')
    featured_product_ids = models.JSONField(default=list, blank=True, help_text="Product ids to feature at the top of the storefront")
    store_sections = models.JSONField(default=list, blank=True, help_text="Ordered list of custom storefront page sections (carousel, featured grid, promo banner, category strip)")
    tax_id = models.CharField(max_length=50, help_text="GSTIN / EIN / PAN")
    bank_name = models.CharField(max_length=150)
    bank_account_number = models.CharField(max_length=50)
    bank_ifsc = models.CharField(max_length=50, help_text="IFSC / Branch / Routing Code")
    business_address = models.TextField()

    # Structured registered business address (business_address above is kept as a
    # derived/legacy plain-text copy for backward compatibility with existing readers).
    address_line1 = models.CharField(max_length=200, blank=True, default='')
    address_line2 = models.CharField(max_length=200, blank=True, default='')
    country = models.CharField(max_length=100, blank=True, default='India')
    state = models.CharField(max_length=100, blank=True, default='')
    city = models.CharField(max_length=100, blank=True, default='')
    district = models.CharField(max_length=100, blank=True, default='')
    pincode = models.CharField(max_length=10, blank=True, default='')

    # Warehouse / pickup address — defaults to the business address unless the
    # seller unchecks "same as business address" and provides a separate one.
    warehouse_same_as_business = models.BooleanField(default=True)
    warehouse_address_line1 = models.CharField(max_length=200, blank=True, default='')
    warehouse_address_line2 = models.CharField(max_length=200, blank=True, default='')
    warehouse_country = models.CharField(max_length=100, blank=True, default='India')
    warehouse_state = models.CharField(max_length=100, blank=True, default='')
    warehouse_city = models.CharField(max_length=100, blank=True, default='')
    warehouse_district = models.CharField(max_length=100, blank=True, default='')
    warehouse_pincode = models.CharField(max_length=10, blank=True, default='')

    # Selling preferences
    selling_categories = models.JSONField(default=list, blank=True, help_text="Category names the seller intends to sell in")
    expected_product_count = models.CharField(max_length=20, blank=True, default='', help_text="e.g. '1-10', '10-50', '50+'")
    shipping_method = models.CharField(max_length=30, choices=SHIPPING_METHODS, blank=True, default='')
    preferred_courier = models.CharField(max_length=100, blank=True, default='')
    return_address_same_as_warehouse = models.BooleanField(default=True)
    return_address_line1 = models.CharField(max_length=200, blank=True, default='')
    return_address_city = models.CharField(max_length=100, blank=True, default='')
    return_address_state = models.CharField(max_length=100, blank=True, default='')
    return_address_pincode = models.CharField(max_length=10, blank=True, default='')

    # Verification Documents (legacy base64 fields kept for backward compat)
    kyc_document = models.TextField(blank=True, help_text="Deprecated: base64 encoded KYC document")
    bank_document = models.TextField(blank=True, help_text="Deprecated: base64 encoded bank document")
    # Secure file-based storage
    kyc_document_file = models.FileField(upload_to='seller_kyc/', blank=True, null=True)
    bank_document_file = models.FileField(upload_to='seller_kyc/', blank=True, null=True)
    
    verification_status = models.CharField(max_length=20, choices=VERIFICATION_STATUS, default='pending')
    rejection_reason = models.TextField(blank=True, null=True)
    commission_rate = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        null=True,
        blank=True,
        help_text="Optional custom platform commission (%) for this seller. Leave blank to use the global default.",
    )
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def _format_address(self, line1, line2, city, district, state, pincode, country):
        parts = [p for p in [line1, line2, city, district, state, pincode, country] if p]
        return ', '.join(parts)

    def save(self, *args, **kwargs):
        if not self.store_slug and self.store_name:
            base = slugify(self.store_name) or 'store'
            slug = base
            n = 1
            while SellerProfile.objects.exclude(pk=self.pk).filter(store_slug=slug).exists():
                n += 1
                slug = f'{base}-{n}'
            self.store_slug = slug

        # Keep the legacy plain-text business_address in sync whenever structured
        # fields are provided, so existing code that reads business_address directly
        # keeps working without changes.
        if self.address_line1:
            self.business_address = self._format_address(
                self.address_line1, self.address_line2, self.city,
                self.district, self.state, self.pincode, self.country,
            )

        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.store_name} ({self.user.email})"


class UserSession(models.Model):
    """One row per login. A unique session_id is embedded as a custom claim in
    both the access and refresh token issued at login (the access token inherits
    it automatically — see RefreshToken.access_token in SimpleJWT). Checked on
    every authenticated request (accounts.authentication.SafeJWTAuthentication),
    so setting `revoked=True` here takes effect immediately — not just on the
    token's natural expiry or next refresh."""
    DEVICE_TYPES = (
        ('desktop', 'Desktop'),
        ('mobile', 'Mobile'),
        ('tablet', 'Tablet'),
        ('unknown', 'Unknown'),
    )

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='sessions')
    session_id = models.UUIDField(unique=True, db_index=True)
    device_type = models.CharField(max_length=10, choices=DEVICE_TYPES, default='unknown')
    browser = models.CharField(max_length=100, blank=True, default='')
    os = models.CharField(max_length=100, blank=True, default='')
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    location = models.CharField(max_length=200, blank=True, default='', help_text="Best-effort city/country from IP geolocation")
    user_agent = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    last_active_at = models.DateTimeField(auto_now_add=True)
    revoked = models.BooleanField(default=False)
    revoked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-last_active_at']

    @property
    def device_name(self):
        parts = [p for p in [self.browser, self.os] if p]
        return ' on '.join(parts) if parts else 'Unknown device'

    def __str__(self):
        return f"{self.user.email} - {self.device_name} ({self.session_id})"


# Re-export RBAC models so Django discovers them as part of the `accounts` app
from .rbac_models import (  # noqa: E402, F401
    EmployeeInvitation,
    Permission,
    RBACAction,
    RBACAuditLog,
    RBACModule,
    Role,
    RolePermission,
    SensitiveActionApproval,
    UserRole,
)
