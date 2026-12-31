from rest_framework import serializers
from django.conf import settings
from .models import Product, Cart, CartItem, Address, Order, OrderItem, Category, Brand, ProductReview, AffiliateCommission, StoreSettings, CustomerReview, ProductInfluencerMedia, SellerReview, SellerPayout, NewsletterSubscriber, Wishlist, CustomerReferralLink, WalletTransaction, WalletPayout, Vendor, ProductVariant, InventoryMovement, VariantImage, VariantChangeLog

from .branding import is_catalog_admin, mask_product

class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ['id', 'name', 'icon', 'order', 'attribute_schema', 'parent']

    def validate_name(self, name):
        name = (name or '').strip()
        if not name:
            raise serializers.ValidationError('Give the category a name.')
        return name

    def validate_parent(self, parent):
        # One level only: a main category holds subcategories, a subcategory holds nothing.
        if parent is None:
            return parent
        if self.instance and parent.pk == self.instance.pk:
            raise serializers.ValidationError("A category can't be its own main category.")
        if parent.parent_id:
            raise serializers.ValidationError(f'"{parent.name}" is a subcategory. Pick a main category.')
        if self.instance and self.instance.subcategories.exists():
            raise serializers.ValidationError(f'"{self.instance.name}" has subcategories, so it can\'t go under another category.')
        return parent

class BrandSerializer(serializers.ModelSerializer):
    class Meta:
        model = Brand
        fields = ['id', 'name']

class VendorSerializer(serializers.ModelSerializer):
    # The PDF itself is only downloadable through the admin-only endpoint.
    return_policy_pdf = serializers.FileField(write_only=True, required=False)
    remove_return_policy_pdf = serializers.BooleanField(write_only=True, required=False)

    class Meta:
        model = Vendor
        fields = ['id', 'name', 'return_policy', 'delivery_time', 'delivery_charge', 'sell_as_collabo',
                  'return_policy_pdf', 'return_policy_pdf_name', 'remove_return_policy_pdf']
        read_only_fields = ['return_policy_pdf_name']

    def validate_return_policy_pdf(self, f):
        if f.size > 5 * 1024 * 1024:
            raise serializers.ValidationError('The PDF must be under 5 MB.')
        start = f.read(5)
        f.seek(0)
        if not f.name.lower().endswith('.pdf') or start != b'%PDF-':
            raise serializers.ValidationError('Please upload a PDF file.')
        return f

    def _apply_pdf(self, data, old=None):
        remove = data.pop('remove_return_policy_pdf', False)
        upload = data.get('return_policy_pdf')
        if upload:
            data['return_policy_pdf_name'] = upload.name[-200:]
        elif remove:
            data['return_policy_pdf'] = ''
            data['return_policy_pdf_name'] = ''
        if (upload or remove) and old and old.return_policy_pdf:
            old.return_policy_pdf.delete(save=False)
        return data

    def create(self, validated_data):
        return super().create(self._apply_pdf(validated_data))

    def update(self, instance, validated_data):
        return super().update(instance, self._apply_pdf(validated_data, instance))

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not is_catalog_admin(getattr(self.context.get('request'), 'user', None)):
            data.pop('return_policy_pdf_name', None)
        return data

def _force_https(url):
    if isinstance(url, str) and url.startswith('http://'):
        return 'https://' + url[7:]
    return url

class VariantImageSerializer(serializers.ModelSerializer):
    class Meta:
        model = VariantImage
        fields = ['id', 'variant', 'image', 'order']
        read_only_fields = ['id']


class VariantChangeLogSerializer(serializers.ModelSerializer):
    actor_username = serializers.ReadOnlyField(source='actor.username')
    variant_sku = serializers.SerializerMethodField()
    product_name = serializers.SerializerMethodField()
    product_id = serializers.SerializerMethodField()
    seller_username = serializers.SerializerMethodField()

    def get_variant_sku(self, obj):
        if obj.variant_id and obj.variant:
            return obj.variant.sku
        if obj.product_id:
            return 'Base Product'
        return None

    def get_product_name(self, obj):
        if obj.variant_id and obj.variant and obj.variant.product_id:
            return obj.variant.product.name
        if obj.product_id and obj.product:
            return obj.product.name
        return None

    def get_product_id(self, obj):
        if obj.variant_id and obj.variant and obj.variant.product_id:
            return obj.variant.product_id
        return obj.product_id

    def get_seller_username(self, obj):
        if obj.variant_id and obj.variant and obj.variant.seller_id:
            return obj.variant.seller.username
        if obj.product_id and obj.product and obj.product.seller_id:
            return obj.product.seller.username
        return None

    def get_actor_role(self, obj):
        if obj.actor and (obj.actor.is_staff or obj.actor.user_type == 'admin'):
            return 'Admin'
        return 'Seller' if obj.actor else ''
    actor_role = serializers.SerializerMethodField()

    class Meta:
        model = VariantChangeLog
        fields = [
            'id', 'variant', 'variant_sku', 'product_id', 'product_name', 'seller_username',
            'actor', 'actor_username', 'actor_role', 'action', 'changes', 'created_at',
        ]
        read_only_fields = fields


class ProductVariantSerializer(serializers.ModelSerializer):
    is_in_stock = serializers.ReadOnlyField()
    is_low_stock = serializers.ReadOnlyField()
    display_image = serializers.ReadOnlyField()
    discount_percent = serializers.ReadOnlyField()
    gallery_images = VariantImageSerializer(many=True, read_only=True)

    class Meta:
        model = ProductVariant
        fields = [
            'id', 'product', 'sku', 'attributes', 'hex_code', 'regular_price', 'price', 'discount_percent',
            'stock', 'is_active', 'image', 'display_image', 'gallery_images', 'low_stock_threshold',
            'is_in_stock', 'is_low_stock', 'hs_code', 'country_of_origin', 'stock_location', 'bin_name',
            'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def validate(self, attrs):
        # Duplicate-combination check at the application level (the model's
        # attributes_key unique_together is the DB-level backstop for races).
        product = attrs.get('product') or getattr(self.instance, 'product', None)
        attributes = attrs.get('attributes', getattr(self.instance, 'attributes', {}) if self.instance else {})
        if product is not None:
            key = '|'.join(f"{k}:{v}" for k, v in sorted((attributes or {}).items()))
            qs = ProductVariant.objects.filter(product=product, attributes_key=key)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError('A variant with this exact attribute combination already exists for this product.')

        sku = attrs.get('sku', '').strip() if attrs.get('sku') else ''
        if sku:
            seller = (product.seller if product else getattr(self.instance, 'seller', None))
            qs = ProductVariant.objects.filter(seller=seller, sku=sku)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({'sku': 'You already have a variant with this SKU.'})

        # Selling price must never exceed the MRP — check against whichever of
        # the two fields is actually changing, falling back to the existing
        # instance's value for the one that isn't in this request.
        regular_price = attrs.get('regular_price', getattr(self.instance, 'regular_price', None) if self.instance else None)
        price = attrs.get('price', getattr(self.instance, 'price', None) if self.instance else None)
        if regular_price is not None and price is not None and price > regular_price:
            raise serializers.ValidationError({'price': 'Selling price cannot exceed the regular price (MRP).'})
        return attrs


class AdminProductVariantSerializer(ProductVariantSerializer):
    """Same as ProductVariantSerializer but with extra read-only context fields
    (product/seller identity) so the admin variant-management table doesn't need
    N+1 follow-up requests per row. Write validation is unchanged (inherited)."""
    product_name = serializers.ReadOnlyField(source='product.name')
    product_image = serializers.ReadOnlyField(source='product.image')
    seller_username = serializers.ReadOnlyField(source='seller.username')
    seller_store_name = serializers.SerializerMethodField()

    def get_seller_store_name(self, obj):
        profile = getattr(obj.seller, 'seller_profile', None)
        return profile.store_name if profile else ''

    class Meta(ProductVariantSerializer.Meta):
        fields = ProductVariantSerializer.Meta.fields + ['product_name', 'product_image', 'seller_username', 'seller_store_name']


class InventoryMovementSerializer(serializers.ModelSerializer):
    product_name = serializers.ReadOnlyField(source='product.name')
    variant_sku = serializers.ReadOnlyField(source='variant.sku')
    actor_username = serializers.ReadOnlyField(source='actor.username')
    order_display_id = serializers.ReadOnlyField(source='order.order_id')

    class Meta:
        model = InventoryMovement
        fields = [
            'id', 'product', 'product_name', 'variant', 'variant_sku', 'change',
            'resulting_stock', 'reason', 'note', 'order', 'order_display_id',
            'actor', 'actor_username', 'created_at',
        ]
        read_only_fields = fields


class ProductSerializer(serializers.ModelSerializer):
    seller_username = serializers.ReadOnlyField(source='seller.username')
    id = serializers.IntegerField(required=False)
    vendor_details = VendorSerializer(source='vendor', read_only=True)
    purchase_count = serializers.SerializerMethodField()
    seller_store_slug = serializers.SerializerMethodField()
    seller_store_name = serializers.SerializerMethodField()
    variants = ProductVariantSerializer(many=True, read_only=True)
    has_variants = serializers.ReadOnlyField()
    # Filled only on dashboard lists that ask for it (?with_upload_changes=1).
    last_upload_change = serializers.SerializerMethodField()

    class Meta:
        model = Product
        fields = [
            'id', 'seller', 'seller_username', 'status', 'rejection_reason', 'is_active', 'name', 'category', 'brand',
            'vendor', 'vendor_details', 'sell_as_collabo', 'return_policy',
            'price', 'discount_price', 'discount_percent', 'rating', 'reviews_count', 'purchase_count',
            'image', 'images', 'colors', 'description', 'stock', 'sku', 'hs_code', 'country_of_origin',
            'stock_location', 'bin_name', 'delivery', 'specifications', 'attributes',
            'highlights', 'offers', 'seller_info', 'qa_section', 'seller_store_slug', 'seller_store_name',
            'product_shipping_charge', 'commission_rate', 'link_discount_percent', 'created_at', 'updated_at',
            'variants', 'has_variants', 'last_upload_change',
        ]
        # status/rejection_reason are admin-controlled only — set via the approve/reject
        # actions on ProductViewSet, never directly through create/update payloads.
        read_only_fields = ['seller', 'discount_percent', 'status', 'rejection_reason']

    def validate(self, attrs):
        # Only admins decide what is presented as CollaboKart's own.
        request = self.context.get('request')
        if 'sell_as_collabo' in attrs and not is_catalog_admin(getattr(request, 'user', None)):
            attrs.pop('sell_as_collabo')
        return super().validate(attrs)

    def get_last_upload_change(self, obj):
        changes = getattr(obj, 'upload_changes', None)
        if not changes:
            return None
        c = changes[0]
        return {'upload': c.upload_id, 'file_name': c.upload.file_name, 'date': c.created_at, 'changes': c.changes}

    def get_purchase_count(self, obj):
        """Units actually bought: all non-cancelled, non-returned order lines."""
        annotated = getattr(obj, 'purchase_count_annotated', None)
        if annotated is not None:
            return annotated
        from django.db.models import Sum
        return obj.orderitem_set.exclude(order__status__in=['cancelled', 'returned']).aggregate(n=Sum('quantity'))['n'] or 0

    def _seller_storefront(self, obj):
        """Only return a storefront if the seller has an approved profile with a slug."""
        profile = getattr(obj.seller, 'seller_profile', None)
        if profile and profile.verification_status == 'approved' and profile.store_slug:
            return profile
        return None

    def get_seller_store_slug(self, obj):
        profile = self._seller_storefront(obj)
        # A hidden store keeps its name on the product page but loses the link.
        return profile.store_slug if profile and profile.store_visible else None

    def get_seller_store_name(self, obj):
        profile = self._seller_storefront(obj)
        return profile.store_name if profile else None

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['image'] = _force_https(data.get('image'))
        if isinstance(data.get('images'), list):
            data['images'] = [_force_https(u) for u in data['images']]
        if isinstance(data.get('colors'), list):
            data['colors'] = [
                {**c, 'image': _force_https(c.get('image'))} if isinstance(c, dict) else c
                for c in data['colors']
            ]
        data['sold_as_collabo'] = instance.sold_as_collabo
        if data['sold_as_collabo']:
            user = getattr(self.context.get('request'), 'user', None)
            own = bool(user and user.is_authenticated and user.pk == instance.seller_id)
            if not (own or is_catalog_admin(user)):
                mask_product(data, instance)
        return data

class CartItemSerializer(serializers.ModelSerializer):
    product_details = ProductSerializer(source='product', read_only=True)
    variant_details = ProductVariantSerializer(source='variant', read_only=True)

    class Meta:
        model = CartItem
        fields = ['id', 'product', 'product_details', 'variant', 'variant_details', 'quantity']

class CartSerializer(serializers.ModelSerializer):
    items = CartItemSerializer(many=True, read_only=True)
    user_username = serializers.ReadOnlyField(source='user.username')

    class Meta:
        model = Cart
        fields = ['id', 'user', 'user_username', 'items', 'created_at', 'updated_at']
        read_only_fields = ['user']

class AddressSerializer(serializers.ModelSerializer):
    class Meta:
        model = Address
        fields = ['id', 'user', 'name', 'phone', 'street_address', 'city', 'district', 'state', 'postal_code', 'is_default']
        read_only_fields = ['user']

class OrderItemSerializer(serializers.ModelSerializer):
    product_details = ProductSerializer(source='product', read_only=True)

    class Meta:
        model = OrderItem
        fields = ['id', 'product', 'product_details', 'variant', 'variant_sku', 'variant_attributes', 'price', 'quantity']

class OrderSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)
    address_details = AddressSerializer(source='address', read_only=True)
    user_username = serializers.ReadOnlyField(source='user.username')

    class Meta:
        model = Order
        fields = [
            'id', 'order_id', 'user', 'user_username', 'address', 'address_details',
            'total_amount', 'discount_amount', 'delivery_charge', 'cod_fee',
            'online_paid_amount', 'cod_remaining_amount', 'final_amount',
            'payment_method', 'payment_status', 'status', 'items',
            'referral_code', 'referral_map', 'created_at', 'updated_at',
            'cancel_reason', 'cancel_comment', 'cancel_attachments', 'cancelled_at',
            'return_reason', 'return_comment', 'return_requested_at',
            'tracking_number', 'shipping_provider', 'shipped_at',
            'expected_delivery_date', 'sent_to_partner',
        ]
        read_only_fields = [
            'user', 'order_id', 'total_amount', 'discount_amount', 'delivery_charge',
            'cod_fee', 'online_paid_amount', 'cod_remaining_amount',
            'final_amount', 'payment_status', 'cancelled_at', 'return_requested_at',
            'shipped_at'
        ]

class ProductReviewSerializer(serializers.ModelSerializer):
    influencer_username = serializers.ReadOnlyField(source='influencer.username')
    product_name = serializers.ReadOnlyField(source='product.name')
    referral_link = serializers.SerializerMethodField()

    class Meta:
        model = ProductReview
        fields = ['id', 'product', 'product_name', 'influencer', 'influencer_username', 'rating', 'comment', 'referral_code', 'referral_link', 'custom_discount_percent', 'custom_commission_rate', 'custom_price', 'created_at']
        read_only_fields = ['influencer', 'referral_code', 'referral_link']

    def get_referral_link(self, obj):
        return f"{settings.FRONTEND_URL}/?ref={obj.referral_code}&pid={obj.product.id}"

class CustomerReferralLinkSerializer(serializers.ModelSerializer):
    username = serializers.ReadOnlyField(source='user.username')
    product_name = serializers.ReadOnlyField(source='product.name')
    product_image = serializers.ReadOnlyField(source='product.image')
    link_discount_percent = serializers.ReadOnlyField(source='product.link_discount_percent')
    referred_via_username = serializers.ReadOnlyField(source='referred_via.username')
    referral_link = serializers.SerializerMethodField()

    class Meta:
        model = CustomerReferralLink
        fields = ['id', 'product', 'product_name', 'product_image', 'user', 'username', 'referral_code', 'referral_link', 'link_discount_percent', 'referred_via_username', 'created_at']
        read_only_fields = ['user', 'referral_code', 'referral_link', 'referred_via_username']

    def get_referral_link(self, obj):
        return f"{settings.FRONTEND_URL}/?ref={obj.referral_code}&pid={obj.product.id}"

class WalletTransactionSerializer(serializers.ModelSerializer):
    product_name = serializers.ReadOnlyField(source='product.name')

    class Meta:
        model = WalletTransaction
        fields = ['id', 'amount', 'level', 'status', 'reason', 'product', 'product_name', 'order', 'created_at']

class WalletPayoutSerializer(serializers.ModelSerializer):
    username = serializers.ReadOnlyField(source='user.username')

    class Meta:
        model = WalletPayout
        fields = ['id', 'user', 'username', 'amount', 'status', 'account_holder_name', 'account_number',
                  'ifsc_code', 'bank_reference', 'admin_note', 'requested_at', 'processed_at']
        read_only_fields = ['user', 'status', 'bank_reference', 'admin_note', 'requested_at', 'processed_at']

class CustomerReviewSerializer(serializers.ModelSerializer):
    username = serializers.ReadOnlyField(source='user.username')
    product_name = serializers.ReadOnlyField(source='product.name')

    class Meta:
        model = CustomerReview
        fields = ['id', 'product', 'product_name', 'user', 'username', 'rating', 'comment', 'image', 'created_at']
        read_only_fields = ['user']

class StoreSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = StoreSettings
        fields = [
            'ticker_text', 'ticker_coupon_highlight',
            'hero_badge_text', 'hero_headline', 'hero_subheadline',
            'hero_cta_primary', 'hero_cta_secondary',
            'category_images',
            'show_deals_section', 'deals_timer_hours', 'deals_cycle_anchor', 'deals_product_ids', 'trending_product_ids',
            'korean_product_ids',
            'show_weekly_deals_section', 'weekly_deals_timer_hours', 'weekly_deals_cycle_anchor', 'weekly_deals_product_ids',
            'show_new_arrivals_section', 'show_best_sellers_section',
            'discovery_layout_mode', 'discovery_section_position',
            'new_arrivals_title', 'new_arrivals_subtitle', 'best_sellers_title', 'best_sellers_subtitle',
            'trending_phones_title', 'trending_phones_subtitle', 'trending_phones_product_ids',
            'coupon_codes', 'testimonials',
            'footer_tagline', 'copyright_text',
            'hero_card_carousel_enabled', 'hero_card_slides',
            'trusted_partners', 'trusted_partners_title',
            'promo_cards',
            'seller_hub_banner_image',
            'shipping_charge', 'free_shipping_threshold', 'serviceable_pincodes',
            'referral_points_rate', 'referral_points_first_order_rate', 'referral_points_own_first_order_rate',
            'referral_points_min_order',
            'updated_at'
        ]
        read_only_fields = ['updated_at', 'deals_cycle_anchor', 'weekly_deals_cycle_anchor']

    MAX_KOREAN = 24

    def validate_korean_product_ids(self, value):
        """Only products that exist, each once, in the order given (at most MAX_KOREAN)."""
        if not isinstance(value, list):
            raise serializers.ValidationError('Send a list of product ids.')
        ids = []
        for v in value:
            try:
                n = int(v)
            except (TypeError, ValueError):
                raise serializers.ValidationError(f'"{v}" is not a product id.')
            if n not in ids:
                ids.append(n)
        if len(ids) > self.MAX_KOREAN:
            raise serializers.ValidationError(f'Pick at most {self.MAX_KOREAN} products.')
        existing = set(Product.objects.filter(pk__in=ids).values_list('pk', flat=True))
        return [i for i in ids if i in existing]

    def _percent(self, value):
        if value is not None and not (0 <= value <= 100):
            raise serializers.ValidationError('Must be between 0 and 100.')
        return value

    def validate_referral_points_rate(self, value):
        return self._percent(value)

    def validate_referral_points_first_order_rate(self, value):
        return self._percent(value)

    def validate_referral_points_own_first_order_rate(self, value):
        return self._percent(value)

    def validate_referral_points_min_order(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError('Must be 0 or more.')
        return value


class ProductInfluencerMediaSerializer(serializers.ModelSerializer):
    file_url = serializers.SerializerMethodField()

    class Meta:
        model = ProductInfluencerMedia
        fields = ['id', 'product', 'media_type', 'file', 'file_url', 'title', 'uploaded_at']
        read_only_fields = ['uploaded_at']

    def get_file_url(self, obj):
        request = self.context.get('request')
        if obj.file and request:
            return request.build_absolute_uri(obj.file.url)
        return obj.file.url if obj.file else None


class SellerReviewSerializer(serializers.ModelSerializer):
    buyer_username = serializers.ReadOnlyField(source='buyer.username')

    class Meta:
        model = SellerReview
        fields = ['id', 'buyer', 'buyer_username', 'seller', 'order', 'rating', 'comment', 'created_at']
        read_only_fields = ['buyer', 'created_at']


class SellerPayoutSerializer(serializers.ModelSerializer):
    seller_username = serializers.ReadOnlyField(source='seller.username')

    class Meta:
        model = SellerPayout
        fields = ['id', 'seller', 'seller_username', 'amount', 'status',
                  'bank_reference', 'admin_note', 'requested_at', 'processed_at']
        read_only_fields = ['seller', 'status', 'bank_reference', 'admin_note',
                            'requested_at', 'processed_at']


class AdminSellerPayoutSerializer(SellerPayoutSerializer):
    seller_email = serializers.ReadOnlyField(source='seller.email')
    seller_details = serializers.SerializerMethodField()
    eligibility = serializers.SerializerMethodField()

    class Meta(SellerPayoutSerializer.Meta):
        fields = SellerPayoutSerializer.Meta.fields + ['seller_email', 'seller_details', 'eligibility']

    def get_seller_details(self, obj):
        profile = getattr(obj.seller, 'seller_profile', None)
        if not profile:
            return None
        return {
            'store_name': profile.store_name,
            'verification_status': profile.verification_status,
            'tax_id': profile.tax_id,
            'bank_name': profile.bank_name,
            'bank_account_number': profile.bank_account_number,
            'bank_ifsc': profile.bank_ifsc,
        }

    def get_eligibility(self, obj):
        from decimal import Decimal
        from django.db.models import Sum, F
        from .models import OrderItem, StoreSettings, SellerPayout

        seller = obj.seller
        delivered_items = OrderItem.objects.filter(
            product__seller=seller,
            order__status='delivered',
            order__payment_status='completed',
        )
        delivered_orders_count = delivered_items.values('order_id').distinct().count()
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
        profile = getattr(seller, 'seller_profile', None)
        is_custom_commission = bool(profile and profile.commission_rate is not None)
        if is_custom_commission:
            commission_rate = float(profile.commission_rate)

        platform_fee = (total_revenue * Decimal(str(commission_rate))) / Decimal('100')
        net_earnings = total_revenue - platform_fee

        completed_payouts = SellerPayout.objects.filter(
            seller=seller, status='completed'
        ).exclude(id=obj.id).aggregate(total=Sum('amount'))['total'] or Decimal('0')

        other_pending_payouts = SellerPayout.objects.filter(
            seller=seller, status__in=['pending', 'processing']
        ).exclude(id=obj.id).aggregate(total=Sum('amount'))['total'] or Decimal('0')

        eligible_balance = max(net_earnings - completed_payouts - other_pending_payouts, Decimal('0'))
        remaining_after = eligible_balance - obj.amount

        profile = getattr(seller, 'seller_profile', None)
        kyc_approved = bool(profile and profile.verification_status == 'approved')
        has_bank = bool(profile and profile.bank_account_number and profile.bank_ifsc)
        balance_ok = obj.amount <= eligible_balance and obj.amount >= Decimal('100')

        issues = []
        if not balance_ok:
            issues.append('Requested amount exceeds eligible balance')
        if not kyc_approved:
            issues.append(f"Seller KYC is {profile.verification_status if profile else 'missing'}")
        if not has_bank:
            issues.append('Bank account / IFSC missing')

        return {
            'delivered_orders_count': delivered_orders_count,
            'total_revenue': str(total_revenue),
            'commission_rate': commission_rate,
            'platform_fee': str(platform_fee),
            'net_earnings': str(net_earnings),
            'completed_payouts': str(completed_payouts),
            'other_pending_payouts': str(other_pending_payouts),
            'eligible_balance': str(eligible_balance),
            'remaining_after': str(max(remaining_after, Decimal('0'))),
            'is_eligible': balance_ok and kyc_approved and has_bank,
            'balance_ok': balance_ok,
            'kyc_approved': kyc_approved,
            'has_bank': has_bank,
            'issues': issues,
        }


class NewsletterSubscriberSerializer(serializers.ModelSerializer):
    class Meta:
        model = NewsletterSubscriber
        fields = ['id', 'email', 'subscribed_at']

class WishlistSerializer(serializers.ModelSerializer):
    product_details = ProductSerializer(source='product', read_only=True)
    class Meta:
        model = Wishlist
        fields = ['id', 'product', 'product_details', 'created_at']
        read_only_fields = ['created_at']
        read_only_fields = ['subscribed_at']