from django.urls import path

from . import views as v

urlpatterns = [
    # seller
    path('config/', v.PublicAdsConfig.as_view(), name='ads-config'),
    path('campaigns/', v.SellerCampaignListCreate.as_view(), name='ads-campaigns'),
    path('campaigns/<int:pk>/<str:action>/', v.SellerCampaignAction.as_view(), name='ads-campaign-action'),
    path('wallet/', v.SellerWalletView.as_view(), name='ads-wallet'),
    path('report/', v.SellerReportView.as_view(), name='ads-report'),
    path('purchase/quote/', v.AdPurchaseQuote.as_view(), name='ads-purchase-quote'),
    path('purchase/create/', v.AdPurchaseCreate.as_view(), name='ads-purchase-create'),
    path('purchase/verify/', v.AdPurchaseVerify.as_view(), name='ads-purchase-verify'),
    path('purchases/', v.AdPurchaseList.as_view(), name='ads-purchases'),
    # public events
    path('serve/', v.AdServeView.as_view(), name='ads-serve'),
    path('click/', v.AdClickView.as_view(), name='ads-click'),
    path('impression/', v.AdImpressionView.as_view(), name='ads-impression'),
    # admin
    path('admin/settings/', v.AdminSettingsView.as_view(), name='ads-admin-settings'),
    path('admin/overview/', v.AdminOverview.as_view(), name='ads-admin-overview'),
    path('admin/campaigns/', v.AdminCampaignList.as_view(), name='ads-admin-campaigns'),
    path('admin/campaigns/<int:pk>/edit/', v.AdminCampaignEdit.as_view(), name='ads-admin-edit'),
    path('admin/campaigns/<int:pk>/analytics/', v.AdminCampaignAnalytics.as_view(), name='ads-admin-analytics'),
    path('admin/campaigns/<int:pk>/<str:action>/', v.AdminCampaignDecision.as_view(), name='ads-admin-decision'),
    path('admin/purchases/', v.AdminPurchaseList.as_view(), name='ads-admin-purchases'),
    path('admin/wallets/', v.AdminWalletList.as_view(), name='ads-admin-wallets'),
    path('admin/wallets/<int:seller_id>/adjust/', v.AdminWalletAdjust.as_view(), name='ads-admin-adjust'),
]
