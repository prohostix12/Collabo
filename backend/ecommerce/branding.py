"""Products Collabo resells are shown to buyers as "Sold by CollaboKart".

The real source (vendor, seller store) stays visible to admins and to the account
that lists the product. Masking happens in the API, not just on screen.
"""
from django.db.models import Q

from accounts.rbac import user_has_any_permission

SELLER_LABEL = 'CollaboKart'

ADMIN_PERMISSIONS = ('products.view', 'products.manage', 'inventory.view', 'inventory.manage',
                     'orders.view', 'orders.manage')


def is_catalog_admin(user):
    if not user or not user.is_authenticated:
        return False
    if not hasattr(user, '_is_catalog_admin'):
        user._is_catalog_admin = bool(user_has_any_permission(user, ADMIN_PERMISSIONS))
    return user._is_catalog_admin


def collabo_q():
    """Products sold as CollaboKart: the product's own setting wins over its vendor's."""
    return Q(sell_as_collabo=True) | Q(sell_as_collabo__isnull=True, vendor__sell_as_collabo=True)


def mask_product(data, product):
    """Strip everything that names the source from a serialized product."""
    profile = getattr(product.seller, 'seller_profile', None)
    source_names = {n.strip().lower() for n in (
        product.vendor.name if product.vendor else '',
        profile.store_name if profile else '',
    ) if n}
    data['seller_username'] = SELLER_LABEL
    data['seller_store_name'] = SELLER_LABEL
    data['seller_store_slug'] = None
    data['seller_info'] = ''
    data['vendor'] = None
    data['sell_as_collabo'] = None
    if data.get('vendor_details'):
        data['vendor_details'] = {**data['vendor_details'], 'id': None, 'name': SELLER_LABEL, 'sell_as_collabo': None}
    if (data.get('brand') or '').strip().lower() in source_names:
        data['brand'] = ''
    return data
