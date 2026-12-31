from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .thumbs import product_thumb
from .restock import AdminStockAlertSummary, StockAlertView
from .inventory_import import (
    import_inventory, download_inventory_import, InventoryImportListView, InventoryImportChangeListView,
    download_preview_not_found, download_import_not_found,
)
from .views import (
    ProductViewSet, CartViewSet, AddressViewSet, OrderViewSet, WishlistViewSet,
    CategoryViewSet, BrandViewSet, ProductReviewViewSet, CustomerReviewViewSet, VendorViewSet,
    PlatformSettingsView, StoreSettingsView, check_pincode, seller_hub_stats, AdminAffiliatesView,
    AdminUpdateAffiliateRateView, RecordReferralClickView, ResolveReferralView,
    AdminAnalyticsView, create_razorpay_order, verify_razorpay_payment, razorpay_webhook,
    BroadcastOfferView,
    upload_influencer_media, list_influencer_media, delete_influencer_media,
    import_shopify_csv, import_template, import_report,
    SellerStorefrontView, seller_reviews,
    SellerEarningsView, seller_withdraw, SellerPayoutHistoryView, SellerProductAnalyticsView, SellerOrdersView,
    AdminPayoutListView, admin_process_payout,
    NewsletterSubscribeView,
    NewsletterBroadcastView,
    gupshup_webhook,
    CustomerReferralLinkViewSet, WalletView, AdminWalletsView,
    wallet_withdraw, WalletPayoutHistoryView, AdminWalletPayoutListView, admin_process_wallet_payout,
    ProductVariantViewSet, InventoryMovementListView, VariantChangeLogListView,
)

router = DefaultRouter()
router.register('products', ProductViewSet, basename='products')
router.register('product-variants', ProductVariantViewSet, basename='product-variants')
router.register('cart', CartViewSet, basename='cart')
router.register('addresses', AddressViewSet, basename='addresses')
router.register('orders', OrderViewSet, basename='orders')
router.register('categories', CategoryViewSet, basename='categories')
router.register('brands', BrandViewSet, basename='brands')
router.register('reviews', ProductReviewViewSet, basename='reviews')
router.register('customer-reviews', CustomerReviewViewSet, basename='customer-reviews')
router.register('wishlist', WishlistViewSet, basename='wishlist')
router.register('referral-links', CustomerReferralLinkViewSet, basename='referral-links')
router.register('vendors', VendorViewSet, basename='vendors')

from .referral_points_views import my_referral_points, admin_rounds, admin_start_round, admin_ranking, admin_user_entries

urlpatterns = [
    path('referral-points/', my_referral_points, name='my-referral-points'),
    path('admin/referral-points/rounds/', admin_rounds, name='admin-referral-rounds'),
    path('admin/referral-points/rounds/start/', admin_start_round, name='admin-referral-round-start'),
    path('admin/referral-points/ranking/', admin_ranking, name='admin-referral-ranking'),
    path('admin/referral-points/users/<int:user_id>/', admin_user_entries, name='admin-referral-user'),
    path('wallet/', WalletView.as_view(), name='wallet'),
    path('wallet/withdraw/', wallet_withdraw, name='wallet-withdraw'),
    path('wallet/payouts/', WalletPayoutHistoryView.as_view(), name='wallet-payouts'),
    path('admin/wallet-payouts/', AdminWalletPayoutListView.as_view(), name='admin-wallet-payouts'),
    path('admin/wallet-payouts/<int:payout_id>/process/', admin_process_wallet_payout, name='admin-process-wallet-payout'),
    path('settings/', PlatformSettingsView.as_view(), name='platform-settings'),
    path('store-settings/', StoreSettingsView.as_view(), name='store-settings'),
    path('check-pincode/', check_pincode, name='check-pincode'),
    path('seller-hub-stats/', seller_hub_stats, name='seller-hub-stats'),
    path('admin/affiliates/', AdminAffiliatesView.as_view(), name='admin-affiliates'),
    path('admin/affiliates/<int:pk>/rates/', AdminUpdateAffiliateRateView.as_view(), name='admin-affiliates-rates'),
    path('admin/wallets/', AdminWalletsView.as_view(), name='admin-wallets'),
    path('track-click/', RecordReferralClickView.as_view(), name='track-referral-click'),
    path('resolve-referral/', ResolveReferralView.as_view(), name='resolve-referral'),
    path('admin/analytics/', AdminAnalyticsView.as_view(), name='admin-analytics'),
    path('admin/broadcast-offer/', BroadcastOfferView.as_view(), name='broadcast-offer'),
    path('razorpay/create-order/', create_razorpay_order, name='razorpay-create-order'),
    path('razorpay/verify-payment/', verify_razorpay_payment, name='razorpay-verify-payment'),
    path('razorpay/webhook/', razorpay_webhook, name='razorpay-webhook'),
    path('products/<int:pk>/notify-me/', StockAlertView.as_view(), name='product-notify-me'),
    path('admin/stock-alerts/', AdminStockAlertSummary.as_view(), name='admin-stock-alerts'),
    path('products/<int:product_id>/influencer-media/', list_influencer_media, name='list-influencer-media'),
    path('products/<int:product_id>/influencer-media/upload/', upload_influencer_media, name='upload-influencer-media'),
    path('influencer-media/<int:media_id>/delete/', delete_influencer_media, name='delete-influencer-media'),
    path('product-thumb/<int:product_id>/', product_thumb, name='product-thumb'),
    path('products/import-csv/', import_shopify_csv, name='import-shopify-csv'),
    path('products/import-report/', import_report, name='import-report'),
    path('products/import-template/', import_template, name='import-product-template'),
    # Seller storefront & reviews
    path('sellers/<int:seller_id>/storefront/', SellerStorefrontView.as_view(), name='seller-storefront'),
    path('sellers/<int:seller_id>/reviews/', seller_reviews, name='seller-reviews'),
    # Seller earnings & payouts
    path('seller/earnings/', SellerEarningsView.as_view(), name='seller-earnings'),
    path('seller/withdraw/', seller_withdraw, name='seller-withdraw'),
    path('seller/payouts/', SellerPayoutHistoryView.as_view(), name='seller-payouts'),
    path('seller/analytics/', SellerProductAnalyticsView.as_view(), name='seller-product-analytics'),
    path('seller/orders/', SellerOrdersView.as_view(), name='seller-orders'),
    # Admin payout management
    path('admin/seller-payouts/', AdminPayoutListView.as_view(), name='admin-seller-payouts'),
    path('admin/seller-payouts/<int:payout_id>/process/', admin_process_payout, name='admin-process-payout'),
    path('newsletter/subscribe/', NewsletterSubscribeView.as_view(), name='newsletter-subscribe'),
    path('newsletter/broadcast/', NewsletterBroadcastView.as_view(), name='newsletter-broadcast'),
    path('gupshup/webhook/', gupshup_webhook, name='gupshup-webhook'),
    path('inventory-movements/', InventoryMovementListView.as_view(), name='inventory-movements'),
    path('inventory/import/', import_inventory, name='inventory-import'),
    path('inventory/imports/', InventoryImportListView.as_view(), name='inventory-imports'),
    path('inventory/imports/<int:pk>/download/', download_inventory_import, name='inventory-import-download'),
    path('inventory/imports/<int:pk>/not-found/', download_import_not_found, name='inventory-import-not-found'),
    path('inventory/import/not-found/', download_preview_not_found, name='inventory-preview-not-found'),
    path('inventory/import-changes/', InventoryImportChangeListView.as_view(), name='inventory-import-changes'),
    path('variant-change-log/', VariantChangeLogListView.as_view(), name='variant-change-log'),
    path('', include(router.urls)),
]
