"""The push notifications Collabo sends, and their wording.

Each helper is safe to call anywhere: it never raises and does nothing when
push isn't configured or the user has no app installed. `route` is the app
screen the notification opens when tapped (go_router path in collab_mobile).
"""
import logging

from .fcm import send_to_user

logger = logging.getLogger(__name__)

ORDER_MESSAGES = {
    'shipped':          ('Your order is on the way 🚚', 'Order {oid} has been shipped{via}.'),
    'delivered':        ('Delivered ✅', 'Order {oid} has been delivered. Enjoy your purchase!'),
    'cancelled':        ('Order cancelled', 'Order {oid} has been cancelled. Any payment made will be refunded.'),
    'return_requested': ('Return requested', "We've received your return request for order {oid}."),
    'returned':         ('Return received', 'Your return for order {oid} has been received.'),
    'refunded':         ('Refund processed 💸', 'The refund for order {oid} has been processed.'),
    'return_rejected':  ('Return update', 'Your return request for order {oid} was not approved. Tap for details.'),
}


def _safe(fn):
    def wrapper(*args, **kwargs):
        try:
            return fn(*args, **kwargs)
        except Exception:
            logger.exception('Push event %s failed', fn.__name__)
    return wrapper


@_safe
def order_event(order, created=False, old_status=None):
    """Called from the Order post_save signal on creation and status changes."""
    route = f'/orders/{order.pk}'
    oid = order.order_id
    if created:
        send_to_user(order.user, 'Order placed 🎉', f"Order {oid} is confirmed. We'll tell you when it ships.", route)
        return
    if order.status == old_status or order.status not in ORDER_MESSAGES:
        return
    title, body = ORDER_MESSAGES[order.status]
    carrier = getattr(order, 'shipping_provider', '') or ''
    send_to_user(order.user, title, body.format(oid=oid, via=f' with {carrier}' if carrier else ''), route)


@_safe
def delivery_today(order):
    send_to_user(order.user, 'Arriving today 📦', f'Order {order.order_id} is out for delivery today.', f'/orders/{order.pk}')


@_safe
def back_in_stock(user, product, item_label):
    image = product.image if (product.image or '').startswith('https://') else ''
    send_to_user(user, 'Back in stock 🔔', f'{item_label} is available again. Grab it before it sells out!',
                 f'/product/{product.pk}', image)


@_safe
def offer(user, coupon_code, discount_pct, description=''):
    send_to_user(user, f'{discount_pct}% off with {coupon_code} 🎁',
                 description or f'Use code {coupon_code} at checkout.', '/')


@_safe
def abandoned_cart(user, item_names, coupon_code=None, discount_pct=None):
    items = ', '.join(item_names[:2]) + (f' and {len(item_names) - 2} more' if len(item_names) > 2 else '')
    body = f'{items} {"is" if len(item_names) == 1 else "are"} still in your cart.'
    if coupon_code:
        body += f' Use {coupon_code} for {discount_pct}% off.'
    send_to_user(user, 'Still thinking it over? 🛒', body, '/cart')
