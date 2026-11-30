from django.urls import path
from rest_framework_simplejwt.views import TokenRefreshView
from .views import (
    RegisterView, LoginView, ProfileView,
    InfluencerProfileView, CompanyProfileView,
    InfluencerListView, InfluencerDetailView, CompanyListView,
    change_password, delete_account, fetch_video_stats, get_video_stats,
    # Admin approval views
    PendingInfluencersListView, AllInfluencersListView, AllUsersListView,
    approve_influencer, reject_influencer, bulk_approve_influencers,
    delete_influencer, approval_stats, platform_overview, mark_approval_shown,
    admin_create_influencer, admin_reset_password,
    password_reset_request, password_reset_confirm,
    verify_email, resend_verification_email,
    list_sessions, revoke_session, revoke_other_sessions,
    # Seller profile & admin views
    SellerProfileView, PendingSellersListView, AllSellersListView, approve_seller, reject_seller,
    suspend_seller, reactivate_seller, set_seller_commission,
    seller_audit_log, admin_convert_to_influencer, StorefrontView, AdminSellerStoreView,
)

urlpatterns = [
    path('register/', RegisterView.as_view(), name='register'),
    path('login/', LoginView.as_view(), name='login'),
    path('token/refresh/', TokenRefreshView.as_view(), name='token_refresh'),
    path('profile/', ProfileView.as_view(), name='profile'),
    path('influencer-profile/', InfluencerProfileView.as_view(), name='influencer-profile'),
    path('company-profile/', CompanyProfileView.as_view(), name='company-profile'),
    path('seller-profile/', SellerProfileView.as_view(), name='seller-profile'),
    path('store/<slug:slug>/', StorefrontView.as_view(), name='storefront'),
    path('influencers/', InfluencerListView.as_view(), name='influencers-list'),
    path('influencers/<int:id>/', InfluencerDetailView.as_view(), name='influencer-detail'),
    path('companies/', CompanyListView.as_view(), name='companies-list'),
    path('change-password/', change_password, name='change-password'),
    path('password-reset/', password_reset_request, name='password-reset'),
    path('password-reset/confirm/', password_reset_confirm, name='password-reset-confirm'),
    path('verify-email/', verify_email, name='verify-email'),
    path('resend-verification/', resend_verification_email, name='resend-verification'),
    path('delete-account/', delete_account, name='delete-account'),
    path('sessions/', list_sessions, name='list-sessions'),
    path('sessions/<uuid:session_id>/revoke/', revoke_session, name='revoke-session'),
    path('sessions/revoke-others/', revoke_other_sessions, name='revoke-other-sessions'),
    path('fetch-video-stats/', fetch_video_stats, name='fetch-video-stats'),
    path('get-video-stats/', get_video_stats, name='get-video-stats'),
    
    # Admin approval endpoints
    path('admin/pending-influencers/', PendingInfluencersListView.as_view(), name='pending-influencers'),
    path('admin/pending-sellers/', PendingSellersListView.as_view(), name='pending-sellers'),
    path('admin/all-sellers/', AllSellersListView.as_view(), name='all-sellers'),
    path('admin/approve-seller/<int:user_id>/', approve_seller, name='approve-seller'),
    path('admin/reject-seller/<int:user_id>/', reject_seller, name='reject-seller'),
    path('admin/suspend-seller/<int:user_id>/', suspend_seller, name='suspend-seller'),
    path('admin/reactivate-seller/<int:user_id>/', reactivate_seller, name='reactivate-seller'),
    path('admin/seller-commission/<int:user_id>/', set_seller_commission, name='set-seller-commission'),
    path('admin/seller-audit/<int:user_id>/', seller_audit_log, name='seller-audit-log'),
    path('admin/seller-store/<int:user_id>/', AdminSellerStoreView.as_view(), name='admin-seller-store'),
    path('admin/all-influencers/', AllInfluencersListView.as_view(), name='all-influencers'),
    path('admin/all-users/', AllUsersListView.as_view(), name='all-users'),
    path('admin/approve-influencer/<int:user_id>/', approve_influencer, name='approve-influencer'),
    path('admin/reject-influencer/<int:user_id>/', reject_influencer, name='reject-influencer'),
    path('admin/create-influencer/', admin_create_influencer, name='admin-create-influencer'),
    path('admin/delete-influencer/<int:user_id>/', delete_influencer, name='delete-influencer'),
    path('admin/convert-to-influencer/<int:user_id>/', admin_convert_to_influencer, name='convert-to-influencer'),
    path('admin/approval-stats/', approval_stats, name='approval-stats'),
    path('admin/platform-overview/', platform_overview, name='platform-overview'),
    
    # Influencer approval status
    path('mark-approval-shown/', mark_approval_shown, name='mark-approval-shown'),
    
    # Admin password reset
    path('admin/reset-password/<int:user_id>/', admin_reset_password, name='admin-reset-password'),
]