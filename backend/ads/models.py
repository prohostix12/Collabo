from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.db import models
from django.utils import timezone


class AdSettings(models.Model):
    """Singleton (pk=1) holding every admin-tunable ads rule."""

    is_enabled = models.BooleanField(default=True, help_text="Master switch; when off no ad is served and no click is billed")
    require_ad_approval = models.BooleanField(default=True, help_text="New ads stay 'pending' until an admin approves them")
    free_credits = models.PositiveIntegerField(default=10000, help_text="One-time free credits granted when a seller's first ad is approved")
    cost_per_click = models.PositiveIntegerField(default=15, help_text="Credits deducted for each billable click")
    credit_price = models.DecimalField(max_digits=8, decimal_places=4, default=Decimal('0.2000'), help_text="Rupees charged per credit when a seller buys credits")
    min_purchase_credits = models.PositiveIntegerField(default=1000, help_text="Smallest number of credits a seller can buy at once")
    gst_percent = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('18.00'), help_text="GST added on top of the credit price. Confirm the correct rate with your accountant")
    free_credit_validity_days = models.PositiveIntegerField(default=180, help_text="Free credits expire this many days after being granted")
    purchased_credit_validity_days = models.PositiveIntegerField(default=365, help_text="Purchased credits expire this many days after purchase")
    dedupe_window_minutes = models.PositiveIntegerField(default=30, help_text="Repeat clicks by the same visitor on the same ad inside this window are not billed")
    max_billable_clicks_per_ip_per_hour = models.PositiveIntegerField(default=10, help_text="Billable clicks allowed from one IP across all ads per hour")
    min_report_group_size = models.PositiveIntegerField(default=5, help_text="Sellers don't see age/city groups smaller than this (privacy)")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = "Ad settings"

    @classmethod
    def get(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj


class AdSettingsLog(models.Model):
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name='+')
    changes = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class AdWallet(models.Model):
    seller = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='ad_wallet')
    seller_id: int  # column Django adds for `seller`; declared so editors' type checkers know it
    balance = models.PositiveIntegerField(default=0, help_text="Spendable (non-expired) credits")
    free_granted = models.BooleanField(default=False, help_text="The one-time free grant has been given")
    low_balance_alerted = models.BooleanField(default=False, help_text="A low-balance email was sent; cleared on the next top-up")
    total_free = models.PositiveIntegerField(default=0)
    total_purchased = models.PositiveIntegerField(default=0)
    total_spent = models.PositiveIntegerField(default=0)
    total_expired = models.PositiveIntegerField(default=0)
    total_adjusted = models.IntegerField(default=0, help_text="Net of admin adjustments and refunds (signed)")
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"AdWallet({self.seller_id}) balance={self.balance}"


class AdCreditLedger(models.Model):
    """Append-only history. Credit rows (free/purchase/refund/adjust+) double as
    expiring 'lots': `remaining` is what is left of that lot, consumed
    oldest-expiry-first by click debits."""

    FREE_GRANT, PURCHASE, CLICK_DEBIT, REFUND, ADMIN_ADJUST, EXPIRY = (
        'free_grant', 'purchase', 'click_debit', 'refund', 'admin_adjust', 'expiry')
    ENTRY_TYPES = (
        (FREE_GRANT, 'Free grant'), (PURCHASE, 'Purchase'), (CLICK_DEBIT, 'Click debit'),
        (REFUND, 'Refund'), (ADMIN_ADJUST, 'Admin adjustment'), (EXPIRY, 'Expired'),
    )

    wallet = models.ForeignKey(AdWallet, on_delete=models.CASCADE, related_name='ledger')
    entry_type = models.CharField(max_length=20, choices=ENTRY_TYPES)
    credits = models.IntegerField(help_text="Signed: positive adds credits, negative removes")
    balance_after = models.PositiveIntegerField()
    remaining = models.PositiveIntegerField(default=0, help_text="Unspent part of this lot (credit rows only)")
    expires_at = models.DateTimeField(null=True, blank=True)
    campaign = models.ForeignKey('AdCampaign', null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    reference = models.CharField(max_length=100, unique=True, null=True, blank=True, help_text="Idempotency key")
    note = models.CharField(max_length=255, blank=True)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-id']
        indexes = [models.Index(fields=['wallet', 'remaining', 'expires_at'])]


class AdCampaign(models.Model):
    PENDING, ACTIVE, PAUSED, REJECTED, EXHAUSTED, ENDED = 'pending', 'active', 'paused', 'rejected', 'exhausted', 'ended'
    STATUSES = (
        (PENDING, 'Pending approval'), (ACTIVE, 'Active'), (PAUSED, 'Paused'),
        (REJECTED, 'Rejected'), (EXHAUSTED, 'Out of credits'), (ENDED, 'Ended'),
    )

    seller = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='ad_campaigns')
    product = models.ForeignKey('ecommerce.Product', on_delete=models.CASCADE, related_name='ad_campaigns')
    status = models.CharField(max_length=12, choices=STATUSES, default=PENDING, db_index=True)
    rejection_reason = models.CharField(max_length=255, blank=True)
    daily_budget_credits = models.PositiveIntegerField(null=True, blank=True, help_text="Optional cap on credits spent per day")
    start_date = models.DateField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)
    approved_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    approved_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-id']

    def in_schedule(self, today=None):
        today = today or timezone.localdate()
        return (not self.start_date or self.start_date <= today) and (not self.end_date or today <= self.end_date)


class AdCampaignLog(models.Model):
    """Audit trail of admin edits to an ad."""
    campaign = models.ForeignKey(AdCampaign, on_delete=models.CASCADE, related_name='logs')
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name='+')
    changes = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-id']


class AdImpression(models.Model):
    campaign = models.ForeignKey(AdCampaign, on_delete=models.CASCADE, related_name='impressions')
    placement = models.CharField(max_length=40, blank=True)
    age_bucket = models.CharField(max_length=10, default='unknown')
    device = models.CharField(max_length=10, default='desktop')
    visitor_hash = models.CharField(max_length=64, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)


class AdClick(models.Model):
    campaign = models.ForeignKey(AdCampaign, on_delete=models.CASCADE, related_name='clicks')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    placement = models.CharField(max_length=40, blank=True)
    age_bucket = models.CharField(max_length=10, default='unknown')
    device = models.CharField(max_length=10, default='desktop')
    state = models.CharField(max_length=100, blank=True)
    city = models.CharField(max_length=100, blank=True)
    is_logged_in = models.BooleanField(default=False)
    visitor_hash = models.CharField(max_length=64, blank=True, db_index=True)
    ip_hash = models.CharField(max_length=64, blank=True, db_index=True)
    billable = models.BooleanField(default=False)
    reason = models.CharField(max_length=20, default='billable', help_text="billable, or why it was free: own_click, bot, duplicate, rate_limited, daily_budget, no_credits")
    credits_charged = models.PositiveIntegerField(default=0)
    idempotency_key = models.CharField(max_length=100, unique=True, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ['-id']
        indexes = [models.Index(fields=['campaign', 'created_at'])]


class AdCreditPurchase(models.Model):
    """A seller buying credits. Prices are snapshotted so later setting changes
    never alter an issued invoice."""
    CREATED, PAID, FAILED = 'created', 'paid', 'failed'
    STATUSES = ((CREATED, 'Created'), (PAID, 'Paid'), (FAILED, 'Failed'))

    seller = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='ad_purchases')
    credits = models.PositiveIntegerField()
    price_per_credit = models.DecimalField(max_digits=8, decimal_places=4)
    subtotal = models.DecimalField(max_digits=12, decimal_places=2)
    gst_percent = models.DecimalField(max_digits=5, decimal_places=2)
    gst_amount = models.DecimalField(max_digits=12, decimal_places=2)
    total_amount = models.DecimalField(max_digits=12, decimal_places=2)
    rzp_order_id = models.CharField(max_length=60, unique=True, null=True, blank=True)
    rzp_payment_id = models.CharField(max_length=60, unique=True, null=True, blank=True)
    status = models.CharField(max_length=10, choices=STATUSES, default=CREATED, db_index=True)
    invoice_number = models.CharField(max_length=30, unique=True, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    paid_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-id']

    @property
    def total_paise(self):
        return int((self.total_amount * 100).to_integral_value())
