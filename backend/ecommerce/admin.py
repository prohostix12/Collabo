from django.contrib import admin
from .models import Product, CustomerReview, ProductReview, SellerReview, Order, CustomerReferralLink, WalletTransaction, WalletPayout
from .tasks import broadcast_offer

@admin.register(CustomerReview)
class CustomerReviewAdmin(admin.ModelAdmin):
    list_display = ('product', 'user', 'rating', 'created_at')
    list_filter = ('rating', 'created_at')
    search_fields = ('product__name', 'user__username', 'comment')

@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    list_display = ('name', 'category', 'brand', 'price', 'seller')
    search_fields = ('name', 'category', 'brand', 'sku')
    list_filter = ('category', 'brand')

@admin.register(ProductReview)
class ProductReviewAdmin(admin.ModelAdmin):
    list_display = ('product', 'influencer', 'rating', 'created_at')

@admin.register(SellerReview)
class SellerReviewAdmin(admin.ModelAdmin):
    list_display = ('seller', 'buyer', 'order', 'rating', 'created_at')

@admin.register(CustomerReferralLink)
class CustomerReferralLinkAdmin(admin.ModelAdmin):
    list_display = ('user', 'product', 'referral_code', 'created_at')
    search_fields = ('user__username', 'product__name', 'referral_code')

@admin.register(WalletTransaction)
class WalletTransactionAdmin(admin.ModelAdmin):
    list_display = ('user', 'amount', 'level', 'status', 'reason', 'order', 'created_at')
    list_filter = ('status', 'level')
    search_fields = ('user__username', 'reason')

@admin.register(WalletPayout)
class WalletPayoutAdmin(admin.ModelAdmin):
    list_display = ('user', 'amount', 'status', 'requested_at', 'processed_at')
    list_filter = ('status',)
    search_fields = ('user__username',)

# New Order admin with bulk offer action
@admin.action(description='Send bulk promotional offer to users of selected orders')
def send_bulk_offer(modeladmin, request, queryset):
    # Extract unique user IDs from selected orders
    user_ids = list(queryset.values_list('user_id', flat=True).distinct())
    # Placeholder coupon details – replace with real values as needed
    coupon_code = 'PROMO2026'
    discount_pct = 15
    description = 'Special 15% off on all items! Use code PROMO2026.'
    broadcast_offer.delay(coupon_code, discount_pct, description, user_ids)

@admin.register(Order)
class OrderAdmin(admin.ModelAdmin):
    list_display = ('order_id', 'user', 'status', 'payment_status', 'total_amount', 'created_at')
    list_filter = ('status', 'payment_status')
    search_fields = ('order_id', 'user__username')
    actions = [send_bulk_offer]


from .models import ReferralPointEntry, ReferralRound


@admin.register(ReferralRound)
class ReferralRoundAdmin(admin.ModelAdmin):
    list_display = ('number', 'started_at', 'ended_at', 'started_by')


@admin.register(ReferralPointEntry)
class ReferralPointEntryAdmin(admin.ModelAdmin):
    list_display = ('earner', 'buyer', 'order', 'kind', 'status', 'points', 'round', 'flagged', 'created_at')
    list_filter = ('status', 'kind', 'flagged', 'round')
    search_fields = ('earner__username', 'earner__email', 'buyer__username', 'order__order_id')
    readonly_fields = [f.name for f in ReferralPointEntry._meta.fields]


from .models import InventoryImport, InventoryImportChange


class _ReadOnlyAdmin(admin.ModelAdmin):
    """Upload records are evidence: they can be read and filtered, never edited."""
    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False


@admin.register(InventoryImport)
class InventoryImportAdmin(_ReadOnlyAdmin):
    list_display = ('id', 'file_name', 'uploaded_by', 'status', 'total_rows', 'updated_count', 'unchanged_count',
                    'not_found_count', 'skipped_count', 'created_at', 'finished_at')
    list_filter = ('status', 'created_at')
    search_fields = ('file_name', 'uploaded_by__username')


@admin.register(InventoryImportChange)
class InventoryImportChangeAdmin(_ReadOnlyAdmin):
    list_display = ('upload', 'row_number', 'product_name', 'sku', 'matched_by', 'status', 'changes', 'created_at')
    list_filter = ('status', 'matched_by', 'upload')
    search_fields = ('product_name', 'sku')
    raw_id_fields = ('product', 'variant', 'upload')
