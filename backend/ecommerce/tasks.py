"""
ecommerce/tasks.py
Celery tasks for:
  1. Pre-delivery WhatsApp reminder (day before delivery)
  2. Delivery-day WhatsApp message
  3. Abandoned cart reminders
  4. Bulk offer/coupon broadcast
"""

import logging
from datetime import date, timedelta
from celery import shared_task
from django.utils import timezone

logger = logging.getLogger(__name__)


# ── 1. Pre-delivery reminder — runs daily at 9 AM ───────────────────────────

@shared_task(name='ecommerce.tasks.send_pre_delivery_reminders')
def send_pre_delivery_reminders():
    """
    For every order whose expected_delivery_date == tomorrow,
    send a WhatsApp reminder.
    """
    from .models import Order
    from .notification_service import notify_pre_delivery_reminder

    tomorrow = date.today() + timedelta(days=1)
    orders = Order.objects.filter(
        expected_delivery_date=tomorrow,
        status__in=['processing', 'shipped'],
        pre_delivery_notified=False,
    ).select_related('user', 'address').prefetch_related('items__product')

    count = 0
    for order in orders:
        try:
            delivery_str = tomorrow.strftime('%A, %d %B %Y')
            notify_pre_delivery_reminder(order, delivery_str)
            order.pre_delivery_notified = True
            order.save(update_fields=['pre_delivery_notified'])
            count += 1
        except Exception as exc:
            logger.error(f"Pre-delivery notify failed for {order.order_id}: {exc}")

    logger.info(f"Pre-delivery reminders sent: {count}")
    return count


# ── 2. Delivery-day message — runs daily at 8 AM ────────────────────────────

@shared_task(name='ecommerce.tasks.send_delivery_day_messages')
def send_delivery_day_messages():
    """
    For every order whose expected_delivery_date == today,
    send a WhatsApp delivery-day message.
    """
    from .models import Order
    from .notification_service import notify_delivery_day

    today = date.today()
    orders = Order.objects.filter(
        expected_delivery_date=today,
        status__in=['processing', 'shipped'],
        delivery_day_notified=False,
    ).select_related('user', 'address').prefetch_related('items__product')

    count = 0
    for order in orders:
        try:
            notify_delivery_day(order)
            from push.events import delivery_today
            delivery_today(order)
            order.delivery_day_notified = True
            order.save(update_fields=['delivery_day_notified'])
            count += 1
        except Exception as exc:
            logger.error(f"Delivery-day notify failed for {order.order_id}: {exc}")

    logger.info(f"Delivery-day messages sent: {count}")
    return count


# ── 3. Abandoned cart reminders — runs every 2 hours ────────────────────────

@shared_task(name='ecommerce.tasks.send_abandoned_cart_reminders')
def send_abandoned_cart_reminders():
    """
    Find carts that have items but no recent order.
    Remind users who haven't checked out in 2+ hours.
    """
    from django.db.models import F
    from .models import Cart, CartItem, StoreSettings
    from .notification_service import notify_abandoned_cart
    from .order_emails import abandoned_cart as email_abandoned_cart

    cutoff = timezone.now() - timedelta(hours=2)

    # Carts updated more than 2 hours ago with items, that haven't already
    # been reminded about since their contents last changed.
    stale_carts = Cart.objects.filter(
        updated_at__lte=cutoff,
        items__isnull=False,
    ).exclude(
        abandoned_reminder_sent_at__gte=F('updated_at')
    ).distinct().select_related('user').prefetch_related('items__product')

    store = StoreSettings.get_settings()
    coupon = None
    discount_pct = 10
    if store.coupon_codes:
        best = max(store.coupon_codes, key=lambda c: c.get('discount_percent', 0))
        coupon = best.get('code')
        discount_pct = best.get('discount_percent', 10)

    count = 0
    for cart in stale_carts:
        user = cart.user
        has_app = user.push_devices.exists()
        if not user.phone and not user.email and not has_app:
            continue
        # Skip if user placed an order in the last 24 hours
        from .models import Order
        recent_order = Order.objects.filter(
            user=user,
            created_at__gte=timezone.now() - timedelta(hours=24)
        ).exists()
        if recent_order:
            continue

        item_names = [item.product.name for item in cart.items.all()]
        if not item_names:
            continue

        sent_any = False
        if user.phone:
            try:
                notify_abandoned_cart(user, item_names, coupon, discount_pct)
                sent_any = True
            except Exception as exc:
                logger.error(f"Abandoned cart WhatsApp notify failed for {user.username}: {exc}")
        if user.email:
            try:
                email_abandoned_cart(user, item_names, coupon, discount_pct)
                sent_any = True
            except Exception as exc:
                logger.error(f"Abandoned cart email notify failed for {user.username}: {exc}")

        if has_app:
            from push.events import abandoned_cart as push_abandoned_cart
            push_abandoned_cart(user, item_names, coupon, discount_pct)
            sent_any = True

        if sent_any:
            cart.abandoned_reminder_sent_at = timezone.now()
            cart.save(update_fields=['abandoned_reminder_sent_at'])
            count += 1

    logger.info(f"Abandoned cart reminders sent: {count}")
    return count


# ── 4. Bulk offer broadcast (triggered by admin) ─────────────────────────────

@shared_task(name='ecommerce.tasks.broadcast_offer')
def broadcast_offer(coupon_code: str, discount_pct: int, description: str, user_ids: list = None):
    """
    Send a promotional message to all users with a phone number (WhatsApp)
    and/or the mobile app installed (push). If user_ids is given, only notify
    those users.
    """
    from django.db.models import Q
    from accounts.models import User
    from push.events import offer as push_offer
    from .notification_service import notify_offer

    has_phone = ~Q(phone='') & Q(phone__isnull=False)
    qs = User.objects.filter(has_phone | Q(push_devices__isnull=False)).distinct()
    if user_ids:
        qs = qs.filter(id__in=user_ids)

    count = 0
    for user in qs:
        try:
            if user.phone:
                notify_offer(user, coupon_code, discount_pct, description)
            push_offer(user, coupon_code, discount_pct, description)
            count += 1
        except Exception as exc:
            logger.error(f"Offer broadcast failed for {user.username}: {exc}")

    logger.info(f"Offer broadcast sent to {count} users")
    return count


# ── 5. Single order placed notification (async) ──────────────────────────────

@shared_task(name='ecommerce.tasks.notify_order_placed_async')
def notify_order_placed_async(order_id: int):
    """
    Async task to send order-placed WhatsApp + SMS immediately after order.
    """
    from .models import Order
    from .notification_service import notify_order_placed

    try:
        order = Order.objects.select_related('user', 'address').prefetch_related('items__product').get(id=order_id)
        delivery_date = order.expected_delivery_date
        if delivery_date:
            delivery_str = delivery_date.strftime('%A, %d %B %Y')
        else:
            delivery_str = 'within 3-5 business days'
        notify_order_placed(order, delivery_str)
    except Order.DoesNotExist:
        logger.error(f"notify_order_placed_async: Order {order_id} not found")
    except Exception as exc:
        logger.error(f"notify_order_placed_async failed: {exc}")


# ── 6. Order delivered notification (called when status → delivered) ─────────

@shared_task(name='ecommerce.tasks.notify_order_delivered_async')
def notify_order_delivered_async(order_id: int):
    from .models import Order
    from .notification_service import notify_order_delivered

    try:
        order = Order.objects.select_related('user', 'address').prefetch_related('items__product').get(id=order_id)
        notify_order_delivered(order)
    except Order.DoesNotExist:
        logger.error(f"notify_order_delivered_async: Order {order_id} not found")
    except Exception as exc:
        logger.error(f"notify_order_delivered_async failed: {exc}")


@shared_task(name='ecommerce.tasks.send_restock_alerts')
def send_restock_alerts():
    """Email/WhatsApp shoppers who asked to be notified, once their item is back in stock."""
    from .restock import send_restock_alerts as _send
    sent = _send()
    if sent:
        logger.info('Restock alerts sent: %s', sent)
    return sent
