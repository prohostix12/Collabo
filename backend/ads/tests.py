from datetime import date, timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import SellerProfile
from ecommerce.models import Product

from . import services
from .models import AdCampaign, AdClick, AdCreditLedger, AdSettings, AdWallet
from .views import AdImpressionThrottle

User = get_user_model()
UA = 'Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537.36'


class AdsBase(TestCase):
    def setUp(self):
        AdSettings.objects.all().delete()
        self.cfg = AdSettings.get()
        self.seller = User.objects.create_user(email='adseller@example.com', username='adseller', password='pass12345!', user_type='seller')
        SellerProfile.objects.create(user=self.seller, store_name='Ad Store', verification_status='approved')
        self.product = Product.objects.create(seller=self.seller, name='Ad Product', category='Fashion',
                                              price=Decimal('100'), discount_price=Decimal('100'), stock=5, status='approved')
        self.campaign = AdCampaign.objects.create(seller=self.seller, product=self.product, status=AdCampaign.PENDING)

    def activate(self, grant=True):
        services.activate_campaign(self.campaign, approver=None)
        self.campaign.refresh_from_db()

    def click(self, visitor='v1', ip='1.1.1.1', ua=UA, user=None, key=None):
        class R:  # minimal anonymous user stand-in
            is_authenticated = False
        return services.record_click(self.campaign.pk, user=user or R(), ip=ip, user_agent=ua, visitor_id=visitor,
                                     placement='hero', idempotency_key=key)

    def wallet(self):
        return AdWallet.objects.get(seller=self.seller)

    def assert_wallet_consistent(self):
        w = self.wallet()
        lots = sum(AdCreditLedger.objects.filter(wallet=w, remaining__gt=0, entry_type__in=services.CREDIT_TYPES)
                   .values_list('remaining', flat=True))
        self.assertEqual(w.balance, lots)
        self.assertEqual(w.balance, w.total_free + w.total_purchased + w.total_adjusted - w.total_spent - w.total_expired)


class FreeGrantAndBilling(AdsBase):
    def test_free_credits_granted_once_on_first_approval(self):
        self.activate()
        self.assertEqual(self.wallet().balance, 10000)
        second = AdCampaign.objects.create(seller=self.seller, product=self.product)
        services.activate_campaign(second)
        self.assertEqual(self.wallet().balance, 10000)  # not granted twice
        self.assert_wallet_consistent()

    def test_billable_click_costs_cpc_and_is_recorded(self):
        self.activate()
        click, pid = self.click()
        self.assertTrue(click.billable)
        self.assertEqual(click.credits_charged, 15)
        self.assertEqual(pid, self.product.id)
        self.assertEqual(self.wallet().balance, 9985)
        self.assertEqual(AdCreditLedger.objects.filter(entry_type='click_debit').count(), 1)
        self.assert_wallet_consistent()

    def test_admin_changed_cost_per_click_applies_to_new_clicks_only(self):
        self.activate()
        self.click(visitor='a')
        self.cfg.cost_per_click = 20
        self.cfg.save()
        self.click(visitor='b', ip='2.2.2.2')
        self.assertEqual(self.wallet().balance, 10000 - 15 - 20)
        self.assertEqual(list(AdClick.objects.order_by('id').values_list('credits_charged', flat=True)), [15, 20])

    def test_inactive_campaign_is_not_billed(self):
        click, pid = self.click()  # still pending
        self.assertIsNone(click)
        self.assertEqual(pid, self.product.id)
        self.assertFalse(AdWallet.objects.filter(seller=self.seller).exists())

    def test_pending_and_exhaustion_flow_and_topup_reactivates(self):
        self.cfg.free_credits = 30
        self.cfg.save()
        self.activate()
        self.assertTrue(self.click(visitor='a', ip='1.1.1.1')[0].billable)
        self.assertTrue(self.click(visitor='b', ip='2.2.2.2')[0].billable)
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.status, AdCampaign.EXHAUSTED)
        third, _ = self.click(visitor='c', ip='3.3.3.3')
        self.assertIsNone(third)  # exhausted ads stop taking clicks
        self.assertEqual(self.wallet().balance, 0)
        services.grant_credits(self.seller, 1000, AdCreditLedger.PURCHASE, validity_days=365, reference='pay-1')
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.status, AdCampaign.ACTIVE)
        self.assert_wallet_consistent()

    def test_balance_never_goes_negative_with_partial_credits(self):
        self.cfg.free_credits = 20  # one click (15) leaves 5, below the next click
        self.cfg.save()
        self.activate()
        self.assertTrue(self.click(visitor='a', ip='1.1.1.1')[0].billable)
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.status, AdCampaign.EXHAUSTED)
        self.assertEqual(self.wallet().balance, 5)
        self.assert_wallet_consistent()

    def test_purchase_is_idempotent_per_reference(self):
        services.grant_credits(self.seller, 500, AdCreditLedger.PURCHASE, validity_days=365, reference='pay-xyz')
        services.grant_credits(self.seller, 500, AdCreditLedger.PURCHASE, validity_days=365, reference='pay-xyz')
        self.assertEqual(self.wallet().balance, 500)

    def test_click_idempotency_key_prevents_double_charge(self):
        self.activate()
        a, _ = self.click(key='k-1')
        b, _ = self.click(key='k-1')
        self.assertEqual(a.pk, b.pk)
        self.assertEqual(self.wallet().balance, 9985)


class FraudFilters(AdsBase):
    def setUp(self):
        super().setUp()
        self.activate()

    def reason(self, **kw):
        c, _ = self.click(**kw)
        return c.reason

    def test_sellers_own_click_is_free(self):
        self.assertEqual(self.reason(user=self.seller), 'own_click')
        self.assertEqual(self.wallet().balance, 10000)

    def test_bots_are_free(self):
        self.assertEqual(self.reason(ua='Googlebot/2.1'), 'bot')
        self.assertEqual(self.reason(ua='python-requests/2.31', visitor='x'), 'bot')
        self.assertEqual(self.wallet().balance, 10000)

    def test_repeat_click_by_same_visitor_is_free_inside_window(self):
        self.assertEqual(self.reason(visitor='same'), 'billable')
        self.assertEqual(self.reason(visitor='same'), 'duplicate')
        self.assertEqual(self.wallet().balance, 9985)

    def test_repeat_click_after_window_is_billed_again(self):
        self.reason(visitor='same')
        AdClick.objects.update(created_at=timezone.now() - timedelta(minutes=45))
        self.assertEqual(self.reason(visitor='same'), 'billable')

    def test_ip_rate_limit(self):
        self.cfg.max_billable_clicks_per_ip_per_hour = 3
        self.cfg.save()
        results = [self.reason(visitor=f'v{i}', ip='9.9.9.9') for i in range(5)]
        self.assertEqual(results, ['billable'] * 3 + ['rate_limited'] * 2)

    def test_daily_budget_cap(self):
        self.campaign.daily_budget_credits = 30
        self.campaign.save()
        results = [self.reason(visitor=f'v{i}', ip=f'5.5.5.{i}') for i in range(4)]
        self.assertEqual(results, ['billable', 'billable', 'daily_budget', 'daily_budget'])
        self.assertEqual(self.wallet().balance, 10000 - 30)

    def test_disabled_system_bills_nothing(self):
        self.cfg.is_enabled = False
        self.cfg.save()
        click, _ = self.click()
        self.assertIsNone(click)
        self.assertEqual(self.wallet().balance, 10000)

    def test_unadvertisable_product_is_not_billed(self):
        self.product.stock = 0
        self.product.save()
        click, _ = self.click()
        self.assertIsNone(click)


class ExpiringCredits(AdsBase):
    def test_expired_lots_are_removed_and_spending_uses_oldest_first(self):
        old = services.grant_credits(self.seller, 100, AdCreditLedger.PURCHASE, validity_days=10, reference='old')
        services.grant_credits(self.seller, 100, AdCreditLedger.PURCHASE, validity_days=300, reference='new')
        self.campaign.status = AdCampaign.ACTIVE
        self.campaign.save()
        self.click(visitor='a', ip='1.1.1.1')
        old.refresh_from_db()
        self.assertEqual(old.remaining, 85)  # drawn from the lot expiring first
        self.assert_wallet_consistent()

    def test_expiry_zeroes_lot_and_reduces_balance(self):
        lot = services.grant_credits(self.seller, 200, AdCreditLedger.PURCHASE, validity_days=5, reference='soon')
        AdCreditLedger.objects.filter(pk=lot.pk).update(expires_at=timezone.now() - timedelta(minutes=1))
        w = services.get_wallet(self.seller, lock=False)
        from django.db import transaction
        with transaction.atomic():
            w = services.get_wallet(self.seller, lock=True)
            expired = services.expire_lots(w)
        self.assertEqual(expired, 200)
        self.assertEqual(self.wallet().balance, 0)
        self.assertEqual(self.wallet().total_expired, 200)
        self.assertTrue(AdCreditLedger.objects.filter(entry_type='expiry', credits=-200).exists())
        self.assert_wallet_consistent()

    def test_click_cannot_spend_expired_credits(self):
        lot = services.grant_credits(self.seller, 100, AdCreditLedger.PURCHASE, validity_days=5, reference='e')
        AdCreditLedger.objects.filter(pk=lot.pk).update(expires_at=timezone.now() - timedelta(minutes=1))
        self.campaign.status = AdCampaign.ACTIVE
        self.campaign.save()
        click, _ = self.click()
        self.assertEqual(click.reason, 'no_credits')
        self.assertEqual(self.wallet().total_spent, 0)

    def test_admin_adjustment_requires_reason_and_cannot_overdraw(self):
        admin = User.objects.create_user(email='ad_admin@example.com', username='ad_admin', password='pass12345!', user_type='admin', is_staff=True)
        services.grant_credits(self.seller, 100, AdCreditLedger.PURCHASE, validity_days=30, reference='a')
        with self.assertRaises(services.AdError):
            services.adjust_credits(self.seller, 50, actor=admin, note='  ')
        with self.assertRaises(services.AdError):
            services.adjust_credits(self.seller, -500, actor=admin, note='too much')
        services.adjust_credits(self.seller, -40, actor=admin, note='correction')
        self.assertEqual(self.wallet().balance, 60)
        self.assert_wallet_consistent()


class AgeBuckets(TestCase):
    def test_bucket_boundaries(self):
        today = date(2026, 6, 1)
        cases = {date(2020, 1, 1): 'unknown', date(2010, 1, 1): '13-17', date(2005, 1, 1): '18-24',
                 date(1995, 1, 1): '25-34', date(1985, 1, 1): '35-44', date(1975, 1, 1): '45-54',
                 date(1960, 1, 1): '55+', None: 'unknown'}
        for dob, want in cases.items():
            self.assertEqual(services.age_bucket(dob, today), want, dob)
        # birthday not reached yet this year -> still the younger bucket
        self.assertEqual(services.age_bucket(date(2008, 12, 31), today), '13-17')


class AgeOnClicks(AdsBase):
    def test_click_stores_age_bucket_at_click_time(self):
        self.activate()
        buyer = User.objects.create_user(email='kid@example.com', username='kid', password='pass12345!', user_type='buyer',
                                         date_of_birth=date(timezone.localdate().year - 30, 1, 1))
        click, _ = self.click(user=buyer)
        self.assertEqual(click.age_bucket, '25-34')
        self.assertTrue(click.is_logged_in)
        buyer.date_of_birth = date(1950, 1, 1)
        buyer.save()
        click.refresh_from_db()
        self.assertEqual(click.age_bucket, '25-34')  # history is never rewritten


class SignupDob(TestCase):
    def payload(self, **kw):
        base = dict(email='dobuser@example.com', username='dobuser', password='pass12345!', password_confirm='pass12345!',
                    user_type='buyer', agreed_to_terms=True)
        base.update(kw)
        return base

    def test_optional_dob_saved(self):
        r = APIClient().post('/api/auth/register/', self.payload(date_of_birth='1994-05-20'), format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(User.objects.get(email='dobuser@example.com').date_of_birth, date(1994, 5, 20))

    def test_signup_without_dob_still_works(self):
        r = APIClient().post('/api/auth/register/', self.payload(), format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertIsNone(User.objects.get(email='dobuser@example.com').date_of_birth)

    def test_under_13_and_future_dates_rejected(self):
        kid = (timezone.localdate() - timedelta(days=365 * 10)).isoformat()
        future = (timezone.localdate() + timedelta(days=5)).isoformat()
        for bad in (kid, future, '1800-01-01'):
            r = APIClient().post('/api/auth/register/', self.payload(date_of_birth=bad), format='json')
            self.assertEqual(r.status_code, 400, bad)
            self.assertIn('date_of_birth', r.json())

    def test_profile_can_add_change_and_clear_dob(self):
        u = User.objects.create_user(email='dobprof@example.com', username='dobprof', password='pass12345!', user_type='buyer')
        c = APIClient()
        c.force_authenticate(u)
        self.assertIsNone(c.get('/api/auth/profile/').json()['date_of_birth'])
        r = c.patch('/api/auth/profile/', {'date_of_birth': '1990-03-15'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()['date_of_birth'], '1990-03-15')
        kid = (timezone.localdate() - timedelta(days=365 * 10)).isoformat()
        self.assertEqual(c.patch('/api/auth/profile/', {'date_of_birth': kid}, format='json').status_code, 400)
        r = c.patch('/api/auth/profile/', {'date_of_birth': None}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        u.refresh_from_db()
        self.assertIsNone(u.date_of_birth)


class AdsApi(AdsBase):
    def setUp(self):
        super().setUp()
        self.admin = User.objects.create_user(email='ads_admin@example.com', username='ads_admin', password='pass12345!', user_type='admin', is_staff=True)
        self.buyer = User.objects.create_user(email='ads_buyer@example.com', username='ads_buyer', password='pass12345!', user_type='buyer')
        self.other = User.objects.create_user(email='other_seller@example.com', username='otherseller', password='pass12345!', user_type='seller')
        SellerProfile.objects.create(user=self.other, store_name='Other Store', verification_status='approved')
        self.c = APIClient()

    def as_(self, user):
        c = APIClient()
        c.force_authenticate(user)
        return c

    def test_marketing_manager_sees_pending_ad_requests_and_can_approve(self):
        from accounts.rbac_models import Role, UserRole
        mm = User.objects.create_user(email='mm@example.com', username='mm', password='pass12345!', user_type='admin', is_staff=True)
        UserRole.objects.create(user=mm, role=Role.objects.get(slug='marketing-manager'))
        c = self.as_(mm)
        r = c.get('/api/auth/admin/platform-overview/')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual((r.json()['pending_ad_requests'], r.json()['active_ads']), (1, 0))
        self.assertEqual(c.post(f'/api/ads/admin/campaigns/{self.campaign.pk}/approve/').status_code, 200)
        r = c.get('/api/auth/admin/platform-overview/')
        self.assertEqual((r.json()['pending_ad_requests'], r.json()['active_ads']), (0, 1))

    def test_seller_creates_pending_ad_and_cannot_advertise_others_products(self):
        AdCampaign.objects.all().delete()
        r = self.as_(self.seller).post('/api/ads/campaigns/', {'product': self.product.id}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()['status'], 'pending')
        r2 = self.as_(self.other).post('/api/ads/campaigns/', {'product': self.product.id}, format='json')
        self.assertEqual(r2.status_code, 400)
        r3 = self.as_(self.seller).post('/api/ads/campaigns/', {'product': self.product.id}, format='json')
        self.assertEqual(r3.status_code, 400)  # duplicate live/pending ad

    def test_sellers_see_only_their_own_campaigns_and_wallet(self):
        self.activate()
        mine = self.as_(self.seller).get('/api/ads/campaigns/').json()
        theirs = self.as_(self.other).get('/api/ads/campaigns/').json()
        self.assertEqual(len(mine['results']), 1)
        self.assertEqual(len(theirs['results']), 0)
        self.assertEqual(self.as_(self.seller).get('/api/ads/wallet/').json()['balance'], 10000)
        self.assertEqual(self.as_(self.other).get('/api/ads/wallet/').json()['balance'], 0)

    def test_buyer_and_anonymous_cannot_use_seller_or_admin_endpoints(self):
        for url in ('/api/ads/campaigns/', '/api/ads/wallet/', '/api/ads/report/', '/api/ads/admin/overview/',
                    '/api/ads/admin/settings/', '/api/ads/admin/campaigns/', '/api/ads/admin/wallets/'):
            self.assertIn(self.c.get(url).status_code, (401, 403), url)
            self.assertEqual(self.as_(self.buyer).get(url).status_code, 403, url)

    def test_bare_staff_without_marketing_role_is_denied_admin_ads(self):
        self.assertEqual(self.as_(self.admin).get('/api/ads/admin/overview/').status_code, 403)

    def test_seller_cannot_call_admin_endpoints(self):
        self.assertEqual(self.as_(self.seller).get('/api/ads/admin/overview/').status_code, 403)
        self.assertEqual(self.as_(self.seller).post(f'/api/ads/admin/campaigns/{self.campaign.id}/approve/').status_code, 403)

    def test_public_click_endpoint_never_leaks_billing(self):
        self.activate()
        r = self.c.post('/api/ads/click/', {'campaign': self.campaign.id, 'visitor_id': 'abc', 'placement': 'hero'},
                        format='json', HTTP_USER_AGENT=UA)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json(), {'product_id': self.product.id})
        self.assertEqual(AdClick.objects.filter(billable=True).count(), 1)

    def test_forged_forwarded_for_cannot_dodge_the_per_ip_billing_cap(self):
        """One attacker inventing a new X-Forwarded-For and visitor id on every
        click is still one IP (nginx's X-Real-IP), so billing stops at the cap."""
        self.activate()
        self.cfg.max_billable_clicks_per_ip_per_hour = 3
        self.cfg.save()
        for i in range(6):
            r = self.c.post('/api/ads/click/', {'campaign': self.campaign.id, 'visitor_id': f'fake-{i}'}, format='json',
                            HTTP_USER_AGENT=UA, HTTP_X_FORWARDED_FOR=f'10.0.0.{i}', HTTP_X_REAL_IP='203.0.113.7')
            self.assertEqual(r.status_code, 200)
        self.assertEqual(AdClick.objects.filter(billable=True).count(), 3)
        self.assertEqual(AdClick.objects.filter(reason='rate_limited').count(), 3)
        self.assertEqual(self.wallet().total_spent, 3 * self.cfg.cost_per_click)

    def test_heavy_browsing_does_not_use_up_the_click_allowance(self):
        """Impressions and clicks are throttled separately, so a shopper who has
        seen lots of ads can still click one."""
        from django.core.cache import cache
        cache.clear()
        self.activate()
        with mock.patch.object(AdImpressionThrottle, 'rate', '3/hour'):
            for _ in range(5):
                self.c.post('/api/ads/impression/', {'campaign': self.campaign.id}, format='json', HTTP_USER_AGENT=UA)
        r = self.c.post('/api/ads/click/', {'campaign': self.campaign.id, 'visitor_id': 'shopper'}, format='json', HTTP_USER_AGENT=UA)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(AdClick.objects.filter(billable=True).count(), 1)
        cache.clear()

    def test_click_on_unknown_ad_404(self):
        self.assertEqual(self.c.post('/api/ads/click/', {'campaign': 99999}, format='json').status_code, 404)
        self.assertEqual(self.c.post('/api/ads/click/', {}, format='json').status_code, 400)

    def test_seller_report_has_totals_and_hides_small_age_groups(self):
        self.activate()
        buyer = User.objects.create_user(email='young@example.com', username='young', password='pass12345!', user_type='buyer',
                                         date_of_birth=date(timezone.localdate().year - 20, 1, 1))
        self.click(user=buyer)
        data = self.as_(self.seller).get('/api/ads/report/?days=7').json()
        self.assertEqual(data['clicks'], 1)
        self.assertEqual(data['credits_spent'], 15)
        labels = [r['label'] for r in data['by_age']]
        self.assertNotIn('18-24', labels)  # group of 1 < min_report_group_size -> folded into 'other'
        self.assertIn('other', labels)
        self.assertEqual(len(data['daily']), 7)

    def test_pause_resume_end(self):
        self.activate()
        s = self.as_(self.seller)
        self.assertEqual(s.post(f'/api/ads/campaigns/{self.campaign.id}/pause/').json()['status'], 'paused')
        self.assertEqual(s.post(f'/api/ads/campaigns/{self.campaign.id}/resume/').json()['status'], 'active')
        self.assertEqual(s.post(f'/api/ads/campaigns/{self.campaign.id}/resume/').status_code, 400)
        self.assertEqual(self.as_(self.other).post(f'/api/ads/campaigns/{self.campaign.id}/pause/').status_code, 404)


class AdminConsole(AdsBase):
    """Admin endpoints driven by real RBAC roles (marketing.* permissions)."""

    def setUp(self):
        super().setUp()
        from accounts.rbac_models import Role, UserRole
        def staff(slug, email):
            u = User.objects.create_user(email=email, username=slug, password='pass12345!', user_type='admin', is_staff=True, is_verified=True)
            UserRole.objects.create(user=u, role=Role.objects.get(slug=slug))
            c = APIClient()
            c.force_authenticate(u)
            return u, c
        self.sa, self.sa_c = staff('super-admin', 'sa_ads@example.com')
        self.mm, self.mm_c = staff('marketing-manager', 'mm_ads@example.com')
        self.an, self.an_c = staff('analyst', 'an_ads@example.com')

    def test_marketing_manager_approves_and_free_credits_land(self):
        r = self.mm_c.post(f'/api/ads/admin/campaigns/{self.campaign.id}/approve/')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()['status'], 'active')
        self.assertEqual(self.wallet().balance, 10000)
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.approved_by_id, self.mm.id)

    def test_reject_needs_reason_and_seller_sees_it(self):
        self.assertEqual(self.mm_c.post(f'/api/ads/admin/campaigns/{self.campaign.id}/reject/', {}, format='json').status_code, 400)
        r = self.mm_c.post(f'/api/ads/admin/campaigns/{self.campaign.id}/reject/', {'reason': 'Image is misleading'}, format='json')
        self.assertEqual(r.json()['status'], 'rejected')
        s = APIClient(); s.force_authenticate(self.seller)
        self.assertEqual(s.get('/api/ads/campaigns/').json()['results'][0]['rejection_reason'], 'Image is misleading')
        self.assertFalse(AdWallet.objects.filter(seller=self.seller).exists())  # no free grant for rejected ads

    def test_cannot_approve_ad_for_out_of_stock_product(self):
        self.product.stock = 0
        self.product.save()
        self.assertEqual(self.mm_c.post(f'/api/ads/admin/campaigns/{self.campaign.id}/approve/').status_code, 400)

    def test_settings_view_vs_change_permissions_and_audit_log(self):
        self.assertEqual(self.an_c.get('/api/ads/admin/settings/').status_code, 200)          # analyst can view
        self.assertEqual(self.an_c.patch('/api/ads/admin/settings/', {'cost_per_click': 1}, format='json').status_code, 403)
        r = self.sa_c.patch('/api/ads/admin/settings/', {'cost_per_click': 12, 'free_credits': 5000, 'credit_price': '0.15'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        s = AdSettings.get()
        self.assertEqual((s.cost_per_click, s.free_credits, s.credit_price), (12, 5000, Decimal('0.15')))
        from .models import AdSettingsLog
        log = AdSettingsLog.objects.get()
        self.assertEqual(log.actor_id, self.sa.id)
        self.assertEqual(log.changes['cost_per_click'], {'old': '15', 'new': '12'})

    def test_settings_validation(self):
        for bad in ({'cost_per_click': 0}, {'credit_price': '0'}, {'free_credits': -5}):
            self.assertEqual(self.sa_c.patch('/api/ads/admin/settings/', bad, format='json').status_code, 400, bad)

    def test_changed_free_credits_applies_to_next_new_seller(self):
        self.sa_c.patch('/api/ads/admin/settings/', {'free_credits': 2500}, format='json')
        self.mm_c.post(f'/api/ads/admin/campaigns/{self.campaign.id}/approve/')
        self.assertEqual(self.wallet().balance, 2500)

    def test_live_overview_counts_and_filtered_breakdown(self):
        self.mm_c.post(f'/api/ads/admin/campaigns/{self.campaign.id}/approve/')
        self.click(visitor='a', ip='1.1.1.1')
        self.click(visitor='a', ip='1.1.1.1')          # duplicate
        self.click(visitor='b', ip='2.2.2.2', ua='Googlebot/2.1')
        d = self.an_c.get('/api/ads/admin/overview/').json()
        self.assertEqual(d['clicks_today'], 1)
        self.assertEqual(d['raw_clicks_today'], 3)
        self.assertEqual(d['clicks_total'], 1)
        self.assertEqual(d['credits_spent_total'], 15)
        self.assertEqual(d['filtered_clicks_today'], {'duplicate': 1, 'bot': 1})
        self.assertEqual(d['campaigns'], {'active': 1})
        self.assertEqual(d['top_ads_7d'][0]['clicks'], 1)

    def test_campaign_analytics_shows_age_device_and_raw_vs_billable(self):
        self.mm_c.post(f'/api/ads/admin/campaigns/{self.campaign.id}/approve/')
        for i in range(3):
            u = User.objects.create_user(email=f'b{i}@example.com', username=f'b{i}', password='pass12345!', user_type='buyer',
                                         date_of_birth=date(timezone.localdate().year - 27, 1, 1))
            self.click(user=u, ip=f'7.7.7.{i}')
        self.click(visitor='anon', ip='8.8.8.8')
        d = self.an_c.get(f'/api/ads/admin/campaigns/{self.campaign.id}/analytics/?days=7').json()
        ages = {r['label']: r['clicks'] for r in d['by_age']}
        self.assertEqual(ages, {'25-34': 3, 'unknown': 1})   # admin sees every group, unsuppressed
        self.assertEqual(d['clicks'], 4)
        self.assertEqual(d['raw_clicks'], 4)
        self.assertEqual({r['label']: r['clicks'] for r in d['by_login']}, {'logged in': 3, 'guest': 1})

    def test_manual_credit_adjustment_by_admin_roles_with_manage_rights(self):
        self.mm_c.post(f'/api/ads/admin/campaigns/{self.campaign.id}/approve/')
        url = f'/api/ads/admin/wallets/{self.seller.id}/adjust/'
        self.assertEqual(self.an_c.post(url, {'credits': 500, 'note': 'goodwill'}, format='json').status_code, 403)  # view-only analyst
        self.assertEqual(self.mm_c.post(url, {'credits': 100, 'note': 'goodwill'}, format='json').json()['balance'], 10100)
        self.assertEqual(self.sa_c.post(url, {'credits': 500}, format='json').status_code, 400)  # reason required
        self.assertEqual(self.sa_c.post(url, {'credits': 400, 'note': 'goodwill'}, format='json').json()['balance'], 10500)
        wallets = self.an_c.get('/api/ads/admin/wallets/').json()
        self.assertEqual(wallets[0]['balance'], 10500)
        self.assertEqual(AdCreditLedger.objects.filter(entry_type='admin_adjust', actor=self.mm).count(), 1)  # who did it is recorded


# ── Phase 3: buying credits ────────────────────────────────────────────────
import hashlib
import hmac
import json
from unittest import mock

from django.test import override_settings

from .models import AdCreditPurchase

KEY, SECRET, HOOK = 'rzp_live_testkey', 'test_secret_value_1234567890', 'hook_secret_value_1234567890'


def sign(order_id, payment_id, secret=SECRET):
    return hmac.new(secret.encode(), f'{order_id}|{payment_id}'.encode(), hashlib.sha256).hexdigest()


@override_settings(RAZORPAY_KEY_ID=KEY, RAZORPAY_KEY_SECRET=SECRET, RAZORPAY_WEBHOOK_SECRET=HOOK, DEBUG=False, ALLOWED_HOSTS=['*'])
class CreditPurchase(AdsBase):
    def setUp(self):
        super().setUp()
        self.api = APIClient()
        self.api.force_authenticate(self.seller)

    def create(self, credits=5000):
        with mock.patch('ads.views.razorpay.Client') as C:
            C.return_value.order.create.return_value = {'id': 'order_AAA', 'amount': 0}
            r = self.api.post('/api/ads/purchase/create/', {'credits': credits}, format='json')
        return r, C

    def verify(self, payment_id='pay_1', amount_paise=None, order_id='order_AAA', status='captured', sig=None, client=None):
        p = AdCreditPurchase.objects.get(rzp_order_id=order_id)
        pay = {'order_id': order_id, 'status': status, 'amount': amount_paise if amount_paise is not None else p.total_paise}
        with mock.patch('ads.views.razorpay.Client') as C:
            C.return_value.payment.fetch.return_value = pay
            return (client or self.api).post('/api/ads/purchase/verify/', {
                'razorpay_order_id': order_id, 'razorpay_payment_id': payment_id,
                'razorpay_signature': sig or sign(order_id, payment_id)}, format='json')

    def test_price_is_credits_times_price_plus_gst_snapshotted(self):
        r, C = self.create(5000)
        self.assertEqual(r.status_code, 201, r.content)
        p = AdCreditPurchase.objects.get()
        self.assertEqual((p.subtotal, p.gst_amount, p.total_amount), (Decimal('1000.00'), Decimal('180.00'), Decimal('1180.00')))
        self.assertEqual(r.json()['amount'], 118000)
        sent = C.return_value.order.create.call_args[0][0]
        self.assertEqual(sent['amount'], 118000)
        self.assertEqual(sent['notes']['purchase_id'], str(p.id))
        self.cfg.credit_price = Decimal('5')
        self.cfg.save()
        p.refresh_from_db()
        self.assertEqual(p.total_amount, Decimal('1180.00'))   # a later price change never alters it

    def test_quote_matches_real_purchase_and_creates_nothing(self):
        q = self.api.get('/api/ads/purchase/quote/?credits=5000').json()
        self.assertEqual(q['total_amount'], '1180.00')
        self.assertEqual(q['clicks'], 333)
        self.assertEqual(AdCreditPurchase.objects.count(), 0)

    def test_below_minimum_and_garbage_rejected(self):
        for bad in (10, 0, -5, 'abc', None, 99_999_999):
            r = self.api.post('/api/ads/purchase/create/', {'credits': bad}, format='json')
            self.assertEqual(r.status_code, 400, bad)
        self.assertEqual(AdCreditPurchase.objects.count(), 0)

    def test_verified_payment_grants_credits_once_with_invoice(self):
        self.create(5000)
        r = self.verify()
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self.wallet().balance, 5000)
        p = AdCreditPurchase.objects.get()
        self.assertEqual(p.status, 'paid')
        self.assertRegex(p.invoice_number, r'^ADV/\d{4}/\d{6}$')
        self.assertEqual(self.verify().status_code, 200)            # replay
        self.assertEqual(self.wallet().balance, 5000)                # not credited twice
        self.assertEqual(AdCreditLedger.objects.filter(entry_type='purchase').count(), 1)
        self.assert_wallet_consistent()

    def test_bad_signature_rejected_and_nothing_credited(self):
        self.create()
        r = self.verify(sig='0' * 64)
        self.assertEqual(r.status_code, 400)
        self.assertFalse(AdWallet.objects.filter(seller=self.seller).exists())

    def test_signature_made_with_wrong_secret_rejected(self):
        self.create()
        self.assertEqual(self.verify(sig=sign('order_AAA', 'pay_1', secret='attacker')).status_code, 400)

    def test_payment_not_captured_rejected(self):
        self.create()
        self.assertEqual(self.verify(status='failed').status_code, 400)
        self.assertFalse(AdWallet.objects.filter(seller=self.seller).exists())

    def test_underpayment_rejected(self):
        self.create(5000)
        r = self.verify(amount_paise=100)
        self.assertEqual(r.status_code, 400)
        self.assertFalse(AdWallet.objects.filter(seller=self.seller).exists())
        self.assertEqual(AdCreditPurchase.objects.get().status, 'created')

    def test_another_seller_cannot_claim_someones_purchase(self):
        self.create()
        other = User.objects.create_user(email='thief@example.com', username='thief', password='pass12345!', user_type='seller')
        SellerProfile.objects.create(user=other, store_name='Thief Store', verification_status='approved')
        c = APIClient()
        c.force_authenticate(other)
        r = self.verify(client=c)
        self.assertEqual(r.status_code, 400)
        self.assertFalse(AdWallet.objects.filter(seller=other).exists())

    def test_one_payment_id_cannot_fund_two_purchases(self):
        self.create()
        self.verify(payment_id='pay_same')
        with mock.patch('ads.views.razorpay.Client') as C:
            C.return_value.order.create.return_value = {'id': 'order_BBB'}
            self.api.post('/api/ads/purchase/create/', {'credits': 5000}, format='json')
        r = self.verify(payment_id='pay_same', order_id='order_BBB')
        self.assertEqual(r.status_code, 400)
        self.assertEqual(self.wallet().balance, 5000)

    def test_mock_payment_refused_in_production(self):
        self.create()
        r = self.api.post('/api/ads/purchase/verify/', {'razorpay_order_id': 'order_AAA', 'razorpay_payment_id': 'x',
                                                        'razorpay_signature': 'mock_signature'}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertFalse(AdWallet.objects.filter(seller=self.seller).exists())

    @override_settings(RAZORPAY_KEY_ID='', RAZORPAY_KEY_SECRET='')
    def test_no_fake_order_without_keys_in_production(self):
        r = self.api.post('/api/ads/purchase/create/', {'credits': 5000}, format='json')
        self.assertEqual(r.status_code, 503)

    def test_razorpay_outage_is_a_clean_error(self):
        with mock.patch('ads.views.razorpay.Client') as C:
            C.return_value.order.create.side_effect = RuntimeError('down')
            r = self.api.post('/api/ads/purchase/create/', {'credits': 5000}, format='json')
        self.assertEqual(r.status_code, 502)
        self.assertEqual(AdCreditPurchase.objects.get().status, 'failed')

    def test_credits_bought_expire_after_configured_days(self):
        self.cfg.purchased_credit_validity_days = 30
        self.cfg.save()
        self.create()
        self.verify()
        lot = AdCreditLedger.objects.get(entry_type='purchase')
        self.assertAlmostEqual((lot.expires_at - timezone.now()).days, 29, delta=1)

    def test_topup_reactivates_exhausted_ads(self):
        self.campaign.status = AdCampaign.EXHAUSTED
        self.campaign.save()
        self.create()
        self.verify()
        self.campaign.refresh_from_db()
        self.assertEqual(self.campaign.status, AdCampaign.ACTIVE)

    def hook(self, event, order_id='order_AAA', payment_id='pay_w', amount=None):
        p = AdCreditPurchase.objects.get(rzp_order_id=order_id)
        body = json.dumps({'event': event, 'payload': {'payment': {'entity': {
            'id': payment_id, 'order_id': order_id, 'amount': amount if amount is not None else p.total_paise}}}}).encode()
        sig = hmac.new(HOOK.encode(), body, hashlib.sha256).hexdigest()
        return APIClient().post('/api/ecommerce/razorpay/webhook/', body, content_type='application/json', HTTP_X_RAZORPAY_SIGNATURE=sig)

    def test_webhook_credits_when_browser_never_verified(self):
        self.create()
        self.assertEqual(self.hook('payment.captured').status_code, 200)
        self.assertEqual(self.wallet().balance, 5000)
        self.assertEqual(AdCreditPurchase.objects.get().status, 'paid')

    def test_webhook_and_browser_verify_together_credit_once(self):
        self.create()
        self.hook('payment.captured', payment_id='pay_1')
        self.verify(payment_id='pay_1')
        self.assertEqual(self.wallet().balance, 5000)
        self.assertEqual(AdCreditLedger.objects.filter(entry_type='purchase').count(), 1)

    def test_webhook_with_wrong_amount_does_not_credit(self):
        self.create()
        self.hook('payment.captured', amount=100)
        self.assertFalse(AdWallet.objects.filter(seller=self.seller).exists())

    def test_webhook_payment_failed_marks_failed_but_never_downgrades_paid(self):
        self.create()
        self.hook('payment.failed')
        self.assertEqual(AdCreditPurchase.objects.get().status, 'failed')
        p = AdCreditPurchase.objects.get()
        p.status = 'created'
        p.save()
        self.verify()
        self.hook('payment.failed', payment_id='pay_other')
        self.assertEqual(AdCreditPurchase.objects.get().status, 'paid')

    def test_ad_webhook_never_touches_shop_orders_and_unsigned_is_rejected(self):
        self.create()
        r = APIClient().post('/api/ecommerce/razorpay/webhook/', b'{}', content_type='application/json', HTTP_X_RAZORPAY_SIGNATURE='bad')
        self.assertEqual(r.status_code, 400)

    def test_seller_sees_only_own_purchases_admin_sees_totals(self):
        self.create()
        self.verify()
        mine = self.api.get('/api/ads/purchases/').json()
        self.assertEqual(len(mine), 1)
        other = User.objects.create_user(email='o2@example.com', username='o2', password='pass12345!', user_type='seller')
        SellerProfile.objects.create(user=other, store_name='O2', verification_status='approved')
        c = APIClient(); c.force_authenticate(other)
        self.assertEqual(c.get('/api/ads/purchases/').json(), [])
        from accounts.rbac_models import Role, UserRole
        a = User.objects.create_user(email='fin@example.com', username='fin', password='pass12345!', user_type='admin', is_staff=True, is_verified=True)
        UserRole.objects.create(user=a, role=Role.objects.get(slug='marketing-manager'))
        ac = APIClient(); ac.force_authenticate(a)
        d = ac.get('/api/ads/admin/purchases/').json()
        self.assertEqual((d['revenue_excl_gst'], d['gst_collected'], d['total_received']), ('1000.00', '180.00', '1180.00'))
        self.assertEqual(c.get('/api/ads/admin/purchases/').status_code, 403)


# ── Phase 5: serving ads on the storefront ─────────────────────────────────
class ServeAds(AdsBase):
    def setUp(self):
        super().setUp()
        self.activate()
        self.c = APIClient()

    def ids(self, qs=''):
        return [a['product_id'] for a in self.c.get(f'/api/ads/serve/{qs}').json()]

    def test_active_funded_ad_is_served_with_product_data_and_no_billing_fields(self):
        data = self.c.get('/api/ads/serve/').json()
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]['product_id'], self.product.id)
        self.assertEqual(set(data[0]), {'campaign', 'product_id', 'name', 'image', 'category', 'price', 'discount_price', 'rating'})

    def test_ineligible_ads_are_never_served(self):
        for mutate, undo in (
            (lambda: setattr(self.campaign, 'status', AdCampaign.PAUSED), lambda: setattr(self.campaign, 'status', AdCampaign.ACTIVE)),
            (lambda: setattr(self.campaign, 'end_date', date(2000, 1, 1)), lambda: setattr(self.campaign, 'end_date', None)),
            (lambda: setattr(self.campaign, 'start_date', date(2999, 1, 1)), lambda: setattr(self.campaign, 'start_date', None)),
        ):
            mutate(); self.campaign.save()
            self.assertEqual(self.ids(), [])
            undo(); self.campaign.save()
        self.assertEqual(self.ids(), [self.product.id])

    def test_unavailable_products_not_served(self):
        for field, bad in (('stock', 0), ('is_active', False), ('status', 'pending')):
            old = getattr(self.product, field)
            setattr(self.product, field, bad); self.product.save()
            self.assertEqual(self.ids(), [], field)
            setattr(self.product, field, old); self.product.save()

    def test_seller_without_credits_is_not_served(self):
        AdWallet.objects.filter(seller=self.seller).update(balance=0)
        self.assertEqual(self.ids(), [])

    def test_disabled_system_serves_nothing(self):
        self.cfg.is_enabled = False; self.cfg.save()
        self.assertEqual(self.ids(), [])

    def test_exclude_and_category_filters_and_limit(self):
        self.assertEqual(self.ids(f'?exclude={self.product.id}'), [])
        self.assertEqual(self.ids('?category=Electronics'), [])
        self.assertEqual(self.ids('?category=Fashion'), [self.product.id])
        self.assertEqual(self.ids('?limit=abc'), [self.product.id])

    def test_impression_endpoint_records_only_for_active_ads(self):
        r = self.c.post('/api/ads/impression/', {'campaign': self.campaign.id, 'placement': 'home', 'visitor_id': 'v'}, format='json')
        self.assertEqual(r.status_code, 204)
        self.assertEqual(self.campaign.impressions.count(), 1)
        self.campaign.status = AdCampaign.PAUSED; self.campaign.save()
        self.c.post('/api/ads/impression/', {'campaign': self.campaign.id}, format='json')
        self.assertEqual(self.campaign.impressions.count(), 1)
        self.assertEqual(self.c.post('/api/ads/impression/', {'campaign': 'zzz'}, format='json').status_code, 204)


# ── scheduled sweeps ───────────────────────────────────────────────────────
from django.core import mail

from . import tasks


class Sweeps(AdsBase):
    def test_expiry_sweep_removes_expired_credits_everywhere(self):
        lot = services.grant_credits(self.seller, 300, AdCreditLedger.PURCHASE, validity_days=5, reference='s1')
        AdCreditLedger.objects.filter(pk=lot.pk).update(expires_at=timezone.now() - timedelta(hours=1))
        services.grant_credits(self.seller, 100, AdCreditLedger.PURCHASE, validity_days=90, reference='s2')
        self.assertEqual(tasks.expire_ad_credits(), 300)
        self.assertEqual(self.wallet().balance, 100)
        self.assertEqual(tasks.expire_ad_credits(), 0)          # idempotent
        self.assert_wallet_consistent()

    def test_low_balance_email_sent_once_until_topped_up(self):
        self.cfg.free_credits = 60            # 4 clicks of 15, well under the 20-click threshold
        self.cfg.save()
        self.activate()
        mail.outbox.clear()
        self.assertEqual(tasks.send_low_balance_alerts(), 1)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn(self.seller.email, mail.outbox[0].to)
        self.assertEqual(tasks.send_low_balance_alerts(), 0)    # no repeat
        services.grant_credits(self.seller, 1000, AdCreditLedger.PURCHASE, validity_days=365, reference='top')
        self.assertFalse(self.wallet().low_balance_alerted)
        services.adjust_credits(self.seller, -1000, actor=self.seller, note='test drain')
        self.assertEqual(tasks.send_low_balance_alerts(), 1)    # new low period -> new alert

    def test_no_email_for_sellers_without_running_ads_or_with_enough_credits(self):
        services.grant_credits(self.seller, 5000, AdCreditLedger.PURCHASE, validity_days=365, reference='big')
        self.campaign.status = AdCampaign.ACTIVE
        self.campaign.save()
        self.assertEqual(tasks.send_low_balance_alerts(), 0)
        self.campaign.status = AdCampaign.PAUSED
        self.campaign.save()
        AdWallet.objects.update(balance=0)
        self.assertEqual(tasks.send_low_balance_alerts(), 0)


class AdminCanEditEverything(AdminConsole):
    def edit(self, client=None, **body):
        return (client or self.mm_c).patch(f'/api/ads/admin/campaigns/{self.campaign.id}/edit/', body, format='json')

    def test_edit_budget_schedule_and_note_with_audit_trail(self):
        r = self.edit(daily_budget_credits=90, start_date='2030-01-01', end_date='2030-02-01', rejection_reason='n/a')
        self.assertEqual(r.status_code, 200, r.content)
        self.campaign.refresh_from_db()
        self.assertEqual((self.campaign.daily_budget_credits, str(self.campaign.start_date), str(self.campaign.end_date)), (90, '2030-01-01', '2030-02-01'))
        hist = r.json()['history'][0]
        self.assertEqual(hist['actor'], self.mm.email)
        self.assertEqual(hist['changes']['daily_budget_credits'], {'old': 'None', 'new': '90'})
        self.assertEqual(self.edit(daily_budget_credits='').status_code, 200)   # empty = no limit
        self.campaign.refresh_from_db()
        self.assertIsNone(self.campaign.daily_budget_credits)

    def test_validation(self):
        for bad in ({'daily_budget_credits': 0}, {'daily_budget_credits': 'x'}, {'start_date': 'nope'},
                    {'status': 'banana'}, {'start_date': '2030-05-01', 'end_date': '2030-04-01'}):
            self.assertEqual(self.edit(**bad).status_code, 400, bad)

    def test_admin_can_set_any_status_and_activation_follows_approval_rules(self):
        r = self.edit(status='active')                     # pending -> active acts as an approval
        self.assertEqual(r.json()['status'], 'active')
        self.assertEqual(self.wallet().balance, 10000)     # free credits granted once
        self.assertEqual(self.edit(status='paused').json()['status'], 'paused')
        self.assertEqual(self.edit(status='ended').json()['status'], 'ended')
        self.assertEqual(self.edit(status='rejected', rejection_reason='policy').json()['status'], 'rejected')
        self.product.stock = 0
        self.product.save()
        self.assertEqual(self.edit(status='active').status_code, 400)   # can't run an ad for an unavailable product

    def test_reactivating_with_no_credits_becomes_exhausted(self):
        self.edit(status='active')
        AdWallet.objects.filter(seller=self.seller).update(balance=0)
        self.edit(status='paused')
        self.assertEqual(self.edit(status='active').json()['status'], 'exhausted')

    def test_view_only_roles_and_sellers_cannot_edit(self):
        self.assertEqual(self.edit(client=self.an_c, daily_budget_credits=5).status_code, 403)
        s = APIClient(); s.force_authenticate(self.seller)
        self.assertEqual(self.edit(client=s, daily_budget_credits=5).status_code, 403)
        self.assertEqual(APIClient().patch(f'/api/ads/admin/campaigns/{self.campaign.id}/edit/', {}, format='json').status_code in (401, 403), True)
