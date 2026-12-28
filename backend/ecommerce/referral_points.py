"""Referral points: a score (not money) referrers earn from their referred buyers' orders.

Rules (agreed with the business owner, Dec 2026):
- A earns when B's account was referred by A (User.referred_by), through any of A's links.
- Order value = what B paid for the products: after coupons, referral discounts and wallet
  money, without the delivery charge or COD fee. Only orders ABOVE the minimum (default
  Rs 500) earn anything.
- B's first-ever order (the first one placed, even if later cancelled) earns the first-order
  rate (default 20%) if it is above the minimum. If it is not, there is no 20% bonus ever.
- Every other order above the minimum earns the normal rate (default 10%).
- Every user's OWN first-ever order above the minimum also earns that user points
  (default 10%), whether or not someone referred them, to encourage sharing. If they were
  referred, their referrer still gets the first-order rate too. Same ranking.
- Rates and the minimum come from StoreSettings and are fixed on the entry when the order
  is placed, so later setting changes don't touch existing orders.
- Points are pending until the order is delivered, then confirmed in the round open at that
  moment. Cancelled / returned / refunded orders lose their points: pending or current-round
  entries are cancelled; entries in an ended round stay as they were and a minus entry is
  added to the current round.
- Entries where B looks like A (same phone or same delivery address) are flagged for admin.
- Only orders placed after this feature went live have entries.
"""
import logging
import re
from decimal import Decimal, ROUND_HALF_UP

from django.db import transaction
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver
from django.utils import timezone

from .models import Address, Order, ReferralPointEntry, ReferralRound, StoreSettings

logger = logging.getLogger(__name__)

CENT = Decimal('0.01')
LOST_STATUSES = ('cancelled', 'returned', 'refunded')


def current_round():
    """The open round, creating Round 1 if none exists yet."""
    rnd = ReferralRound.objects.filter(ended_at__isnull=True).order_by('-number').first()
    if rnd is None:
        last = ReferralRound.objects.order_by('-number').first()
        rnd = ReferralRound.objects.create(number=(last.number + 1) if last else 1)
    return rnd


@transaction.atomic
def start_new_round(user=None):
    """End the open round and open the next one. Returns the new round."""
    now = timezone.now()
    open_round = current_round()
    ReferralRound.objects.filter(pk=open_round.pk, ended_at__isnull=True).update(ended_at=now)
    return ReferralRound.objects.create(number=open_round.number + 1, started_at=now, started_by=user)


def order_value(order):
    """What the buyer paid for the products: discounts and wallet already taken off, no delivery or COD fee."""
    value = Decimal(order.final_amount or 0) - Decimal(order.delivery_charge or 0) - Decimal(order.cod_fee or 0)
    return max(value, Decimal('0')).quantize(CENT)


def _digits(phone):
    d = re.sub(r'\D', '', phone or '')
    return d[-10:] if len(d) >= 10 else ''


def _place(street, postal):
    words = re.sub(r'[^a-z0-9]+', ' ', (street or '').lower()).split()
    return (' '.join(words), re.sub(r'\D', '', postal or '')) if words else None


def self_referral_reason(earner, buyer, order):
    """Why B might be A (for the admin to check), or ''."""
    earner_phones = {p for p in [_digits(earner.phone)] + [_digits(a.phone) for a in Address.objects.filter(user=earner)] if p}
    buyer_phones = {p for p in [_digits(buyer.phone), _digits(order.address.phone if order.address_id else '')] if p}
    if earner_phones & buyer_phones:
        return 'Same phone number as the referrer'
    if order.address_id:
        delivery = _place(order.address.street_address, order.address.postal_code)
        if delivery and any(_place(a.street_address, a.postal_code) == delivery for a in Address.objects.filter(user=earner)):
            return 'Same delivery address as the referrer'
    return ''


def _points(value, rate):
    return (value * rate / Decimal('100')).quantize(CENT, rounding=ROUND_HALF_UP)


def record_order(order):
    """Create the pending entries for a newly placed order: the buyer's own first-order
    points, and their referrer's points. Returns the entries created."""
    buyer = order.user
    if ReferralPointEntry.objects.filter(order=order).exists():
        return []
    settings_ = StoreSettings.objects.filter(pk=1).first() or StoreSettings()
    value = order_value(order)
    if value <= Decimal(settings_.referral_points_min_order):
        return []  # includes a small first order: that uses up both first-order bonuses
    first = not Order.objects.filter(user=buyer, pk__lt=order.pk).exists()
    created = []

    if first:
        rate = Decimal(settings_.referral_points_own_first_order_rate)
        points = _points(value, rate)
        if points > 0:
            created.append(ReferralPointEntry.objects.create(
                earner=buyer, buyer=buyer, order=order, kind='own_first_order',
                status='pending', order_value=value, rate=rate, points=points,
            ))

    earner = getattr(buyer, 'referred_by', None)
    if earner is not None and earner.pk != buyer.pk:
        rate = Decimal(settings_.referral_points_first_order_rate if first else settings_.referral_points_rate)
        points = _points(value, rate)
        if points > 0:
            reason = self_referral_reason(earner, buyer, order)
            created.append(ReferralPointEntry.objects.create(
                earner=earner, buyer=buyer, order=order, kind='first_order' if first else 'order',
                status='pending', order_value=value, rate=rate, points=points,
                flagged=bool(reason), flag_reason=reason,
            ))
    return created


def apply_status_change(order, old_status, new_status):
    """Confirm points on delivery; take them back when the order is lost."""
    entries = ReferralPointEntry.objects.select_for_update().filter(order=order, kind__in=('first_order', 'order', 'own_first_order'))
    if new_status == 'delivered' and old_status != 'delivered':
        rnd = current_round()
        entries.filter(status='pending').update(status='confirmed', round=rnd, confirmed_at=timezone.now())
    elif new_status in LOST_STATUSES and old_status not in LOST_STATUSES:
        rnd = current_round()
        for e in entries:
            if e.status == 'pending' or (e.status == 'confirmed' and e.round_id == rnd.pk):
                e.status = 'cancelled'
                e.save(update_fields=['status'])
            elif e.status == 'confirmed' and not e.reversals.exists():
                ReferralPointEntry.objects.create(
                    earner_id=e.earner_id, buyer_id=e.buyer_id, order=order, round=rnd, kind='reversal',
                    status='confirmed', order_value=e.order_value, rate=e.rate, points=-e.points,
                    reverses=e, flagged=e.flagged, flag_reason=e.flag_reason, confirmed_at=timezone.now(),
                )


# Every order change goes through Order.save(), so these hooks see each one (checkout,
# admin status updates, customer cancel, Django admin). A problem here is logged and never
# stops an order from being placed or updated.
@receiver(pre_save, sender=Order)
def _remember_status(sender, instance, **kwargs):
    instance._previous_status = (
        Order.objects.filter(pk=instance.pk).values_list('status', flat=True).first() if instance.pk else None
    )


@receiver(post_save, sender=Order)
def _sync_referral_points(sender, instance, created, raw=False, **kwargs):
    if raw:
        return
    try:
        with transaction.atomic():
            if created:
                record_order(instance)
            elif getattr(instance, '_previous_status', None) != instance.status:
                apply_status_change(instance, instance._previous_status, instance.status)
    except Exception:
        logger.exception('Referral points update failed for order %s', instance.pk)
