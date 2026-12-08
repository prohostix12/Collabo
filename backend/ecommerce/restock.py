"""Notify me when back in stock.

Shoppers subscribe from the product page while an item (or the variant they
picked) is out of stock. A periodic Celery task (ecommerce.tasks.send_restock_alerts)
finds requests whose item is buyable again and sends one email + one WhatsApp
message each. Polling — rather than a save() signal — is deliberate: stock is
changed in many places, several via queryset .update() which fires no signals,
so polling is the only way to never miss a restock.
"""
import html
import logging

from django.conf import settings
from django.db import transaction
from django.db.models import Count, Max, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.rbac import require_rbac_permission

from .models import Product, ProductVariant, StockAlert

logger = logging.getLogger(__name__)

SITE_URL = 'https://collabokart.com'


# ── availability ───────────────────────────────────────────────────────────

def item_available(product, variant=None):
    """True when a shopper could buy this right now."""
    if product.status != 'approved' or not product.is_active:
        return False
    if variant is not None:
        return variant.is_active and variant.stock > 0
    return product.stock > 0


def _variant_from_request(product, raw):
    if raw in (None, '', 'null'):
        return None
    try:
        return ProductVariant.objects.get(pk=int(raw), product=product)
    except (TypeError, ValueError, ProductVariant.DoesNotExist):
        return False   # sentinel: an id was given but it isn't this product's variant


# ── shopper endpoints ──────────────────────────────────────────────────────

class StockAlertView(APIView):
    """GET    → {subscribed}            is the current user waiting for this item?
    POST   → subscribe (idempotent)   body/query: variant (optional)
    DELETE → cancel the pending request"""
    permission_classes = [IsAuthenticated]

    def _target(self, request, pk):
        product = get_object_or_404(Product, pk=pk)
        raw = request.data.get('variant') if request.method == 'POST' else request.query_params.get('variant')
        return product, _variant_from_request(product, raw)

    def _pending(self, user, product, variant):
        return StockAlert.objects.filter(user=user, product=product, variant=variant, notified_at__isnull=True)

    def get(self, request, pk):
        product, variant = self._target(request, pk)
        if variant is False:
            return Response({'error': 'Unknown option for this product.'}, status=status.HTTP_400_BAD_REQUEST)
        return Response({'subscribed': self._pending(request.user, product, variant).exists()})

    def post(self, request, pk):
        product, variant = self._target(request, pk)
        if variant is False:
            return Response({'error': 'Unknown option for this product.'}, status=status.HTTP_400_BAD_REQUEST)
        if product.status != 'approved':
            return Response({'error': 'This product is not available.'}, status=status.HTTP_400_BAD_REQUEST)
        if item_available(product, variant):
            return Response({'error': 'This item is in stock — you can order it now.'}, status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            # Lock the shopper's row so a double-tap can't create two requests.
            type(request.user).objects.select_for_update().filter(pk=request.user.pk).first()
            alert = self._pending(request.user, product, variant).first()
            created = alert is None
            if created:
                alert = StockAlert.objects.create(user=request.user, product=product, variant=variant)
        return Response({
            'subscribed': True,
            'email': bool(request.user.email),
            'whatsapp': bool(getattr(request.user, 'phone', '')),
        }, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    def delete(self, request, pk):
        product, variant = self._target(request, pk)
        if variant is False:
            return Response({'error': 'Unknown option for this product.'}, status=status.HTTP_400_BAD_REQUEST)
        self._pending(request.user, product, variant).delete()
        return Response({'subscribed': False})


# ── admin ──────────────────────────────────────────────────────────────────

class AdminStockAlertSummary(APIView):
    """How many shoppers asked to be notified, per product (most-wanted first)."""

    def get_permissions(self):
        return [require_rbac_permission('products.view', 'products.manage', 'inventory.view', 'analytics.view', require_all=False)()]

    def get(self, request):
        show = request.query_params.get('show', 'waiting')   # waiting | all
        qs = StockAlert.objects.all()
        rows = (qs.values('product', 'product__name', 'product__image', 'product__stock',
                          'product__seller__seller_profile__store_name')
                  .annotate(waiting=Count('id', filter=Q(notified_at__isnull=True)),
                            notified=Count('id', filter=Q(notified_at__isnull=False)),
                            total=Count('id'),
                            last_request=Max('created_at'))
                  .order_by('-waiting', '-total'))
        if show == 'waiting':
            rows = rows.filter(waiting__gt=0)
        return Response({
            'totals': {
                'waiting': qs.filter(notified_at__isnull=True).count(),
                'notified': qs.filter(notified_at__isnull=False).count(),
                'products_waiting': qs.filter(notified_at__isnull=True).values('product').distinct().count(),
            },
            'products': [{
                'product_id': r['product'],
                'name': r['product__name'],
                'image': r['product__image'] if (r['product__image'] or '').startswith('http') else '',
                'stock': r['product__stock'],
                'store': r['product__seller__seller_profile__store_name'] or '',
                'waiting': r['waiting'],
                'notified': r['notified'],
                'total': r['total'],
                'last_request': r['last_request'],
            } for r in rows[:500]],
        })


# ── sending ────────────────────────────────────────────────────────────────

def _item_label(alert):
    name = alert.product.name
    if alert.variant_id and alert.variant.attributes:
        opts = ', '.join(str(v) for v in alert.variant.attributes.values() if str(v).strip())
        if opts:
            name = f"{name} ({opts})"
    return name


def _send_email(alert, link):
    from django.core.mail import EmailMultiAlternatives
    from .order_emails import _from_email, _intro, _wrap_html

    user = alert.user
    if not user.email:
        return False
    item = _item_label(alert)
    name = user.first_name or user.username
    text = (f"Hi {name},\n\nGood news — {item} is back in stock on Collabo.\n"
            f"Popular items sell out fast, so grab it while it lasts:\n{link}\n\n— Team Collabo")
    image = alert.product.image if (alert.product.image or '').startswith('http') else ''
    body = (f'<img src="{html.escape(image)}" alt="" width="180" style="display:block;margin:8px auto 0;max-width:180px;border-radius:10px;">'
            if image else '')
    html_body = _wrap_html('It\'s back in stock!', name,
                           _intro(f"Good news — {item} is available again. Popular items sell out fast, so grab it while it lasts."),
                           body, cta_label='Shop now', cta_url=link)
    try:
        msg = EmailMultiAlternatives(f"Back in stock: {alert.product.name}", text, _from_email(), [user.email])
        msg.attach_alternative(html_body, 'text/html')
        msg.send(fail_silently=False)
        return True
    except Exception:
        logger.exception('Restock email failed for alert %s', alert.pk)
        return False


def _send_whatsapp(alert, link):
    """WhatsApp needs a Meta-approved template for messages we start, so this
    only sends once GUPSHUP_TEMPLATE_BACK_IN_STOCK is configured.

    Template: body "Hi {{1}}, good news! {{2}} is back in stock on Collabo."
    plus a dynamic "Shop Now" URL button https://collabokart.com/{{1}}.
    Params, in order: customer name, item name, button URL suffix (?pid=<id>)."""
    from .gupshup import _send_template

    template_id = getattr(settings, 'GUPSHUP_TEMPLATE_BACK_IN_STOCK', '')
    phone = getattr(alert.user, 'phone', '') or ''
    if not template_id or not phone:
        return False
    name = alert.user.first_name or alert.user.username
    try:
        return bool(_send_template(phone, template_id, [name, _item_label(alert)[:200], f'?pid={alert.product_id}']))
    except Exception:
        logger.exception('Restock WhatsApp failed for alert %s', alert.pk)
        return False


def send_restock_alerts(batch=200):
    """Notify everyone whose requested item is buyable again. Safe to run often
    and on several workers at once: rows are claimed with SKIP LOCKED and
    stamped before sending, so no shopper is messaged twice."""
    sent = 0
    pending_products = (StockAlert.objects.filter(notified_at__isnull=True)
                        .values_list('product', flat=True).distinct())
    for product in Product.objects.filter(pk__in=list(pending_products)):
        with transaction.atomic():
            alerts = list(StockAlert.objects.select_for_update(skip_locked=True, of=('self',))
                          .filter(product=product, notified_at__isnull=True)
                          .select_related('user', 'variant')[:batch])
            ready = [a for a in alerts if item_available(product, a.variant)]
            if not ready:
                continue
            now = timezone.now()
            StockAlert.objects.filter(pk__in=[a.pk for a in ready]).update(notified_at=now)
        link = f"{SITE_URL}/?pid={product.pk}"
        for a in ready:
            a.product = product
            email_ok = _send_email(a, link)
            wa_ok = _send_whatsapp(a, link)
            from push.events import back_in_stock
            back_in_stock(a.user, product, _item_label(a))
            StockAlert.objects.filter(pk=a.pk).update(email_sent=email_ok, whatsapp_sent=wa_ok)
            sent += 1
    return sent
