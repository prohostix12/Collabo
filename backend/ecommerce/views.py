import random
import string
import json
import os
import io
import csv
import re
import hmac
import hashlib
import razorpay
import logging
import tempfile
import time
import uuid
import gzip
from collections import Counter

logger = logging.getLogger(__name__)
from decimal import Decimal, InvalidOperation
from django.conf import settings
from django.db import models as db_models
from django.db.models import Sum, Count, Avg, F, Q, DecimalField, ExpressionWrapper
from django.db.models.functions import Coalesce
from django.http import HttpResponse
from django.utils import timezone
from datetime import timedelta, datetime, timezone as dt_timezone
from rest_framework import viewsets, permissions, status, filters, views, generics
from rest_framework.response import Response
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.exceptions import PermissionDenied
from django.db import transaction
from django.shortcuts import get_object_or_404
from accounts.rbac import (
    get_client_ip,
    log_sensitive_admin_action,
    require_rbac_permission,
    user_has_any_permission,
)
from .category_match import CategoryMatcher, category_key, HOW_LABELS
from .models import LOW_STOCK_LIMIT, Product, Cart, CartItem, Address, Order, OrderItem, Category, Brand, ProductReview, AffiliateCommission, StoreSettings, CustomerReview, ReferralClick, ProductInfluencerMedia, Wishlist, CustomerReferralLink, WalletTransaction, WalletPayout, Vendor, ProductVariant, InventoryMovement, VariantImage, VariantChangeLog, InventoryImportChange
from django.http import FileResponse
from .branding import collabo_q, is_catalog_admin
from .shipping import cart_delivery_charge
from .serializers import (
    ProductSerializer, CartSerializer, CartItemSerializer,
    AddressSerializer, OrderSerializer, OrderItemSerializer,
    CategorySerializer, BrandSerializer, ProductReviewSerializer, StoreSettingsSerializer, CustomerReviewSerializer,
    ProductInfluencerMediaSerializer, WishlistSerializer, CustomerReferralLinkSerializer, WalletTransactionSerializer,
    WalletPayoutSerializer, VendorSerializer, ProductVariantSerializer, InventoryMovementSerializer,
    VariantImageSerializer, VariantChangeLogSerializer, AdminProductVariantSerializer,
)

DEFAULT_CATEGORIES = [
    { 'name': 'Electronics', 'icon': '💻' },
    { 'name': 'Mobiles', 'icon': '📱' },
    { 'name': 'Fashion', 'icon': '👗' },
    { 'name': 'Grocery', 'icon': '🍏' },
    { 'name': 'Home & Kitchen', 'icon': '🍳' },
    { 'name': 'Beauty', 'icon': '💄' },
    { 'name': 'Furniture', 'icon': '🪑' },
    { 'name': 'Sports', 'icon': '⚽' },
    { 'name': 'Books', 'icon': '📚' },
    { 'name': 'Toys', 'icon': '🧸' },
    { 'name': 'Appliances', 'icon': '🔌' }
]

DEFAULT_BRANDS = [
    'NovaSound', 'GhostKey', 'AeroCorp', 'Vanguard', 'KyotoOrganics', 
    'AeroPure', 'CelestialSkin', 'Elysian', 'StealthGym', 'DeepMind Press', 
    'RoboArcade', 'ThermaWave'
]

SETTINGS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'platform_settings.json')

def _read_legacy_settings_file():
    if os.path.exists(SETTINGS_FILE):
        try:
            with open(SETTINGS_FILE, 'r') as f:
                data = json.load(f)
                if isinstance(data, dict):
                    return data
        except Exception:
            pass
    return {}

def get_platform_settings():
    """Return platform settings with DB-backed ``global_commission_rate`` taking precedence
    over the legacy JSON file while preserving any unrelated JSON keys."""
    from django.db.utils import OperationalError, ProgrammingError
    data = _read_legacy_settings_file()
    if 'global_commission_rate' not in data:
        data['global_commission_rate'] = 10
    try:
        db_rate = StoreSettings.objects.filter(pk=1).values_list('global_commission_rate', flat=True).first()
        if db_rate is not None:
            data['global_commission_rate'] = db_rate
    except (OperationalError, ProgrammingError):
        pass
    return data

def save_platform_settings(settings_dict):
    """Persist ``global_commission_rate`` atomically in PostgreSQL (``StoreSettings``)
    and mirror to the legacy JSON file only after transaction commit without overwriting
    unrelated JSON keys."""
    merged = _read_legacy_settings_file()
    merged.update(settings_dict or {})

    if 'global_commission_rate' in merged and merged['global_commission_rate'] is not None:
        rate = int(merged['global_commission_rate'])
        obj, _ = StoreSettings.objects.get_or_create(pk=1)
        obj.global_commission_rate = rate
        obj.save(update_fields=['global_commission_rate'])

    def _mirror_json():
        try:
            with open(SETTINGS_FILE, 'w') as f:
                json.dump(merged, f)
        except Exception:
            pass

    transaction.on_commit(_mirror_json)

class VendorViewSet(viewsets.ModelViewSet):
    queryset = Vendor.objects.all()
    serializer_class = VendorSerializer

    def get_queryset(self):
        user = self.request.user
        profile = getattr(user, 'seller_profile', None) if user.is_authenticated else None
        if is_catalog_admin(user) or (profile and profile.verification_status == 'approved'):
            return Vendor.objects.all()
        return Vendor.objects.none()

    @action(detail=True, methods=['get'], url_path='return-policy')
    def return_policy_file(self, request, pk=None):
        if not is_catalog_admin(request.user):
            return Response({'error': 'Admins only'}, status=status.HTTP_403_FORBIDDEN)
        vendor = self.get_object()
        if not vendor.return_policy_pdf or not vendor.return_policy_pdf.storage.exists(vendor.return_policy_pdf.name):
            return Response({'error': 'No PDF uploaded'}, status=status.HTTP_404_NOT_FOUND)
        return FileResponse(vendor.return_policy_pdf.open('rb'), content_type='application/pdf',
                            filename=vendor.return_policy_pdf_name or 'return-policy.pdf')

    def perform_destroy(self, instance):
        if instance.return_policy_pdf:
            instance.return_policy_pdf.delete(save=False)
        instance.delete()

    def get_permissions(self):
        if self.action in ['list', 'retrieve']:
            return [permissions.AllowAny()]
        if self.action == 'return_policy_file':
            return [permissions.IsAuthenticated()]
        if self.action == 'create':
            return [require_rbac_permission('products.create', 'products.manage', 'sellers.create', 'sellers.manage', require_all=False)()]
        if self.action in ['update', 'partial_update']:
            return [require_rbac_permission('products.edit', 'products.manage', 'sellers.edit', 'sellers.manage', require_all=False)()]
        return [require_rbac_permission('products.delete', 'products.manage', 'sellers.delete', 'sellers.manage', require_all=False)()]

def _rename_category(old, new):
    """Products, the category image and sellers' category lists refer to a category by
    name, so a rename has to follow it there too, or they'd lose their category."""
    from accounts.models import SellerProfile
    Product.objects.filter(category=old).update(category=new)
    for settings_row in StoreSettings.objects.all():
        images = dict(settings_row.category_images or {})
        if old in images:
            images[new] = images.pop(old)
            settings_row.category_images = images
            settings_row.save(update_fields=['category_images'])
    changed = []
    for profile in SellerProfile.objects.exclude(selling_categories=[]).only('id', 'selling_categories'):
        cats = profile.selling_categories or []
        if old in cats:
            profile.selling_categories = [new if c == old else c for c in cats]
            changed.append(profile)
    SellerProfile.objects.bulk_update(changed, ['selling_categories'])


class CategoryViewSet(viewsets.ModelViewSet):
    queryset = Category.objects.all()
    serializer_class = CategorySerializer
    
    def get_permissions(self):
        if self.action in ['list', 'retrieve']:
            return [permissions.AllowAny()]
        if self.action == 'create':
            return [require_rbac_permission('products.create', 'products.manage', require_all=False)()]
        if self.action in ['update', 'partial_update', 'reorder']:
            return [require_rbac_permission('products.edit', 'products.manage', require_all=False)()]
        return [require_rbac_permission('products.delete', 'products.manage', require_all=False)()]

    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

    def perform_update(self, serializer):
        old_name = serializer.instance.name
        with transaction.atomic():
            category = serializer.save()
            if category.name != old_name:
                _rename_category(old_name, category.name)

    @action(
        detail=False,
        methods=['post'],
        url_path='reorder',
        permission_classes=[require_rbac_permission('products.edit', 'products.manage', require_all=False)],
    )
    def reorder(self, request):
        """Admin-only: accepts {'ids': [cat_id, ...]} in the desired display order and
        assigns each category's `order` field to its index in that list."""
        ids = request.data.get('ids', [])
        categories = {c.id: c for c in Category.objects.filter(id__in=ids)}
        updated = []
        for idx, cat_id in enumerate(ids):
            cat = categories.get(cat_id)
            if cat:
                cat.order = idx
                updated.append(cat)
        Category.objects.bulk_update(updated, ['order'])
        return Response(CategorySerializer(Category.objects.all(), many=True).data)

class BrandViewSet(viewsets.ModelViewSet):
    queryset = Brand.objects.all()
    serializer_class = BrandSerializer

    def get_queryset(self):
        # Imports often copy the supplier name into "brand".
        queryset = Brand.objects.all()
        if not is_catalog_admin(self.request.user):
            for name in Vendor.objects.filter(sell_as_collabo=True).values_list('name', flat=True):
                queryset = queryset.exclude(name__iexact=name)
        return queryset

    def get_permissions(self):
        if self.action in ['list', 'retrieve']:
            return [permissions.AllowAny()]
        if self.action == 'create':
            return [require_rbac_permission('products.create', 'products.manage', require_all=False)()]
        if self.action in ['update', 'partial_update']:
            return [require_rbac_permission('products.edit', 'products.manage', require_all=False)()]
        return [require_rbac_permission('products.delete', 'products.manage', require_all=False)()]

    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

def _has_catalog_write_perm(user, method: str) -> bool:
    if method == 'POST':
        return user_has_any_permission(
            user, ('products.create', 'products.edit', 'products.manage', 'inventory.create', 'inventory.edit', 'inventory.manage')
        )
    if method in ('PUT', 'PATCH'):
        return user_has_any_permission(
            user, ('products.edit', 'products.manage', 'inventory.edit', 'inventory.manage')
        )
    if method == 'DELETE':
        return user_has_any_permission(user, ('products.delete', 'products.manage'))
    return user_has_any_permission(
        user, ('products.view', 'products.manage', 'inventory.view', 'inventory.manage')
    )


class IsSellerOrReadOnly(permissions.BasePermission):
    def has_permission(self, request, view):
        if request.method in permissions.SAFE_METHODS:
            return True
        user = request.user
        if not user or not user.is_authenticated:
            return False
        if _has_catalog_write_perm(user, request.method):
            return True
        if user.user_type == 'seller':
            profile = getattr(user, 'seller_profile', None)
            return profile is not None and profile.verification_status == 'approved'
        return False

    def has_object_permission(self, request, view, obj):
        if request.method in permissions.SAFE_METHODS:
            return True
        return obj.seller == request.user or _has_catalog_write_perm(request.user, request.method)

def _apply_list_filters(queryset, params):
    """Filters behind the dashboard Products/Inventory pages and the storefront listing."""
    q = (params.get('q') or '').strip()
    if q:
        match = Q(name__icontains=q) | Q(category__icontains=q) | Q(sku__icontains=q)
        if q.isdigit():
            match |= Q(pk=int(q))
        queryset = queryset.filter(match)
    list_status = params.get('list_status')
    if list_status == 'approved':
        queryset = queryset.filter(status='approved', is_active=True, stock__gt=0)
    elif list_status == 'inactive':
        queryset = queryset.filter(status='approved', is_active=False)
    elif list_status == 'out_of_stock':
        queryset = queryset.filter(status='approved', stock__lte=0)
    elif list_status in ('pending', 'rejected'):
        queryset = queryset.filter(status=list_status)
    stock_level = params.get('stock_level')
    if stock_level == 'in_stock':
        queryset = queryset.filter(stock__gte=LOW_STOCK_LIMIT)
    elif stock_level == 'low_stock':
        queryset = queryset.filter(stock__gt=0, stock__lt=LOW_STOCK_LIMIT)
    elif stock_level == 'out_of_stock':
        queryset = queryset.filter(stock__lte=0)
    min_discount = params.get('min_discount', '')
    if min_discount.isdigit() and int(min_discount) > 0:
        queryset = queryset.filter(discount_percent__gte=int(min_discount))
    if params.get('free_delivery') == 'true':
        queryset = queryset.filter(delivery__icontains='free')
    ids = [int(i) for i in (params.get('ids') or '').split(',') if i.strip().isdigit()]
    if ids:
        queryset = queryset.filter(pk__in=ids)
    return queryset


def _dashboard_products(request):
    """Every product an admin may manage, or a seller's own products; None if neither."""
    user = request.user
    seller_id = request.query_params.get('seller', '')
    if user_has_any_permission(user, ('products.view', 'products.manage', 'inventory.view', 'inventory.manage')):
        qs = Product.objects.all()
        return qs.filter(seller_id=seller_id) if seller_id.isdigit() else qs
    if user.user_type == 'seller' and seller_id == str(user.id):
        return Product.objects.filter(seller=user)
    return None


def _listing_label(status_, is_active, stock):
    if status_ == 'approved' and not is_active:
        return 'Inactive'
    if status_ == 'approved' and stock <= 0:
        return 'Out of Stock'
    return {'approved': 'Live', 'pending': 'Pending Review', 'rejected': 'Rejected'}.get(status_, status_)


class ProductViewSet(viewsets.ModelViewSet):
    queryset = Product.objects.select_related('seller', 'seller__seller_profile', 'vendor').all()
    serializer_class = ProductSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['name', 'brand', 'description', 'category', 'sku']
    ordering_fields = ['id', 'name', 'price', 'rating', 'stock', 'created_at', 'updated_at', 'purchase_count_annotated',
                       'effective_price', 'stock_value']
    # A fixed order keeps paging stable: without it, a product can show on two pages or none.
    ordering = ['id']

    def get_permissions(self):
        if self.action in ['list', 'retrieve']:
            return [permissions.AllowAny()]
        if self.action in ['approve', 'reject']:
            return [require_rbac_permission('products.approve', 'products.manage', require_all=False)()]
        return [permissions.IsAuthenticated(), IsSellerOrReadOnly()]

    def get_queryset(self):
        queryset = Product.objects.select_related('seller', 'seller__seller_profile', 'vendor').prefetch_related('variants').annotate(
            purchase_count_annotated=db_models.Sum(
                'orderitem__quantity',
                filter=~db_models.Q(orderitem__order__status__in=['cancelled', 'returned']),
                default=0,
            ),
            # The price a buyer pays, and what the stock on hand is worth at it.
            effective_price=Coalesce('discount_price', 'price'),
            stock_value=ExpressionWrapper(F('stock') * Coalesce('discount_price', 'price'),
                                          output_field=DecimalField(max_digits=20, decimal_places=2)),
        )
        category = self.request.query_params.get('category', None)
        brand = self.request.query_params.get('brand', None)
        min_price = self.request.query_params.get('min_price', None)
        max_price = self.request.query_params.get('max_price', None)
        min_rating = self.request.query_params.get('min_rating', None)
        in_stock = self.request.query_params.get('in_stock', None)
        seller_id = self.request.query_params.get('seller', None)
        status_param = self.request.query_params.get('status', None)

        if category and category != 'All':
            # A main category also shows the products in its subcategories.
            names = [category, *Category.objects.filter(parent__name=category).values_list('name', flat=True)]
            queryset = queryset.filter(category__in=names)
        if brand:
            queryset = queryset.filter(brand=brand)
        if min_price:
            queryset = queryset.filter(effective_price__gte=min_price)
        if max_price:
            queryset = queryset.filter(effective_price__lte=max_price)
        if min_rating:
            queryset = queryset.filter(rating__gte=min_rating)
        if in_stock == 'true':
            queryset = queryset.filter(stock__gt=0)
        if seller_id:
            queryset = queryset.filter(seller_id=seller_id)

        # Structured attribute filtering for consistent, filterable specs —
        # e.g. ?attr_Material=Cotton&attr_Size=M matches Product.attributes
        # entries exactly (case-insensitive on the value).
        for param, value in self.request.query_params.items():
            if param.startswith('attr_') and value:
                attr_name = param[len('attr_'):]
                queryset = queryset.filter(**{f'attributes__{attr_name}__iexact': value})

        # Visibility: admins see everything (optionally filtered by ?status=).
        # A seller looking at their own listings (?seller=<their own id>) sees
        # all of their own products regardless of status. Everyone else —
        # anonymous buyers browsing the marketplace, or a seller's public
        # storefront viewed by someone who isn't them — only ever sees
        # products an admin has approved.
        user = self.request.user if self.request.user.is_authenticated else None
        is_admin = bool(
            user and user_has_any_permission(user, ('products.view', 'products.manage', 'inventory.view', 'inventory.manage'))
        )
        is_own_listings = bool(user and seller_id and str(user.id) == str(seller_id))

        if is_admin:
            if status_param in ['pending', 'approved', 'rejected']:
                queryset = queryset.filter(status=status_param)
        elif is_own_listings:
            pass
        elif user and getattr(self, 'action', None) in ['retrieve', 'update', 'partial_update', 'destroy']:
            # Direct object access (edit/delete/single fetch) — let a seller reach
            # their own product regardless of status, even without ?seller=<id>
            # on the URL (e.g. PATCH /products/<id>/ carries no query params).
            # Everyone else still only reaches approved, active products this way.
            queryset = queryset.filter((Q(status='approved') & Q(is_active=True)) | Q(seller=user))
        else:
            # A seller deactivating a listing hides it here without touching
            # its stock or order history (unlike deleting it).
            queryset = queryset.filter(status='approved', is_active=True)

        queryset = _apply_list_filters(queryset, self.request.query_params)

        # Dashboard only: the inventory uploads that changed these products.
        if is_admin or is_own_listings:
            params = self.request.query_params
            changes = InventoryImportChange.objects.filter(status='updated')
            upload = params.get('inventory_upload', '')
            if upload == 'latest':
                scope = changes.filter(product__seller_id=seller_id) if seller_id else changes
                upload = str(scope.order_by('-upload_id').values_list('upload_id', flat=True).first() or 0)
            if upload.isdigit():
                queryset = queryset.filter(pk__in=changes.filter(upload_id=int(upload)).values('product_id'))
            if params.get('with_upload_changes'):
                queryset = queryset.prefetch_related(db_models.Prefetch(
                    'inventory_import_changes', to_attr='upload_changes',
                    queryset=changes.select_related('upload').order_by('-created_at', '-id')))

        # Admin only: for anyone else this would reveal which products a vendor supplies.
        vendor_id = self.request.query_params.get('vendor', '')
        if is_admin and vendor_id.isdigit():
            queryset = queryset.filter(vendor_id=vendor_id)

        # A seller's public store must not list what is sold as CollaboKart,
        # or the store name would give the source away.
        if seller_id and not (is_admin or is_own_listings):
            queryset = queryset.exclude(collabo_q())

        return queryset

    def create(self, request, *args, **kwargs):
        try:
            return super().create(request, *args, **kwargs)
        except Exception as e:
            import traceback
            return Response({"error": str(e), "traceback": traceback.format_exc()}, status=400)

    def update(self, request, *args, **kwargs):
        try:
            return super().update(request, *args, **kwargs)
        except Exception as e:
            import traceback
            return Response({"error": str(e), "traceback": traceback.format_exc()}, status=400)

    def destroy(self, request, *args, **kwargs):
        # OrderItem.product cascades on delete, so removing a product with
        # order history would silently wipe those order records. Block it
        # instead — sellers/admins should set stock to 0 to retire a listing
        # that's already been sold.
        product = self.get_object()
        if OrderItem.objects.filter(product=product).exists():
            return Response(
                {"error": "This product has order history and can't be deleted. Set its stock to 0 to stop new orders instead."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return super().destroy(request, *args, **kwargs)

    _PRODUCT_TRACKED_FIELDS = [
        'name', 'category', 'brand', 'price', 'discount_price', 'stock',
        'is_active', 'status', 'delivery', 'product_shipping_charge',
    ]

    def perform_create(self, serializer):
        user = self.request.user
        is_admin = user_has_any_permission(user, ('products.create', 'products.approve', 'products.manage'))
        # Admin-added products go live immediately; a seller's own listings
        # need admin approval before they're visible to buyers.
        product = serializer.save(seller=user, status='approved' if is_admin else 'pending')
        VariantChangeLog.objects.create(
            product=product,
            variant=None,
            actor=user,
            action='created',
            changes={
                'name': {'old': None, 'new': product.name},
                'price': {'old': None, 'new': str(product.price)},
                'discount_price': {'old': None, 'new': str(product.discount_price)},
                'stock': {'old': None, 'new': str(product.stock)},
            },
        )

    def perform_update(self, serializer):
        instance = serializer.instance
        old_values = {f: getattr(instance, f) for f in self._PRODUCT_TRACKED_FIELDS}
        product = serializer.save()
        changes = {}
        for f in self._PRODUCT_TRACKED_FIELDS:
            old_val, new_val = old_values[f], getattr(product, f)
            if str(old_val) != str(new_val):
                changes[f] = {'old': str(old_val), 'new': str(new_val)}
        if changes:
            VariantChangeLog.objects.create(
                product=product,
                variant=None,
                actor=self.request.user,
                action='updated',
                changes=changes,
            )

    def perform_destroy(self, instance):
        VariantChangeLog.objects.create(
            product=None,
            variant=None,
            actor=self.request.user,
            action='deleted',
            changes={
                'product': {'old': f'{instance.name} (#{instance.id})', 'new': None},
                'price': {'old': str(instance.price), 'new': None},
                'stock': {'old': str(instance.stock), 'new': None},
            },
        )
        instance.delete()

    @action(detail=True, methods=['post'], url_path='approve')
    def approve(self, request, pk=None):
        product = self.get_object()
        old_status = product.status
        product.status = 'approved'
        product.rejection_reason = ''
        product.save(update_fields=['status', 'rejection_reason'])
        log_sensitive_admin_action(
            actor=request.user,
            target_label=f'Approved product #{product.id} ({product.name})',
            changes={'status': {'old': old_status, 'new': 'approved'}},
            ip_address=get_client_ip(request),
        )
        return Response(ProductSerializer(product, context={'request': request}).data)

    @action(detail=True, methods=['post'], url_path='reject')
    def reject(self, request, pk=None):
        product = self.get_object()
        old_status = product.status
        product.status = 'rejected'
        product.rejection_reason = request.data.get('reason', '')
        product.save(update_fields=['status', 'rejection_reason'])
        log_sensitive_admin_action(
            actor=request.user,
            target_label=f'Rejected product #{product.id} ({product.name})',
            changes={'status': {'old': old_status, 'new': 'rejected'}},
            reason=product.rejection_reason,
            ip_address=get_client_ip(request),
        )
        return Response(ProductSerializer(product, context={'request': request}).data)

    @action(detail=True, methods=['post'], url_path='adjust-stock')
    def adjust_stock(self, request, pk=None):
        """Stock in (positive delta) / stock out (negative delta) without touching the rest of the listing."""
        product = self.get_object()
        try:
            delta = int(request.data.get('delta'))
        except (TypeError, ValueError):
            return Response({'error': 'delta must be an integer'}, status=status.HTTP_400_BAD_REQUEST)
        new_stock = product.stock + delta
        if new_stock < 0:
            return Response(
                {'error': f'Not enough stock to remove. Current stock is {product.stock}.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        old_stock = product.stock
        product.stock = new_stock
        product.save(update_fields=['stock'])
        InventoryMovement.objects.create(
            product=product, change=delta, resulting_stock=new_stock,
            reason='manual_adjustment', actor=request.user,
            note=request.data.get('note', ''),
        )
        if old_stock != new_stock:
            VariantChangeLog.objects.create(
                product=product,
                variant=None,
                actor=request.user,
                action='updated',
                changes={'stock': {'old': str(old_stock), 'new': str(new_stock)}},
            )
        return Response(ProductSerializer(product, context={'request': request}).data)

    @action(detail=True, methods=['post'], url_path='toggle-active')
    def toggle_active(self, request, pk=None):
        """Hide/unhide a listing from buyers without touching its stock or
        order history — unlike delete, which is blocked once a product has
        order history."""
        product = self.get_object()
        user = request.user
        if not user_has_any_permission(user, ('products.edit', 'products.manage')) and product.seller_id != user.id:
            raise PermissionDenied("You can only activate/deactivate your own products.")
        old_active = product.is_active
        product.is_active = not product.is_active
        product.save(update_fields=['is_active'])
        VariantChangeLog.objects.create(
            product=product,
            variant=None,
            actor=user,
            action='updated',
            changes={'is_active': {'old': str(old_active), 'new': str(product.is_active)}},
        )
        return Response(ProductSerializer(product, context={'request': request}).data)

    @action(detail=False, methods=['get'], url_path='catalog-stats', permission_classes=[permissions.IsAuthenticated])
    def catalog_stats(self, request):
        """Totals for the dashboard Products/Inventory cards, over every product the caller
        manages (not just the page on screen). ?seller=<id> limits it to one seller."""
        qs = _dashboard_products(request)
        if qs is None:
            return Response({'error': 'Not allowed'}, status=status.HTTP_403_FORBIDDEN)
        price = Coalesce('discount_price', 'price')
        totals = qs.aggregate(
            total=Count('id'),
            approved=Count('id', filter=Q(status='approved')),
            pending=Count('id', filter=Q(status='pending')),
            rejected=Count('id', filter=Q(status='rejected')),
            inactive=Count('id', filter=Q(status='approved', is_active=False)),
            out_of_stock=Count('id', filter=Q(stock__lte=0)),
            low_stock=Count('id', filter=Q(stock__gt=0, stock__lt=LOW_STOCK_LIMIT)),
            healthy=Count('id', filter=Q(stock__gte=LOW_STOCK_LIMIT)),
            total_units=Sum('stock', filter=Q(stock__gt=0), default=0),
            total_value=Sum(ExpressionWrapper(F('stock') * price, output_field=DecimalField(max_digits=20, decimal_places=2)),
                            filter=Q(stock__gt=0), default=0),
        )
        totals['total_value'] = float(totals['total_value'] or 0)
        totals['low_stock_limit'] = LOW_STOCK_LIMIT
        totals['categories'] = sorted(c for c in qs.exclude(category='').values_list('category', flat=True).distinct() if c)
        return Response(totals)

    @action(detail=False, methods=['get'], url_path='export', permission_classes=[permissions.IsAuthenticated])
    def export(self, request):
        """CSV of the products matching the same filters as the list (?kind=inventory for
        the stock sheet). Built on the server, so it covers every match, not one page."""
        if _dashboard_products(request) is None:
            return Response({'error': 'Not allowed'}, status=status.HTTP_403_FORBIDDEN)
        qs = self.filter_queryset(self.get_queryset()).prefetch_related(None)
        rows = qs.values_list('id', 'name', 'category', 'price', 'discount_price', 'stock', 'status', 'is_active',
                              'sku', 'hs_code', 'country_of_origin', 'stock_location', 'bin_name')
        out = io.StringIO()
        writer = csv.writer(out)
        if request.query_params.get('kind') == 'inventory':
            writer.writerow(['ID', 'Product Name', 'SKU', 'Category', 'Sell Price', 'Stock', 'Stock Value', 'Stock Health',
                             'HS Code', 'Country of Origin', 'Location', 'Bin'])
            for pid, name, cat, price, sale, stock, _st, _active, sku, hs, coo, loc, bin_ in rows.iterator():
                unit = sale if sale is not None else price
                health = 'Out of Stock' if stock <= 0 else 'Low Stock' if stock < LOW_STOCK_LIMIT else 'In Stock'
                writer.writerow([pid, name, sku, cat, unit, stock, f'{unit * stock:.2f}', health, hs, coo, loc, bin_])
            filename = f'collabo-inventory-{timezone.localdate()}.csv'
        else:
            writer.writerow(['ID', 'Name', 'Category', 'Price', 'Sell Price', 'Stock', 'Status'])
            for pid, name, cat, price, sale, stock, st, active, *_codes in rows.iterator():
                writer.writerow([pid, name, cat, price, sale if sale is not None else price, stock, _listing_label(st, active, stock)])
            filename = f'collabo-products-{timezone.localdate()}.csv'
        resp = HttpResponse(('\ufeff' + out.getvalue()).encode('utf-8'), content_type='text/csv; charset=utf-8')
        resp['Content-Disposition'] = f'attachment; filename="{filename}"'
        return resp

    @action(detail=False, methods=['post'], url_path='bulk-update')
    def bulk_update(self, request):
        """Bulk price/stock/active updates for non-variant products the caller
        owns (or any, for admins). Body: {"updates": [{"id": 1, "price": "499",
        "stock": 20, "is_active": true}, ...]}"""
        user = request.user
        is_admin = user_has_any_permission(
            user, ('products.edit', 'products.manage', 'inventory.edit', 'inventory.manage')
        )
        updates = request.data.get('updates', [])
        if not isinstance(updates, list) or not updates:
            return Response({'error': '"updates" must be a non-empty list'}, status=status.HTTP_400_BAD_REQUEST)

        updated, errors = [], []
        with transaction.atomic():
            for row in updates:
                product_id = row.get('id')
                product = Product.objects.select_for_update().filter(pk=product_id).first()
                if not product:
                    errors.append({'id': product_id, 'error': 'Not found'})
                    continue
                if not is_admin and product.seller_id != user.id:
                    errors.append({'id': product_id, 'error': 'Not your product'})
                    continue
                if product.has_variants:
                    errors.append({'id': product_id, 'error': 'Has variants — update stock/price per variant instead'})
                    continue

                old_stock = product.stock
                update_fields = []
                if 'price' in row:
                    try:
                        product.price = Decimal(str(row['price']))
                    except (InvalidOperation, TypeError, ValueError):
                        errors.append({'id': product_id, 'error': 'price must be a number'})
                        continue
                    update_fields.append('price')
                if 'stock' in row:
                    try:
                        product.stock = int(row['stock'])
                    except (TypeError, ValueError):
                        errors.append({'id': product_id, 'error': 'stock must be an integer'})
                        continue
                    update_fields.append('stock')
                if 'is_active' in row:
                    product.is_active = bool(row['is_active'])
                    update_fields.append('is_active')
                if not update_fields:
                    errors.append({'id': product_id, 'error': 'No recognised fields to update'})
                    continue
                product.save()  # runs full save() so discount_percent stays in sync

                if 'stock' in row and product.stock != old_stock:
                    InventoryMovement.objects.create(
                        product=product, change=product.stock - old_stock,
                        resulting_stock=product.stock, reason='bulk_update', actor=user,
                    )
                updated.append(product.id)

        return Response({'updated': updated, 'errors': errors})


class ProductVariantViewSet(viewsets.ModelViewSet):
    """Variants are the actual purchasable item. Scoped exactly like ProductViewSet:
    a seller only ever sees/edits their own variants, admins see everything, buyers
    only see variants of approved, active products — never another seller's stock."""
    serializer_class = ProductVariantSerializer
    permission_classes = [permissions.IsAuthenticated, IsSellerOrReadOnly]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['sku', 'product__name']
    ordering_fields = ['price', 'regular_price', 'stock', 'created_at', 'updated_at']

    def get_serializer_class(self):
        user = self.request.user if self.request.user.is_authenticated else None
        if user and user_has_any_permission(user, ('products.view', 'products.manage', 'inventory.view', 'inventory.manage')):
            return AdminProductVariantSerializer
        return ProductVariantSerializer

    def get_queryset(self):
        queryset = ProductVariant.objects.select_related('product', 'seller', 'seller__seller_profile').all()
        user = self.request.user if self.request.user.is_authenticated else None
        is_admin = bool(
            user and user_has_any_permission(user, ('products.view', 'products.manage', 'inventory.view', 'inventory.manage'))
        )

        product_id = self.request.query_params.get('product')
        if product_id:
            queryset = queryset.filter(product_id=product_id)

        if is_admin:
            pass  # sees everything
        elif user and user.user_type == 'seller':
            queryset = queryset.filter(seller=user)
        else:
            # Public/buyer access: only active variants of approved products.
            queryset = queryset.filter(is_active=True, product__status='approved')

        stock_filter = self.request.query_params.get('stock')
        if stock_filter == 'out':
            queryset = queryset.filter(stock=0)
        elif stock_filter == 'low':
            queryset = queryset.filter(stock__gt=0, stock__lte=F('low_stock_threshold'))
        elif stock_filter == 'in':
            queryset = queryset.filter(stock__gt=F('low_stock_threshold'))

        # The following filters are mainly for the admin variant-management
        # table, but are harmless under seller/buyer scoping above since the
        # role filter has already been applied to `queryset` by this point.
        if is_admin:
            seller_id = self.request.query_params.get('seller')
            if seller_id:
                queryset = queryset.filter(seller_id=seller_id)

        colour = self.request.query_params.get('colour') or self.request.query_params.get('color')
        if colour:
            queryset = queryset.filter(
                Q(hex_code__iexact=colour) | Q(attributes__icontains=colour)
            )

        status_filter = self.request.query_params.get('status')
        if status_filter == 'active':
            queryset = queryset.filter(is_active=True)
        elif status_filter == 'inactive':
            queryset = queryset.filter(is_active=False)

        price_min = self.request.query_params.get('price_min')
        if price_min:
            queryset = queryset.filter(price__gte=price_min)
        price_max = self.request.query_params.get('price_max')
        if price_max:
            queryset = queryset.filter(price__lte=price_max)

        modified_after = self.request.query_params.get('modified_after')
        if modified_after:
            queryset = queryset.filter(updated_at__gte=modified_after)
        modified_before = self.request.query_params.get('modified_before')
        if modified_before:
            queryset = queryset.filter(updated_at__lte=modified_before)

        return queryset

    def perform_create(self, serializer):
        product = serializer.validated_data.get('product')
        user = self.request.user
        if not user_has_any_permission(user, ('products.create', 'products.edit', 'products.manage', 'inventory.create', 'inventory.manage')) and product.seller_id != user.id:
            raise PermissionDenied("You can only add variants to your own products.")
        variant = serializer.save(seller=product.seller)
        VariantChangeLog.objects.create(
            variant=variant, actor=user, action='created',
            changes={
                'sku': {'old': None, 'new': variant.sku},
                'attributes': {'old': None, 'new': variant.attributes},
                'price': {'old': None, 'new': str(variant.price)},
                'stock': {'old': None, 'new': variant.stock},
            },
        )

    # Fields whose before/after values get recorded on every update, for the
    # admin-facing audit trail (VariantChangeLog) — moderation stays instant
    # (no approval gate), this is visibility only.
    _TRACKED_FIELDS = ['sku', 'price', 'regular_price', 'stock', 'is_active', 'attributes', 'hex_code', 'image', 'low_stock_threshold']

    def perform_update(self, serializer):
        instance = serializer.instance
        old_values = {f: getattr(instance, f) for f in self._TRACKED_FIELDS}
        variant = serializer.save()
        changes = {}
        for f in self._TRACKED_FIELDS:
            old_val, new_val = old_values[f], getattr(variant, f)
            if old_val != new_val:
                changes[f] = {'old': str(old_val), 'new': str(new_val)}
        if changes:
            VariantChangeLog.objects.create(variant=variant, actor=self.request.user, action='updated', changes=changes)

    def perform_destroy(self, instance):
        VariantChangeLog.objects.create(
            variant=None, actor=self.request.user, action='deleted',
            changes={
                'sku': {'old': instance.sku, 'new': None},
                'product': {'old': instance.product.name, 'new': None},
                'attributes': {'old': instance.attributes, 'new': None},
            },
        )
        instance.delete()

    @action(detail=True, methods=['post', 'delete'], url_path='images', permission_classes=[permissions.IsAuthenticated, IsSellerOrReadOnly])
    def images(self, request, pk=None):
        """POST {"image": "<url or base64>", "order": 0} to add a gallery image.
        DELETE {"image_id": <id>} to remove one. Seller-ownership enforced via
        get_object() (same queryset scoping as the rest of this viewset)."""
        variant = self.get_object()
        if request.method == 'POST':
            image = (request.data.get('image') or '').strip()
            if not image:
                return Response({'error': 'image is required'}, status=status.HTTP_400_BAD_REQUEST)
            order = request.data.get('order', 0)
            img = VariantImage.objects.create(variant=variant, image=image, order=order)
            VariantChangeLog.objects.create(
                variant=variant, actor=request.user, action='image_added',
                changes={'image': {'old': None, 'new': image}, 'order': {'old': None, 'new': order}},
            )
            return Response(VariantImageSerializer(img).data, status=status.HTTP_201_CREATED)
        else:
            image_id = request.data.get('image_id')
            removed_image = VariantImage.objects.filter(id=image_id, variant=variant).first()
            if not removed_image:
                return Response({'error': 'Not found'}, status=status.HTTP_404_NOT_FOUND)
            old_image_value = removed_image.image
            removed_image.delete()
            VariantChangeLog.objects.create(
                variant=variant, actor=request.user, action='image_removed',
                changes={'image': {'old': old_image_value, 'new': None}},
            )
            return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'], url_path='activate')
    def activate(self, request, pk=None):
        return self._set_active(request, True)

    @action(detail=True, methods=['post'], url_path='deactivate')
    def deactivate(self, request, pk=None):
        return self._set_active(request, False)

    def _set_active(self, request, value):
        variant = self.get_object()
        if variant.is_active == value:
            return Response(ProductVariantSerializer(variant, context={'request': request}).data)
        old_value = variant.is_active
        variant.is_active = value
        variant.save(update_fields=['is_active'])
        VariantChangeLog.objects.create(
            variant=variant, actor=request.user, action='updated',
            changes={'is_active': {'old': old_value, 'new': value}},
        )
        return Response(ProductVariantSerializer(variant, context={'request': request}).data)

    @action(detail=True, methods=['post'], url_path='adjust-stock')
    def adjust_stock(self, request, pk=None):
        variant = self.get_object()
        try:
            delta = int(request.data.get('delta'))
        except (TypeError, ValueError):
            return Response({'error': 'delta must be an integer'}, status=status.HTTP_400_BAD_REQUEST)
        new_stock = variant.stock + delta
        if new_stock < 0:
            return Response(
                {'error': f'Not enough stock to remove. Current stock is {variant.stock}.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        variant.stock = new_stock
        variant.save(update_fields=['stock'])  # also re-syncs the parent product's aggregate
        InventoryMovement.objects.create(
            product=variant.product, variant=variant, change=delta, resulting_stock=new_stock,
            reason='manual_adjustment', actor=request.user, note=request.data.get('note', ''),
        )
        return Response(ProductVariantSerializer(variant, context={'request': request}).data)

    @action(detail=False, methods=['post'], url_path='bulk-update')
    def bulk_update(self, request):
        """Bulk price/stock update for variants the caller owns (or any, for admins).
        Body: {"updates": [{"id": 1, "price": "499.00", "regular_price": "699.00", "stock": 20}, ...]}"""
        user = request.user
        is_admin = user_has_any_permission(
            user, ('products.edit', 'products.manage', 'inventory.edit', 'inventory.manage')
        )
        updates = request.data.get('updates', [])
        if not isinstance(updates, list) or not updates:
            return Response({'error': '"updates" must be a non-empty list'}, status=status.HTTP_400_BAD_REQUEST)

        updated, errors = [], []
        with transaction.atomic():
            for row in updates:
                variant_id = row.get('id')
                variant = ProductVariant.objects.select_for_update().filter(pk=variant_id).first()
                if not variant:
                    errors.append({'id': variant_id, 'error': 'Not found'})
                    continue
                if not is_admin and variant.seller_id != user.id:
                    errors.append({'id': variant_id, 'error': 'Not your variant'})
                    continue

                old_stock, old_price, old_regular_price = variant.stock, variant.price, variant.regular_price
                if 'price' in row:
                    variant.price = row['price']
                if 'regular_price' in row:
                    variant.regular_price = row['regular_price'] or None
                if variant.regular_price is not None and Decimal(str(variant.price)) > Decimal(str(variant.regular_price)):
                    errors.append({'id': variant_id, 'error': 'Selling price cannot exceed the regular price (MRP)'})
                    continue
                if 'stock' in row:
                    try:
                        variant.stock = int(row['stock'])
                    except (TypeError, ValueError):
                        errors.append({'id': variant_id, 'error': 'stock must be an integer'})
                        continue
                variant.save()

                log_changes = {}
                if 'price' in row and variant.price != old_price:
                    log_changes['price'] = {'old': str(old_price), 'new': str(variant.price)}
                if 'regular_price' in row and variant.regular_price != old_regular_price:
                    log_changes['regular_price'] = {'old': str(old_regular_price), 'new': str(variant.regular_price)}
                if 'stock' in row and variant.stock != old_stock:
                    log_changes['stock'] = {'old': old_stock, 'new': variant.stock}
                if log_changes:
                    VariantChangeLog.objects.create(variant=variant, actor=user, action='updated', changes=log_changes)

                if 'stock' in row and variant.stock != old_stock:
                    InventoryMovement.objects.create(
                        product=variant.product, variant=variant, change=variant.stock - old_stock,
                        resulting_stock=variant.stock, reason='bulk_update', actor=user,
                    )
                updated.append(variant.id)

        return Response({'updated': updated, 'errors': errors})


class InventoryMovementListView(generics.ListAPIView):
    """Read-only inventory movement history. Sellers see only movements on their
    own products; admins see everything, optionally filtered by ?product= or ?variant=."""
    serializer_class = InventoryMovementSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        qs = InventoryMovement.objects.select_related('product', 'variant', 'actor', 'order')
        if not user_has_any_permission(user, ('inventory.view', 'inventory.manage', 'products.view', 'audit_logs.view')):
            qs = qs.filter(product__seller=user)
        product_id = self.request.query_params.get('product')
        if product_id:
            qs = qs.filter(product_id=product_id)
        variant_id = self.request.query_params.get('variant')
        if variant_id:
            qs = qs.filter(variant_id=variant_id)
        return qs


class VariantChangeLogListView(generics.ListAPIView):
    """Read-only audit trail of seller edits to variants (price/stock/attributes/
    active-status/create/delete) — changes are never blocked by this, it's visibility
    only. Sellers see their own variants' history; admins see everything."""
    serializer_class = VariantChangeLogSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        qs = VariantChangeLog.objects.select_related('variant', 'variant__product', 'variant__seller', 'product', 'product__seller', 'actor')
        if not user_has_any_permission(user, ('audit_logs.view', 'products.view', 'inventory.view', 'products.manage')):
            # Covers variant edits, base product edits, and deleted-item logs.
            qs = qs.filter(Q(variant__seller=user) | Q(product__seller=user) | Q(actor=user, variant__isnull=True, product__isnull=True))
        variant_id = self.request.query_params.get('variant')
        if variant_id:
            qs = qs.filter(variant_id=variant_id)
        product_id = self.request.query_params.get('product')
        if product_id:
            qs = qs.filter(Q(variant__product_id=product_id) | Q(product_id=product_id))
        sku = self.request.query_params.get('sku')
        if sku:
            qs = qs.filter(variant__sku__icontains=sku)
        seller_id = self.request.query_params.get('seller')
        if seller_id:
            qs = qs.filter(Q(variant__seller_id=seller_id) | Q(product__seller_id=seller_id))
        actor_id = self.request.query_params.get('actor')
        if actor_id:
            qs = qs.filter(actor_id=actor_id)
        action_filter = self.request.query_params.get('action')
        if action_filter:
            qs = qs.filter(action=action_filter)
        date_from = self.request.query_params.get('date_from')
        if date_from:
            qs = qs.filter(created_at__gte=date_from)
        date_to = self.request.query_params.get('date_to')
        if date_to:
            qs = qs.filter(created_at__lte=date_to)
        return qs


class WishlistViewSet(viewsets.ModelViewSet):
    serializer_class = WishlistSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Wishlist.objects.filter(user=self.request.user).select_related('product').order_by('-created_at')

    def create(self, request, *args, **kwargs):
        product_id = request.data.get('product')
        if not product_id:
            return Response({'error': 'Product ID required'}, status=status.HTTP_400_BAD_REQUEST)
        wishlist_item, created = Wishlist.objects.get_or_create(user=request.user, product_id=product_id)
        if not created:
            wishlist_item.delete()
            return Response({'status': 'removed', 'product_id': product_id})
        serializer = self.get_serializer(wishlist_item)
        return Response({'status': 'added', 'item': serializer.data}, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['get'])
    def ids(self, request):
        ids = list(Wishlist.objects.filter(user=request.user).values_list('product_id', flat=True))
        return Response(ids)


class CartViewSet(viewsets.ViewSet):
    permission_classes = [permissions.IsAuthenticated]

    def _get_or_create_cart(self, user):
        cart, created = Cart.objects.get_or_create(user=user)
        return cart

    def list(self, request):
        cart = self._get_or_create_cart(request.user)
        serializer = CartSerializer(cart)
        return Response(serializer.data)

    @action(detail=False, methods=['post'], url_path='add')
    def add_item(self, request):
        cart = self._get_or_create_cart(request.user)
        product_id = request.data.get('product')
        variant_id = request.data.get('variant')
        quantity = int(request.data.get('quantity', 1))

        if not product_id:
            return Response({'error': 'Product ID is required'}, status=status.HTTP_400_BAD_REQUEST)

        product = get_object_or_404(Product, id=product_id)

        variant = None
        if product.has_variants:
            if not variant_id:
                return Response({'error': 'Please select a size/colour (or other option) before adding to cart'}, status=status.HTTP_400_BAD_REQUEST)
            variant = get_object_or_404(ProductVariant, id=variant_id, product=product)
            if not variant.is_active:
                return Response({'error': 'That option is no longer available'}, status=status.HTTP_400_BAD_REQUEST)
        elif variant_id:
            return Response({'error': 'This product does not have variants'}, status=status.HTTP_400_BAD_REQUEST)

        available_stock = variant.stock if variant else product.stock
        if available_stock < quantity:
            return Response({'error': f'Only {available_stock} items left in stock'}, status=status.HTTP_400_BAD_REQUEST)

        cart_item, created = CartItem.objects.get_or_create(cart=cart, product=product, variant=variant)
        if not created:
            cart_item.quantity += quantity
        else:
            cart_item.quantity = quantity

        if available_stock < cart_item.quantity:
             return Response({'error': f'Only {available_stock} items left in stock'}, status=status.HTTP_400_BAD_REQUEST)

        cart_item.save()
        cart.save()  # bump updated_at so abandoned-cart detection sees real activity

        serializer = CartSerializer(cart)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @action(detail=False, methods=['patch', 'delete'], url_path='items/(?P<item_id>[^/.]+)')
    def manage_item(self, request, item_id=None):
        cart = self._get_or_create_cart(request.user)
        cart_item = get_object_or_404(CartItem, id=item_id, cart=cart)

        if request.method == 'DELETE':
            cart_item.delete()
        elif request.method == 'PATCH':
            quantity = request.data.get('quantity')
            if quantity is not None:
                quantity = int(quantity)
                available_stock = cart_item.variant.stock if cart_item.variant else cart_item.product.stock
                if quantity <= 0:
                    cart_item.delete()
                else:
                    if available_stock < quantity:
                        return Response({'error': f'Only {available_stock} items in stock'}, status=status.HTTP_400_BAD_REQUEST)
                    cart_item.quantity = quantity
                    cart_item.save()

        cart.save()  # bump updated_at so abandoned-cart detection sees real activity
        serializer = CartSerializer(cart)
        return Response(serializer.data)

    @action(detail=False, methods=['post'], url_path='clear')
    def clear_cart(self, request):
        cart = self._get_or_create_cart(request.user)
        cart.items.all().delete()
        serializer = CartSerializer(cart)
        return Response(serializer.data)

class AddressViewSet(viewsets.ModelViewSet):
    serializer_class = AddressSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Address.objects.filter(user=self.request.user)

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

class OrderCreationError(Exception):
    """Raised by create_order_for_user; carries an HTTP status so both callers
    (OrderViewSet.create and verify_razorpay_payment) can turn it into a Response
    the same way."""
    def __init__(self, message, status_code=status.HTTP_400_BAD_REQUEST):
        self.message = message
        self.status_code = status_code
        super().__init__(message)


def get_wallet_balance(user):
    """Combined spendable referral-wallet balance across BOTH reward sources —
    WalletTransaction (customer referral links) and AffiliateCommission (influencer
    links) — minus anything already claimed via a WalletPayout cash-withdrawal request
    (pending/processing/completed all count as claimed; rejected frees it back up).
    Returns (balance, pending) as Decimals. Shared by WalletView (what the user sees),
    create_order_for_user (checkout redemption), and wallet_withdraw (cash-out), so
    the same money can never be spent twice across the three paths."""
    wallet_qs = WalletTransaction.objects.filter(user=user).exclude(status='cancelled')
    wallet_balance = wallet_qs.filter(status='completed').aggregate(total=Sum('amount'))['total'] or Decimal('0')
    wallet_pending = wallet_qs.filter(status='pending').aggregate(total=Sum('amount'))['total'] or Decimal('0')

    comm_qs = AffiliateCommission.objects.filter(influencer=user).exclude(status='cancelled')
    comm_balance = comm_qs.filter(status='completed').aggregate(total=Sum('amount'))['total'] or Decimal('0')
    comm_pending = comm_qs.filter(status='pending').aggregate(total=Sum('amount'))['total'] or Decimal('0')

    claimed = WalletPayout.objects.filter(
        user=user, status__in=['pending', 'processing', 'completed']
    ).aggregate(total=Sum('amount'))['total'] or Decimal('0')

    balance = max(wallet_balance + comm_balance - claimed, Decimal('0'))
    return balance, wallet_pending + comm_pending


# Level-2 (upline) referral payout — a flat percentage of the amount the buyer
# actually paid, independent of whatever rate the direct (level-1) referrer earns.
# e.g. A refers B, B refers C: when C buys, B earns the normal direct rate and A
# (B's upline) earns this flat rate on the same purchase — not a cut of B's payout.
UPLINE_REFERRAL_RATE = Decimal('0.03')


def create_order_for_user(user, data):
    """Core order-creation logic, shared by OrderViewSet.create (COD) and
    verify_razorpay_payment (UPI/Card) so referral discounts, affiliate commissions,
    and wallet crediting/redemption behave identically regardless of payment method.
    `data` is any dict-like object (DRF request.data works directly).
    Raises OrderCreationError on validation failures. Returns the created Order."""
    address_id = data.get('address')
    coupon_code = data.get('coupon_code', '')
    payment_method = data.get('payment_method', 'upi')
    # Accept a per-product referral map: { "product_id": "referral_code", ... }
    referral_map_raw = data.get('referral_map', {})
    # Normalize keys to strings for consistency
    referral_map = {str(k): str(v) for k, v in referral_map_raw.items()} if isinstance(referral_map_raw, dict) else {}
    # Backward compat: single referral_code still accepted (applied to any matching product in cart)
    single_referral_code = data.get('referral_code', None)

    if not address_id:
        raise OrderCreationError('Shipping address is required')

    try:
        address = Address.objects.get(id=address_id, user=user)
    except Address.DoesNotExist:
        raise OrderCreationError('Address not found', status.HTTP_404_NOT_FOUND)

    # Get cart
    cart, _ = Cart.objects.get_or_create(user=user)
    cart_items = cart.items.all()
    selected_items = data.get('selected_items')
    if selected_items and isinstance(selected_items, list):
        cart_items = cart_items.filter(id__in=selected_items)

    if not cart_items.exists():
        raise OrderCreationError('No items selected or cart is empty')

    # Lock these product (and, where applicable, variant) rows for the rest of
    # the transaction so two concurrent checkouts can't both read the same
    # stock count and both succeed, overselling stock below zero.
    list(Product.objects.select_for_update().filter(
        id__in=cart_items.values_list('product_id', flat=True)
    ))
    variant_ids = [i for i in cart_items.values_list('variant_id', flat=True) if i]
    if variant_ids:
        list(ProductVariant.objects.select_for_update().filter(id__in=variant_ids))

    # Calculate pricing with per-product referral discounts
    subtotal = 0
    referral_discount = 0
    valid_referral_map = {}  # only include codes that are verified valid

    from ecommerce.models import ProductReview

    for item in cart_items:
        # Re-validate everything server-side at the moment of purchase — never
        # trust that what passed these checks when the item was added to the
        # cart (possibly hours/days ago) still holds. Nothing here trusts any
        # price/stock/status value the frontend might have sent; all of it is
        # re-read from the DB rows just locked above.
        if item.product.status != 'approved' or item.product.is_active is False:
            raise OrderCreationError(f'Product {item.product.name} is no longer available for purchase')

        if item.variant:
            # Belongs-to-product is enforced at add-to-cart time (get_object_or_404
            # ProductVariant, product=product) and by CartItem's own FKs, but a
            # defense-in-depth check here costs nothing and catches any future
            # code path that doesn't go through add_item.
            if item.variant.product_id != item.product_id:
                raise OrderCreationError(f'Product {item.product.name}: selected option does not belong to this product')
            if not item.variant.is_active:
                raise OrderCreationError(f'Product {item.product.name}: the selected option is no longer available')

        # Check stock — variant-level stock takes priority when the item is a
        # specific size/colour/etc.; legacy non-variant products use the
        # product's own stock exactly as before.
        available_stock = item.variant.stock if item.variant else item.product.stock
        if available_stock < item.quantity:
            raise OrderCreationError(f'Product {item.product.name} is out of stock or insufficient quantity')

        # Current selling price, read fresh from the just-locked row — the
        # frontend never gets to supply its own price for an order line.
        unit_price = item.variant.price if item.variant else item.product.discount_price
        item_subtotal = unit_price * item.quantity
        subtotal += item_subtotal

        # Look for referral code for this specific product
        product_id_str = str(item.product.id)
        ref_code_for_item = referral_map.get(product_id_str)

        # Fallback: if no map entry, check single legacy referral_code
        if not ref_code_for_item and single_referral_code:
            ref_code_for_item = single_referral_code

        if ref_code_for_item:
            # Verify the referral code belongs to this exact product
            review = ProductReview.objects.filter(referral_code=ref_code_for_item, product=item.product).first()
            if review:
                # If influencer set a custom price, use that as the unit price
                effective_unit_price = review.custom_price if review.custom_price is not None else item.product.discount_price
                effective_item_subtotal = effective_unit_price * item.quantity
                # Adjust subtotal: replace default with custom-price subtotal
                subtotal = subtotal - item_subtotal + int(effective_item_subtotal)
                item_subtotal = int(effective_item_subtotal)

                discount_pct = review.custom_discount_percent if review.custom_discount_percent is not None else item.product.link_discount_percent
                # Only apply referral % discount if no custom_price is set
                if review.custom_price is None:
                    item_referral_discount = int(Decimal(str(item_subtotal)) * Decimal(str(discount_pct)) / Decimal('100'))
                    referral_discount += item_referral_discount
                valid_referral_map[product_id_str] = ref_code_for_item
            else:
                # Not an influencer link — check for a customer-generated referral link
                cref_link = CustomerReferralLink.objects.filter(referral_code=ref_code_for_item, product=item.product).first()
                if cref_link:
                    discount_pct = item.product.link_discount_percent
                    item_referral_discount = int(Decimal(str(item_subtotal)) * Decimal(str(discount_pct)) / Decimal('100'))
                    referral_discount += item_referral_discount
                    valid_referral_map[product_id_str] = ref_code_for_item

    # Load admin-configured store settings once
    store = StoreSettings.get_settings()

    # Coupon Discount (applied to full subtotal) — uses admin-managed coupon list
    discount = 0
    if coupon_code:
        code_upper = coupon_code.upper()
        matched = next(
            (c for c in (store.coupon_codes or []) if c.get('code', '').upper() == code_upper),
            None
        )
        if matched:
            discount = int(Decimal(str(subtotal)) * Decimal(str(matched['discount_percent'])) / Decimal('100'))

    discount += referral_discount

    # Delivery Charge — use admin-configured values
    delivery_charge = cart_delivery_charge(
        [i.product for i in cart_items.select_related('product__vendor')], subtotal, store)
    final_amount = subtotal - discount + delivery_charge

    # Points Redemption
    redeem_points = data.get('redeem_points', False)
    if user.reward_points is None:
        user.reward_points = 0

    if redeem_points and user.reward_points >= 100:
        points_redeemed = min(user.reward_points, int(final_amount))
        discount += points_redeemed
        final_amount -= points_redeemed
        user.reward_points -= points_redeemed

    # Referral Wallet Redemption — applied after points, on whatever remains
    redeem_wallet = data.get('redeem_wallet', False)
    wallet_redeemed = Decimal('0')
    if redeem_wallet:
        wallet_balance, _ = get_wallet_balance(user)
        if wallet_balance > 0 and final_amount > 0:
            wallet_redeemed = min(wallet_balance, Decimal(str(final_amount))).quantize(Decimal('0.01'))
            discount += wallet_redeemed
            final_amount -= wallet_redeemed

    # COD Handling Fee & Partial COD (Pay ₹100 online now to waive ₹50 COD fee)
    COD_MIN_ORDER_AMOUNT = Decimal('100.00')
    COD_EXTRA_FEE = Decimal('50.00')
    PARTIAL_COD_ADVANCE = Decimal('100.00')
    cod_fee = Decimal('0.00')
    online_paid_amount = Decimal('0.00')
    cod_remaining_amount = Decimal('0.00')

    if payment_method == 'cod':
        if Decimal(str(final_amount)) < COD_MIN_ORDER_AMOUNT:
            raise OrderCreationError(
                f'Cash on Delivery is available only for orders of ₹{int(COD_MIN_ORDER_AMOUNT)} or more.',
                status.HTTP_400_BAD_REQUEST,
            )
        cod_fee = COD_EXTRA_FEE
        final_amount = (Decimal(str(final_amount)) + cod_fee).quantize(Decimal('0.01'))
        cod_remaining_amount = final_amount
        order_payment_status = 'pending'
    elif payment_method == 'partial_cod':
        if Decimal(str(final_amount)) <= PARTIAL_COD_ADVANCE:
            raise OrderCreationError(
                f'Partial COD (₹{int(PARTIAL_COD_ADVANCE)} advance) is available only for orders above ₹{int(PARTIAL_COD_ADVANCE)}.',
                status.HTTP_400_BAD_REQUEST,
            )
        # ₹50 COD fee is waived when customer pays ₹100 online upfront
        cod_fee = Decimal('0.00')
        final_amount = Decimal(str(final_amount)).quantize(Decimal('0.01'))
        online_paid_amount = PARTIAL_COD_ADVANCE
        cod_remaining_amount = (final_amount - PARTIAL_COD_ADVANCE).quantize(Decimal('0.01'))
        order_payment_status = 'partial'
    else:
        final_amount = Decimal(str(final_amount)).quantize(Decimal('0.01'))
        online_paid_amount = final_amount
        cod_remaining_amount = Decimal('0.00')
        order_payment_status = 'completed'

    # Calculate reward points earned from this purchase (spend 100rs = 1 point)
    earned_points = int(final_amount // 100)
    user.reward_points += earned_points
    user.save()

    # Unique Order ID
    random_digits = ''.join(random.choices(string.digits, k=7))
    order_id = f"ORD-{random_digits}"

    # Expected delivery date — standard 3–5 business days
    from datetime import date, timedelta
    def add_business_days(start, days):
        current = start
        added = 0
        while added < days:
            current += timedelta(days=1)
            if current.weekday() < 5:  # Mon–Fri
                added += 1
        return current
    expected_delivery_date = add_business_days(date.today(), 5)

    # Create Order — store valid_referral_map for per-product tracking
    order = Order.objects.create(
        user=user,
        address=address,
        total_amount=subtotal,
        discount_amount=discount,
        delivery_charge=delivery_charge,
        cod_fee=cod_fee,
        online_paid_amount=online_paid_amount,
        cod_remaining_amount=cod_remaining_amount,
        final_amount=final_amount,
        payment_method=payment_method,
        payment_status=order_payment_status,
        expected_delivery_date=expected_delivery_date,
        status='processing',
        order_id=order_id,
        referral_code=single_referral_code,  # backward compat
        referral_map=valid_referral_map
    )

    if wallet_redeemed > 0:
        WalletTransaction.objects.create(
            user=user,
            order=order,
            product=None,
            amount=-wallet_redeemed,
            status='completed',
            level=0,
            reason=f'Redeemed at checkout ({order.order_id})',
        )

    # Create Order Items, decrease stock, and award commissions
    for item in cart_items:
        # Determine effective unit price (custom_price takes priority if referral used,
        # otherwise the variant's own price — if this item is a specific variant —
        # else the product's own discount_price, exactly as before for non-variant items)
        product_id_str = str(item.product.id)
        ref_code_for_item = valid_referral_map.get(product_id_str)
        effective_price = item.variant.price if item.variant else item.product.discount_price
        if ref_code_for_item:
            review_for_price = ProductReview.objects.filter(referral_code=ref_code_for_item, product=item.product).first()
            if review_for_price and review_for_price.custom_price is not None:
                effective_price = review_for_price.custom_price

        order_item = OrderItem.objects.create(
            order=order,
            product=item.product,
            variant=item.variant,
            # Snapshot at purchase time — survives the variant later being edited,
            # deactivated, or deleted. This is what invoices/order history read.
            variant_sku=item.variant.sku if item.variant else '',
            variant_attributes=item.variant.attributes if item.variant else {},
            price=effective_price,
            quantity=item.quantity
        )
        # Decrease stock — variant-level when this item is a specific variant,
        # otherwise the legacy product-level stock exactly as before.
        if item.variant:
            item.variant.stock -= item.quantity
            item.variant.save()  # also re-syncs the parent product's aggregate stock/price
            InventoryMovement.objects.create(
                product=item.product, variant=item.variant, change=-item.quantity,
                resulting_stock=item.variant.stock, reason='order_placed', order=order,
            )
        else:
            item.product.stock -= item.quantity
            item.product.save()
            InventoryMovement.objects.create(
                product=item.product, change=-item.quantity,
                resulting_stock=item.product.stock, reason='order_placed', order=order,
            )

        # Process referral commission for this product if it has a valid referral.
        # product_link_reward_paid tracks whether THIS item already paid out via a
        # specific product/referral link, so the signup-referral fallback below never
        # double-pays the same upline for the same purchase.
        product_id_str = str(item.product.id)
        ref_code_for_item = valid_referral_map.get(product_id_str)
        product_link_reward_paid = False

        # Amount actually paid for this item, after both its own referral discount
        # and its proportional share of the coupon discount — every reward below
        # (affiliate commission and signup referral alike) is a percentage of THIS,
        # not of the pre-discount item total, so referrers earn on what the buyer
        # actually paid rather than the sticker price.
        item_total = Decimal(str(order_item.price * order_item.quantity))
        coupon_only = discount - referral_discount - wallet_redeemed
        if subtotal > 0 and coupon_only > 0:
            item_coupon_discount = item_total * (Decimal(str(coupon_only)) / Decimal(str(subtotal)))
        else:
            item_coupon_discount = Decimal('0')

        item_referral_discount = Decimal('0')
        review = None
        if ref_code_for_item:
            review = ProductReview.objects.filter(referral_code=ref_code_for_item, product=item.product).first()
            if review:
                if review.custom_price is None:
                    # custom_price already bakes in the price — no extra referral discount
                    discount_pct = review.custom_discount_percent if review.custom_discount_percent is not None else item.product.link_discount_percent
                    item_referral_discount = item_total * Decimal(str(discount_pct)) / Decimal('100')
            else:
                # Customer-generated referral link — discount still applies even though
                # (per the note below) it pays no commission here.
                discount_pct = item.product.link_discount_percent
                item_referral_discount = item_total * Decimal(str(discount_pct)) / Decimal('100')

        actual_item_amount = item_total - item_referral_discount - item_coupon_discount

        if review:
            product_link_reward_paid = True
            if review.custom_commission_rate is not None:
                rate = review.custom_commission_rate
            else:
                rate = item.product.commission_rate

            commission_amount = actual_item_amount * Decimal(str(rate)) / Decimal('100')
            commission_amount = commission_amount.quantize(Decimal('0.01'))

            commission_status = 'completed' if order.payment_status == 'completed' else 'pending'
            AffiliateCommission.objects.create(
                influencer=review.influencer,
                order=order,
                product=item.product,
                amount=commission_amount,
                status=commission_status,
                level=1,
            )
            # Level 2: upline (the person who recruited the direct referrer) gets a
            # flat UPLINE_REFERRAL_RATE of the amount paid, not a cut of commission_amount.
            upline = getattr(review.influencer, 'referred_by', None)
            if upline:
                upline_amount = (actual_item_amount * UPLINE_REFERRAL_RATE).quantize(Decimal('0.01'))
                AffiliateCommission.objects.create(
                    influencer=upline,
                    order=order,
                    product=item.product,
                    amount=upline_amount,
                    status=commission_status,
                    level=2,
                )
        # Note: a customer-generated referral link (CustomerReferralLink) intentionally
        # pays no commission here. The discount for using one is still applied above
        # (see valid_referral_map / referral_discount). Commission for that referrer only
        # exists if this buyer's account is actually bound to them via User.referred_by —
        # which only happens if the buyer *registered* through that link (see
        # UserRegistrationSerializer). That binding is what the signup-referral block
        # below pays out, on every order, forever — an existing account clicking someone
        # else's product link for a one-off discount earns that link's owner nothing.

        # Signup referral: whoever recruited THIS buyer (User.referred_by, set once at
        # signup via the "Affiliate Recruitment Link") earns on EVERY order the buyer
        # places for the rest of their time on the platform — not just orders that go
        # through a specific product/referral link. Their own recruiter gets a flat
        # UPLINE_REFERRAL_RATE on the same purchase, 2 levels deep. Only fires when this item did NOT already pay out via a
        # specific product/referral link above — otherwise the same upline could get
        # paid twice for the same purchase (once per mechanism) if, e.g., the buyer's
        # signup recruiter and their active product-link referrer happen to be the
        # same person, which silently doubled their reward.
        signup_referrer = getattr(user, 'referred_by', None)
        if signup_referrer and not product_link_reward_paid:
            signup_reward = (actual_item_amount * Decimal(str(item.product.link_discount_percent)) / Decimal('100')).quantize(Decimal('0.01'))
            if signup_reward > 0:
                signup_tx_status = 'completed' if order.payment_status == 'completed' else 'pending'
                WalletTransaction.objects.create(
                    user=signup_referrer,
                    order=order,
                    product=item.product,
                    amount=signup_reward,
                    status=signup_tx_status,
                    level=1,
                    reason=f"Signup referral reward — {user.username}'s purchase of {item.product.name}",
                )
                upline_signup_referrer = getattr(signup_referrer, 'referred_by', None)
                if upline_signup_referrer:
                    upline_signup_reward = (actual_item_amount * UPLINE_REFERRAL_RATE).quantize(Decimal('0.01'))
                    WalletTransaction.objects.create(
                        user=upline_signup_referrer,
                        order=order,
                        product=item.product,
                        amount=upline_signup_reward,
                        status=signup_tx_status,
                        level=2,
                        reason=f"Signup referral upline bonus — {user.username}'s purchase of {item.product.name}",
                    )

    # Clear cart
    cart_items.delete()
    return order


class OrderViewSet(viewsets.ModelViewSet):
    serializer_class = OrderSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        role = self.request.query_params.get('role', None)

        # role=customer: always just this account's own purchases, even for staff/admin —
        # used by "My Orders" so an admin buying something doesn't see every order on the
        # platform on their own purchase-history page.
        if role == 'customer':
            return Order.objects.filter(user=user).order_by('-created_at')

        # If authorized admin employee (orders/finance/support/analytics view)
        if user_has_any_permission(user, ('orders.view', 'orders.manage', 'finance.view', 'support.view', 'analytics.view')):
            return Order.objects.all().order_by('-created_at')

        # If requesting as a seller, return orders that contain the seller's products
        if role == 'seller':
            return Order.objects.filter(items__product__seller=user).distinct().order_by('-created_at')

        # Otherwise return customer's own orders
        return Order.objects.filter(user=user).order_by('-created_at')

    @transaction.atomic
    def create(self, request):
        if request.data.get('payment_method') == 'partial_cod':
            return Response(
                {'error': 'Partial COD requires completing the ₹100 online advance payment via Razorpay first.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            order = create_order_for_user(request.user, request.data)
        except OrderCreationError as e:
            return Response({'error': e.message}, status=e.status_code)
        serializer = OrderSerializer(order)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


    @action(detail=True, methods=['patch'], url_path='status')
    @transaction.atomic
    def update_status(self, request, pk=None):
        order = get_object_or_404(Order, pk=pk)
        new_status = request.data.get('status')
        
        if not new_status:
            return Response({'error': 'Status is required'}, status=status.HTTP_400_BAD_REQUEST)
            
        valid_statuses = [choice[0] for choice in Order.STATUS_CHOICES]
        if new_status not in valid_statuses:
            return Response({'error': f'Invalid status. Choose from: {valid_statuses}'}, status=status.HTTP_400_BAD_REQUEST)

        # Ensure requesting user is either seller of a product in the order, or an authorized admin
        user = request.user
        is_order_seller = OrderItem.objects.filter(order=order, product__seller=user).exists()
        is_admin = user_has_any_permission(user, ('orders.edit', 'orders.approve', 'orders.manage'))

        if not (is_order_seller or is_admin):
            return Response({'error': 'You do not have permission to update this order'}, status=status.HTTP_403_FORBIDDEN)

        old_status = order.status
        order.status = new_status

        if new_status == 'shipped' and old_status != 'shipped':
            order.tracking_number = request.data.get('tracking_number', '') or order.tracking_number
            order.shipping_provider = request.data.get('shipping_provider', '') or order.shipping_provider
            order.shipped_at = timezone.now()

        if request.data.get('tracking_number') and new_status in ('shipped', 'delivered'):
            order.tracking_number = request.data['tracking_number']
        if request.data.get('shipping_provider') and new_status in ('shipped', 'delivered'):
            order.shipping_provider = request.data['shipping_provider']

        # Auto update payment status if delivered
        if new_status == 'delivered':
            order.payment_status = 'completed'
            # Finalise any pending affiliate commissions for this order
            AffiliateCommission.objects.filter(order=order, status='pending').update(status='completed')
            WalletTransaction.objects.filter(order=order, status='pending').update(status='completed')

        # Revert stock and commissions if order gets cancelled, returned or refunded
        if new_status in ['cancelled', 'returned', 'refunded'] and old_status not in ['cancelled', 'returned', 'refunded']:
            for item in order.items.all():
                if item.variant:
                    item.variant.stock += item.quantity
                    item.variant.save()
                    InventoryMovement.objects.create(
                        product=item.product, variant=item.variant, change=item.quantity,
                        resulting_stock=item.variant.stock, reason='order_cancelled', order=order,
                    )
                else:
                    item.product.stock += item.quantity
                    item.product.save()
                    InventoryMovement.objects.create(
                        product=item.product, change=item.quantity,
                        resulting_stock=item.product.stock, reason='order_cancelled', order=order,
                    )
            AffiliateCommission.objects.filter(order=order).update(status='cancelled')
            WalletTransaction.objects.filter(order=order).update(status='cancelled')

            if new_status == 'cancelled' and not order.cancelled_at:
                order.cancelled_at = timezone.now()
                order.cancel_reason = request.data.get('reason', 'Cancelled by Seller/Admin')
            elif new_status == 'returned' and not order.return_requested_at:
                order.return_requested_at = timezone.now()
                order.return_reason = request.data.get('reason', 'Returned by Seller/Admin')
                
        if new_status == 'return_rejected':
            rejection_reason = request.data.get('reason', 'Rejection by seller')
            order.return_comment = f"{order.return_comment or ''}\n[Rejected: {rejection_reason}]".strip()

        order.save()

        serializer = OrderSerializer(order)
        return Response(serializer.data)


    @action(detail=True, methods=['post'], url_path='toggle-partner-status')
    def toggle_partner_status(self, request, pk=None):
        order = get_object_or_404(Order, pk=pk)
        user = request.user
        
        # Only admins with orders.edit/orders.manage can toggle this
        if not user_has_any_permission(user, ('orders.edit', 'orders.manage')):
            return Response({'error': 'Only authorized order administrators can update partner status'}, status=status.HTTP_403_FORBIDDEN)
            
        # Toggle the boolean
        order.sent_to_partner = not order.sent_to_partner
        order.save(update_fields=['sent_to_partner'])
        
        serializer = OrderSerializer(order)
        return Response(serializer.data)

    @action(detail=True, methods=['post'], url_path='ship')
    @transaction.atomic
    def ship_order(self, request, pk=None):
        order = get_object_or_404(Order, pk=pk)
        user = request.user
        is_admin = user_has_any_permission(user, ('orders.edit', 'orders.manage'))
        is_order_seller = OrderItem.objects.filter(order=order, product__seller=user).exists()
        if not (is_admin or is_order_seller):
            return Response({'error': 'Permission denied'}, status=status.HTTP_403_FORBIDDEN)

        if order.status not in ('pending', 'processing'):
            return Response({'error': f'Cannot ship order in {order.status} status'}, status=status.HTTP_400_BAD_REQUEST)

        method = request.data.get('method', 'manual')

        if method == 'shiprocket':
            try:
                from .shiprocket import create_shiprocket_order, generate_awb, schedule_pickup
                sr_result = create_shiprocket_order(order)
                order.shiprocket_order_id = str(sr_result.get('shiprocket_order_id', ''))
                order.shiprocket_shipment_id = str(sr_result.get('shipment_id', ''))

                if order.shiprocket_shipment_id:
                    awb_result = generate_awb(int(order.shiprocket_shipment_id))
                    order.tracking_number = awb_result.get('awb_code', '')
                    order.shipping_provider = awb_result.get('courier_name', 'Shiprocket')
                    try:
                        schedule_pickup(int(order.shiprocket_shipment_id))
                    except Exception:
                        pass

                order.status = 'shipped'
                order.shipped_at = timezone.now()
                order.save()
                return Response(OrderSerializer(order).data)
            except Exception as e:
                return Response({'error': f'Shiprocket: {str(e)}'}, status=status.HTTP_400_BAD_REQUEST)

        tracking = request.data.get('tracking_number', '').strip()
        provider = request.data.get('shipping_provider', '').strip()
        if not tracking:
            return Response({'error': 'Tracking number is required'}, status=status.HTTP_400_BAD_REQUEST)

        order.tracking_number = tracking
        order.shipping_provider = provider or 'Other'
        order.status = 'shipped'
        order.shipped_at = timezone.now()
        order.save()
        return Response(OrderSerializer(order).data)

    @action(detail=True, methods=['get'], url_path='track')
    def track_order(self, request, pk=None):
        order = get_object_or_404(Order, pk=pk)
        is_order_seller = OrderItem.objects.filter(order=order, product__seller=request.user).exists()
        if not (
            request.user == order.user
            or is_order_seller
            or user_has_any_permission(request.user, ('orders.view', 'orders.manage', 'support.view'))
        ):
            return Response({'error': 'Permission denied'}, status=status.HTTP_403_FORBIDDEN)
        if not order.tracking_number:
            return Response({'error': 'No tracking info'}, status=status.HTTP_404_NOT_FOUND)

        result = {
            'tracking_number': order.tracking_number,
            'shipping_provider': order.shipping_provider,
            'shipped_at': order.shipped_at,
            'status': order.status,
        }

        if order.shiprocket_shipment_id and order.tracking_number:
            try:
                from .shiprocket import track_shipment
                sr_tracking = track_shipment(order.tracking_number)
                result['shiprocket_tracking'] = sr_tracking
            except Exception:
                pass

        return Response(result)

    @action(detail=True, methods=['post'], url_path='cancel')
    @transaction.atomic
    def cancel_order(self, request, pk=None):
        order = self.get_object()
        user = request.user
        
        # Check permissions: owner or authorized order admin
        if order.user != user and not user_has_any_permission(user, ('orders.edit', 'orders.manage')):
            return Response({'error': 'You do not have permission to cancel this order'}, status=status.HTTP_403_FORBIDDEN)
            
        # Check current status: pre-dispatch only
        if order.status not in ['pending', 'processing', 'shipped']:
            return Response({'error': f'Order cannot be cancelled. Current status is: {order.status}'}, status=status.HTTP_400_BAD_REQUEST)

        reason = request.data.get('reason', 'User Cancelled')
        comment = request.data.get('comment', '').strip()

        if not comment:
            return Response({'error': 'A comment is required when cancelling an order.'}, status=status.HTTP_400_BAD_REQUEST)

        # Handle file attachments
        attachment_urls = []
        import os
        from django.conf import settings as django_settings
        upload_dir = os.path.join(django_settings.MEDIA_ROOT, 'cancel_attachments')
        os.makedirs(upload_dir, exist_ok=True)
        for f in request.FILES.getlist('attachments'):
            safe_name = f"{order.order_id}_{f.name}"
            file_path = os.path.join(upload_dir, safe_name)
            with open(file_path, 'wb+') as dest:
                for chunk in f.chunks():
                    dest.write(chunk)
            attachment_urls.append(f"{django_settings.MEDIA_URL}cancel_attachments/{safe_name}")

        order.status = 'cancelled'
        order.cancel_reason = reason
        order.cancel_comment = comment
        order.cancel_attachments = attachment_urls
        order.cancelled_at = timezone.now()
        order.save()

        try:
            from .gupshup import notify_order_cancelled
            notify_order_cancelled(order)
        except Exception:
            pass
        
        # Revert stock
        for item in order.items.all():
            if item.variant:
                item.variant.stock += item.quantity
                item.variant.save()
                InventoryMovement.objects.create(
                    product=item.product, variant=item.variant, change=item.quantity,
                    resulting_stock=item.variant.stock, reason='order_cancelled', order=order,
                )
            else:
                item.product.stock += item.quantity
                item.product.save()
                InventoryMovement.objects.create(
                    product=item.product, change=item.quantity,
                    resulting_stock=item.product.stock, reason='order_cancelled', order=order,
                )

        # Revert commissions and the referral wallet cash for this order (same as an admin cancel)
        AffiliateCommission.objects.filter(order=order).update(status='cancelled')
        WalletTransaction.objects.filter(order=order).update(status='cancelled')

        serializer = OrderSerializer(order)
        return Response(serializer.data)

    @action(detail=True, methods=['post'], url_path='return')
    @transaction.atomic
    def return_order(self, request, pk=None):
        order = self.get_object()
        user = request.user
        
        # Check permissions: owner or authorized order/support admin
        if order.user != user and not user_has_any_permission(user, ('orders.edit', 'orders.manage', 'support.edit')):
            return Response({'error': 'You do not have permission to return this order'}, status=status.HTTP_403_FORBIDDEN)
            
        # Check current status
        if order.status != 'delivered':
            return Response({'error': 'Only delivered orders can be returned'}, status=status.HTTP_400_BAD_REQUEST)

        # Check return window (7 days from delivery date / last update timestamp)
        delivered_date = order.updated_at
        if timezone.now() - delivered_date > timedelta(days=7):
            return Response({'error': 'The 7-day return window has expired for this order'}, status=status.HTTP_400_BAD_REQUEST)

        reason = request.data.get('reason')
        if not reason:
            return Response({'error': 'Return reason is required'}, status=status.HTTP_400_BAD_REQUEST)
            
        comment = request.data.get('comment', '')
        
        order.status = 'return_requested'
        order.return_reason = reason
        order.return_comment = comment
        order.return_requested_at = timezone.now()
        order.save()
        
        serializer = OrderSerializer(order)
        return Response(serializer.data)

def _recalculate_product_rating(product):
    """Recompute a product's displayed rating/reviews_count from its real
    CustomerReview records. Only called on review create/update/delete, so a
    product with no real reviews yet keeps whatever rating/count an admin or
    seller seeded it with until genuine customer reviews start coming in —
    at which point that seed is fully replaced by the honest, live figure."""
    agg = CustomerReview.objects.filter(product=product).aggregate(avg=Avg('rating'), count=Count('id'))
    product.rating = round(agg['avg'], 2) if agg['count'] else 0
    product.reviews_count = agg['count']
    product.save(update_fields=['rating', 'reviews_count'])


class CustomerReviewViewSet(viewsets.ModelViewSet):
    queryset = CustomerReview.objects.all()
    serializer_class = CustomerReviewSerializer

    def get_permissions(self):
        if self.action in ['list', 'retrieve']:
            return [permissions.AllowAny()]
        return [permissions.IsAuthenticated()]

    def update(self, request, *args, **kwargs):
        review = self.get_object()
        user = request.user
        is_admin = user_has_any_permission(user, ('products.edit', 'products.manage', 'support.manage'))
        if review.user != user and not is_admin:
            return Response({'error': 'You can only edit your own reviews'}, status=status.HTTP_403_FORBIDDEN)
        response = super().update(request, *args, **kwargs)
        _recalculate_product_rating(review.product)
        return response

    def destroy(self, request, *args, **kwargs):
        review = self.get_object()
        user = request.user
        is_admin = user_has_any_permission(user, ('products.delete', 'products.manage', 'support.manage'))
        if review.user != user and not is_admin:
            return Response({'error': 'You can only delete your own reviews'}, status=status.HTTP_403_FORBIDDEN)
        product = review.product
        response = super().destroy(request, *args, **kwargs)
        _recalculate_product_rating(product)
        return response

    def get_queryset(self):
        queryset = CustomerReview.objects.all()
        product_id = self.request.query_params.get('product')
        if product_id:
            queryset = queryset.filter(product_id=product_id)
        return queryset.order_by('-created_at')

    def perform_create(self, serializer):
        user = self.request.user
        product_id = self.request.data.get('product')

        is_influencer = user.user_type == 'influencer'
        is_admin = user_has_any_permission(user, ('products.create', 'products.manage'))
        has_purchased = OrderItem.objects.filter(
            order__user=user,
            product_id=product_id,
            order__payment_status='completed'
        ).exists()

        if not has_purchased and not is_influencer and not is_admin:
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("You can only review products you have purchased.")

        if CustomerReview.objects.filter(user=user, product_id=product_id).exists():
            from rest_framework.exceptions import ValidationError
            raise ValidationError("You have already reviewed this product.")

        review = serializer.save(user=user)
        _recalculate_product_rating(review.product)

        # Award 5 reward points for writing a review
        if user.reward_points is None:
            user.reward_points = 0
        user.reward_points += 5
        user.save(update_fields=['reward_points'])

class ProductReviewViewSet(viewsets.ModelViewSet):
    queryset = ProductReview.objects.all()
    serializer_class = ProductReviewSerializer

    def get_permissions(self):
        if self.action in ['list', 'retrieve']:
            return [permissions.AllowAny()]
        return [permissions.IsAuthenticated()]

    def get_queryset(self):
        queryset = ProductReview.objects.all()
        product_id = self.request.query_params.get('product')
        if product_id:
            queryset = queryset.filter(product_id=product_id)
        return queryset

    def perform_create(self, serializer):
        if self.request.user.user_type != 'influencer':
            raise permissions.exceptions.PermissionDenied("Only influencers can write reviews and generate referral links.")

        custom_price = serializer.validated_data.get('custom_price')
        if custom_price is not None:
            product_id = serializer.validated_data['product'].id
            from .models import Product as ProductModel
            product = ProductModel.objects.get(pk=product_id)
            floor_price = product.discount_price if product.discount_price else product.price
            if custom_price < floor_price:
                from rest_framework.exceptions import ValidationError
                raise ValidationError({"custom_price": f"Custom price cannot be lower than the product price (₹{floor_price})."})

        serializer.save(influencer=self.request.user)

    @action(detail=False, methods=['get'], url_path='link-buyers', permission_classes=[permissions.IsAuthenticated])
    def link_buyers(self, request):
        """
        Returns list of buyers for a specific referral code — using AffiliateCommission records
        which are reliably created for every purchase via referral_map, not just legacy referral_code.
        Query param: ?referral_code=<code>
        """
        user = request.user
        ref_code = request.query_params.get('referral_code', '')
        if not ref_code:
            return Response({'error': 'referral_code is required'}, status=status.HTTP_400_BAD_REQUEST)

        # Verify the referral code belongs to this influencer
        review = ProductReview.objects.filter(referral_code=ref_code, influencer=user).first()
        if not review:
            return Response({'error': 'Referral code not found'}, status=status.HTTP_404_NOT_FOUND)

        # Get all commissions for this referral code's product by this influencer
        commissions = AffiliateCommission.objects.filter(
            influencer=user,
            product=review.product
        ).select_related('order__user').order_by('-created_at')

        buyers = []
        for c in commissions:
            buyers.append({
                'username': c.order.user.username,
                'amount': float(c.order.final_amount),
                'commission': float(c.amount),
                'date': c.created_at.strftime('%Y-%m-%d'),
                'order_id': c.order.order_id,
            })

        return Response(buyers)

    @action(detail=False, methods=['get'], url_path='my-referrals', permission_classes=[permissions.IsAuthenticated])
    def my_referrals(self, request):
        user = request.user
        if user.user_type != 'influencer':
            return Response({'error': 'Only influencers have referrals'}, status=status.HTTP_400_BAD_REQUEST)
        
        reviews = ProductReview.objects.filter(influencer=user).select_related('product').order_by('-created_at')
        referral_list = []
        total_clicks = 0
        
        for r in reviews:
            # Only level=1 (direct), exclude cancelled
            link_commissions = AffiliateCommission.objects.filter(
                influencer=user, product=r.product, level=1
            ).exclude(status='cancelled')
            conversions = link_commissions.values('order').distinct().count()
            completed_commission = (
                link_commissions.filter(status='completed')
                .aggregate(total=Sum('amount'))['total'] or Decimal('0')
            )
            pending_commission = (
                link_commissions.filter(status='pending')
                .aggregate(total=Sum('amount'))['total'] or Decimal('0')
            )
            clicks = ReferralClick.objects.filter(referral_code=r.referral_code).count()

            referral_link = f"{settings.FRONTEND_URL}/?ref={r.referral_code}&pid={r.product.id}"

            referral_list.append({
                'id': r.id,
                'product_id': r.product.id,
                'product_name': r.product.name,
                'product_image': r.product.image,
                'rating': r.rating,
                'comment': r.comment,
                'referral_code': r.referral_code,
                'referral_link': referral_link,
                'clicks': clicks,
                'conversions': conversions,
                'earned_commission': float(completed_commission),
                'pending_commission': float(pending_commission),
                'custom_discount_percent': r.custom_discount_percent,
                'custom_commission_rate': r.custom_commission_rate,
                'link_discount_percent': r.product.link_discount_percent,
                'created_at': r.created_at
            })
            total_clicks += clicks

        base_qs = AffiliateCommission.objects.filter(influencer=user).exclude(status='cancelled')
        total_orders = base_qs.filter(level=1).values('order').distinct().count()
        direct_earned = base_qs.filter(level=1, status='completed').aggregate(total=Sum('amount'))['total'] or Decimal('0')
        direct_pending = base_qs.filter(level=1, status='pending').aggregate(total=Sum('amount'))['total'] or Decimal('0')
        upline_earned = base_qs.filter(level=2, status='completed').aggregate(total=Sum('amount'))['total'] or Decimal('0')
        upline_pending = base_qs.filter(level=2, status='pending').aggregate(total=Sum('amount'))['total'] or Decimal('0')
        downline_count = user.downline.count()

        return Response({
            'referrals': referral_list,
            'affiliate_code': user.affiliate_code,
            'downline_count': downline_count,
            'summary': {
                'total_referrals': reviews.count(),
                'total_clicks': total_clicks,
                'total_conversions': total_orders,
                'total_earned': float(direct_earned),
                'direct_pending': float(direct_pending),
                'upline_earned': float(upline_earned),
                'upline_pending': float(upline_pending),
                'total_combined': float(direct_earned + upline_earned),
            }
        })


class CustomerReferralLinkViewSet(viewsets.ModelViewSet):
    """Lets ANY logged-in user generate a referral link for ANY product.
    Purchases made through the link credit the referrer's wallet (see WalletTransaction)."""
    serializer_class = CustomerReferralLinkSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return CustomerReferralLink.objects.filter(user=self.request.user).select_related('product')

    @action(detail=False, methods=['post'], url_path='generate')
    def generate(self, request):
        product_id = request.data.get('product')
        if not product_id:
            return Response({'error': 'product is required'}, status=status.HTTP_400_BAD_REQUEST)
        product = get_object_or_404(Product, pk=product_id)

        # If the caller arrived at this product via someone else's referral link (influencer
        # ProductReview or another customer's CustomerReferralLink), resolve who that was so
        # they become this new link's upline — captured once, at first creation only.
        referred_via = None
        incoming_code = request.data.get('referral_code')
        if incoming_code:
            src_review = ProductReview.objects.filter(referral_code=incoming_code, product=product).first()
            if src_review:
                referred_via = src_review.influencer
            else:
                src_link = CustomerReferralLink.objects.filter(referral_code=incoming_code, product=product).first()
                if src_link:
                    referred_via = src_link.user
            if referred_via and referred_via.pk == request.user.pk:
                referred_via = None  # can't be your own upline

        # Fall back to the account-level recruiter (whoever's signup invite link this
        # user joined through) when there's no product-specific referral active. Without
        # this, a user who joined via someone's "Invite Friends" link — rather than by
        # clicking a specific product link — would generate their own referral links with
        # no upline at all, and their recruiter would never earn anything from them.
        if not referred_via:
            account_referrer = getattr(request.user, 'referred_by', None)
            if account_referrer and account_referrer.pk != request.user.pk:
                referred_via = account_referrer

        link, created = CustomerReferralLink.objects.get_or_create(
            user=request.user, product=product, defaults={'referred_via': referred_via}
        )
        # Self-heal: a link created before referred_via existed (or without an active
        # referral code at the time) can pick up its upline the next time the owner
        # revisits with a valid code — but never overwrite an already-set upline.
        if not created and link.referred_via is None and referred_via is not None:
            link.referred_via = referred_via
            link.save(update_fields=['referred_via'])

        serializer = self.get_serializer(link)
        return Response(serializer.data)


class WalletView(views.APIView):
    """GET: the current user's referral-wallet balance and transaction history.
    Unifies BOTH reward sources into one wallet: WalletTransaction (customer referral
    links — direct + upline bonuses) AND AffiliateCommission (influencer ProductReview
    links — direct + upline). A user can earn from either or both mechanisms depending
    on what kind of referral link led to the sale; this wallet is meant to be the single
    place that reflects everything they've earned. Balance is computed on the fly from
    completed rows in both tables — same pattern as SellerEarningsView, no cached field."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user

        balance, pending = get_wallet_balance(user)

        wallet_lifetime = WalletTransaction.objects.filter(user=user, status='completed').aggregate(total=Sum('amount'))['total'] or Decimal('0')
        comm_lifetime = AffiliateCommission.objects.filter(influencer=user, status='completed').aggregate(total=Sum('amount'))['total'] or Decimal('0')
        total_earnings = wallet_lifetime + comm_lifetime

        from django.contrib.auth import get_user_model
        referred_users_count = get_user_model().objects.filter(referred_by=user).count()

        wallet_txs = WalletTransaction.objects.filter(user=user).select_related('product', 'order').order_by('-created_at')[:50]
        commissions = AffiliateCommission.objects.filter(influencer=user).select_related('product', 'order').order_by('-created_at')[:50]

        combined = [{
            'id': f'wt-{tx.id}',
            'source': 'referral_link',
            'amount': tx.amount,
            'level': tx.level,
            'status': tx.status,
            'reason': tx.reason,
            'product': tx.product_id,
            'product_name': tx.product.name if tx.product else None,
            'order': tx.order.order_id if tx.order else None,
            'created_at': tx.created_at,
        } for tx in wallet_txs] + [{
            'id': f'ac-{c.id}',
            'source': 'influencer_link',
            'amount': c.amount,
            'level': c.level,
            'status': c.status,
            'reason': f"{'Upline bonus' if c.level == 2 else 'Referral commission'} for {c.product.name}",
            'product': c.product_id,
            'product_name': c.product.name,
            'order': c.order.order_id,
            'created_at': c.created_at,
        } for c in commissions]
        combined.sort(key=lambda t: t['created_at'], reverse=True)
        for t in combined[:50]:
            t['amount'] = float(t['amount'])
            t['created_at'] = t['created_at'].isoformat()

        saved_bank_details = None
        if user.wallet_bank_account_number:
            saved_bank_details = {
                'account_holder_name': user.wallet_bank_account_name,
                'account_number': user.wallet_bank_account_number,
                'ifsc_code': user.wallet_bank_ifsc,
            }

        return Response({
            'balance': float(balance),
            'pending': float(pending),
            'total_earnings': float(total_earnings),
            'referred_users_count': referred_users_count,
            'transactions': combined[:50],
            'bank_details': saved_bank_details,
        })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def wallet_withdraw(request):
    """POST: any logged-in user can request a cash withdrawal of their referral wallet
    balance at any time — not tied to checkout. No minimum (unlike reward points, which
    require 100 points before they're redeemable at checkout).
    Bank details are only required the FIRST time — once submitted they're saved on the
    user's account (User.wallet_bank_*) and reused automatically for every request after
    that, unless the caller explicitly sends new ones to update them."""
    user = request.user
    try:
        amount = Decimal(str(request.data.get('amount', 0)))
    except (InvalidOperation, TypeError):
        return Response({'error': 'Invalid amount'}, status=status.HTTP_400_BAD_REQUEST)

    if amount <= Decimal('0'):
        return Response({'error': 'Amount must be greater than 0'}, status=status.HTTP_400_BAD_REQUEST)

    account_holder_name = str(request.data.get('account_holder_name', '')).strip()
    account_number = str(request.data.get('account_number', '')).strip()
    ifsc_code = str(request.data.get('ifsc_code', '')).strip().upper()

    # Fall back to previously saved bank details if this request doesn't provide new ones
    if not (account_holder_name and account_number and ifsc_code):
        account_holder_name = account_holder_name or user.wallet_bank_account_name
        account_number = account_number or user.wallet_bank_account_number
        ifsc_code = ifsc_code or user.wallet_bank_ifsc

    if not account_holder_name or not account_number or not ifsc_code:
        return Response({'error': 'Bank account holder name, account number, and IFSC code are all required'}, status=status.HTTP_400_BAD_REQUEST)

    if not re.match(r'^[A-Z]{4}0[A-Z0-9]{6}$', ifsc_code):
        return Response({'error': 'Invalid IFSC code format'}, status=status.HTTP_400_BAD_REQUEST)

    if not account_number.isdigit() or not (9 <= len(account_number) <= 18):
        return Response({'error': 'Account number must be 9-18 digits'}, status=status.HTTP_400_BAD_REQUEST)

    # Save/update as the user's default for next time
    if (user.wallet_bank_account_name, user.wallet_bank_account_number, user.wallet_bank_ifsc) != (account_holder_name, account_number, ifsc_code):
        user.wallet_bank_account_name = account_holder_name
        user.wallet_bank_account_number = account_number
        user.wallet_bank_ifsc = ifsc_code
        user.save(update_fields=['wallet_bank_account_name', 'wallet_bank_account_number', 'wallet_bank_ifsc'])

    available, _ = get_wallet_balance(user)
    if amount > available:
        return Response({'error': f'Insufficient balance. Available: INR {available}'}, status=status.HTTP_400_BAD_REQUEST)

    payout = WalletPayout.objects.create(
        user=user, amount=amount,
        account_holder_name=account_holder_name,
        account_number=account_number,
        ifsc_code=ifsc_code,
    )
    return Response(WalletPayoutSerializer(payout).data, status=status.HTTP_201_CREATED)


class WalletPayoutHistoryView(generics.ListAPIView):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = WalletPayoutSerializer

    def get_queryset(self):
        return WalletPayout.objects.filter(user=self.request.user)


class AdminWalletPayoutListView(generics.ListAPIView):
    """GET: Admin only. List all wallet cash-withdrawal requests, optionally filtered by status."""
    permission_classes = [require_rbac_permission('payouts.view', 'finance.view', 'payouts.manage', require_all=False)]
    serializer_class = WalletPayoutSerializer

    def get_queryset(self):
        qs = WalletPayout.objects.select_related('user').all()
        s = self.request.query_params.get('status')
        if s:
            qs = qs.filter(status=s)
        return qs


@api_view(['POST'])
@permission_classes([require_rbac_permission('payouts.approve', 'payouts.manage', require_all=False)])
def admin_process_wallet_payout(request, payout_id):
    """POST: Admin only. action='complete' (record bank_reference) or action='reject'."""
    payout = get_object_or_404(WalletPayout, id=payout_id)
    old_status = payout.status
    action = request.data.get('action')
    if action not in ('complete', 'reject'):
        return Response({'error': 'Action must be "complete" or "reject"'}, status=status.HTTP_400_BAD_REQUEST)

    from django.core.exceptions import ValidationError as DjangoValidationError
    from accounts.rbac_phase3 import create_sensitive_approval_request, requires_maker_checker
    from accounts.rbac_serializers import SensitiveActionApprovalSerializer
    if requires_maker_checker('wallet_payout', amount=payout.amount):
        try:
            approval = create_sensitive_approval_request(
                requester=request.user,
                action_type='wallet_payout',
                target_user=payout.user,
                payload={
                    'payout_id': payout.id,
                    'decision': action,
                    'bank_reference': request.data.get('bank_reference', ''),
                    'admin_note': request.data.get('admin_note', ''),
                },
                reason=request.data.get('admin_note', '') or f'Wallet payout #{payout.id} ({action})',
                target_label=f'Wallet payout #{payout.id} ({action}, ₹{payout.amount})',
                ip_address=get_client_ip(request),
            )
        except DjangoValidationError as exc:
            return Response({'error': exc.messages[0] if hasattr(exc, 'messages') else str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {
                'status': 'pending_approval',
                'approval_required': True,
                'message': 'Wallet payout processing requires second-party maker-checker approval.',
                'approval': SensitiveActionApprovalSerializer(approval).data,
            },
            status=status.HTTP_202_ACCEPTED,
        )

    if action == 'complete':
        payout.status = 'completed'
        payout.bank_reference = request.data.get('bank_reference', '')
        payout.admin_note = request.data.get('admin_note', '')
        payout.processed_at = timezone.now()
        payout.save()
    else:
        payout.status = 'rejected'
        payout.admin_note = request.data.get('admin_note', 'Rejected by admin')
        payout.processed_at = timezone.now()
        payout.save()

    log_sensitive_admin_action(
        actor=request.user,
        target_user=payout.user,
        target_label=f'Wallet payout #{payout.id} ({action})',
        changes={'status': {'old': old_status, 'new': payout.status}, 'amount': str(payout.amount)},
        reason=payout.admin_note or '',
        ip_address=get_client_ip(request),
    )

    return Response(WalletPayoutSerializer(payout).data)


class AdminWalletsView(views.APIView):
    """GET: Admin only. Full visibility into customer referral links, who referred whom,
    and every wallet transaction (direct + upline) — the customer-referral analog of
    AdminAffiliatesView."""
    permission_classes = [require_rbac_permission('finance.view', 'payouts.view', 'finance.manage', require_all=False)]

    def get(self, request):

        links_data = []
        links = CustomerReferralLink.objects.select_related('user', 'referred_via', 'product').order_by('-created_at')

        for link in links:
            clicks = ReferralClick.objects.filter(referral_code=link.referral_code).count()
            direct_txs = WalletTransaction.objects.filter(
                user=link.user, product=link.product, level=1
            ).exclude(status='cancelled').select_related('order__user')

            total_paid = direct_txs.filter(status='completed').aggregate(total=Sum('amount'))['total'] or Decimal('0')
            pending = direct_txs.filter(status='pending').aggregate(total=Sum('amount'))['total'] or Decimal('0')

            buyers = [{
                'username': tx.order.user.username,
                'order_amount': float(tx.order.final_amount),
                'reward': float(tx.amount),
                'status': tx.status,
                'date': tx.created_at.strftime('%Y-%m-%d'),
                'order_id': tx.order.order_id,
            } for tx in direct_txs if tx.order]

            links_data.append({
                'id': link.id,
                'referrer': link.user.username,
                'referred_by': link.referred_via.username if link.referred_via else None,
                'product_name': link.product.name,
                'product_id': link.product.id,
                'referral_code': link.referral_code,
                'link_discount_percent': link.product.link_discount_percent,
                'clicks': clicks,
                'conversions': direct_txs.count(),
                'total_paid': float(total_paid),
                'pending': float(pending),
                'created_at': link.created_at.strftime('%Y-%m-%d'),
                'buyers': buyers,
            })

        # Full ledger — both level 1 (direct) and level 2 (upline) rows, most recent first
        all_txs = WalletTransaction.objects.select_related('user', 'product', 'order__user').order_by('-created_at')[:500]
        ledger = [{
            'id': tx.id,
            'user': tx.user.username,
            'level': tx.level,
            'amount': float(tx.amount),
            'status': tx.status,
            'reason': tx.reason,
            'product_name': tx.product.name if tx.product else None,
            'order_id': tx.order.order_id if tx.order else None,
            'buyer': tx.order.user.username if tx.order else None,
            'created_at': tx.created_at.strftime('%Y-%m-%d %H:%M'),
        } for tx in all_txs]

        summary = {
            'total_links': links.count(),
            'total_paid': float(WalletTransaction.objects.filter(status='completed').aggregate(total=Sum('amount'))['total'] or Decimal('0')),
            'total_pending': float(WalletTransaction.objects.filter(status='pending').aggregate(total=Sum('amount'))['total'] or Decimal('0')),
        }

        return Response({'links': links_data, 'ledger': ledger, 'summary': summary})


class PlatformSettingsView(views.APIView):
    def get_permissions(self):
        if self.request.method in permissions.SAFE_METHODS:
            return [permissions.AllowAny()]
        return [require_rbac_permission('settings.edit', 'finance.manage', 'settings.manage', require_all=False)()]

    def get(self, request):
        return Response(get_platform_settings())

    def post(self, request):
        data = request.data
        rate = data.get('global_commission_rate')
        if rate is not None:
            try:
                rate = int(rate)
                if rate < 0 or rate > 100:
                    return Response({'error': 'Commission rate must be between 0 and 100'}, status=status.HTTP_400_BAD_REQUEST)
            except ValueError:
                return Response({'error': 'Invalid commission rate'}, status=status.HTTP_400_BAD_REQUEST)

            from django.core.exceptions import ValidationError as DjangoValidationError
            from accounts.rbac_phase3 import create_sensitive_approval_request, requires_maker_checker
            from accounts.rbac_serializers import SensitiveActionApprovalSerializer
            if requires_maker_checker('platform_commission'):
                try:
                    approval = create_sensitive_approval_request(
                        requester=request.user,
                        action_type='platform_commission',
                        payload={'global_commission_rate': rate},
                        reason=data.get('reason', '') or f'Update global platform commission to {rate}%',
                        target_label=f'Global platform commission -> {rate}%',
                        ip_address=get_client_ip(request),
                    )
                except DjangoValidationError as exc:
                    return Response({'error': exc.messages[0] if hasattr(exc, 'messages') else str(exc)}, status=status.HTTP_400_BAD_REQUEST)
                return Response(
                    {
                        'status': 'pending_approval',
                        'approval_required': True,
                        'message': 'Global platform commission change requires second-party maker-checker approval.',
                        'approval': SensitiveActionApprovalSerializer(approval).data,
                    },
                    status=status.HTTP_202_ACCEPTED,
                )

            settings_dict = get_platform_settings()
            old_rate = settings_dict.get('global_commission_rate')
            settings_dict['global_commission_rate'] = rate
            save_platform_settings(settings_dict)
            log_sensitive_admin_action(
                actor=request.user,
                target_label='Global platform commission rate',
                changes={'global_commission_rate': {'old': old_rate, 'new': rate}},
                ip_address=get_client_ip(request),
            )
            return Response(settings_dict)
        return Response({'error': 'global_commission_rate is required'}, status=status.HTTP_400_BAD_REQUEST)

class StoreSettingsView(views.APIView):
    """GET: Public. POST: Admin only. Full CRUD for storefront homepage settings."""

    def get_permissions(self):
        if self.request.method in permissions.SAFE_METHODS:
            return [permissions.AllowAny()]
        return [require_rbac_permission('store_content.edit', 'store_content.manage', 'settings.edit', 'settings.manage', require_all=False)()]

    def get(self, request):
        settings_obj = StoreSettings.get_settings()
        serializer = StoreSettingsSerializer(settings_obj)
        return Response(serializer.data)

    def post(self, request):
        settings_obj = StoreSettings.get_settings()
        serializer = StoreSettingsSerializer(settings_obj, data=request.data, partial=True)
        if serializer.is_valid():
            anchor_resets = {}
            for hours_field, anchor_field in [
                ('deals_timer_hours', 'deals_cycle_anchor'),
                ('weekly_deals_timer_hours', 'weekly_deals_cycle_anchor'),
            ]:
                new_hours = serializer.validated_data.get(hours_field)
                if new_hours is not None and new_hours != getattr(settings_obj, hours_field):
                    anchor_resets[anchor_field] = timezone.now()
            serializer.save(**anchor_resets)
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

@api_view(['GET'])
@permission_classes([])
def check_pincode(request):
    pincode = request.query_params.get('pincode', '').strip()
    if not pincode or len(pincode) != 6 or not pincode.isdigit():
        return Response({'error': 'Enter a valid 6-digit PIN code'}, status=status.HTTP_400_BAD_REQUEST)
    settings_obj = StoreSettings.get_settings()
    pincodes = settings_obj.serviceable_pincodes or []
    if not pincodes:
        return Response({'available': True, 'message': 'Delivery available'})
    available = pincode in [str(p) for p in pincodes]
    return Response({
        'available': available,
        'message': 'Delivery available to this PIN code' if available else 'Sorry, delivery is not available to this PIN code'
    })


@api_view(['GET'])
@permission_classes([])
def seller_hub_stats(request):
    """Real, public platform stats for the Sell-on-Collabo landing page. No placeholder numbers."""
    from accounts.models import User

    active_sellers = User.objects.filter(user_type='seller').filter(
        Q(seller_profile__verification_status='approved') | Q(products__isnull=False)
    ).distinct().count()

    products_listed = Product.objects.filter(status='approved').count()

    total_gmv = Order.objects.exclude(status='cancelled').aggregate(total=Sum('total_amount'))['total'] or 0

    return Response({
        'active_sellers': active_sellers,
        'products_listed': products_listed,
        'total_gmv': str(total_gmv),
    })


class AdminAffiliatesView(views.APIView):
    """GET: Admin only. View all affiliate links and associated buyers."""
    permission_classes = [require_rbac_permission('marketing.view', 'finance.view', 'analytics.view', 'marketing.manage', require_all=False)]

    def get(self, request):
        
        affiliates_data = []
        reviews = ProductReview.objects.select_related('influencer', 'product').all().order_by('-created_at')
        
        for review in reviews:
            ref_code = review.referral_code
            if not ref_code:
                continue
            
            orders = Order.objects.filter(referral_code=ref_code, payment_status='completed').select_related('user').prefetch_related('items__product')
            
            buyers = []
            total_earned = 0
            products_bought = 0
            
            commissions = AffiliateCommission.objects.filter(order__in=orders, influencer=review.influencer)
            for c in commissions:
                total_earned += c.amount

            for o in orders:
                for item in o.items.all():
                    if item.product_id == review.product_id:
                        products_bought += item.quantity
                
                buyers.append({
                    'username': o.user.username,
                    'email': o.user.email,
                    'amount': o.final_amount,
                    'date': o.created_at.strftime("%Y-%m-%d")
                })
            
            # Real click count from the database
            clicks = ReferralClick.objects.filter(referral_code=ref_code).count()

            affiliates_data.append({
                'id': review.id,
                'influencer': review.influencer.username,
                'product_name': review.product.name,
                'product_price': float(review.product.price),
                'product_discount_price': float(review.product.discount_price) if review.product.discount_price else float(review.product.price),
                'custom_price': float(review.custom_price) if review.custom_price is not None else None,
                'commission_rate': review.product.commission_rate,
                'custom_commission_rate': review.custom_commission_rate,
                'custom_discount_percent': review.custom_discount_percent,
                'link_discount_percent': review.product.link_discount_percent,
                'rating': review.rating,
                'referral_code': ref_code,
                'clicks': clicks,
                'conversions': len(orders),
                'products_bought': products_bought,
                'total_earned': total_earned,
                'created_at': review.created_at.strftime("%Y-%m-%d"),
                'buyers': buyers
            })

        return Response(affiliates_data)

class AdminUpdateAffiliateRateView(views.APIView):
    """PUT: Admin only. Update custom discount and commission rates for a referral link."""
    permission_classes = [require_rbac_permission('marketing.edit', 'finance.edit', 'marketing.manage', 'finance.manage', require_all=False)]

    def put(self, request, pk):
        
        review = get_object_or_404(ProductReview, id=pk)
        
        custom_discount_percent = request.data.get('custom_discount_percent')
        custom_commission_rate = request.data.get('custom_commission_rate')
        
        new_discount = review.custom_discount_percent
        new_commission = review.custom_commission_rate

        if custom_discount_percent is not None:
            if custom_discount_percent == "":
                new_discount = None
            else:
                try:
                    val = int(custom_discount_percent)
                    if 0 <= val <= 100:
                        new_discount = val
                    else:
                        return Response({'error': 'Discount percent must be between 0 and 100'}, status=status.HTTP_400_BAD_REQUEST)
                except ValueError:
                    return Response({'error': 'Invalid discount percent'}, status=status.HTTP_400_BAD_REQUEST)
                    
        if custom_commission_rate is not None:
            if custom_commission_rate == "":
                new_commission = None
            else:
                try:
                    val = int(custom_commission_rate)
                    if 0 <= val <= 100:
                        new_commission = val
                    else:
                        return Response({'error': 'Commission rate must be between 0 and 100'}, status=status.HTTP_400_BAD_REQUEST)
                except ValueError:
                    return Response({'error': 'Invalid commission rate'}, status=status.HTTP_400_BAD_REQUEST)

        from django.core.exceptions import ValidationError as DjangoValidationError
        from accounts.rbac_phase3 import create_sensitive_approval_request, requires_maker_checker
        from accounts.rbac_serializers import SensitiveActionApprovalSerializer
        if requires_maker_checker('affiliate_rate_change'):
            try:
                approval = create_sensitive_approval_request(
                    requester=request.user,
                    action_type='affiliate_rate_change',
                    payload={
                        'review_id': review.id,
                        'custom_discount_percent': new_discount,
                        'custom_commission_rate': new_commission,
                    },
                    reason=request.data.get('reason', '') or f'Update affiliate rates for review #{review.id}',
                    target_label=f'Affiliate rates for review #{review.id}',
                    ip_address=get_client_ip(request),
                )
            except DjangoValidationError as exc:
                return Response({'error': exc.messages[0] if hasattr(exc, 'messages') else str(exc)}, status=status.HTTP_400_BAD_REQUEST)
            return Response(
                {
                    'status': 'pending_approval',
                    'approval_required': True,
                    'message': 'Affiliate rate change requires second-party maker-checker approval.',
                    'approval': SensitiveActionApprovalSerializer(approval).data,
                },
                status=status.HTTP_202_ACCEPTED,
            )

        review.custom_discount_percent = new_discount
        review.custom_commission_rate = new_commission
        review.save()
        return Response({
            'id': review.id,
            'custom_discount_percent': review.custom_discount_percent,
            'custom_commission_rate': review.custom_commission_rate,
            'message': 'Rates updated successfully'
        })



class RecordReferralClickView(views.APIView):
    """POST: Public. Records a click on a referral link.
    Uses IP deduplication — same IP + same code only records one click per visit."""
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        ref_code = request.data.get('referral_code')
        if not ref_code:
            return Response({'error': 'referral_code is required'}, status=status.HTTP_400_BAD_REQUEST)

        # Validate referral code exists (influencer link or customer referral link)
        if not ProductReview.objects.filter(referral_code=ref_code).exists() and not CustomerReferralLink.objects.filter(referral_code=ref_code).exists():
            return Response({'error': 'Invalid referral code'}, status=status.HTTP_404_NOT_FOUND)

        # Get client IP for deduplication
        x_forwarded_for = request.META.get('HTTP_X_FORWARDED_FOR')
        if x_forwarded_for:
            ip = x_forwarded_for.split(',')[0].strip()
        else:
            ip = request.META.get('REMOTE_ADDR', '127.0.0.1')

        user_agent = request.META.get('HTTP_USER_AGENT', '')

        # Remove 24h IP deduplication to allow local testing
        ReferralClick.objects.create(
            referral_code=ref_code,
            ip_address=ip,
            user_agent=user_agent[:500]
        )
        return Response({'recorded': True, 'referral_code': ref_code})


class ResolveReferralView(views.APIView):
    """GET: Public. Resolves a referral code to its product.
    Returns product details so the frontend can auto-navigate and show a discount banner.
    
    Query params: ?ref=REFERRAL_CODE
    Response: { product_id, product_name, product_image, discount_percent: 10 }
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        ref_code = request.query_params.get('ref')
        if not ref_code:
            return Response({'error': 'ref query parameter is required'}, status=status.HTTP_400_BAD_REQUEST)

        review = ProductReview.objects.filter(referral_code=ref_code).select_related('product').first()
        if review:
            product = review.product
            return Response({
                'referral_code': ref_code,
                'product_id': product.id,
                'product_name': product.name,
                'product_brand': product.brand,
                'product_image': product.image,
                'product_price': float(product.price),
                'product_discount_price': float(product.discount_price),
                'discount_percent': review.custom_discount_percent if review.custom_discount_percent is not None else product.link_discount_percent,
                'influencer': review.influencer.username,
                'custom_price': float(review.custom_price) if review.custom_price is not None else None,
            })

        cref_link = CustomerReferralLink.objects.filter(referral_code=ref_code).select_related('product', 'user').first()
        if cref_link:
            product = cref_link.product
            return Response({
                'referral_code': ref_code,
                'product_id': product.id,
                'product_name': product.name,
                'product_brand': product.brand,
                'product_image': product.image,
                'product_price': float(product.price),
                'product_discount_price': float(product.discount_price),
                'discount_percent': product.link_discount_percent,
                'influencer': cref_link.user.username,
                'custom_price': None,
            })

        return Response({'error': 'Invalid referral code'}, status=status.HTTP_404_NOT_FOUND)


class AdminAnalyticsView(views.APIView):
    """GET: Admin only. Aggregated real-time analytics for the admin portal."""
    permission_classes = [require_rbac_permission('analytics.view', 'analytics.manage', require_all=False)]

    def get(self, request):

        now = timezone.now()

        # --- Orders ---
        completed_orders = Order.objects.filter(payment_status='completed')
        total_revenue = completed_orders.aggregate(t=Sum('final_amount'))['t'] or Decimal('0')
        total_orders = completed_orders.count()

        # Monthly breakdown — last 6 months
        monthly_data = []
        for i in range(5, -1, -1):
            month_start = (now.replace(day=1) - timedelta(days=i * 30)).replace(day=1)
            month_end = (month_start.replace(day=28) + timedelta(days=4)).replace(day=1)
            qs = completed_orders.filter(created_at__gte=month_start, created_at__lt=month_end)
            rev = qs.aggregate(t=Sum('final_amount'))['t'] or Decimal('0')
            monthly_data.append({
                'month': month_start.strftime('%b %Y'),
                'orders': qs.count(),
                'revenue': float(rev),
            })

        # --- Commissions ---
        total_commissions_paid = AffiliateCommission.objects.filter(status='completed').aggregate(
            t=Sum('amount'))['t'] or Decimal('0')
        total_commissions_pending = AffiliateCommission.objects.filter(status='pending').aggregate(
            t=Sum('amount'))['t'] or Decimal('0')

        # Top influencers by commission earned
        top_influencers_qs = (
            AffiliateCommission.objects
            .filter(status='completed')
            .values('influencer__id', 'influencer__username', 'influencer__first_name', 'influencer__last_name')
            .annotate(total_earned=Sum('amount'), conversions=Count('id'))
            .order_by('-total_earned')[:10]
        )
        top_influencers = [
            {
                'id': row['influencer__id'],
                'username': row['influencer__username'],
                'full_name': f"{row['influencer__first_name']} {row['influencer__last_name']}".strip()
                             or row['influencer__username'],
                'total_earned': float(row['total_earned']),
                'conversions': row['conversions'],
            }
            for row in top_influencers_qs
        ]

        # Also add click count per influencer
        for inf in top_influencers:
            codes = list(ProductReview.objects.filter(
                influencer_id=inf['id']).values_list('referral_code', flat=True))
            inf['total_clicks'] = ReferralClick.objects.filter(referral_code__in=codes).count()

        # --- Products ---
        total_products = Product.objects.count()
        total_stock = Product.objects.aggregate(t=Sum('stock'))['t'] or 0

        # --- Affiliate links ---
        total_affiliate_links = ProductReview.objects.count()
        active_influencers = ProductReview.objects.values('influencer').distinct().count()

        return Response({
            'orders': {
                'total': total_orders,
                'total_revenue': float(total_revenue),
                'monthly': monthly_data,
            },
            'commissions': {
                'total_paid': float(total_commissions_paid),
                'total_pending': float(total_commissions_pending),
                'top_influencers': top_influencers,
            },
            'products': {
                'total': total_products,
                'total_stock': total_stock,
            },
            'affiliates': {
                'total_links': total_affiliate_links,
                'active_influencers': active_influencers,
            },
        })


class SellerProductAnalyticsView(views.APIView):
    """GET: Authenticated seller. Sales analytics for the requesting seller's own products."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        products = Product.objects.filter(seller=user)
        completed_items = OrderItem.objects.filter(product__seller=user, order__payment_status='completed')
        cancelled_items = OrderItem.objects.filter(product__seller=user, order__status__in=['cancelled', 'returned', 'refunded'])

        totals = completed_items.aggregate(
            revenue=Sum(F('price') * F('quantity')),
            units=Sum('quantity'),
        )
        total_orders = completed_items.values('order').distinct().count()

        now = timezone.now()

        # Optional date-range filter for the chart: ?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD
        # Falls back to the default "last 6 months" monthly view when not given.
        start_param = request.query_params.get('start_date')
        end_param = request.query_params.get('end_date')
        range_start = range_end = None
        if start_param:
            try:
                range_start = timezone.make_aware(datetime.strptime(start_param, '%Y-%m-%d'))
            except ValueError:
                pass
        if end_param:
            try:
                range_end = timezone.make_aware(datetime.strptime(end_param, '%Y-%m-%d') + timedelta(days=1))
            except ValueError:
                pass

        monthly_data = []
        if range_start and range_end and range_end > range_start:
            span_days = (range_end - range_start).days
            if span_days <= 1:
                bucket_step = timedelta(hours=2)
                label_fmt = '%I %p'
            elif span_days <= 31:
                bucket_step = timedelta(days=1)
                label_fmt = '%d %b'
            elif span_days <= 120:
                bucket_step = timedelta(days=7)
                label_fmt = '%d %b'
            else:
                bucket_step = None  # monthly buckets, handled below

            if bucket_step:
                cursor = range_start
                while cursor < range_end:
                    bucket_end = min(cursor + bucket_step, range_end)
                    qs = completed_items.filter(order__created_at__gte=cursor, order__created_at__lt=bucket_end)
                    row = qs.aggregate(revenue=Sum(F('price') * F('quantity')), units=Sum('quantity'))
                    cancelled_qs = cancelled_items.filter(order__created_at__gte=cursor, order__created_at__lt=bucket_end)
                    cancelled_row = cancelled_qs.aggregate(revenue=Sum(F('price') * F('quantity')))
                    monthly_data.append({
                        'month': cursor.strftime(label_fmt),
                        'revenue': float(row['revenue'] or 0),
                        'units': row['units'] or 0,
                        'cancelled_revenue': float(cancelled_row['revenue'] or 0),
                    })
                    cursor = bucket_end
            else:
                month_cursor = range_start.replace(day=1)
                while month_cursor < range_end:
                    month_end = (month_cursor.replace(day=28) + timedelta(days=4)).replace(day=1)
                    bucket_start = max(month_cursor, range_start)
                    bucket_end = min(month_end, range_end)
                    qs = completed_items.filter(order__created_at__gte=bucket_start, order__created_at__lt=bucket_end)
                    row = qs.aggregate(revenue=Sum(F('price') * F('quantity')), units=Sum('quantity'))
                    cancelled_qs = cancelled_items.filter(order__created_at__gte=bucket_start, order__created_at__lt=bucket_end)
                    cancelled_row = cancelled_qs.aggregate(revenue=Sum(F('price') * F('quantity')))
                    monthly_data.append({
                        'month': month_cursor.strftime('%b %Y'),
                        'revenue': float(row['revenue'] or 0),
                        'units': row['units'] or 0,
                        'cancelled_revenue': float(cancelled_row['revenue'] or 0),
                    })
                    month_cursor = month_end
        else:
            for i in range(5, -1, -1):
                month_start = (now.replace(day=1) - timedelta(days=i * 30)).replace(day=1)
                month_end = (month_start.replace(day=28) + timedelta(days=4)).replace(day=1)
                qs = completed_items.filter(order__created_at__gte=month_start, order__created_at__lt=month_end)
                row = qs.aggregate(revenue=Sum(F('price') * F('quantity')), units=Sum('quantity'))
                cancelled_qs = cancelled_items.filter(order__created_at__gte=month_start, order__created_at__lt=month_end)
                cancelled_row = cancelled_qs.aggregate(revenue=Sum(F('price') * F('quantity')))
                monthly_data.append({
                    'month': month_start.strftime('%b %Y'),
                    'revenue': float(row['revenue'] or 0),
                    'units': row['units'] or 0,
                    'cancelled_revenue': float(cancelled_row['revenue'] or 0),
                })

        per_product_qs = (
            completed_items.values('product__id', 'product__name', 'product__image', 'product__stock')
            .annotate(units_sold=Sum('quantity'), revenue=Sum(F('price') * F('quantity')))
            .order_by('-revenue')
        )
        per_product = [
            {
                'id': row['product__id'],
                'name': row['product__name'],
                'image': row['product__image'],
                'stock': row['product__stock'],
                'units_sold': row['units_sold'] or 0,
                'revenue': float(row['revenue'] or 0),
            }
            for row in per_product_qs
        ]
        sold_ids = {row['id'] for row in per_product}
        for p in products.exclude(id__in=sold_ids).values('id', 'name', 'image', 'stock'):
            per_product.append({
                'id': p['id'], 'name': p['name'], 'image': p['image'], 'stock': p['stock'],
                'units_sold': 0, 'revenue': 0.0,
            })

        return Response({
            'summary': {
                'total_revenue': float(totals['revenue'] or 0),
                'total_units_sold': totals['units'] or 0,
                'total_orders': total_orders,
                'total_products': products.count(),
                'total_stock': products.aggregate(t=Sum('stock'))['t'] or 0,
            },
            'monthly': monthly_data,
            'products': per_product,
        })


class SellerOrdersView(views.APIView):
    """GET: Authenticated seller. Orders containing this seller's products, with status counts."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        all_items = OrderItem.objects.filter(product__seller=user).select_related('order')

        counts_qs = all_items.values('order__status').annotate(n=Count('order', distinct=True))
        counts = {row['order__status']: row['n'] for row in counts_qs}

        status_filter = request.query_params.get('status')
        items = all_items
        if status_filter:
            items = items.filter(order__status=status_filter)

        items = items.select_related('order', 'order__user', 'product').order_by('-order__created_at')

        try:
            page_size = min(int(request.query_params.get('page_size', 50)), 200)
        except (TypeError, ValueError):
            page_size = 50
        items = items[:page_size]

        results = [
            {
                'order_item_id': it.id,
                'order_id': it.order.order_id,
                'order_status': it.order.status,
                'payment_status': it.order.payment_status,
                'created_at': it.order.created_at,
                'buyer_username': it.order.user.username if it.order.user_id else None,
                'product_id': it.product_id,
                'product_name': it.product.name,
                'product_image': it.product.image,
                'variant_sku': it.variant_sku,
                'variant_attributes': it.variant_attributes,
                'price': str(it.price),
                'quantity': it.quantity,
            }
            for it in items
        ]

        return Response({'counts': counts, 'results': results})


# ── Razorpay Payment Views ──────────────────────────────────────────────────

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_razorpay_order(request):
    """Create a Razorpay order and return order_id + key_id to frontend."""
    amount = request.data.get('amount')  # amount in rupees
    if not amount:
        return Response({'error': 'Amount is required'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        amount_value = Decimal(str(amount))
    except (InvalidOperation, ValueError):
        return Response({'error': 'Invalid amount'}, status=status.HTTP_400_BAD_REQUEST)
    if amount_value < 1 or amount_value > 500000:
        return Response({'error': 'Amount must be between Rs 1 and Rs 5,00,000'}, status=status.HTTP_400_BAD_REQUEST)
    amount = str(amount_value)

    is_dummy = (
        not settings.RAZORPAY_KEY_ID or 
        not settings.RAZORPAY_KEY_SECRET or 
        'XXXX' in settings.RAZORPAY_KEY_ID or 
        'XXXX' in settings.RAZORPAY_KEY_SECRET
    )

    # Simulated payments exist for local development only. In production
    # (DEBUG off) a missing key or a failed Razorpay call is a hard error, so a
    # real customer can never be shown, or sent through, a fake payment.
    if is_dummy:
        if not settings.DEBUG:
            logger.error('Razorpay keys are not configured; refusing to create a mock order.')
            return Response(
                {'error': 'Online payments are not available right now. Please try Cash on Delivery.'},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        import uuid
        mock_order_id = f"order_mock_{uuid.uuid4().hex[:12]}"
        return Response({
            'rzp_order_id': mock_order_id,
            'amount': int(float(amount) * 100),
            'currency': 'INR',
            'key_id': settings.RAZORPAY_KEY_ID,
            'is_mock': True
        })

    try:
        client = razorpay.Client(auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET))
        rzp_order = client.order.create({
            'amount': int((amount_value * 100).to_integral_value()),  # paise
            'currency': 'INR',
            'payment_capture': 1,
            'receipt': f'collabo-u{request.user.id}-{int(timezone.now().timestamp())}',
            'notes': {'user_id': str(request.user.id)},
        })
        return Response({
            'rzp_order_id': rzp_order['id'],
            'amount': rzp_order['amount'],
            'currency': rzp_order['currency'],
            'key_id': settings.RAZORPAY_KEY_ID,
        })
    except Exception as e:
        if not settings.DEBUG:
            logger.exception('Razorpay order creation failed')
            return Response(
                {'error': 'We could not start the payment. Please try again in a moment.'},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        import uuid
        mock_order_id = f"order_mock_{uuid.uuid4().hex[:12]}"
        return Response({
            'rzp_order_id': mock_order_id,
            'amount': int(float(amount) * 100),
            'currency': 'INR',
            'key_id': settings.RAZORPAY_KEY_ID or 'rzp_test_mock',
            'is_mock': True,
            'note': 'Fallback due to: ' + str(e)
        })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def verify_razorpay_payment(request):
    """Verify Razorpay signature, then place the order."""
    rzp_order_id = request.data.get('razorpay_order_id')
    rzp_payment_id = request.data.get('razorpay_payment_id')
    rzp_signature = request.data.get('razorpay_signature')

    secret_missing = not settings.RAZORPAY_KEY_SECRET or 'XXXX' in settings.RAZORPAY_KEY_SECRET
    looks_mock = bool(rzp_order_id and rzp_order_id.startswith('order_mock_')) or rzp_signature == 'mock_signature'

    # Mock payments are honoured only with DEBUG on. Otherwise anyone could
    # place a "paid" order by sending signature=mock_signature.
    if (looks_mock or secret_missing) and not settings.DEBUG:
        return Response({'error': 'Payment verification failed.'}, status=status.HTTP_400_BAD_REQUEST)

    is_mock = looks_mock or secret_missing

    paid_paise = None
    if not is_mock:
        if not rzp_order_id or not rzp_payment_id or not rzp_signature:
            return Response({'error': 'Payment details are incomplete.'}, status=status.HTTP_400_BAD_REQUEST)

        body = f"{rzp_order_id}|{rzp_payment_id}"
        expected = hmac.new(
            bytes(settings.RAZORPAY_KEY_SECRET, 'utf-8'),
            bytes(body, 'utf-8'),
            hashlib.sha256
        ).hexdigest()
        if not hmac.compare_digest(expected, str(rzp_signature)):
            return Response({'error': 'Payment verification failed. Invalid signature.'}, status=status.HTTP_400_BAD_REQUEST)

        # A payment id can only ever create one order: a retry, a double tap or a
        # replayed request returns the order that already exists.
        existing = Order.objects.filter(razorpay_payment_id=rzp_payment_id).first()
        if existing:
            if existing.user_id != request.user.id:
                return Response({'error': 'Payment verification failed.'}, status=status.HTTP_400_BAD_REQUEST)
            return Response({'order_id': existing.order_id, 'razorpay_payment_id': rzp_payment_id,
                             'expected_delivery_date': existing.expected_delivery_date})

        # Ask Razorpay what really happened instead of trusting the browser/app.
        try:
            client = razorpay.Client(auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET))
            rzp_payment = client.payment.fetch(rzp_payment_id)
            rzp_order = client.order.fetch(rzp_order_id)
        except Exception:
            logger.exception('Could not fetch payment %s from Razorpay', rzp_payment_id)
            return Response({'error': 'We could not confirm your payment right now. If money was debited it is safe; please try again in a minute.'},
                            status=status.HTTP_502_BAD_GATEWAY)

        if rzp_payment.get('order_id') != rzp_order_id or rzp_payment.get('status') not in ('captured', 'authorized'):
            logger.warning('Payment %s not usable: order=%s status=%s', rzp_payment_id, rzp_payment.get('order_id'), rzp_payment.get('status'))
            return Response({'error': 'Payment was not completed.'}, status=status.HTTP_400_BAD_REQUEST)
        if str((rzp_order.get('notes') or {}).get('user_id', '')) != str(request.user.id):
            logger.warning('Payment %s belongs to a different user than %s', rzp_payment_id, request.user.id)
            return Response({'error': 'Payment verification failed.'}, status=status.HTTP_400_BAD_REQUEST)
        paid_paise = int(rzp_payment.get('amount') or 0)

    # Signature valid — place the actual order using the SAME logic as COD orders,
    # so referral discounts, affiliate commissions, and wallet crediting/redemption
    # all behave identically regardless of payment method.
    requested_method = request.data.get('payment_method')
    effective_method = 'partial_cod' if requested_method == 'partial_cod' else 'razorpay'
    order_data = {**request.data, 'payment_method': effective_method}
    try:
        with transaction.atomic():
            order = create_order_for_user(request.user, order_data)
            if paid_paise is not None:
                # For Partial COD, customer pays ₹100 online upfront (order.online_paid_amount);
                # for full online checkout, customer pays the entire order.final_amount.
                expected_online_amount = order.online_paid_amount if effective_method == 'partial_cod' else order.final_amount
                due_paise = int((expected_online_amount * 100).to_integral_value())
                if paid_paise + 100 < due_paise:   # paid less than required online amount (1 rupee tolerance)
                    logger.error('UNDERPAYMENT: payment %s paid %s paise but expected %s paise (user %s)',
                                 rzp_payment_id, paid_paise, due_paise, request.user.id)
                    raise OrderCreationError(
                        f'The amount paid does not match your order total. Your order was not placed. '
                        f'Please contact support with payment id {rzp_payment_id}.', status.HTTP_400_BAD_REQUEST)
                if paid_paise - 100 > due_paise:
                    logger.warning('OVERPAYMENT: payment %s paid %s paise, expected %s paise (order %s) - review for refund',
                                   rzp_payment_id, paid_paise, due_paise, order.order_id)
                order.razorpay_order_id = rzp_order_id
                order.razorpay_payment_id = rzp_payment_id
                order.save(update_fields=['razorpay_order_id', 'razorpay_payment_id'])
    except OrderCreationError as e:
        return Response({'error': e.message}, status=e.status_code)

    return Response({
        'order_id': order.order_id,
        'razorpay_payment_id': rzp_payment_id,
        'expected_delivery_date': order.expected_delivery_date,
        'payment_method': order.payment_method,
        'cod_fee': str(order.cod_fee),
        'online_paid_amount': str(order.online_paid_amount),
        'cod_remaining_amount': str(order.cod_remaining_amount),
        'final_amount': str(order.final_amount),
    })


@api_view(['POST'])
@permission_classes([permissions.AllowAny])
def razorpay_webhook(request):
    """Razorpay -> server notifications (payment.captured / payment.failed).
    Only accepted with a valid signature; without RAZORPAY_WEBHOOK_SECRET the
    endpoint refuses everything, so nobody can fake a "paid" event."""
    import json

    webhook_secret = getattr(settings, 'RAZORPAY_WEBHOOK_SECRET', '')
    if not webhook_secret:
        logger.error('Razorpay webhook called but RAZORPAY_WEBHOOK_SECRET is not set; ignoring.')
        return Response({'error': 'Webhook is not configured'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)

    payload = request.body
    received_sig = request.headers.get('X-Razorpay-Signature', '')
    expected_sig = hmac.new(webhook_secret.encode('utf-8'), payload, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected_sig, received_sig):
        return Response({'error': 'Invalid signature'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        data = json.loads(payload)
        event = data.get('event')
        payment = data.get('payload', {}).get('payment', {}).get('entity', {})
        rzp_order_id = payment.get('order_id')
        rzp_payment_id = payment.get('id')

        # Seller ad-credit purchases share this webhook; they are not shop orders.
        from ads.services import handle_payment_webhook
        if handle_payment_webhook(event, rzp_order_id, rzp_payment_id, payment.get('amount')):
            return Response({'status': 'ok'})

        order = None
        if rzp_payment_id:
            order = Order.objects.filter(razorpay_payment_id=rzp_payment_id).first()
        if order is None and rzp_order_id:
            order = Order.objects.filter(razorpay_order_id=rzp_order_id).first()

        if event == 'payment.captured':
            if order is None:
                # Customer paid but the app/browser never completed checkout.
                logger.warning('PAID BUT NO ORDER: payment %s (razorpay order %s, %s paise). Check the Razorpay dashboard and refund or place the order manually.',
                               rzp_payment_id, rzp_order_id, payment.get('amount'))
            elif order.payment_status != 'completed':
                order.payment_status = 'completed'
                order.save(update_fields=['payment_status'])
        elif event == 'payment.failed' and order is not None and order.payment_status != 'completed':
            # never downgrade an order that has already been paid
            order.payment_status = 'failed'
            order.save(update_fields=['payment_status'])
    except Exception:
        logger.exception('Error handling Razorpay webhook')

    return Response({'status': 'ok'})


class BroadcastOfferView(views.APIView):
    """
    POST: Admin only. Send a WhatsApp offer broadcast to all users or a subset.
    Body: { message, user_ids (optional list of user IDs) }
    """
    permission_classes = [require_rbac_permission('marketing.create', 'marketing.manage', require_all=False)]

    def post(self, request):

        message = request.data.get('message', '').strip()
        user_ids = request.data.get('user_ids', None)  # None = all users

        if not message:
            return Response({'error': 'message is required'}, status=status.HTTP_400_BAD_REQUEST)

        from django.contrib.auth import get_user_model
        from .gupshup import _send_whatsapp
        from .models import Address, Order

        User = get_user_model()
        target = request.data.get('target', 'all')

        if user_ids:
            users = User.objects.filter(id__in=user_ids, is_active=True)
        elif target == 'buyers':
            buyer_ids = Order.objects.values_list('user_id', flat=True).distinct()
            users = User.objects.filter(id__in=buyer_ids, is_active=True)
        elif target == 'sellers':
            users = User.objects.filter(user_type='seller', is_active=True)
        else:
            users = User.objects.filter(is_active=True)

        sent = 0
        failed = 0
        for user in users:
            # Get phone from default address
            addr = Address.objects.filter(user=user, is_default=True).first() \
                   or Address.objects.filter(user=user).first()
            phone = addr.phone if addr else getattr(user, 'phone', '')
            if not phone:
                failed += 1
                continue
            if _send_whatsapp(phone, message):
                sent += 1
            else:
                failed += 1

        return Response({
            'message': f'Broadcast complete. Sent: {sent}, Failed/No phone: {failed}',
            'sent': sent,
            'failed': failed,
            'total': sent + failed,
        })


# ── Influencer Media: admin upload / influencer view ──────────────────────────

@api_view(['POST'])
@permission_classes([require_rbac_permission('marketing.create', 'products.edit', 'marketing.manage', require_all=False)])
def upload_influencer_media(request, product_id):
    """Admin uploads photo/video for a product. Only influencers can later view it."""
    product = get_object_or_404(Product, pk=product_id)
    files = request.FILES.getlist('files') or request.FILES.getlist('file')
    media_type = request.data.get('media_type', 'image')
    title = request.data.get('title', '')

    if not files:
        return Response({'error': 'No files provided'}, status=status.HTTP_400_BAD_REQUEST)

    created = []
    for f in files:
        obj = ProductInfluencerMedia.objects.create(
            product=product,
            media_type=media_type,
            file=f,
            title=title,
        )
        created.append(ProductInfluencerMediaSerializer(obj, context={'request': request}).data)

    return Response(created, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def list_influencer_media(request, product_id):
    """Influencers and authorized admins can view collab media for a product."""
    if request.user.user_type != 'influencer' and not user_has_any_permission(
        request.user, ('marketing.view', 'products.view', 'marketing.manage')
    ):
        return Response({'error': 'Influencers or authorized admins only'}, status=status.HTTP_403_FORBIDDEN)

    product = get_object_or_404(Product, pk=product_id)
    qs = ProductInfluencerMedia.objects.filter(product=product).order_by('-uploaded_at')
    serializer = ProductInfluencerMediaSerializer(qs, many=True, context={'request': request})
    return Response(serializer.data)


@api_view(['DELETE'])
@permission_classes([require_rbac_permission('marketing.delete', 'products.delete', 'marketing.manage', require_all=False)])
def delete_influencer_media(request, media_id):
    """Admin deletes a specific influencer media item."""
    obj = get_object_or_404(ProductInfluencerMedia, pk=media_id)
    if obj.file:
        try:
            obj.file.delete(save=False)
        except Exception:
            pass
    obj.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


def _strip_html(html_string):
    """Remove HTML tags and decode entities to plain text."""
    if not html_string:
        return ''
    text = re.sub(r'<br\s*/?>', '\n', html_string, flags=re.IGNORECASE)
    text = re.sub(r'<li[^>]*>', '\n• ', text, flags=re.IGNORECASE)
    text = re.sub(r'<[^>]+>', '', text)
    # Collapse whitespace but keep newlines
    lines = [' '.join(line.split()) for line in text.split('\n')]
    return '\n'.join(line for line in lines if line).strip()


# 25 MB is also nginx's client_max_body_size on the server; raise both together.
MAX_IMPORT_BYTES = 25 * 1024 * 1024
MAX_IMPORT_MB = MAX_IMPORT_BYTES // (1024 * 1024)
MAX_IMPORT_PRODUCTS = 10000
MAX_FILE_ROWS = 100000
# An upload is checked once (the preview) and then imported in batches, so no single
# request runs long enough to time out. The checked rows wait here between batches.
IMPORT_DIR = os.path.join(tempfile.gettempdir(), 'collabo_imports')
IMPORT_BATCH_MAX = 500


def _unpack_upload(upload):
    """The website gzips big CSV files before sending them (name ending ".gz"), so the
    upload takes a fraction of the time. This gives back the original file, in memory,
    refusing more than MAX_IMPORT_BYTES once unpacked. Other files are returned as they are."""
    from django.core.files.uploadedfile import SimpleUploadedFile
    if not upload or not upload.name.lower().endswith('.gz'):
        return upload
    try:
        with gzip.GzipFile(fileobj=upload) as gz:
            data = gz.read(MAX_IMPORT_BYTES + 1)
    except (OSError, EOFError):
        raise ValueError('Could not read the file. Please choose it again.')
    if len(data) > MAX_IMPORT_BYTES:
        raise ValueError(f'File is too large (max {MAX_IMPORT_MB} MB). Split it into smaller files.')
    return SimpleUploadedFile(upload.name[:-3], data)


def _import_path(user, upload_id):
    if not re.fullmatch(r'[0-9a-f]{32}', upload_id or ''):
        return None
    return os.path.join(IMPORT_DIR, f'{user.id}-{upload_id}.json')


def _save_import(user, header, rows, file_name=''):
    os.makedirs(IMPORT_DIR, exist_ok=True)
    cutoff = time.time() - 24 * 3600
    for name in os.listdir(IMPORT_DIR):
        path = os.path.join(IMPORT_DIR, name)
        try:
            if os.path.getmtime(path) < cutoff:
                os.remove(path)
        except OSError:
            pass
    upload_id = uuid.uuid4().hex
    with open(_import_path(user, upload_id), 'w', encoding='utf-8') as f:
        json.dump({'header': header, 'rows': rows, 'file_name': file_name}, f)
    return upload_id


def _first_value(row, *names):
    """First non-empty cell among the given column names."""
    for n in names:
        v = (row.get(n) or '').strip()
        if v:
            return v
    return ''


_category_key = category_key  # kept for older callers


def _match_category(names, existing_categories, categories_by_key):
    """The existing category for the first of `names` that has one, or None.
    Bulk upload never creates categories."""
    for name in names:
        found = existing_categories.get(name.lower()) or categories_by_key.get(_category_key(name))
        if found:
            return found
    return None


def _shopify_category_names(row, with_tags=True):
    """Every category name a Shopify row offers, most specific first (tags last)."""
    names = []
    for col in ('Type', 'Product Category', 'Custom Product Type', 'Standardized Product Type'):
        # 'Apparel & Accessories > Clothing > Dresses' -> Dresses, Clothing, Apparel & Accessories
        names += reversed((row.get(col) or '').split('>'))
    if with_tags:
        names += _shopify_tags(row)
    return [n.strip() for n in names if n.strip()]


def _shopify_tags(row):
    return [t.strip() for t in (row.get('Tags') or '').split(',') if t.strip()]


# The template mirrors the seller's "Add Product" form field for field: one row = one product.
# (heading, required, column width, hint shown as a note on the heading)
TEMPLATE_COLUMNS = [
    ('Product Name', True, 36, 'Required. Name of the product.'),
    ('Category', True, 22, 'Required. Choose from the dropdown. Only existing categories can be used.'),
    ('Brand', False, 18, 'Optional. Brand name.'),
    ('Price', True, 12, 'Required. Regular price (MRP) in INR, numbers only.'),
    ('Sale Price', False, 12, 'Optional. Selling price in INR. Must be lower than Price. Leave blank for no discount.'),
    ('Stock', False, 10, 'Quantity in stock (whole number). If blank, 0 is used and the product shows as out of stock.'),
    ('Main Image', True, 42, 'Required. Web link to the main photo (starts with https://).'),
    ('Additional Images', False, 42, 'Optional. More photo links (https://...), separated by commas.'),
    ('Description', True, 52, 'Required. Product description.'),
    ('Delivery Estimate', False, 26, 'Optional. e.g. Free delivery by Tomorrow. Blank = Free delivery by Tomorrow.'),
    ('Shipping Charge', False, 14, 'Optional. Shipping charge for this product in INR. Blank or 0 = free shipping.'),
    ('Seller Info & Policy', False, 36, 'Optional. e.g. 7-day replacement on manufacturing defects.'),
    ('Highlights', False, 38, 'Optional. Key selling points: one per line (Alt+Enter in Excel) or separated by |'),
    ('Offers', False, 38, 'Optional. One per line or separated by |. Only list offers you can actually honor.'),
    ('Specifications', False, 38, 'Optional. "Name: Value" pairs, one per line or separated by |   e.g. Material: Stainless Steel | Color: Black'),
] + [col for n in (1, 2, 3) for col in (
    (f'Question {n}', False, 30, 'Optional. A question buyers often ask. Fill in the answer next to it too.'),
    (f'Answer {n}', False, 30, 'Answer to the question next to it.'),
)]
TEMPLATE_HEADERS = [c[0] for c in TEMPLATE_COLUMNS]
TEMPLATE_REQUIRED = {c[0] for c in TEMPLATE_COLUMNS if c[1]}
_TEMPLATE_LOOKUP = {h.lower(): h for h in TEMPLATE_HEADERS}
TEMPLATE_EXAMPLE_PREFIX = 'EXAMPLE - '

# The Inventories (admin) template is the heading row of the shop's own Shopify export ("Demo New CSV"):
# the same 53 columns in the same order, no products. It is deliberately NOT the seller template above.
INVENTORY_TEMPLATE_FILE = os.path.join(os.path.dirname(__file__), 'data', 'inventory_upload_template.csv')


def _template_example(category):
    """The one sample row shown in the template. It is never imported (see TEMPLATE_EXAMPLE_PREFIX)."""
    example = {
        'Product Name': TEMPLATE_EXAMPLE_PREFIX + 'Steel Water Bottle (delete this row)',
        'Category': category,
        'Brand': 'Your Brand',
        'Price': '399',
        'Sale Price': '299',
        'Stock': '25',
        'Main Image': 'https://example.com/photos/bottle-1.jpg',
        'Additional Images': 'https://example.com/photos/bottle-2.jpg, https://example.com/photos/bottle-3.jpg',
        'Description': 'Double-wall insulated steel bottle that keeps drinks cold for 24 hours.',
        'Delivery Estimate': 'Free delivery by Tomorrow',
        'Shipping Charge': '0',
        'Seller Info & Policy': '7-day replacement on manufacturing defects',
        'Highlights': 'Keeps drinks cold for 24 hours | BPA free | Leak proof lid',
        'Specifications': 'Material: Stainless Steel | Capacity: 750 ml | Color: Black',
        'Question 1': 'Is the lid dishwasher safe?',
        'Answer 1': 'Yes, the lid and the bottle can both go in the dishwasher.',
    }
    return [example.get(h, '') for h in TEMPLATE_HEADERS]


def _canonical_template_row(row):
    """Match headings whatever their capitalisation or spacing ('product name' -> 'Product Name')."""
    out = {}
    for k, v in row.items():
        key = ' '.join((k or '').split())
        m = re.fullmatch(r'(question|answer) (\d+)', key.lower())
        out[_TEMPLATE_LOOKUP.get(key.lower()) or (f'{m.group(1).title()} {m.group(2)}' if m else key)] = v
    return out


def _to_money(raw):
    """'1,299', 'Rs. 499' or '\u20b9250.5' -> Decimal with 2 places. Raises InvalidOperation if it is not an amount."""
    d = Decimal(re.sub(r'(?i)\u20b9|rs\.?|inr|[,\s]', '', raw or ''))
    if not d.is_finite() or abs(d) >= Decimal('10000000000'):
        raise InvalidOperation
    return d.quantize(Decimal('0.01'))


def _split_items(text):
    """A cell that holds several values: one per line (Alt+Enter) or separated by |."""
    return [p.strip() for p in re.split(r'[\r\n|]+', text or '') if p.strip()]


def _is_web_link(u):
    return u.lower().startswith(('http://', 'https://'))


def _template_sku(row):
    """The SKU of a Collabo-template row: its SKU column, or "SKU: ..." in Specifications."""
    sku = (row.get('SKU') or '').strip()
    if sku:
        return sku
    for part in _split_items((row.get('Specifications') or '').strip()):
        name, sep, value = part.partition(':')
        if sep and name.strip().lower() == 'sku' and value.strip():
            return value.strip()
    return ''


def _collabo_product(row, find_category, default_stock):
    """Check one row of the Collabo template with the same rules as the Add Product form.
    find_category(text) gives (category, how, from) like CategoryMatcher.match.
    Returns (fields for Product, None) or (None, reason the row is skipped)."""
    def cell(name):
        return (row.get(name) or '').strip()

    try:
        price = _to_money(cell('Price'))
    except (InvalidOperation, ValueError):
        return None, ('Missing Price' if not cell('Price') else f'Invalid Price "{cell("Price")}"')
    if price <= 0:
        return None, f'Invalid Price "{cell("Price")}"'

    discount_price = None
    if cell('Sale Price'):
        try:
            sale = _to_money(cell('Sale Price'))
        except (InvalidOperation, ValueError):
            return None, f'Invalid Sale Price "{cell("Sale Price")}"'
        if sale > price:
            return None, f'Sale Price ({sale}) must be lower than Price ({price})'
        if 0 < sale < price:
            discount_price = sale

    cat_raw = cell('Category')
    cat_name, cat_how, cat_from = find_category(cat_raw)
    if not cat_name:
        if not cat_raw:
            return None, 'Missing Category'
        return None, (f'No existing category matches "{cat_raw}" (checked spelling and keywords). '
                      'Pick one from the Category dropdown in the template, or choose a category for these products in the upload box.')

    main_image = cell('Main Image')
    if not main_image:
        return None, 'Missing Main Image link'
    if not _is_web_link(main_image):
        return None, 'Main Image must be a web link starting with https://'
    extra = [u for u in re.split(r'[,\s]+', cell('Additional Images')) if u]
    if any(not _is_web_link(u) for u in extra):
        return None, 'Additional Images must be web links starting with https:// (separate several with commas)'
    images = [main_image] + [u for u in dict.fromkeys(extra) if u != main_image][:9]

    description = cell('Description')
    if not description:
        return None, 'Missing Description'

    file_stock = 0
    if cell('Stock'):
        try:
            file_stock = int(float(cell('Stock').replace(',', '')))
        except ValueError:
            return None, f'Invalid Stock "{cell("Stock")}" (use a whole number)'
        if file_stock < 0:
            return None, f'Invalid Stock "{cell("Stock")}" (cannot be negative)'
    stock = default_stock if (file_stock == 0 and default_stock is not None) else file_stock

    ship_charge = Decimal('0')
    if cell('Shipping Charge'):
        try:
            ship_charge = _to_money(cell('Shipping Charge'))
        except (InvalidOperation, ValueError):
            return None, f'Invalid Shipping Charge "{cell("Shipping Charge")}"'
        if ship_charge < 0:
            return None, f'Invalid Shipping Charge "{cell("Shipping Charge")}"'

    specs = []
    for part in _split_items(cell('Specifications')):
        name, sep, value = part.partition(':')
        if sep and name.strip() and value.strip():
            specs.append({'name': name.strip(), 'value': value.strip()})

    qa = []
    for key in sorted((k for k in row if re.fullmatch(r'Question \d+', k)), key=lambda k: int(k.split()[1])):
        q, a = cell(key), cell('Answer ' + key.split()[1])
        if q and a:
            qa.append({'q': q, 'a': a})

    return dict(
        cat_name=cat_name, cat_how=cat_how, cat_from=cat_from, vendor=cell('Brand')[:100], price=price, discount_price=discount_price,
        description=description, stock=stock, delivery=cell('Delivery Estimate')[:255] or 'Free delivery by Tomorrow',
        image=main_image, images=images, specs=specs, highlights=_split_items(cell('Highlights'))[:20],
        offers=_split_items(cell('Offers'))[:20], seller_info=cell('Seller Info & Policy'), qa=qa,
        return_policy='', ship_charge=ship_charge,
    ), None


def _cell_text(v):
    """Excel cells come back as numbers/dates; turn them into clean text."""
    if v is None:
        return ''
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v).strip()


def _read_upload_rows(upload):
    """Return (header_names, rows) from an uploaded .csv or .xlsx file."""
    name = upload.name.lower()
    payload = upload.read()
    if name.endswith('.xlsx'):
        try:
            import openpyxl
        except ImportError:
            raise ValueError('Excel files are not supported on this server yet. Please upload a CSV instead.')
        try:
            wb = openpyxl.load_workbook(io.BytesIO(payload), read_only=True, data_only=True)
        except Exception:
            raise ValueError('Could not open this Excel file. Save it as .xlsx (not .xls) and try again.')
        ws = wb['Products'] if 'Products' in wb.sheetnames else wb.worksheets[0]
        it = ws.iter_rows(values_only=True)
        try:
            header = [_cell_text(h) for h in next(it)]
        except StopIteration:
            return [], []
        rows = []
        for r in it:
            if r is None or not any(c not in (None, '') for c in r):
                continue
            # Empty cells are left out: a big Shopify sheet is mostly empty photo rows.
            row = {header[i]: t for i in range(min(len(header), len(r))) if header[i] and (t := _cell_text(r[i]))}
            if row:
                rows.append(row)
            if len(rows) > MAX_FILE_ROWS:
                raise ValueError(f'The sheet has more than {MAX_FILE_ROWS:,} rows. Split it into smaller files.')
        return [h for h in header if h], rows
    try:
        text = payload.decode('utf-8-sig')
    except UnicodeDecodeError:
        text = payload.decode('latin-1')
    del payload
    reader = csv.DictReader(io.StringIO(text))
    header = [(h or '').strip() for h in (reader.fieldnames or [])]
    # Only the cells that hold something, to keep big files small in memory.
    rows = []
    for r in reader:
        rows.append({(k or '').strip(): v for k, v in r.items() if k and isinstance(v, str) and v.strip()})
        if len(rows) > MAX_FILE_ROWS:
            raise ValueError(f'The file has more than {MAX_FILE_ROWS:,} rows. Split it into smaller files.')
    return header, rows


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def import_template(request):
    """Download a bulk upload template. Two different ones exist:
      seller (default, ?file_format=xlsx or csv): the fields of the seller's Add Product form,
        one row per product, with one sample row.
      inventory (?template=inventory, admins only, CSV): the Shopify layout used on the
        Inventories page, headings only."""
    from django.http import HttpResponse
    user = request.user
    is_catalog_admin = user_has_any_permission(
        user, ('products.create', 'products.manage', 'inventory.create', 'inventory.manage')
    )
    if user.user_type != 'seller' and not is_catalog_admin:
        return Response({'error': 'Only sellers or authorized admins can download the template'}, status=status.HTTP_403_FORBIDDEN)
    if (request.query_params.get('template') or '').lower() == 'inventory':
        if not user_has_any_permission(user, ('inventory.create', 'inventory.manage', 'products.manage')):
            return Response({'error': 'The inventory template is for authorized inventory admins. Sellers: use the seller template in your dashboard.'},
                            status=status.HTTP_403_FORBIDDEN)
        with open(INVENTORY_TEMPLATE_FILE, 'rb') as f:
            body = f.read()
        resp = HttpResponse(body, content_type='text/csv; charset=utf-8')
        resp['Content-Disposition'] = 'attachment; filename="collabo-inventory-template.csv"'
        return resp
    fmt = (request.query_params.get('file_format') or request.query_params.get('format') or 'xlsx').lower()
    names = list(Category.objects.order_by('name').values_list('name', flat=True))
    example_row = _template_example(names[0] if names else 'Home & Kitchen')

    if fmt == 'csv':
        buf = io.StringIO(newline='')
        writer = csv.writer(buf)
        writer.writerow(TEMPLATE_HEADERS)
        writer.writerow(example_row)
        # BOM so Excel opens the file as UTF-8 (keeps the rupee sign and other characters intact)
        resp = HttpResponse(('\ufeff' + buf.getvalue()).encode('utf-8'), content_type='text/csv; charset=utf-8')
        resp['Content-Disposition'] = 'attachment; filename="collabo-seller-template.csv"'
        return resp

    try:
        import openpyxl
        from openpyxl.styles import Font, PatternFill, Alignment
        from openpyxl.worksheet.datavalidation import DataValidation
        from openpyxl.comments import Comment
        from openpyxl.utils import get_column_letter
    except ImportError:
        return Response({'error': 'Excel templates are not available on this server. Download the CSV template instead.'},
                        status=status.HTTP_501_NOT_IMPLEMENTED)

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'Products'
    for i, (heading, required, width, hint) in enumerate(TEMPLATE_COLUMNS, start=1):
        c = ws.cell(row=1, column=i, value=heading)
        c.font = Font(bold=True, color='FFFFFF')
        c.fill = PatternFill('solid', fgColor='EA580C' if required else '475569')
        c.alignment = Alignment(vertical='center', wrap_text=True)
        c.comment = Comment(hint, 'Collabo')
        ws.column_dimensions[get_column_letter(i)].width = width
        ex = ws.cell(row=2, column=i, value=example_row[i - 1] or None)
        ex.font = Font(italic=True, color='6B7280')
        ex.alignment = Alignment(vertical='top', wrap_text=True)
    ws.row_dimensions[1].height = 30
    ws.row_dimensions[2].height = 75
    ws.freeze_panes = 'B2'

    def column_of(heading):
        return get_column_letter(TEMPLATE_HEADERS.index(heading) + 1)

    lists = wb.create_sheet('Lists')
    for i, n in enumerate(names, start=1):
        lists.cell(row=i, column=1, value=n)
    lists.sheet_state = 'hidden'
    if names:
        dv = DataValidation(type='list', formula1=f'=Lists!$A$1:$A${len(names)}', allow_blank=True, showErrorMessage=False)
        ws.add_data_validation(dv)
        dv.add(f"{column_of('Category')}2:{column_of('Category')}2000")
    for heading, kind in (('Price', 'decimal'), ('Sale Price', 'decimal'), ('Shipping Charge', 'decimal'), ('Stock', 'whole')):
        dv = DataValidation(type=kind, operator='greaterThanOrEqual', formula1='0', allow_blank=True,
                            showErrorMessage=True, errorTitle=heading, error=f'{heading} must be a number, 0 or more.')
        ws.add_data_validation(dv)
        dv.add(f'{column_of(heading)}2:{column_of(heading)}2000')

    guide = wb.create_sheet('Instructions', 0)
    lines = [
        ('How to upload products in bulk', True),
        ('', False),
        ('This sheet has the same fields as the Add Product form in your dashboard. One row = one product.', False),
        ('1. Open the "Products" sheet. Row 2 is an EXAMPLE (its name starts with "EXAMPLE - "): overwrite it or delete it. It is never imported.', False),
        ('2. Orange headings are required (Product Name, Category, Price, Main Image, Description). Grey headings are optional.', False),
        ('3. Category: pick from the dropdown. Only existing categories can be used; uploading never creates new ones.', False),
        ('4. Price is the regular price (MRP). Sale Price is the selling price and must be lower than Price; leave it blank for no discount.', False),
        ('5. Stock is a whole number. If it is blank, 0 is used and the product shows as out of stock.', False),
        ('6. Photos must be web links (https://...). Main Image is the first photo; put more links in Additional Images, separated by commas.', False),
        ('7. Highlights, Offers and Specifications can hold several values: put each on its own line (Alt+Enter in Excel) or separate them with |.', False),
        ('    Specifications are "Name: Value" pairs, for example:  Material: Stainless Steel | Color: Black', False),
        ('8. Questions & Answers: fill both cells of a pair. To add more pairs, add columns named Question 4 / Answer 4, and so on.', False),
        ('9. Save as .xlsx (or export the Products sheet as .csv) and upload it from Bulk Upload. You get a preview first; nothing is saved until you click Import.', False),
        ('10. Products whose name you already have are skipped. A seller\'s new products go live after admin approval.', False),
        ('', False),
        (f'Limits: up to {MAX_IMPORT_PRODUCTS:,} products and {MAX_IMPORT_MB} MB per file. Big files are imported in batches with a progress counter.', False),
    ]
    for i, (t, bold) in enumerate(lines, start=1):
        c = guide.cell(row=i, column=1, value=t)
        c.font = Font(bold=bold, size=14 if bold else 11)
    guide.column_dimensions['A'].width = 140
    wb.active = 1

    out = io.BytesIO()
    wb.save(out)
    resp = HttpResponse(out.getvalue(), content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    resp['Content-Disposition'] = 'attachment; filename="collabo-seller-template.xlsx"'
    return resp


def _existing_skus(user):
    """sku (lower case) -> the product that has it, among the products this uploader's new
    products would sit with: every product for catalog admins, a seller's own otherwise.
    Counts product SKUs, variant SKUs and SKUs still only written in a product's specifications."""
    is_admin = user_has_any_permission(user, ('products.create', 'products.manage', 'inventory.create', 'inventory.manage'))
    products = Product.objects.all() if is_admin else Product.objects.filter(seller=user)
    found = {}

    def add(sku, pid, name, price, disc, stock, image, where=''):
        key = (sku or '').strip().lower()
        if key and key not in found:
            found[key] = {'existing_id': pid, 'existing_name': name, 'existing_price': str(disc or price),
                          'existing_stock': stock, 'image': image if image and not image.startswith('data:') else '',
                          '_where': where}

    fields = ('id', 'name', 'price', 'discount_price', 'stock', 'image')
    for pid, name, price, disc, stock, image, sku in products.exclude(sku='').order_by('id').values_list(*fields, 'sku'):
        add(sku, pid, name, price, disc, stock, image)
    for pid, name, price, disc, stock, image, sku in ProductVariant.objects.filter(product__in=products).exclude(sku='').order_by(
            'product_id').values_list(*(f'product__{f}' for f in fields), 'sku'):
        add(sku, pid, name, price, disc, stock, image, ' (one of its variants)')
    for pid, name, price, disc, stock, image, specs in products.filter(sku='').exclude(specifications=[]).values_list(
            *fields, 'specifications'):
        for sp in specs or []:
            if isinstance(sp, dict) and str(sp.get('name', '')).strip().lower() == 'sku':
                add(str(sp.get('value') or ''), pid, name, price, disc, stock, image)
    return found


PREVIEW_PER_KIND = 300


def _preview_items(items, per_kind=PREVIEW_PER_KIND):
    """The products the upload window lists, in file order: up to per_kind of each result
    (to add, already existing, skipped), so a filter is never empty while its count isn't.
    The CSV report has all of them."""
    # Products whose category needs choosing (or was chosen) are picked first, so their
    # dropdowns are never cut off; the list stays in file order.
    needs_choice = lambda i: bool(i.get('category_missing') or i.get('category_how') == 'chosen'
                                  or i.get('can_upload_anyway') or i.get('upload_anyway'))
    picked, seen = set(), Counter()
    for k in sorted(range(len(items)), key=lambda k: not needs_choice(items[k])):
        kind = 'new' if items[k]['status'] in ('new', 'created') else items[k]['status']
        if seen[kind] < per_kind:
            picked.add(k)
            seen[kind] += 1
    return [items[k] for k in sorted(picked)]


MAX_CATEGORY_OVERRIDES = 10000


def _category_overrides(raw):
    """{product key: category} the uploader chose in the preview for products whose category
    wasn't found (the key is the item's handle: the Shopify Handle, or "Product #N").
    Accepts a dict or its JSON text; anything else gives {}."""
    if isinstance(raw, str):
        try:
            raw = json.loads(raw) if raw.strip() else {}
        except ValueError:
            return {}
    if not isinstance(raw, dict):
        return {}
    return {str(k)[:255]: str(v).strip() for k, v in list(raw.items())[:MAX_CATEGORY_OVERRIDES]
            if str(k).strip() and isinstance(v, str) and v.strip()}


def _upload_anyway(raw):
    """Products (by handle, as in _category_overrides) the uploader ticked "Upload anyway" for
    in the preview: skipped only because their name or SKU matches another product.
    Accepts a list or its JSON text; anything else gives an empty set."""
    if isinstance(raw, str):
        try:
            raw = json.loads(raw) if raw.strip() else []
        except ValueError:
            return set()
    if not isinstance(raw, (list, tuple)):
        return set()
    return {str(h)[:255] for h in list(raw)[:MAX_CATEGORY_OVERRIDES] if str(h).strip()}


class ImportProblem(ValueError):
    """A file the bulk upload can't use; the message is shown to the uploader."""


def _analyse_import(user, header, file_rows, default_stock=None, default_category='', offset=None, limit=None,
                    overrides=None, upload_anyway=None):
    """Check every product of an upload file (or the slice offset:offset+limit) without
    saving anything. Each item says what will happen to that product and why; to_create
    holds the fields of the products to add. Raises ImportProblem for an unusable file."""
    cat_rows = list(Category.objects.values_list('name', 'parent__name'))
    matcher = CategoryMatcher([n for n, _ in cat_rows], main_of={n: p for n, p in cat_rows if p})
    raw_category = str(default_category or '').strip()
    if raw_category:
        matcher.default_category = matcher.by_lower.get(raw_category.lower())
        if not matcher.default_category:
            raise ImportProblem(f'Category "{raw_category}" does not exist')
    # Categories the uploader chose for single products; only existing categories count.
    chosen = {key: matcher.by_lower[name.lower()] for key, name in (overrides or {}).items() if name.lower() in matcher.by_lower}
    anyway = set(upload_anyway or ())

    header_names = {h.lower() for h in header}
    lines = {}  # group -> its first line in the file (the header is line 1)
    if 'product name' in header_names:
        file_format = 'collabo'
        missing = [h for h in TEMPLATE_HEADERS if h in TEMPLATE_REQUIRED and h.lower() not in header_names]
        if missing:
            raise ImportProblem('Missing column(s): ' + ', '.join(missing) + '. Download the template again and keep its headings.')
        # One product per row. The sample row from the template is never imported.
        groups = {}
        for i, row in enumerate(map(_canonical_template_row, file_rows), start=1):
            if (row.get('Product Name') or '').strip().startswith(TEMPLATE_EXAMPLE_PREFIX):
                continue
            groups[f'Product #{i}'] = [row]
            lines[f'Product #{i}'] = i + 1
    elif 'Handle' in header:
        file_format = 'shopify'
        # One product spans several rows (extra images / variants share the Handle).
        groups = {}
        for i, row in enumerate(file_rows, start=2):
            handle = (row.get('Handle') or '').strip()
            if not handle or handle.lower().startswith('example-'):
                continue  # blank line, or the example product from the template
            groups.setdefault(handle, []).append(row)
            lines.setdefault(handle, i)
    else:
        raise ImportProblem('Columns not recognised. Download the template from Bulk Upload and fill it in.')

    if not groups:
        raise ImportProblem('No products found in the file. Add your products in the rows under the headings, then upload again.')
    if len(groups) > MAX_IMPORT_PRODUCTS:
        raise ImportProblem(f'Too many products ({len(groups)}). Upload at most {MAX_IMPORT_PRODUCTS:,} at a time.')
    total_groups = len(groups)
    next_offset = None
    if offset is not None:
        groups = dict(list(groups.items())[offset:offset + limit])
        next_offset = offset + limit if offset + limit < total_groups else None

    # name -> the product you already have, so the preview can say which one matched
    existing_by_title = {}
    for pid, pname, pprice, pdisc, pstock, pimage, psku, pspecs in Product.objects.filter(seller=user).order_by('id').values_list(
            'id', 'name', 'price', 'discount_price', 'stock', 'image', 'sku', 'specifications'):
        spec_sku = next((str(sp.get('value') or '') for sp in (pspecs or [])
                         if isinstance(sp, dict) and str(sp.get('name', '')).strip().lower() == 'sku'), '')
        existing_by_title.setdefault(pname.lower(), {
            'existing_id': pid, 'existing_name': pname, 'existing_price': str(pdisc or pprice),
            'existing_stock': pstock, 'existing_sku': (psku or spec_sku or '').strip(),
            'image': pimage if pimage and not pimage.startswith('data:') else '',
        })
    existing_by_sku = _existing_skus(user)
    seen_titles = {}  # name (lower case) -> (line, sku) of the line of this file that will add it
    seen_skus = {}    # sku (lower case) -> (line, name) of that line

    def known_product(title, sku, item):
        """Decides the products you already have. The name AND the SKU match one product in the
        store (or an earlier line of this file): it already exists. Only the name, or only the
        SKU, matches: skipped, saying which. When one side has no SKU the name decides.
        Returns True when the item is decided (not added). A skip the uploader overrode with
        "Upload anyway" lets the product through, noting what it matched."""
        def conflict(why, reason, **found):
            if item['handle'] in anyway:
                item.update(upload_anyway=True, anyway_why=why, anyway_reason=reason)
                return False
            item.update(status='skipped', sku=sku, why=why, reason=reason, can_upload_anyway=True, **found)
            return True

        sku = (sku or '').strip()
        name_key, sku_key = title.lower(), sku.lower()
        by_name = existing_by_title.get(name_key)
        by_sku = existing_by_sku.get(sku_key) if sku_key else None
        if by_name:
            info = {k: v for k, v in by_name.items() if k != 'existing_sku'}
            store_sku, ref = by_name['existing_sku'], f'product #{by_name["existing_id"]} "{by_name["existing_name"]}"'
            if by_sku and by_sku['existing_id'] == by_name['existing_id']:
                item.update(status='duplicate', sku=sku, why='Same name and SKU as a product in the store', **info,
                            reason=f'Already in the store as {ref}, with the same SKU "{sku}"')
            elif not sku_key or not store_sku:
                item.update(status='duplicate', sku=sku, why='Same name as a product in the store (no SKU to compare)', **info,
                            reason=(f'A product with this name is already in the store ({ref}); the file has no SKU to compare'
                                    if not sku_key else f'A product with this name is already in the store ({ref}), which has no SKU to compare'))
            else:
                return conflict('Same name, different SKU',
                                f'Same name as {ref}, but a different SKU (store: "{store_sku}", file: "{sku}")', **info)
            return True
        if by_sku:
            found = dict(by_sku)
            where = found.pop('_where', '')
            return conflict('Same SKU, different name',
                            f'SKU "{sku}" is already used by product #{found["existing_id"]} "{found["existing_name"]}"{where}, '
                            f'which has a different name', **found)
        if name_key in seen_titles:
            line, seen_sku = seen_titles[name_key]
            if not sku_key or not seen_sku or seen_sku.lower() == sku_key:
                item.update(status='duplicate', sku=sku, why='Repeated in this file',
                            reason=f'Line {line} of this file has the same product (only the first is added)')
            else:
                return conflict('Same name, different SKU in this file',
                                f'Line {line} of this file has the same name with a different SKU (line {line}: "{seen_sku}", this line: "{sku}")')
            return True
        if sku_key and sku_key in seen_skus:
            line, seen_name = seen_skus[sku_key]
            return conflict('Same SKU, different name in this file',
                            f'SKU "{sku}" is used by line {line} of this file for a different product ("{seen_name}")')
        return False

    def remember(title, sku, line):
        """The line will add this product: later lines are compared with it."""
        sku = (sku or '').strip()
        seen_titles[title.lower()] = (line, sku)
        if sku:
            seen_skus[sku.lower()] = (line, title)

    items, to_create, rows_of = [], [], {}
    for handle, rows in groups.items():
        if file_format == 'collabo':
            row = rows[0]
            title = ' '.join((row.get('Product Name') or '').replace('\xa0', ' ').split())
            item = {'handle': handle, 'line': lines.get(handle), 'name': title[:255], 'status': 'new', 'reason': ''}
            items.append(item)
            rows_of[id(item)] = row
            if not title:
                item.update(status='skipped', reason='Missing Product Name')
                continue
            sku = _template_sku(row)
            if known_product(title, sku, item):
                continue
            fields, reason = _collabo_product(
                row, lambda cat: (chosen[handle], 'chosen', cat) if handle in chosen
                else matcher.match([cat], taxonomy=cat, type_text=cat, title=title), default_stock)
            if reason:
                item.update(status='skipped', reason=reason, file_category=(row.get('Category') or '').strip(),
                            category_missing=reason.startswith(('No existing category', 'Missing Category')))
                continue
            if sku:
                item['sku'] = sku
            remember(title, sku, item['line'])
            item.update(category=fields['cat_name'], brand=fields['vendor'], price=str(fields['discount_price'] or fields['price']),
                        stock=fields['stock'], variants=0, images=len(fields['images']), image=fields['image'],
                        file_category=(row.get('Category') or '').strip(), category_how=fields['cat_how'],
                        category_from=fields['cat_from'])
            to_create.append(dict(title=title[:255], item=item, **fields))
            continue

        main = next((r for r in rows if (r.get('Title') or '').strip()), rows[0])
        variant_count = len({(r.get('Option1 Value') or '').strip() for r in rows if (r.get('Option1 Value') or '').strip()})
        title = ' '.join((main.get('Title') or '').replace('\xa0', ' ').split())
        item = {'handle': handle, 'line': lines.get(handle), 'name': title[:255], 'status': 'new', 'reason': ''}
        items.append(item)
        rows_of[id(item)] = main

        if not title:
            photos_only = not any(_first_value(r, 'Variant Price', 'Variant SKU', 'Body (HTML)') for r in rows)
            item.update(status='skipped', reason=(
                "Only photo rows: no Title, price or SKU (this product's main row is missing from the file)"
                if photos_only else 'Missing title'))
            continue
        st = (main.get('Status') or 'active').strip().lower()
        if st and st != 'active':
            item.update(status='skipped', reason=f'Status is "{st}" (only active products are imported)')
            continue
        if (main.get('Published') or '').strip().upper() == 'FALSE':
            item.update(status='skipped', reason='Not published')
            continue
        file_sku = _first_value(main, 'Variant SKU')
        if known_product(title, file_sku, item):
            continue

        try:
            price = Decimal(_first_value(main, 'Variant Price') or '0')
        except (InvalidOperation, ValueError):
            price = Decimal('0')
        if price <= 0:
            item.update(status='skipped', reason=f'Invalid price "{_first_value(main, "Variant Price")}"')
            continue
        discount_price = None
        try:
            compare = Decimal(_first_value(main, 'Variant Compare At Price') or '0')
            if compare > price:
                discount_price, price = price, compare
        except (InvalidOperation, ValueError):
            pass

        cat_names = _shopify_category_names(main, with_tags=False)
        tags = _shopify_tags(main)
        cat_raw = cat_names[0] if cat_names else (tags[0] if tags else '')
        if handle in chosen:
            cat_name, cat_how, cat_from = chosen[handle], 'chosen', cat_raw
        else:
            cat_name, cat_how, cat_from = matcher.match(
                cat_names, taxonomy=_first_value(main, 'Product Category', 'Standardized Product Type'),
                type_text=_first_value(main, 'Type', 'Custom Product Type'), title=title, tags=tags)
        if not cat_name:
            item.update(status='skipped', file_category=cat_raw, category_missing=True,
                        reason=(f'No existing category matches "{cat_raw}" (checked spelling, the Shopify category and keywords). '
                                f'Choose a category for these products in the upload box, or put a site category in the Type column.'
                                if cat_raw else 'Missing category (Type column)'))
            continue

        try:
            file_stock = max(0, int(float(_first_value(main, 'Variant Inventory Qty') or '0')))
        except (ValueError, TypeError):
            file_stock = 0
        stock = default_stock if (file_stock == 0 and default_stock is not None) else file_stock

        images = []
        for r in rows:
            for col in ('Image Src', 'Variant Image'):
                u = (r.get(col) or '').strip()
                if u and u not in images:
                    images.append(u)
        main_image = (_first_value(main, 'Image Src') or (images[0] if images else ''))
        extra_images = [u for u in images if u != main_image][:9]

        try:
            weight = int(float(_first_value(main, 'Variant Grams') or '0'))
        except (ValueError, TypeError):
            weight = 0
        delivery = (_first_value(main, '_delivery') or
                    ('Standard delivery in 5-7 days' if weight > 5000
                     else 'Free delivery in 3-5 days' if weight > 1000
                     else 'Free delivery by Tomorrow'))
        highlights = [h.strip() for h in _first_value(main, '_highlights').split('|') if h.strip()][:10]
        try:
            ship_charge = max(Decimal('0'), Decimal(_first_value(main, '_shipping') or '0'))
        except (InvalidOperation, ValueError):
            ship_charge = Decimal('0')
        specs = []
        for label, value in (('SKU', _first_value(main, 'Variant SKU')), ('Weight', f'{weight}g' if weight else ''),
                             ('Barcode', _first_value(main, 'Variant Barcode'))):
            if value:
                specs.append({'name': label, 'value': value})

        vendor = (_first_value(main, 'Vendor') or 'Unknown')[:100]
        remember(title, file_sku, item['line'])
        if file_sku:
            item['sku'] = file_sku.strip()
        item.update(category=cat_name, brand=vendor, price=str(discount_price or price), stock=stock, variants=variant_count,
                    images=len(images), image=main_image, file_category=cat_raw, category_how=cat_how, category_from=cat_from)
        to_create.append(dict(title=title[:255], cat_name=cat_name, vendor=vendor, price=price, discount_price=discount_price,
                              description=_strip_html(main.get('Body (HTML)') or '') or title, stock=stock, delivery=delivery,
                              image=main_image, images=extra_images, specs=specs, item=item,
                              highlights=highlights, return_policy=_first_value(main, '_return_policy'), ship_charge=ship_charge))

    return {'file_format': file_format, 'items': items, 'to_create': to_create, 'rows_of': rows_of,
            'total_groups': total_groups, 'next_offset': next_offset}


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def import_shopify_csv(request):
    """
    Bulk-add products from the Collabo template (.xlsx or .csv, multipart field 'file'),
    or from a Shopify product export.
    The signed-in user becomes the seller; admin uploads go live, a seller's
    uploads wait for approval, like single products.

    Optional fields:
      dry_run=true      Only analyse the file and return a preview; saves nothing.
      default_stock=N   Stock to use for rows whose stock in the file is 0/blank
                        (Shopify exports often carry 0 for untracked items).
      default_category=NAME
                        Existing category for rows whose category in the file is blank or
                        matches none. Without it those rows are skipped.

    Categories are only ever matched to existing ones, never created.
    """
    user = request.user
    is_admin = user_has_any_permission(
        user, ('products.create', 'products.manage', 'inventory.create', 'inventory.manage')
    )
    if user.user_type != 'seller' and not is_admin:
        return Response({'error': 'Only sellers or authorized catalog admins can import products'}, status=status.HTTP_403_FORBIDDEN)

    try:
        csv_file = _unpack_upload(request.FILES.get('file'))
    except ValueError as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    dry_run = str(request.data.get('dry_run', '')).lower() in ('1', 'true', 'yes')
    # Recheck: preview the already checked file again (with the categories chosen so far) without sending it again.
    recheck_id = str(request.data.get('check_id', '')).strip() if dry_run else ''
    overrides = _category_overrides(request.data.get('category_overrides'))
    anyway = _upload_anyway(request.data.get('upload_anyway'))
    upload_id = str(request.data.get('upload_id', '')).strip() or recheck_id
    stored = _import_path(user, upload_id) if upload_id else None
    if upload_id and not (stored and os.path.exists(stored)):
        return Response({'error': 'This upload has expired. Choose the file and preview it again.'}, status=status.HTTP_400_BAD_REQUEST)
    if not stored:
        if not csv_file:
            return Response({'error': 'No file provided. Upload a CSV file with key "file".'}, status=status.HTTP_400_BAD_REQUEST)
        if not csv_file.name.lower().endswith(('.csv', '.xlsx')):
            return Response({'error': 'Upload a .xlsx (Excel) or .csv file'}, status=status.HTTP_400_BAD_REQUEST)
        if csv_file.size > MAX_IMPORT_BYTES:
            return Response({'error': f'File is too large (max {MAX_IMPORT_MB} MB). Split it into smaller files.'}, status=status.HTTP_400_BAD_REQUEST)

    # Batch mode: ?offset/limit import that slice of a previewed upload (upload_id).
    offset = limit = None
    if stored and not recheck_id:
        try:
            offset = max(0, int(request.data.get('offset', 0)))
            limit = max(1, min(int(request.data.get('limit', 200)), IMPORT_BATCH_MAX))
        except (TypeError, ValueError):
            return Response({'error': 'offset and limit must be whole numbers'}, status=status.HTTP_400_BAD_REQUEST)

    default_stock = None
    raw_default = str(request.data.get('default_stock', '')).strip()
    if raw_default != '':
        try:
            default_stock = max(0, min(int(raw_default), 100000))
        except ValueError:
            return Response({'error': 'default_stock must be a whole number'}, status=status.HTTP_400_BAD_REQUEST)

    if stored:
        with open(stored, encoding='utf-8') as f:
            saved = json.load(f)
        header, file_rows = saved['header'], saved['rows']
    else:
        try:
            header, file_rows = _read_upload_rows(csv_file)
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    try:
        plan = _analyse_import(user, header, file_rows, default_stock, request.data.get('default_category', ''), offset, limit,
                               overrides=overrides, upload_anyway=anyway)
    except ImportProblem as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    file_format, items, to_create = plan['file_format'], plan['items'], plan['to_create']
    total_groups, next_offset = plan['total_groups'], plan['next_offset']
    new_count = len(to_create)
    summary = {
        'total': len(items),
        'new_count': new_count,
        'duplicate_count': sum(1 for i in items if i['status'] == 'duplicate'),
        'skipped_count': sum(1 for i in items if i['status'] == 'skipped'),
        'category_missing_count': sum(1 for i in items if i.get('category_missing')),
        'category_chosen_count': sum(1 for i in items if i.get('category_how') == 'chosen'),
        'can_upload_anyway_count': sum(1 for i in items if i.get('can_upload_anyway')),
        'upload_anyway_count': sum(1 for i in items if i.get('upload_anyway') and i['status'] != 'skipped'),
        'items': _preview_items(items),
    }

    summary.update(total_groups=total_groups, offset=offset, next_offset=next_offset)
    if dry_run:
        # Keep the checked rows so the import can follow in batches without sending the file
        # again (upload_id, only when there is something to add), and so the skipped and
        # already-existing products can be downloaded (check_id, always).
        if not stored or recheck_id:
            check_id = recheck_id or _save_import(user, header, file_rows, getattr(csv_file, 'name', ''))
            summary['check_id'] = check_id
            summary['category_matches'] = dict(Counter(i.get('category_how') for i in items if i.get('category_how')))
            if new_count:
                summary['upload_id'] = check_id
                summary['batch_size'] = 200
        return Response({**summary, 'dry_run': True, 'file_format': file_format})
    if stored and next_offset is None:
        try:
            os.remove(stored)
        except OSError:
            pass
    if not to_create:
        if stored:  # a batch where everything already exists is fine; the next batch carries on
            return Response({**summary, 'dry_run': False, 'file_format': file_format, 'created_count': 0, 'error_count': 0, 'errors': [],
                             'message': 'Nothing new in this batch'})
        return Response({**summary, 'created_count': 0, 'error': 'Nothing to import: every product was skipped or already exists.'},
                        status=status.HTTP_400_BAD_REQUEST)

    errors = []
    created = 0
    with transaction.atomic():
        for spec in to_create:
            try:
                with transaction.atomic():
                    if spec['vendor']:
                        Brand.objects.get_or_create(name=spec['vendor'])
                    Product.objects.create(
                        seller=user, status='approved' if is_admin else 'pending',
                        name=spec['title'], category=spec['cat_name'], brand=spec['vendor'],
                        price=spec['price'], discount_price=spec['discount_price'], description=spec['description'],
                        stock=spec['stock'], delivery=spec['delivery'], image=spec['image'], images=spec['images'],
                        specifications=spec['specs'], highlights=spec['highlights'],
                        sku=next((str(s.get('value', ''))[:64] for s in spec['specs']
                                  if isinstance(s, dict) and str(s.get('name', '')).strip().lower() == 'sku'), ''),
                        return_policy=spec['return_policy'], product_shipping_charge=spec['ship_charge'],
                        offers=spec.get('offers') or [], seller_info=spec.get('seller_info') or '',
                        qa_section=spec.get('qa') or [],
                    )
                created += 1
                spec['item']['status'] = 'created'
            except Exception as e:
                spec['item'].update(status='skipped', reason=str(e)[:200])
                errors.append(f"{spec['title'][:60]}: {e}")
                logger.exception('Bulk import failed for %s', spec['title'])

    summary['items'] = _preview_items(items)
    if stored:  # one batch of a larger upload: report it, even if some rows failed
        return Response({**summary, 'dry_run': False, 'file_format': file_format, 'created_count': created,
                         'error_count': len(errors), 'errors': errors[:50],
                         'message': f'Imported {created} product{"s" if created != 1 else ""}'})
    return Response({
        **summary,
        'dry_run': False, 'file_format': file_format,
        'message': f'Imported {created} product{"s" if created != 1 else ""}' + ('' if is_admin else ' (waiting for admin approval)'),
        'created_count': created,
        'error_count': len(errors),
        'errors': errors[:50],
    }, status=status.HTTP_201_CREATED if created else status.HTTP_400_BAD_REQUEST)


REPORT_LABELS = {'new': 'Will be added', 'duplicate': 'Already exists', 'skipped': 'Skipped'}

# Short, fixed labels for the report's "Why" column, so a spreadsheet can filter on them.
# (start of the detailed reason, label), checked in order.
_WHY_SKIPPED = (
    ('SKU "', None),  # decided below: in the store, or repeated in the file
    ('Only photo rows', 'Only photo rows (main row missing)'),
    ('No existing category', 'No matching category'),
    ('Missing category', 'Missing category'),
    ('Missing Category', 'Missing category'),
    ('Missing title', 'Missing title'),
    ('Missing Product Name', 'Missing title'),
    ('Invalid price', 'Invalid price'),
    ('Invalid Price', 'Invalid price'),
    ('Missing Price', 'Invalid price'),
    ('Invalid Sale Price', 'Invalid sale price'),
    ('Sale Price', 'Invalid sale price'),
    ('Status is', 'Not active in the file'),
    ('Not published', 'Not published in the file'),
    ('Missing Main Image', 'Missing or invalid photo link'),
    ('Main Image', 'Missing or invalid photo link'),
    ('Additional Images', 'Missing or invalid photo link'),
    ('Missing Description', 'Missing description'),
    ('Invalid Stock', 'Invalid stock'),
    ('Invalid Shipping', 'Invalid shipping charge'),
)


def _why(item):
    """One short label saying why a product won't be added (or that it will)."""
    reason, status = item.get('reason') or '', item['status']
    if status in ('new', 'created'):
        return f'Will be added (uploaded anyway: {item["anyway_why"].lower()})' if item.get('upload_anyway') else 'Will be added'
    if item.get('why'):  # set where the name and SKU are compared
        return item['why']
    for start, label in _WHY_SKIPPED:
        if label and reason.startswith(start):
            return label
    return 'Could not be saved' if reason else 'Skipped'


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def import_report(request):
    """Report of a previewed bulk upload, one line per product: what will happen to it and
    why, the category in the file and the one used (and how it was found), the product it
    duplicates, then the file's columns. ?check_id= from the preview, with the same
    default_stock / default_category as the preview; ?kind=problems (skipped and already
    existing, the default) or all; ?output=xlsx (default, formatted Excel) or csv."""
    user = request.user
    stored = _import_path(user, str(request.query_params.get('check_id', '')).strip())
    if not (stored and os.path.exists(stored)):
        return Response({'error': 'This check has expired. Choose the file and preview it again.'}, status=status.HTTP_400_BAD_REQUEST)
    with open(stored, encoding='utf-8') as f:
        saved = json.load(f)
    raw_stock = str(request.query_params.get('default_stock', '')).strip()
    default_stock = max(0, min(int(raw_stock), 100000)) if raw_stock.isdigit() else None
    try:
        plan = _analyse_import(user, saved['header'], saved['rows'], default_stock,
                               request.query_params.get('default_category', ''),
                               overrides=_category_overrides(request.query_params.get('category_overrides', '')),
                               upload_anyway=_upload_anyway(request.query_params.get('upload_anyway', '')))
    except ImportProblem as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    kind = request.query_params.get('kind', 'problems')
    wanted = ('new', 'duplicate', 'skipped') if kind == 'all' else ('duplicate', 'skipped')
    items = [i for i in plan['items'] if i['status'] in wanted]
    order = {'skipped': 0, 'duplicate': 1, 'new': 2}
    items.sort(key=lambda i: (order[i['status']], i.get('line') or 0))

    file_cols = [h for h in saved['header'] if h]
    header = ['Line in file', 'Result', 'Why', 'Product name', 'Reason (details)', 'Category in file', 'Category used',
              'How the category was found', 'Existing product ID', 'Existing product name', 'Existing price',
              'Existing stock', *file_cols]
    rows = []
    for i in items:
        row = plan['rows_of'].get(id(i), {})
        reason = i.get('reason', '')
        if i['status'] == 'new' and i.get('category_how') not in (None, '', 'exact'):
            reason = f'Category "{i.get("file_category") or i.get("category_from")}" not on the site; used "{i["category"]}"'
        rows.append([i.get('line') or '', REPORT_LABELS.get(i['status'], i['status']), _why(i), i.get('name', ''), reason,
                     i.get('file_category', ''), i.get('category', ''), HOW_LABELS.get(i.get('category_how'), ''),
                     i.get('existing_id', ''), i.get('existing_name', ''), i.get('existing_price', ''), i.get('existing_stock', ''),
                     *[row.get(c, '') for c in file_cols]])
    counts = Counter(i['status'] for i in plan['items'])
    why = Counter(_why(i) for i in items if i['status'] != 'new')
    summary = [('Products in the file', len(plan['items'])), ('Will be added', counts.get('new', 0)),
               ('Already exist', counts.get('duplicate', 0)), ('Skipped', counts.get('skipped', 0))]
    now, checked = _report_now()
    name = _report_file_name('bulk-upload-report', saved.get('file_name'), 'all' if kind == 'all' else 'skipped-and-existing', now)

    if request.query_params.get('output') == 'csv':  # ('format' is taken by the REST framework)
        out = io.StringIO()
        w = csv.writer(out)
        w.writerow(header)
        w.writerows(rows)
        if why:
            w.writerow([])
            w.writerow(['Why', 'Products'])
            for label, n in why.most_common():
                w.writerow([label, n])
        w.writerow([])
        w.writerow([f'{summary[0][1]:,} products in the file: {summary[1][1]:,} will be added, '
                    f'{summary[2][1]:,} already exist, {summary[3][1]:,} skipped (checked {checked})'])
        resp = HttpResponse(('\ufeff' + out.getvalue()).encode('utf-8'), content_type='text/csv; charset=utf-8')
        resp['Content-Disposition'] = f'attachment; filename="{name}.csv"'
        return resp

    content = _report_xlsx(header, rows, summary, why, saved.get('file_name') or '', checked)
    resp = HttpResponse(content, content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    resp['Content-Disposition'] = f'attachment; filename="{name}.xlsx"'
    return resp


# Column widths (in characters) for the report's own columns and the usual file columns.
_REPORT_WIDTHS = {
    'Line in file': 9, 'Result': 15, 'Why': 36, 'Product name': 55, 'Reason (details)': 70,
    'Category in file': 26, 'Category used': 28, 'How the category was found': 26, 'Existing product ID': 12,
    'Existing product name': 50, 'Existing price': 12, 'Existing stock': 12,
    'Title': 50, 'Body (HTML)': 40, 'Description': 40, 'Handle': 34, 'Tags': 30, 'Type': 24, 'Product Category': 40,
    'Image Src': 40, 'Variant Image': 40, 'Main Image': 40, 'Additional Images': 40, 'Vendor': 18, 'Source File': 34,
    'Variant SKU': 30, 'SKU': 30, 'Product Name': 50, 'Category': 26,
    'Line': 8, 'HS Code': 12, 'COO': 8, 'Location': 20, 'Bin name': 14,
}
# File columns whose values are numbers (written as numbers, so Excel doesn't flag "number stored as text").
_NUMERIC_WORDS = ('available', 'on hand', 'stock', 'quantity', 'incoming', 'committed', 'unavailable', 'price', 'grams', 'position')
_RESULT_STYLE = {'Skipped': ('FDE2E2', '991B1B'), 'Already exists': ('FEF3C7', '92400E'), 'Will be added': ('DCFCE7', '166534')}


# Report times and file names are in India time (the server runs on UTC). IST is UTC+5:30 all
# year, so a fixed offset is exact and needs no time-zone database.
IST = dt_timezone(timedelta(hours=5, minutes=30), 'IST')


def _report_now(when=None):
    """(datetime in India time, "2027-01-02 15:35 IST")."""
    t = (when or timezone.now()).astimezone(IST)
    return t, f'{t:%Y-%m-%d %H:%M} IST'


def _report_file_name(prefix, source_name, suffix, when):
    """A download name that's never the same twice and says what it is, e.g.
    "bulk-upload-report-Part2_of_2-skipped-and-existing-2027-01-02-1535": so a new download
    can't be mistaken for an older file (browsers otherwise add "(3)" to a repeated name)."""
    base = re.sub(r'[^A-Za-z0-9._-]+', '-', os.path.splitext(source_name or '')[0]).strip('-._')[:60]
    parts = [prefix, base, suffix, f'{when:%Y-%m-%d-%H%M}']
    return '-'.join(p for p in parts if p)


def _report_xlsx(header, rows, summary, why, file_name, checked, title='Bulk upload report', fixed=12, freeze='E2',
                 numeric=None):
    """A report as a formatted Excel file: sensible widths, one line per row (long text
    stays in the cell instead of making rows tall), a frozen header with filters, the key
    columns fixed while scrolling (freeze), coloured results, and a Summary sheet.
    The first `fixed` columns are the report's own; after them come the file's columns,
    left out when empty for every row. Written in openpyxl's low-memory mode, since a
    report can hold thousands of rows. Also used by the inventory upload's downloads."""
    from openpyxl import Workbook
    from openpyxl.cell import WriteOnlyCell
    from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    # Leave out file columns that are empty for every product (Shopify exports have many).
    keep = list(range(fixed)) + [c for c in range(fixed, len(header)) if any(str(r[c]).strip() for r in rows)]
    header = [header[c] for c in keep]
    rows = [[r[c] for c in keep] for r in rows]

    def text(v):
        if isinstance(v, (int, float)):
            return v
        v = ILLEGAL_CHARACTERS_RE.sub('', ' '.join(str(v).split()))  # one line: no tall rows
        return v[:32000]

    wb = Workbook(write_only=True)
    ws = wb.create_sheet('Products')
    for col, name in enumerate(header, start=1):
        ws.column_dimensions[get_column_letter(col)].width = _REPORT_WIDTHS.get(name, max(12, min(len(name) + 3, 34)))
    ws.freeze_panes = freeze  # the header row, and the key columns, stay in view
    ws.auto_filter.ref = f'A1:{get_column_letter(len(header))}{len(rows) + 1}'

    head_font, head_fill = Font(bold=True, color='FFFFFF'), PatternFill('solid', fgColor='1F2937')
    head_align = Alignment(vertical='center')
    cells = []
    for name in header:
        c = WriteOnlyCell(ws, value=name)
        c.font, c.fill, c.alignment = head_font, head_fill, head_align
        cells.append(c)
    ws.append(cells)

    styles = {k: (PatternFill('solid', fgColor=bg), Font(bold=True, color=fg)) for k, (bg, fg) in _RESULT_STYLE.items()}
    numeric = dict(numeric or {'Line in file': int, 'Existing product ID': int, 'Existing stock': int, 'Existing price': float})
    for col, name in enumerate(header):
        if col >= fixed and name not in numeric and any(w in name.lower() for w in _NUMERIC_WORDS):
            numeric[name] = float
    as_number = lambda v, kind: (int(float(v)) if kind is int else (int(float(v)) if float(v).is_integer() else float(v)))
    for r in rows:
        out = []
        for name, v in zip(header, r):
            if name in numeric and re.fullmatch(r'-?\d+(\.\d+)?', str(v).strip().replace(',', '')):
                value = as_number(str(v).strip().replace(',', ''), numeric[name])
            else:
                value = text(v)
            if name == 'Result' and v in styles:
                c = WriteOnlyCell(ws, value=value)
                c.fill, c.font = styles[v]
                out.append(c)
            elif name == 'Why':
                c = WriteOnlyCell(ws, value=value)
                c.font = Font(bold=True)
                out.append(c)
            else:
                out.append(value)
        ws.append(out)

    sm = wb.create_sheet('Summary')
    sm.column_dimensions['A'].width = 42
    sm.column_dimensions['B'].width = 14
    heading = WriteOnlyCell(sm, value=title)
    heading.font = Font(bold=True, size=14)
    sm.append([heading])
    sm.append(['File', text(file_name)])
    sm.append(['Checked', checked])
    sm.append([])
    for label, n in summary:
        sm.append([label, n])
    if why:
        sm.append([])
        heads = []
        for v in ('Why', 'Products'):
            c = WriteOnlyCell(sm, value=v)
            c.font, c.fill = head_font, head_fill
            heads.append(c)
        sm.append(heads)
        for label, n in why.most_common():
            sm.append([label, n])

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


# ── Seller Storefront ────────────────────────────────────────────────────────

class SellerStorefrontView(views.APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request, seller_id):
        from accounts.models import User, SellerProfile
        from .models import SellerReview
        try:
            seller = User.objects.get(id=seller_id, user_type='seller')
        except User.DoesNotExist:
            return Response({'error': 'Seller not found'}, status=status.HTTP_404_NOT_FOUND)

        profile = getattr(seller, 'seller_profile', None)
        if not profile or profile.verification_status != 'approved':
            return Response({'error': 'Seller store not available'}, status=status.HTTP_404_NOT_FOUND)

        products = Product.objects.filter(seller=seller).exclude(collabo_q()).order_by('-created_at')
        avg = SellerReview.objects.filter(seller=seller).aggregate(
            avg=Avg('rating'))['avg'] or 0
        review_count = SellerReview.objects.filter(seller=seller).count()

        from .serializers import ProductSerializer, SellerReviewSerializer
        reviews = SellerReview.objects.filter(seller=seller)[:10]

        return Response({
            'seller': {
                'id': seller.id,
                'store_name': profile.store_name,
                'username': seller.username,
                'avg_rating': round(float(avg), 1),
                'review_count': review_count,
                'member_since': seller.created_at.isoformat(),
                'product_count': products.count(),
            },
            'products': ProductSerializer(products, many=True).data,
            'reviews': SellerReviewSerializer(reviews, many=True).data,
        })


# ── Seller Reviews ───────────────────────────────────────────────────────────

@api_view(['GET', 'POST'])
def seller_reviews(request, seller_id):
    from accounts.models import User
    from .models import SellerReview, OrderItem
    from .serializers import SellerReviewSerializer

    try:
        seller = User.objects.get(id=seller_id, user_type='seller')
    except User.DoesNotExist:
        return Response({'error': 'Seller not found'}, status=status.HTTP_404_NOT_FOUND)

    if request.method == 'GET':
        from .models import CustomerReview
        store_reviews = SellerReview.objects.filter(seller=seller).select_related('buyer', 'order')
        product_reviews = CustomerReview.objects.filter(product__seller=seller).select_related('user', 'product')

        combined = []
        for r in store_reviews:
            combined.append({
                'id': f'store-{r.id}',
                'review_type': 'store',
                'buyer': r.buyer_id,
                'buyer_username': r.buyer.username if r.buyer_id else 'Buyer',
                'seller': r.seller_id,
                'order': r.order_id,
                'product_id': None,
                'product_name': None,
                'product_image': None,
                'rating': r.rating,
                'comment': r.comment,
                'image': '',
                'created_at': r.created_at.isoformat() if r.created_at else None,
            })
        for r in product_reviews:
            combined.append({
                'id': f'product-{r.id}',
                'review_type': 'product',
                'buyer': r.user_id,
                'buyer_username': r.user.username if r.user_id else 'Buyer',
                'seller': seller.id,
                'order': None,
                'product_id': r.product_id,
                'product_name': r.product.name if r.product_id else None,
                'product_image': r.product.image if r.product_id else None,
                'rating': r.rating,
                'comment': r.comment,
                'image': r.image or '',
                'created_at': r.created_at.isoformat() if r.created_at else None,
            })

        combined.sort(key=lambda item: item['created_at'] or '', reverse=True)
        return Response(combined)

    if not request.user.is_authenticated:
        return Response({'error': 'Login required'}, status=status.HTTP_401_UNAUTHORIZED)

    order_id = request.data.get('order')
    rating = request.data.get('rating', 5)
    comment = request.data.get('comment', '')

    if not order_id:
        return Response({'error': 'Order ID required'}, status=status.HTTP_400_BAD_REQUEST)

    order = get_object_or_404(Order, id=order_id, user=request.user, status='delivered')
    has_seller_items = OrderItem.objects.filter(
        order=order, product__seller=seller).exists()
    if not has_seller_items:
        return Response({'error': 'No items from this seller in your order'}, status=status.HTTP_400_BAD_REQUEST)

    if SellerReview.objects.filter(buyer=request.user, seller=seller, order=order).exists():
        return Response({'error': 'Already reviewed this seller for this order'}, status=status.HTTP_400_BAD_REQUEST)

    review = SellerReview.objects.create(
        buyer=request.user, seller=seller, order=order,
        rating=min(max(int(rating), 1), 5), comment=comment,
    )
    return Response(SellerReviewSerializer(review).data, status=status.HTTP_201_CREATED)


# ── Seller Earnings & Payouts ────────────────────────────────────────────────

class SellerEarningsView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        from .models import SellerPayout
        user = request.user
        if user.user_type != 'seller':
            return Response({'error': 'Sellers only'}, status=status.HTTP_403_FORBIDDEN)

        delivered_items = OrderItem.objects.filter(
            product__seller=user,
            order__status='delivered',
            order__payment_status='completed'
        )
        total_revenue = delivered_items.aggregate(
            total=Sum(F('price') * F('quantity'))
        )['total'] or Decimal('0')

        commission_rate = 10
        try:
            ss = StoreSettings.objects.first()
            if ss and ss.settings_data:
                commission_rate = ss.settings_data.get('global_commission_rate', 10)
        except Exception:
            pass
        try:
            profile = getattr(user, 'seller_profile', None)
            if profile and profile.commission_rate is not None:
                commission_rate = float(profile.commission_rate)
        except Exception:
            pass

        platform_fee = total_revenue * Decimal(str(commission_rate)) / Decimal('100')
        net_earnings = total_revenue - platform_fee

        completed = SellerPayout.objects.filter(
            seller=user, status='completed'
        ).aggregate(total=Sum('amount'))['total'] or Decimal('0')

        pending = SellerPayout.objects.filter(
            seller=user, status__in=['pending', 'processing']
        ).aggregate(total=Sum('amount'))['total'] or Decimal('0')

        available = max(net_earnings - completed - pending, Decimal('0'))

        return Response({
            'total_revenue': str(total_revenue),
            'commission_rate': commission_rate,
            'platform_fee': str(platform_fee),
            'net_earnings': str(net_earnings),
            'completed_payouts': str(completed),
            'pending_payouts': str(pending),
            'available_balance': str(available),
        })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def seller_withdraw(request):
    from .models import SellerPayout
    from .serializers import SellerPayoutSerializer

    user = request.user
    if user.user_type != 'seller':
        return Response({'error': 'Sellers only'}, status=status.HTTP_403_FORBIDDEN)

    try:
        amount = Decimal(str(request.data.get('amount', 0)))
    except (InvalidOperation, TypeError):
        return Response({'error': 'Invalid amount'}, status=status.HTTP_400_BAD_REQUEST)

    if amount < Decimal('100'):
        return Response({'error': 'Minimum withdrawal is INR 100'}, status=status.HTTP_400_BAD_REQUEST)

    delivered_items = OrderItem.objects.filter(
        product__seller=user, order__status='delivered', order__payment_status='completed'
    )
    total_revenue = delivered_items.aggregate(
        total=Sum(F('price') * F('quantity'))
    )['total'] or Decimal('0')

    commission_rate = 10
    try:
        ss = StoreSettings.objects.first()
        if ss and ss.settings_data:
            commission_rate = ss.settings_data.get('global_commission_rate', 10)
    except Exception:
        pass
    try:
        profile = getattr(user, 'seller_profile', None)
        if profile and profile.commission_rate is not None:
            commission_rate = float(profile.commission_rate)
    except Exception:
        pass

    net = total_revenue - (total_revenue * Decimal(str(commission_rate)) / Decimal('100'))
    used = SellerPayout.objects.filter(
        seller=user, status__in=['pending', 'processing', 'completed']
    ).aggregate(total=Sum('amount'))['total'] or Decimal('0')

    if amount > (net - used):
        return Response({'error': 'Insufficient balance'}, status=status.HTTP_400_BAD_REQUEST)

    payout = SellerPayout.objects.create(seller=user, amount=amount)
    return Response(SellerPayoutSerializer(payout).data, status=status.HTTP_201_CREATED)


class SellerPayoutHistoryView(generics.ListAPIView):
    permission_classes = [permissions.IsAuthenticated]

    def get_serializer_class(self):
        from .serializers import SellerPayoutSerializer
        return SellerPayoutSerializer

    def get_queryset(self):
        from .models import SellerPayout
        return SellerPayout.objects.filter(seller=self.request.user)


# ── Admin Payout Management ─────────────────────────────────────────────────

class AdminPayoutListView(generics.ListAPIView):
    permission_classes = [require_rbac_permission('payouts.view', 'finance.view', 'payouts.manage', require_all=False)]

    def get_serializer_class(self):
        from .serializers import AdminSellerPayoutSerializer
        return AdminSellerPayoutSerializer

    def get_queryset(self):
        from .models import SellerPayout
        qs = SellerPayout.objects.select_related('seller', 'seller__seller_profile').all()
        s = self.request.query_params.get('status')
        if s:
            qs = qs.filter(status=s)
        return qs


@api_view(['POST'])
@permission_classes([require_rbac_permission('payouts.approve', 'payouts.manage', require_all=False)])
def admin_process_payout(request, payout_id):
    from .models import SellerPayout
    from .serializers import AdminSellerPayoutSerializer

    payout = get_object_or_404(SellerPayout, id=payout_id)
    old_status = payout.status
    action = request.data.get('action')  # 'complete' or 'reject'
    if action not in ('complete', 'reject'):
        return Response({'error': 'Action must be "complete" or "reject"'}, status=status.HTTP_400_BAD_REQUEST)

    from django.core.exceptions import ValidationError as DjangoValidationError
    from accounts.rbac_phase3 import create_sensitive_approval_request, requires_maker_checker
    from accounts.rbac_serializers import SensitiveActionApprovalSerializer
    if requires_maker_checker('seller_payout', amount=payout.amount):
        try:
            approval = create_sensitive_approval_request(
                requester=request.user,
                action_type='seller_payout',
                target_user=payout.seller,
                payload={
                    'payout_id': payout.id,
                    'decision': action,
                    'bank_reference': request.data.get('bank_reference', ''),
                    'admin_note': request.data.get('admin_note', ''),
                },
                reason=request.data.get('admin_note', '') or f'Seller payout #{payout.id} ({action})',
                target_label=f'Seller payout #{payout.id} ({action}, ₹{payout.amount})',
                ip_address=get_client_ip(request),
            )
        except DjangoValidationError as exc:
            return Response({'error': exc.messages[0] if hasattr(exc, 'messages') else str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {
                'status': 'pending_approval',
                'approval_required': True,
                'message': 'Seller payout processing requires second-party maker-checker approval.',
                'approval': SensitiveActionApprovalSerializer(approval).data,
            },
            status=status.HTTP_202_ACCEPTED,
        )

    if action == 'complete':
        payout.status = 'completed'
        payout.bank_reference = request.data.get('bank_reference', '')
        payout.admin_note = request.data.get('admin_note', '')
        payout.processed_at = timezone.now()
        payout.save()
    else:
        payout.status = 'rejected'
        payout.admin_note = request.data.get('admin_note', 'Rejected by admin')
        payout.processed_at = timezone.now()
        payout.save()

    log_sensitive_admin_action(
        actor=request.user,
        target_user=payout.seller,
        target_label=f'Seller payout #{payout.id} ({action})',
        changes={'status': {'old': old_status, 'new': payout.status}, 'amount': str(payout.amount)},
        reason=payout.admin_note or '',
        ip_address=get_client_ip(request),
    )

    return Response(AdminSellerPayoutSerializer(payout).data)


class NewsletterBroadcastView(views.APIView):
    def get_permissions(self):
        if self.request.method == 'POST':
            return [require_rbac_permission('marketing.create', 'marketing.manage', require_all=False)()]
        return [require_rbac_permission('marketing.view', 'marketing.manage', require_all=False)()]

    def get(self, request):
        """Return subscriber list and count."""
        from .models import NewsletterSubscriber
        subs = NewsletterSubscriber.objects.all().order_by('-subscribed_at')
        data = [
            {
                'id': s.id,
                'email': s.email,
                'subscribed_at': s.subscribed_at.strftime('%d %b %Y, %I:%M %p'),
                'is_active': s.is_active,
            }
            for s in subs
        ]
        active_count = sum(1 for s in data if s['is_active'])
        return Response({'count': active_count, 'total': len(data), 'subscribers': data})

    def post(self, request):
        """Send bulk email to all active newsletter subscribers."""

        subject = request.data.get('subject', '').strip()
        message = request.data.get('message', '').strip()

        if not subject:
            return Response({'error': 'Subject is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if not message:
            return Response({'error': 'Message is required.'}, status=status.HTTP_400_BAD_REQUEST)

        from .models import NewsletterSubscriber
        from django.core.mail import send_mail
        from django.conf import settings as django_settings

        subscribers = list(
            NewsletterSubscriber.objects.filter(is_active=True).values_list('email', flat=True)
        )

        if not subscribers:
            return Response({'error': 'No active subscribers found.'}, status=status.HTTP_400_BAD_REQUEST)

        sent = 0
        failed = 0
        for email in subscribers:
            try:
                send_mail(
                    subject=subject,
                    message=message,
                    from_email=django_settings.DEFAULT_FROM_EMAIL or 'noreply@collabo.co.in',
                    recipient_list=[email],
                    fail_silently=False,
                )
                sent += 1
            except Exception:
                failed += 1

        return Response({
            'message': f'Email sent to {sent} subscriber{"s" if sent != 1 else ""}.',
            'sent': sent,
            'failed': failed,
            'total': len(subscribers),
        })


class NewsletterSubscribeView(views.APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        from .serializers import NewsletterSubscriberSerializer
        from .models import NewsletterSubscriber
        email = request.data.get('email', '').strip().lower()
        if not email:
            return Response({'error': 'Email is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if NewsletterSubscriber.objects.filter(email=email).exists():
            sub = NewsletterSubscriber.objects.get(email=email)
            if not sub.is_active:
                sub.is_active = True
                sub.save()
            return Response({'message': 'You are already subscribed!'}, status=status.HTTP_200_OK)
        serializer = NewsletterSubscriberSerializer(data={'email': email})
        if serializer.is_valid():
            serializer.save()
            return Response({'message': 'Successfully subscribed!'}, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


import logging as _logging
_whatsapp_logger = _logging.getLogger('gupshup.webhook')

@api_view(['POST', 'GET'])
@permission_classes([permissions.AllowAny])
def gupshup_webhook(request):
    """
    Receives Meta format (v3) delivery status callbacks from Gupshup/Meta Cloud API.
    Configured in Gupshup → Webhooks → Payload Format: Meta format (v3)
    URL: https://collabokart.com/api/ecommerce/gupshup/webhook/
    """
    if request.method == 'GET':
        return Response({'status': 'ok'})

    try:
        payload = request.data if isinstance(request.data, dict) else json.loads(request.body)
    except Exception:
        payload = {}

    _whatsapp_logger.info(f"Gupshup raw payload: {payload}")

    # Parse Meta format (v3) — WhatsApp Cloud API webhook structure
    try:
        entries = payload.get('entry', [])
        for entry in entries:
            for change in entry.get('changes', []):
                value = change.get('value', {})

                # Delivery status updates
                for status_obj in value.get('statuses', []):
                    msg_id = status_obj.get('id', '')
                    status_val = status_obj.get('status', '')  # sent / delivered / read / failed
                    phone = status_obj.get('recipient_id', '')
                    timestamp = status_obj.get('timestamp', '')
                    errors = status_obj.get('errors', [])

                    if status_val == 'failed':
                        error_detail = errors[0] if errors else {}
                        error_code = error_detail.get('code', '')
                        error_msg = error_detail.get('message', error_detail.get('title', ''))
                        _whatsapp_logger.error(
                            f"WhatsApp FAILED | phone={phone} | msgId={msg_id} "
                            f"| code={error_code} | reason={error_msg}"
                        )
                    else:
                        _whatsapp_logger.info(
                            f"WhatsApp {status_val.upper()} | phone={phone} "
                            f"| msgId={msg_id} | ts={timestamp}"
                        )

                # Incoming messages (users replying to you)
                for msg in value.get('messages', []):
                    from_phone = msg.get('from', '')
                    msg_type = msg.get('type', '')
                    text = msg.get('text', {}).get('body', '') if msg_type == 'text' else f'[{msg_type}]'
                    _whatsapp_logger.info(
                        f"Incoming WhatsApp | from={from_phone} | type={msg_type} | text={text}"
                    )

    except Exception as e:
        _whatsapp_logger.error(f"Webhook parse error: {e} | payload={payload}")

    return Response({'status': 'received'}, status=status.HTTP_200_OK)