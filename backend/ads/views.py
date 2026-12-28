import hashlib
import hmac
import logging
import uuid
from datetime import timedelta
from decimal import Decimal

import razorpay
from django.conf import settings as dj_settings
from django.db.models import Count, Q, Sum
from django.db.models.functions import ExtractHour, TruncDate
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, permissions, serializers, status
from rest_framework.permissions import AllowAny, BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle
from rest_framework.views import APIView

from accounts.models import SellerProfile, User
from accounts.rbac import user_has_any_permission

from . import services
from .models import (
    AdCampaign, AdCampaignLog, AdClick, AdCreditLedger, AdCreditPurchase, AdImpression, AdSettings, AdSettingsLog, AdWallet,
)

logger = logging.getLogger(__name__)

AGE_ORDER = ['13-17', '18-24', '25-34', '35-44', '45-54', '55+', 'unknown']


# ── permissions / throttles ────────────────────────────────────────────────

class IsApprovedSeller(BasePermission):
    def has_permission(self, request, view):
        u = request.user
        if not (u and u.is_authenticated and u.user_type == 'seller'):
            return False
        return SellerProfile.objects.filter(user=u, verification_status='approved').exists()


def ads_permission(*codes):
    class _P(BasePermission):
        def has_permission(self, request, view):
            return bool(request.user and request.user.is_authenticated
                        and user_has_any_permission(request.user, codes))
    return _P


CanViewAds = ads_permission('marketing.view', 'marketing.manage', 'marketing.approve')
CanApproveAds = ads_permission('marketing.approve', 'marketing.manage')
CanManageAds = ads_permission('marketing.manage')
# Manual credit changes: Marketing or Finance managers (and Super Admin); always logged in the ledger.
CanAdjustCredits = ads_permission('marketing.manage', 'finance.manage')


class _AdEventThrottle(SimpleRateThrottle):
    """Flood guard keyed by the real client IP (see services.client_ip).

    Clicks and impressions have separate budgets so a shopper browsing many
    pages full of ads can never use up the allowance their clicks need. The
    limits are generous because many Indian mobile users share one carrier IP;
    the per-IP *billing* cap in AdSettings is what protects sellers' credits.
    """
    rate = None

    def get_rate(self):
        return self.rate

    def get_cache_key(self, request, view):
        return self.cache_format % {'scope': self.scope, 'ident': services.client_ip(request) or 'unknown'}


class AdClickThrottle(_AdEventThrottle):
    scope, rate = 'ad_click', '600/hour'


class AdImpressionThrottle(_AdEventThrottle):
    scope, rate = 'ad_impression', '5000/hour'


class AdServeThrottle(_AdEventThrottle):
    scope, rate = 'ad_serve', '5000/hour'


# ── serializers ────────────────────────────────────────────────────────────

class CampaignSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)
    product_image = serializers.CharField(source='product.image', read_only=True)
    seller_name = serializers.SerializerMethodField()
    clicks = serializers.IntegerField(source='n_clicks', read_only=True, default=0)
    impressions = serializers.IntegerField(source='n_impressions', read_only=True, default=0)
    credits_spent = serializers.SerializerMethodField()

    class Meta:
        model = AdCampaign
        fields = ['id', 'product', 'product_name', 'product_image', 'seller_name', 'status', 'rejection_reason',
                  'daily_budget_credits', 'start_date', 'end_date', 'created_at',
                  'clicks', 'impressions', 'credits_spent']
        read_only_fields = ['status', 'rejection_reason', 'created_at']

    def get_credits_spent(self, obj):
        return getattr(obj, 'n_credits', None) or 0

    def get_seller_name(self, obj):
        p = getattr(obj.seller, 'seller_profile', None)
        return p.store_name if p else obj.seller.username

    def validate(self, attrs):
        s, e = attrs.get('start_date'), attrs.get('end_date')
        if s and e and e < s:
            raise serializers.ValidationError({'end_date': 'End date cannot be before the start date.'})
        return attrs


def annotated(qs):
    return qs.select_related('product', 'seller').annotate(
        n_clicks=Count('clicks', filter=Q(clicks__billable=True), distinct=True),
        n_impressions=Count('impressions', distinct=True),
        n_credits=Sum('clicks__credits_charged'),
    )


# ── seller ─────────────────────────────────────────────────────────────────

class SellerCampaignListCreate(generics.ListCreateAPIView):
    serializer_class = CampaignSerializer
    permission_classes = [IsApprovedSeller]

    def get_queryset(self):
        return annotated(AdCampaign.objects.filter(seller=self.request.user))

    def perform_create(self, serializer):
        product = serializer.validated_data['product']
        if product.seller_id != self.request.user.id:
            raise serializers.ValidationError({'product': 'You can only advertise your own products.'})
        if not services.product_is_advertisable(product):
            raise serializers.ValidationError({'product': 'Only approved, active, in-stock products can be advertised.'})
        if AdCampaign.objects.filter(seller=self.request.user, product=product).exclude(
                status__in=[AdCampaign.REJECTED, AdCampaign.ENDED]).exists():
            raise serializers.ValidationError({'product': 'This product already has a live or pending ad.'})
        campaign = serializer.save(seller=self.request.user, status=AdCampaign.PENDING)
        if not AdSettings.get().require_ad_approval:
            services.activate_campaign(campaign)


class SellerCampaignAction(APIView):
    permission_classes = [IsApprovedSeller]

    def post(self, request, pk, action):
        c = get_object_or_404(AdCampaign, pk=pk, seller=request.user)
        if action == 'pause' and c.status in (AdCampaign.ACTIVE, AdCampaign.EXHAUSTED):
            c.status = AdCampaign.PAUSED
        elif action == 'resume' and c.status == AdCampaign.PAUSED:
            wallet = services.get_wallet(request.user)
            c.status = AdCampaign.ACTIVE if wallet.balance >= AdSettings.get().cost_per_click else AdCampaign.EXHAUSTED
        elif action == 'end' and c.status not in (AdCampaign.ENDED, AdCampaign.REJECTED):
            c.status = AdCampaign.ENDED
        else:
            return Response({'error': f"Can't {action} an ad that is {c.status}."}, status=status.HTTP_400_BAD_REQUEST)
        c.save(update_fields=['status', 'updated_at'])
        return Response({'id': c.id, 'status': c.status})


class PublicAdsConfig(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        s = AdSettings.get()
        return Response({
            'cost_per_click': s.cost_per_click, 'free_credits': s.free_credits,
            'credit_price': str(s.credit_price), 'min_purchase_credits': s.min_purchase_credits,
            'gst_percent': str(s.gst_percent),
            'free_credit_validity_days': s.free_credit_validity_days,
            'purchased_credit_validity_days': s.purchased_credit_validity_days,
            'is_enabled': s.is_enabled, 'require_ad_approval': s.require_ad_approval,
        })


class SellerWalletView(APIView):
    permission_classes = [IsApprovedSeller]

    def get(self, request):
        from django.db import transaction
        with transaction.atomic():
            wallet = services.get_wallet(request.user, lock=True)
            services.expire_lots(wallet)
        now = timezone.now()
        soon = AdCreditLedger.objects.filter(
            wallet=wallet, entry_type__in=services.CREDIT_TYPES, remaining__gt=0, expires_at__gt=now
        ).order_by('expires_at').first()
        cpc = AdSettings.get().cost_per_click
        ledger = list(wallet.ledger.values('id', 'entry_type', 'credits', 'balance_after', 'note', 'expires_at', 'created_at')[:50])
        return Response({
            'balance': wallet.balance, 'free_granted': wallet.free_granted,
            'total_free': wallet.total_free, 'total_purchased': wallet.total_purchased,
            'total_spent': wallet.total_spent, 'total_expired': wallet.total_expired,
            'clicks_remaining': wallet.balance // cpc if cpc else 0,
            'next_expiry': ({'credits': soon.remaining, 'expires_at': soon.expires_at} if soon else None),
            'ledger': ledger,
        })


def _breakdown(clicks, field, min_group=0):
    rows = list(clicks.filter(billable=True).values(field).annotate(n=Count('id')).order_by('-n'))
    out, other = [], 0
    for r in rows:
        if min_group and r['n'] < min_group:
            other += r['n']
        else:
            out.append({'label': r[field] or 'unknown', 'clicks': r['n']})
    if other:
        out.append({'label': 'other', 'clicks': other})
    return out


def _age_sorted(rows):
    return sorted(rows, key=lambda r: AGE_ORDER.index(r['label']) if r['label'] in AGE_ORDER else 99)


def campaign_stats(campaign_qs, days, min_group=0):
    since = timezone.now() - timedelta(days=days)
    clicks = AdClick.objects.filter(campaign__in=campaign_qs, created_at__gte=since)
    imps = AdImpression.objects.filter(campaign__in=campaign_qs, created_at__gte=since)
    billable = clicks.filter(billable=True)
    n_clicks, n_imps = billable.count(), imps.count()
    daily = {r['d']: r for r in billable.annotate(d=TruncDate('created_at')).values('d').annotate(
        clicks=Count('id'), spent=Sum('credits_charged'))}
    imp_daily = {r['d']: r['n'] for r in imps.annotate(d=TruncDate('created_at')).values('d').annotate(n=Count('id'))}
    series = []
    for i in range(days - 1, -1, -1):
        d = (timezone.now() - timedelta(days=i)).date()
        series.append({'date': d.isoformat(), 'clicks': daily.get(d, {}).get('clicks', 0),
                       'credits': daily.get(d, {}).get('spent') or 0, 'impressions': imp_daily.get(d, 0)})
    return {
        'days': days, 'impressions': n_imps, 'clicks': n_clicks,
        'ctr': round(n_clicks * 100 / n_imps, 2) if n_imps else 0,
        'credits_spent': billable.aggregate(t=Sum('credits_charged'))['t'] or 0,
        'daily': series,
        'by_age': _age_sorted(_breakdown(clicks, 'age_bucket', min_group)),
        'by_device': _breakdown(clicks, 'device', min_group),
        'by_placement': _breakdown(clicks, 'placement', min_group),
        'by_login': [{'label': 'logged in' if r['is_logged_in'] else 'guest', 'clicks': r['n']}
                     for r in billable.values('is_logged_in').annotate(n=Count('id'))],
    }


class SellerReportView(APIView):
    permission_classes = [IsApprovedSeller]

    def get(self, request):
        days = max(1, min(int(request.query_params.get('days', 30) or 30), 90))
        qs = AdCampaign.objects.filter(seller=request.user)
        cid = request.query_params.get('campaign')
        if cid:
            qs = qs.filter(pk=cid)
        min_group = AdSettings.get().min_report_group_size
        return Response(campaign_stats(qs, days, min_group))


# ── public events ──────────────────────────────────────────────────────────

class AdClickView(APIView):
    """Called when a shopper clicks an ad. Returns only where to go — billing
    details are never exposed to the browser."""
    permission_classes = [AllowAny]
    throttle_classes = [AdClickThrottle]

    def post(self, request):
        try:
            cid = int(request.data.get('campaign'))
        except (TypeError, ValueError):
            return Response({'error': 'campaign is required'}, status=status.HTTP_400_BAD_REQUEST)
        if not AdCampaign.objects.filter(pk=cid).exists():
            return Response({'error': 'Unknown ad'}, status=status.HTTP_404_NOT_FOUND)
        _, product_id = services.record_click(
            cid, user=request.user, ip=services.client_ip(request),
            user_agent=request.META.get('HTTP_USER_AGENT', ''),
            visitor_id=str(request.data.get('visitor_id') or '')[:64],
            placement=str(request.data.get('placement') or ''),
            idempotency_key=(str(request.data.get('idempotency_key'))[:100] if request.data.get('idempotency_key') else None))
        return Response({'product_id': product_id})


class AdImpressionView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [AdImpressionThrottle]

    def post(self, request):
        c = AdCampaign.objects.filter(pk=request.data.get('campaign')).first() if str(request.data.get('campaign', '')).isdigit() else None
        if c:
            services.record_impression(
                c, user=request.user if request.user.is_authenticated else None,
                user_agent=request.META.get('HTTP_USER_AGENT', ''),
                visitor_id=str(request.data.get('visitor_id') or '')[:64],
                placement=str(request.data.get('placement') or ''))
        return Response(status=status.HTTP_204_NO_CONTENT)


# ── admin ──────────────────────────────────────────────────────────────────

SETTING_FIELDS = ['is_enabled', 'require_ad_approval', 'free_credits', 'cost_per_click', 'credit_price',
                  'gst_percent', 'min_purchase_credits', 'free_credit_validity_days', 'purchased_credit_validity_days',
                  'dedupe_window_minutes', 'max_billable_clicks_per_ip_per_hour', 'min_report_group_size']


class AdminSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = AdSettings
        fields = SETTING_FIELDS + ['updated_at']

    def validate_cost_per_click(self, v):
        if v < 1:
            raise serializers.ValidationError("Cost per click must be at least 1 credit.")
        return v

    def validate_credit_price(self, v):
        if v <= 0:
            raise serializers.ValidationError("Credit price must be greater than zero.")
        return v


class AdminSettingsView(APIView):
    def get_permissions(self):
        return [(CanManageAds if self.request.method == 'PATCH' else CanViewAds)()]

    def get(self, request):
        data = AdminSettingsSerializer(AdSettings.get()).data
        data['history'] = [{'actor': (l.actor.email if l.actor else None), 'changes': l.changes, 'created_at': l.created_at}
                           for l in AdSettingsLog.objects.select_related('actor')[:20]]
        return Response(data)

    def patch(self, request):
        obj = AdSettings.get()
        before = AdminSettingsSerializer(obj).data
        ser = AdminSettingsSerializer(obj, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        after = AdminSettingsSerializer(obj).data
        changes = {k: {'old': str(before[k]), 'new': str(after[k])} for k in SETTING_FIELDS if str(before[k]) != str(after[k])}
        if changes:
            AdSettingsLog.objects.create(actor=request.user, changes=changes)
            # A lower cost-per-click can bring exhausted campaigns back to life.
            for sid in AdWallet.objects.values_list('seller_id', flat=True):
                services.reactivate_exhausted(sid)
        return Response(after)


class AdminCampaignList(generics.ListAPIView):
    serializer_class = CampaignSerializer
    permission_classes = [CanViewAds]

    def get_queryset(self):
        qs = annotated(AdCampaign.objects.all())
        for key, field in (('status', 'status'), ('seller', 'seller_id'), ('product', 'product_id')):
            v = self.request.query_params.get(key)
            if v:
                qs = qs.filter(**{field: v})
        return qs


class AdminCampaignDecision(APIView):
    permission_classes = [CanApproveAds]

    def post(self, request, pk, action):
        c = get_object_or_404(AdCampaign, pk=pk)
        if action == 'approve':
            if c.status not in (AdCampaign.PENDING, AdCampaign.REJECTED):
                return Response({'error': f"Can't approve an ad that is {c.status}."}, status=400)
            if not services.product_is_advertisable(c.product):
                return Response({'error': 'The product is not currently approved/active/in stock.'}, status=400)
            services.activate_campaign(c, approver=request.user)
        elif action == 'reject':
            reason = (request.data.get('reason') or '').strip()
            if not reason:
                return Response({'error': 'A rejection reason is required.'}, status=400)
            c.status, c.rejection_reason = AdCampaign.REJECTED, reason[:255]
            c.save(update_fields=['status', 'rejection_reason', 'updated_at'])
        elif action == 'pause':
            c.status = AdCampaign.PAUSED
            c.save(update_fields=['status', 'updated_at'])
        else:
            return Response({'error': 'Unknown action'}, status=400)
        return Response({'id': c.id, 'status': c.status})


class AdminCampaignEdit(APIView):
    """Admins can change any ad's budget, schedule, status and note. Every change is logged."""
    permission_classes = [CanManageAds]
    EDITABLE = ('daily_budget_credits', 'start_date', 'end_date', 'status', 'rejection_reason')

    def get(self, request, pk):
        c = get_object_or_404(AdCampaign, pk=pk)
        return Response(self._json(c))

    @staticmethod
    def _json(c):
        return {
            'id': c.id, 'status': c.status, 'daily_budget_credits': c.daily_budget_credits,
            'start_date': c.start_date, 'end_date': c.end_date, 'rejection_reason': c.rejection_reason,
            'history': [{'actor': (l.actor.email if l.actor else None), 'changes': l.changes, 'created_at': l.created_at}
                        for l in c.logs.select_related('actor')[:20]],
        }

    def patch(self, request, pk):
        c = get_object_or_404(AdCampaign, pk=pk)
        data = request.data
        errors, new = {}, {}
        if 'daily_budget_credits' in data:
            v = data['daily_budget_credits']
            if v in (None, ''):
                new['daily_budget_credits'] = None
            else:
                try:
                    new['daily_budget_credits'] = int(v)
                    if new['daily_budget_credits'] < 1:
                        raise ValueError
                except (TypeError, ValueError):
                    errors['daily_budget_credits'] = 'Must be a whole number of 1 or more, or empty for no limit.'
        for f in ('start_date', 'end_date'):
            if f in data:
                if data[f] in (None, ''):
                    new[f] = None
                else:
                    try:
                        new[f] = serializers.DateField().to_internal_value(data[f])
                    except serializers.ValidationError:
                        errors[f] = 'Enter a valid date (YYYY-MM-DD).'
        if 'rejection_reason' in data:
            new['rejection_reason'] = str(data['rejection_reason'] or '')[:255]
        if 'status' in data:
            if data['status'] not in dict(AdCampaign.STATUSES):
                errors['status'] = 'Unknown status.'
            else:
                new['status'] = data['status']
        s_, e_ = new.get('start_date', c.start_date), new.get('end_date', c.end_date)
        if not errors and s_ and e_ and e_ < s_:
            errors['end_date'] = 'End date cannot be before the start date.'
        if new.get('status') == AdCampaign.ACTIVE and c.status != AdCampaign.ACTIVE:
            if not services.product_is_advertisable(c.product):
                errors['status'] = 'The product is not currently approved, active and in stock.'
        if errors:
            return Response(errors, status=400)

        before = {k: getattr(c, k) for k in new}
        activating = new.get('status') == AdCampaign.ACTIVE and c.status != AdCampaign.ACTIVE
        for k, v in new.items():
            setattr(c, k, v)
        if activating:
            # Same rules as a normal approval: free credits once, and 'exhausted' if the wallet is empty.
            c.save()
            if not c.approved_at:
                services.activate_campaign(c, approver=request.user)
            elif services.get_wallet(c.seller).balance < AdSettings.get().cost_per_click:
                c.status = AdCampaign.EXHAUSTED
                c.save(update_fields=['status'])
        else:
            c.save()
        changes = {k: {'old': str(before[k]), 'new': str(getattr(c, k))} for k in new if str(before[k]) != str(getattr(c, k))}
        if changes:
            AdCampaignLog.objects.create(campaign=c, actor=request.user, changes=changes)
        return Response(self._json(c))


class AdminOverview(APIView):
    """Live numbers: cheap COUNTs, safe to poll every few seconds."""
    permission_classes = [CanViewAds]

    def get(self, request):
        now = timezone.now()
        today = AdClick.objects.filter(created_at__date=timezone.localdate())
        top = (AdClick.objects.filter(billable=True, created_at__gte=now - timedelta(days=7))
               .values('campaign', 'campaign__product__name').annotate(n=Count('id')).order_by('-n')[:5])
        return Response({
            'as_of': now,
            'clicks_last_hour': AdClick.objects.filter(created_at__gte=now - timedelta(hours=1), billable=True).count(),
            'clicks_today': today.filter(billable=True).count(),
            'raw_clicks_today': today.count(),
            'clicks_total': AdClick.objects.filter(billable=True).count(),
            'raw_clicks_total': AdClick.objects.count(),
            'impressions_today': AdImpression.objects.filter(created_at__date=timezone.localdate()).count(),
            'credits_spent_total': AdWallet.objects.aggregate(t=Sum('total_spent'))['t'] or 0,
            'credits_outstanding': AdWallet.objects.aggregate(t=Sum('balance'))['t'] or 0,
            'free_credits_issued': AdWallet.objects.aggregate(t=Sum('total_free'))['t'] or 0,
            'credits_purchased': AdWallet.objects.aggregate(t=Sum('total_purchased'))['t'] or 0,
            'campaigns': {r['status']: r['n'] for r in AdCampaign.objects.values('status').annotate(n=Count('id'))},
            'top_ads_7d': [{'campaign': r['campaign'], 'product': r['campaign__product__name'], 'clicks': r['n']} for r in top],
            'filtered_clicks_today': {r['reason']: r['n'] for r in today.filter(billable=False).values('reason').annotate(n=Count('id'))},
        })


class AdminCampaignAnalytics(APIView):
    permission_classes = [CanViewAds]

    def get(self, request, pk):
        days = max(1, min(int(request.query_params.get('days', 30) or 30), 365))
        qs = AdCampaign.objects.filter(pk=pk)
        if not qs.exists():
            return Response({'error': 'Not found'}, status=404)
        data = campaign_stats(qs, days)
        raw = AdClick.objects.filter(campaign_id=pk, created_at__gte=timezone.now() - timedelta(days=days))
        data['raw_clicks'] = raw.count()
        data['filtered'] = {r['reason']: r['n'] for r in raw.filter(billable=False).values('reason').annotate(n=Count('id'))}
        data['by_state'] = _breakdown(raw, 'state')
        hours = {r['h']: r['n'] for r in AdClick.objects.filter(
            campaign_id=pk, billable=True, created_at__gte=timezone.now() - timedelta(days=days)
        ).annotate(h=ExtractHour('created_at', tzinfo=timezone.get_current_timezone())).values('h').annotate(n=Count('id'))}
        data['by_hour'] = [{'label': f"{h:02d}:00", 'clicks': hours.get(h, 0)} for h in range(24)]
        return Response(data)


class AdminWalletList(APIView):
    permission_classes = [CanViewAds]

    def get(self, request):
        rows = AdWallet.objects.select_related('seller').order_by('-balance')
        return Response([{
            'seller_id': w.seller_id, 'seller': w.seller.email, 'balance': w.balance, 'free_granted': w.free_granted,
            'total_free': w.total_free, 'total_purchased': w.total_purchased, 'total_spent': w.total_spent,
            'total_expired': w.total_expired,
        } for w in rows])


class AdminWalletAdjust(APIView):
    permission_classes = [CanAdjustCredits]

    def post(self, request, seller_id):
        seller = get_object_or_404(User, pk=seller_id, user_type='seller')
        try:
            credits = int(request.data.get('credits'))
            entry = services.adjust_credits(seller, credits, actor=request.user, note=request.data.get('note', ''))
        except (TypeError, ValueError):
            return Response({'error': 'credits must be a whole number'}, status=400)
        except services.AdError as exc:
            return Response({'error': str(exc)}, status=400)
        return Response({'balance': entry.balance_after})


# ── buying credits (Razorpay) ──────────────────────────────────────────────

def _purchase_json(p):
    return {
        'id': p.id, 'credits': p.credits, 'price_per_credit': str(p.price_per_credit), 'subtotal': str(p.subtotal),
        'gst_percent': str(p.gst_percent), 'gst_amount': str(p.gst_amount), 'total_amount': str(p.total_amount),
        'status': p.status, 'invoice_number': p.invoice_number, 'razorpay_payment_id': p.rzp_payment_id,
        'created_at': p.created_at, 'paid_at': p.paid_at,
    }


def _razorpay_configured():
    k, sec = dj_settings.RAZORPAY_KEY_ID, dj_settings.RAZORPAY_KEY_SECRET
    return bool(k and sec and 'XXXX' not in k and 'XXXX' not in sec)


class AdPurchaseQuote(APIView):
    """Price preview — same maths as the real purchase, creates nothing."""
    permission_classes = [IsApprovedSeller]

    def get(self, request):
        s = AdSettings.get()
        try:
            credits = int(request.query_params.get('credits', s.min_purchase_credits))
        except ValueError:
            return Response({'error': 'credits must be a whole number'}, status=400)
        sub = services._money(Decimal(max(credits, 0)) * s.credit_price)
        gst = services._money(sub * s.gst_percent / 100)
        return Response({'credits': credits, 'subtotal': str(sub), 'gst_percent': str(s.gst_percent),
                         'gst_amount': str(gst), 'total_amount': str(sub + gst),
                         'clicks': credits // s.cost_per_click if s.cost_per_click else 0,
                         'min_purchase_credits': s.min_purchase_credits})


class AdPurchaseCreate(APIView):
    permission_classes = [IsApprovedSeller]

    def post(self, request):
        try:
            credits = int(request.data.get('credits'))
            purchase = services.create_purchase(request.user, credits)
        except (TypeError, ValueError):
            return Response({'error': 'credits must be a whole number'}, status=400)
        except services.AdError as exc:
            return Response({'error': str(exc)}, status=400)

        amount_paise = purchase.total_paise
        if not _razorpay_configured():
            # Same rule as shop checkout: simulated payments exist for local development only.
            if not dj_settings.DEBUG:
                logger.error('Razorpay keys are not configured; refusing to create a mock ad-credit order.')
                purchase.status = AdCreditPurchase.FAILED
                purchase.save(update_fields=['status'])
                return Response({'error': 'Online payments are not available right now.'}, status=503)
            rzp_order_id, is_mock = f"order_mock_{uuid.uuid4().hex[:12]}", True
        else:
            try:
                client = razorpay.Client(auth=(dj_settings.RAZORPAY_KEY_ID, dj_settings.RAZORPAY_KEY_SECRET))
                order = client.order.create({
                    'amount': amount_paise, 'currency': 'INR', 'payment_capture': 1,
                    'receipt': f'adcredits-{purchase.id}',
                    'notes': {'purpose': 'ad_credits', 'user_id': str(request.user.id), 'purchase_id': str(purchase.id)},
                })
                rzp_order_id, is_mock = order['id'], False
            except Exception:
                logger.exception('Razorpay order creation failed for ad purchase %s', purchase.id)
                purchase.status = AdCreditPurchase.FAILED
                purchase.save(update_fields=['status'])
                return Response({'error': 'We could not start the payment. Please try again in a moment.'}, status=502)
        purchase.rzp_order_id = rzp_order_id
        purchase.save(update_fields=['rzp_order_id'])
        return Response({
            'purchase': _purchase_json(purchase), 'rzp_order_id': rzp_order_id, 'amount': amount_paise,
            'currency': 'INR', 'key_id': dj_settings.RAZORPAY_KEY_ID, 'is_mock': is_mock,
        }, status=201)


class AdPurchaseVerify(APIView):
    permission_classes = [IsApprovedSeller]

    def post(self, request):
        order_id = request.data.get('razorpay_order_id')
        payment_id = request.data.get('razorpay_payment_id')
        signature = request.data.get('razorpay_signature')
        purchase = AdCreditPurchase.objects.filter(rzp_order_id=order_id, seller=request.user).first() if order_id else None
        if not purchase:
            return Response({'error': 'Payment verification failed.'}, status=400)
        if purchase.status == AdCreditPurchase.PAID:
            return Response(_purchase_json(purchase))   # already credited: replays are harmless

        mock = str(order_id).startswith('order_mock_') or signature == 'mock_signature'
        if mock:
            if not dj_settings.DEBUG:
                return Response({'error': 'Payment verification failed.'}, status=400)
            paid_paise = purchase.total_paise
            payment_id = payment_id or f"pay_mock_{uuid.uuid4().hex[:10]}"
        else:
            if not (order_id and payment_id and signature) or not _razorpay_configured():
                return Response({'error': 'Payment details are incomplete.'}, status=400)
            expected = hmac.new(dj_settings.RAZORPAY_KEY_SECRET.encode(), f"{order_id}|{payment_id}".encode(), hashlib.sha256).hexdigest()
            if not hmac.compare_digest(expected, str(signature)):
                return Response({'error': 'Payment verification failed. Invalid signature.'}, status=400)
            # Ask Razorpay what really happened instead of trusting the browser.
            try:
                client = razorpay.Client(auth=(dj_settings.RAZORPAY_KEY_ID, dj_settings.RAZORPAY_KEY_SECRET))
                rzp_payment = client.payment.fetch(payment_id)
            except Exception:
                logger.exception('Could not fetch ad payment %s from Razorpay', payment_id)
                return Response({'error': 'We could not confirm your payment right now. If money was debited it is safe; it will be credited shortly.'}, status=502)
            if rzp_payment.get('order_id') != order_id or rzp_payment.get('status') not in ('captured', 'authorized'):
                return Response({'error': 'Payment was not completed.'}, status=400)
            paid_paise = int(rzp_payment.get('amount') or 0)
        try:
            purchase, _ = services.fulfil_purchase(purchase.pk, payment_id, paid_paise)
        except services.AdError as exc:
            return Response({'error': str(exc)}, status=400)
        return Response(_purchase_json(purchase))


class AdPurchaseList(APIView):
    permission_classes = [IsApprovedSeller]

    def get(self, request):
        return Response([_purchase_json(p) for p in AdCreditPurchase.objects.filter(seller=request.user)[:100]])


class AdminPurchaseList(APIView):
    permission_classes = [CanViewAds]

    def get(self, request):
        qs = AdCreditPurchase.objects.select_related('seller')
        if request.query_params.get('status'):
            qs = qs.filter(status=request.query_params['status'])
        total = AdCreditPurchase.objects.filter(status='paid').aggregate(rev=Sum('subtotal'), gst=Sum('gst_amount'), tot=Sum('total_amount'))
        return Response({
            'revenue_excl_gst': str(total['rev'] or 0), 'gst_collected': str(total['gst'] or 0), 'total_received': str(total['tot'] or 0),
            'results': [{**_purchase_json(p), 'seller': p.seller.email} for p in qs[:200]],
        })


# ── storefront serving ─────────────────────────────────────────────────────

class AdServeView(APIView):
    """Sponsored products for a placement. Only ads that could actually be billed
    right now are returned (active, scheduled, wallet has credits, product live)."""
    permission_classes = [AllowAny]
    throttle_classes = [AdServeThrottle]

    def get(self, request):
        s = AdSettings.get()
        if not s.is_enabled:
            return Response([])
        try:
            limit = max(1, min(int(request.query_params.get('limit', 4)), 12))
        except ValueError:
            limit = 4
        exclude = [int(x) for x in request.query_params.get('exclude', '').split(',') if x.strip().isdigit()]
        category = request.query_params.get('category', '').strip()
        today = timezone.localdate()
        qs = (AdCampaign.objects.filter(status=AdCampaign.ACTIVE, product__status='approved',
                                        product__is_active=True, product__stock__gt=0,
                                        seller__ad_wallet__balance__gte=s.cost_per_click)
              .filter(Q(start_date__isnull=True) | Q(start_date__lte=today))
              .filter(Q(end_date__isnull=True) | Q(end_date__gte=today))
              .exclude(product_id__in=exclude).select_related('product'))
        if category:
            from ecommerce.models import Category
            names = [category, *Category.objects.filter(parent__name=category).values_list('name', flat=True)]
            qs = qs.filter(product__category__in=names)
        picked = list(qs.order_by('?')[:limit])      # fair rotation among eligible ads
        return Response([{
            'campaign': c.id, 'product_id': c.product_id, 'name': c.product.name, 'image': c.product.image,
            'category': c.product.category, 'price': str(c.product.price), 'discount_price': str(c.product.discount_price),
            'rating': str(c.product.rating),
        } for c in picked])
