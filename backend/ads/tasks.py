import logging

from celery import shared_task
from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from . import services
from .models import AdCampaign, AdCreditLedger, AdSettings, AdWallet

logger = logging.getLogger(__name__)
LOW_BALANCE_CLICKS = 20


@shared_task(name='ads.tasks.expire_ad_credits')
def expire_ad_credits():
    """Remove credits past their expiry so balances shown to admins/sellers are honest."""
    now = timezone.now()
    wallet_ids = (AdCreditLedger.objects.filter(entry_type__in=services.CREDIT_TYPES, remaining__gt=0, expires_at__lte=now)
                  .values_list('wallet_id', flat=True).distinct())
    expired = 0
    for wid in wallet_ids:
        with transaction.atomic():
            wallet = AdWallet.objects.select_for_update().get(pk=wid)
            expired += services.expire_lots(wallet, now)
    return expired


@shared_task(name='ads.tasks.send_low_balance_alerts')
def send_low_balance_alerts():
    """One email per seller when running ads are close to running out of credits."""
    cpc = AdSettings.get().cost_per_click
    threshold = cpc * LOW_BALANCE_CLICKS
    sent = 0
    running = AdCampaign.objects.filter(status__in=[AdCampaign.ACTIVE, AdCampaign.EXHAUSTED]).values_list('seller_id', flat=True)
    for w in AdWallet.objects.filter(seller_id__in=running, low_balance_alerted=False).filter(
            Q(balance__lt=threshold)).select_related('seller'):
        out = w.balance < cpc
        subject = 'Your Collabo ads have stopped — out of credits' if out else 'Your Collabo ad credits are running low'
        body = (f"Hi,\n\nYou have {w.balance} ad credits left, enough for about {w.balance // cpc} more clicks.\n"
                + ("Your ads are paused until you add credits.\n" if out else "Add credits so your ads keep running.\n")
                + f"\nBuy credits: {settings.FRONTEND_URL.rstrip('/')}/dashboard\n\nTeam Collabo")
        try:
            send_mail(subject, body, settings.DEFAULT_FROM_EMAIL or None, [w.seller.email], fail_silently=False)
            AdWallet.objects.filter(pk=w.pk).update(low_balance_alerted=True)
            sent += 1
        except Exception:
            logger.exception('Low-balance email failed for seller %s', w.seller_id)
    return sent
