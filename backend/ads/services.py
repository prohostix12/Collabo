import hashlib
import re
from datetime import timedelta

from django.conf import settings as dj_settings
from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

import logging
from decimal import Decimal, ROUND_HALF_UP

from .models import (
    AdCampaign, AdClick, AdCreditLedger, AdCreditPurchase, AdImpression, AdSettings, AdWallet,
)

logger = logging.getLogger(__name__)

CREDIT_TYPES = (
    AdCreditLedger.FREE_GRANT, AdCreditLedger.PURCHASE,
    AdCreditLedger.REFUND, AdCreditLedger.ADMIN_ADJUST,
)
BOT_RE = re.compile(r'bot|crawl|spider|slurp|headless|curl|wget|python-requests|httpclient|scrapy|preview', re.I)
MOBILE_RE = re.compile(r'mobile|android|iphone|ipad', re.I)


class AdError(Exception):
    pass


# ── helpers ────────────────────────────────────────────────────────────────

def age_bucket(dob, today=None):
    if not dob:
        return 'unknown'
    today = today or timezone.localdate()
    age = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
    if age < 13:
        return 'unknown'
    for upper, label in ((17, '13-17'), (24, '18-24'), (34, '25-34'), (44, '35-44'), (54, '45-54')):
        if age <= upper:
            return label
    return '55+'


def _hash(value):
    return hashlib.sha256(f"{dj_settings.SECRET_KEY}|{value}".encode()).hexdigest()


def client_ip(request):
    """The shopper's real IP, as seen by our nginx.

    nginx sets X-Real-IP to the connecting address and overwrites any value the
    browser sent, so it can't be forged. X-Forwarded-For is NOT used: nginx
    appends to whatever the client supplied, so its first entry is attacker-
    controlled and would let one person fake a new IP per click to dodge the
    per-IP billing cap. Falls back to REMOTE_ADDR (local runserver, no proxy).
    """
    return (request.META.get('HTTP_X_REAL_IP') or request.META.get('REMOTE_ADDR') or '').strip()


def device_type(user_agent):
    return 'mobile' if MOBILE_RE.search(user_agent or '') else 'desktop'


# ── wallet & credits ───────────────────────────────────────────────────────

def get_wallet(seller, lock=False):
    wallet, _ = AdWallet.objects.get_or_create(seller=seller)
    if lock:
        wallet = AdWallet.objects.select_for_update().get(pk=wallet.pk)
    return wallet


def expire_lots(wallet, now=None):
    """Zero out lots past their expiry (caller must hold the wallet row lock)."""
    now = now or timezone.now()
    lots = list(AdCreditLedger.objects.select_for_update().filter(
        wallet=wallet, entry_type__in=CREDIT_TYPES, remaining__gt=0, expires_at__lte=now))
    total = 0
    for lot in lots:
        total += lot.remaining
        lot.remaining = 0
        lot.save(update_fields=['remaining'])
    if total:
        wallet.balance -= total
        wallet.total_expired += total
        wallet.save(update_fields=['balance', 'total_expired'])
        AdCreditLedger.objects.create(
            wallet=wallet, entry_type=AdCreditLedger.EXPIRY, credits=-total,
            balance_after=wallet.balance, note=f"{len(lots)} credit lot(s) expired")
    return total


@transaction.atomic
def grant_credits(seller, credits, entry_type, *, validity_days, reference=None, note='', actor=None):
    """Add an expiring lot of credits. Idempotent per `reference`."""
    if credits <= 0:
        raise AdError("Credits must be positive.")
    wallet = get_wallet(seller, lock=True)
    if reference:
        existing = AdCreditLedger.objects.filter(reference=reference).first()
        if existing:
            return existing
    wallet.balance += credits
    wallet.low_balance_alerted = False
    if entry_type == AdCreditLedger.FREE_GRANT:
        wallet.total_free += credits
        wallet.free_granted = True
    elif entry_type == AdCreditLedger.PURCHASE:
        wallet.total_purchased += credits
    else:  # admin_adjust / refund
        wallet.total_adjusted += credits
    wallet.save()
    entry = AdCreditLedger.objects.create(
        wallet=wallet, entry_type=entry_type, credits=credits, balance_after=wallet.balance,
        remaining=credits, expires_at=timezone.now() + timedelta(days=validity_days),
        reference=reference, note=note, actor=actor)
    reactivate_exhausted(seller)
    return entry


@transaction.atomic
def adjust_credits(seller, credits, *, actor, note):
    """Admin manual change. Positive adds an expiring lot; negative removes
    from the oldest-expiring lots."""
    if credits == 0:
        raise AdError("Adjustment cannot be zero.")
    if not (note or '').strip():
        raise AdError("A reason is required for manual adjustments.")
    if credits > 0:
        s = AdSettings.get()
        return grant_credits(seller, credits, AdCreditLedger.ADMIN_ADJUST,
                             validity_days=s.purchased_credit_validity_days, note=note, actor=actor)
    wallet = get_wallet(seller, lock=True)
    expire_lots(wallet)
    amount = -credits
    if wallet.balance < amount:
        raise AdError(f"Wallet only has {wallet.balance} credits.")
    _consume(wallet, amount)
    wallet.balance -= amount
    wallet.total_adjusted -= amount
    wallet.save(update_fields=['balance', 'total_adjusted'])
    return AdCreditLedger.objects.create(
        wallet=wallet, entry_type=AdCreditLedger.ADMIN_ADJUST, credits=credits,
        balance_after=wallet.balance, note=note, actor=actor)


def _consume(wallet, amount):
    """Take `amount` credits from lots, oldest expiry first (wallet already locked)."""
    left = amount
    lots = AdCreditLedger.objects.select_for_update().filter(
        wallet=wallet, entry_type__in=CREDIT_TYPES, remaining__gt=0).order_by('expires_at', 'id')
    for lot in lots:
        if left <= 0:
            break
        take = min(lot.remaining, left)
        lot.remaining -= take
        lot.save(update_fields=['remaining'])
        left -= take
    if left > 0:
        raise AdError("Wallet lots are out of sync with its balance.")


def maybe_grant_free_credits(seller):
    wallet = get_wallet(seller)
    if wallet.free_granted:
        return None
    s = AdSettings.get()
    if s.free_credits <= 0:
        return None
    return grant_credits(seller, s.free_credits, AdCreditLedger.FREE_GRANT,
                         validity_days=s.free_credit_validity_days,
                         reference=f"free-grant-{seller.pk}", note="Welcome credits for your first ad")


def reactivate_exhausted(seller):
    """Accepts a seller or a seller id."""
    seller_id = getattr(seller, 'pk', seller)
    wallet = AdWallet.objects.filter(seller_id=seller_id).first()
    if wallet and wallet.balance >= AdSettings.get().cost_per_click:
        AdCampaign.objects.filter(seller_id=seller_id, status=AdCampaign.EXHAUSTED).update(status=AdCampaign.ACTIVE)


# ── campaign lifecycle ─────────────────────────────────────────────────────

def product_is_advertisable(product):
    return product.status == 'approved' and product.is_active and product.stock > 0


@transaction.atomic
def activate_campaign(campaign, approver=None):
    """Approve (or auto-approve) a campaign and give the one-time free credits."""
    campaign.status = AdCampaign.ACTIVE
    campaign.rejection_reason = ''
    campaign.approved_by = approver
    campaign.approved_at = timezone.now()
    campaign.save()
    maybe_grant_free_credits(campaign.seller)
    wallet = get_wallet(campaign.seller)
    if wallet.balance < AdSettings.get().cost_per_click:
        campaign.status = AdCampaign.EXHAUSTED
        campaign.save(update_fields=['status'])
    return campaign


# ── events ─────────────────────────────────────────────────────────────────

def record_impression(campaign, *, user, user_agent, visitor_id, placement):
    if campaign.status != AdCampaign.ACTIVE or not AdSettings.get().is_enabled:
        return None
    return AdImpression.objects.create(
        campaign=campaign, placement=(placement or '')[:40],
        age_bucket=age_bucket(getattr(user, 'date_of_birth', None)) if user else 'unknown',
        device=device_type(user_agent), visitor_hash=_hash(f"v|{visitor_id}") if visitor_id else '')


def record_click(campaign_id, *, user, ip, user_agent, visitor_id='', placement='', idempotency_key=None):
    """Record a click and bill it if it qualifies. Returns (click_or_None, product_id).

    Billing and the click row are written in one transaction, with the campaign
    and wallet rows locked, so concurrent clicks can never overspend credits.
    """
    s = AdSettings.get()
    now = timezone.now()
    is_user = bool(user and getattr(user, 'is_authenticated', False))
    visitor_key = f"u{user.pk}" if is_user else (visitor_id or f"{ip}|{user_agent}")
    visitor_hash, ip_hash = _hash(f"v|{visitor_key}"), _hash(f"ip|{ip}")

    with transaction.atomic():
        campaign = AdCampaign.objects.select_for_update(of=('self',)).select_related('product').get(pk=campaign_id)
        product_id = campaign.product_id

        if idempotency_key:
            prior = AdClick.objects.filter(idempotency_key=idempotency_key).first()
            if prior:
                return prior, product_id

        if (not s.is_enabled or campaign.status != AdCampaign.ACTIVE or not campaign.in_schedule()
                or not product_is_advertisable(campaign.product)):
            return None, product_id

        wallet = get_wallet(campaign.seller, lock=True)
        cpc = s.cost_per_click
        reason = 'billable'
        window_start = now - timedelta(minutes=s.dedupe_window_minutes)

        if is_user and user.pk == campaign.seller_id:
            reason = 'own_click'
        elif BOT_RE.search(user_agent or ''):
            reason = 'bot'
        elif AdClick.objects.filter(campaign=campaign, visitor_hash=visitor_hash,
                                    billable=True, created_at__gte=window_start).exists():
            reason = 'duplicate'
        elif AdClick.objects.filter(ip_hash=ip_hash, billable=True,
                                    created_at__gte=now - timedelta(hours=1)).count() >= s.max_billable_clicks_per_ip_per_hour:
            reason = 'rate_limited'
        elif campaign.daily_budget_credits is not None and (
                AdClick.objects.filter(campaign=campaign, billable=True, created_at__date=timezone.localdate())
                .aggregate(t=Sum('credits_charged'))['t'] or 0) + cpc > campaign.daily_budget_credits:
            reason = 'daily_budget'
        else:
            expire_lots(wallet, now)
            if wallet.balance < cpc:
                reason = 'no_credits'
                AdCampaign.objects.filter(seller=campaign.seller, status=AdCampaign.ACTIVE).update(status=AdCampaign.EXHAUSTED)

        charged = 0
        if reason == 'billable':
            _consume(wallet, cpc)
            wallet.balance -= cpc
            wallet.total_spent += cpc
            wallet.save(update_fields=['balance', 'total_spent'])
            charged = cpc
            click = AdClick.objects.create(
                campaign=campaign, user=user if is_user else None, placement=(placement or '')[:40],
                age_bucket=age_bucket(user.date_of_birth) if is_user else 'unknown',
                device=device_type(user_agent), is_logged_in=is_user, visitor_hash=visitor_hash,
                ip_hash=ip_hash, billable=True, reason='billable', credits_charged=charged,
                idempotency_key=idempotency_key)
            AdCreditLedger.objects.create(
                wallet=wallet, entry_type=AdCreditLedger.CLICK_DEBIT, credits=-charged,
                balance_after=wallet.balance, campaign=campaign, reference=f"click-{click.pk}")
            if wallet.balance < cpc:
                AdCampaign.objects.filter(seller=campaign.seller, status=AdCampaign.ACTIVE).update(status=AdCampaign.EXHAUSTED)
            return click, product_id

        click = AdClick.objects.create(
            campaign=campaign, user=user if is_user else None, placement=(placement or '')[:40],
            age_bucket=age_bucket(user.date_of_birth) if is_user else 'unknown',
            device=device_type(user_agent), is_logged_in=is_user, visitor_hash=visitor_hash,
            ip_hash=ip_hash, billable=False, reason=reason, idempotency_key=idempotency_key)
        return click, product_id


# ── buying credits ─────────────────────────────────────────────────────────

def _money(d):
    return Decimal(d).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)


def create_purchase(seller, credits):
    s = AdSettings.get()
    if credits < s.min_purchase_credits:
        raise AdError(f"Minimum purchase is {s.min_purchase_credits} credits.")
    if credits > 10_000_000:
        raise AdError("That is more than can be bought in one go.")
    subtotal = _money(Decimal(credits) * s.credit_price)
    gst = _money(subtotal * s.gst_percent / 100)
    total = subtotal + gst
    if total < 1:
        raise AdError("Order total is too small.")
    return AdCreditPurchase.objects.create(
        seller=seller, credits=credits, price_per_credit=s.credit_price, subtotal=subtotal,
        gst_percent=s.gst_percent, gst_amount=gst, total_amount=total)


def fulfil_purchase(purchase_id, payment_id, paid_paise):
    """Credit the wallet for a verified payment. Safe to call any number of times
    (browser verify, webhook, retries): credits are granted exactly once."""
    with transaction.atomic():
        p = AdCreditPurchase.objects.select_for_update().get(pk=purchase_id)
        if p.status == AdCreditPurchase.PAID:
            return p, False
        if paid_paise is not None and paid_paise + 100 < p.total_paise:   # 1 rupee tolerance, like checkout
            logger.error('AD CREDITS UNDERPAYMENT: payment %s paid %s paise, expected %s (purchase %s)',
                         payment_id, paid_paise, p.total_paise, p.pk)
            raise AdError("The amount paid does not match the order. Please contact support with your payment id.")
        if payment_id and AdCreditPurchase.objects.exclude(pk=p.pk).filter(rzp_payment_id=payment_id).exists():
            raise AdError("This payment has already been used.")
        grant_credits(p.seller, p.credits, AdCreditLedger.PURCHASE,
                      validity_days=AdSettings.get().purchased_credit_validity_days,
                      reference=f"purchase-{p.pk}", note=f"Bought {p.credits} credits")
        p.status, p.rzp_payment_id, p.paid_at = AdCreditPurchase.PAID, payment_id, timezone.now()
        p.invoice_number = f"ADV/{p.paid_at.year}/{p.pk:06d}"
        p.save()
        return p, True


def handle_payment_webhook(event, rzp_order_id, rzp_payment_id, amount_paise):
    """Called from the shared Razorpay webhook. Returns True if the event was an
    ad-credit purchase (so the order logic should skip it)."""
    if not rzp_order_id:
        return False
    purchase = AdCreditPurchase.objects.filter(rzp_order_id=rzp_order_id).first()
    if not purchase:
        return False
    if event == 'payment.captured':
        try:
            fulfil_purchase(purchase.pk, rzp_payment_id, int(amount_paise or 0))
        except AdError:
            logger.exception('Webhook could not fulfil ad purchase %s', purchase.pk)
    elif event == 'payment.failed' and purchase.status == AdCreditPurchase.CREATED:
        purchase.status = AdCreditPurchase.FAILED
        purchase.save(update_fields=['status'])
    return True
