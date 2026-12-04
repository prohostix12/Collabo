from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from accounts.models import SellerProfile, UserSession
from accounts.rbac import assign_role_to_user, set_user_role_active
from accounts.rbac_models import EmployeeInvitation, RBACAuditLog, Role, SensitiveActionApproval, UserRole
from accounts.rbac_phase3 import resolve_frontend_base_url
from ecommerce.models import Product, ProductReview, StoreSettings

User = get_user_model()


class RBACPhase32RemediationTestCase(APITestCase):
    """Regression tests verifying all Phase 3.2 security remediation items (H1, H2, H3, M1, M2, L2)."""

    def setUp(self):
        cache.clear()
        self.sa_role = Role.objects.get(slug='super-admin')
        self.fin_role = Role.objects.get(slug='finance-manager')
        self.seller_mgr_role = Role.objects.get(slug='seller-manager')
        self.analyst_role = Role.objects.get(slug='analyst')

        self.sa1 = User.objects.create_user(
            username='sa1_p32',
            email='sa1_p32@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
            is_superuser=True,
            is_verified=True,
        )
        UserRole.objects.create(user=self.sa1, role=self.sa_role)

        self.sa2 = User.objects.create_user(
            username='sa2_p32',
            email='sa2_p32@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
            is_superuser=True,
            is_verified=True,
        )
        UserRole.objects.create(user=self.sa2, role=self.sa_role)

        self.bare_staff = User.objects.create_user(
            username='bare_p32',
            email='bare_p32@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
            is_verified=True,
        )

        self.analyst = User.objects.create_user(
            username='analyst_p32',
            email='analyst_p32@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
            is_verified=True,
        )
        assign_role_to_user(actor=self.sa1, target_user=self.analyst, role=self.analyst_role)

        self.fin = User.objects.create_user(
            username='fin_p32',
            email='fin_p32@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
            is_verified=True,
        )
        assign_role_to_user(actor=self.sa1, target_user=self.fin, role=self.fin_role)

        self.buyer = User.objects.create_user(
            username='buyer_p32',
            email='buyer_p32@collabo.test',
            password='Password123!',
            user_type='buyer',
            is_verified=True,
        )

        self.seller = User.objects.create_user(
            username='seller_p32',
            email='seller_p32@collabo.test',
            password='Password123!',
            user_type='seller',
            is_verified=True,
        )
        self.seller_profile = SellerProfile.objects.create(
            user=self.seller,
            store_name='P32 Store',
            verification_status='approved',
        )

        self.influencer = User.objects.create_user(
            username='inf_p32',
            email='inf_p32@collabo.test',
            password='Password123!',
            user_type='influencer',
            is_verified=True,
        )
        self.product = Product.objects.create(
            seller=self.seller,
            name='P32 Shoe',
            brand='Collabo',
            category='Footwear',
            price=Decimal('1000.00'),
            discount_price=Decimal('900.00'),
            stock=10,
            status='approved',
        )
        self.review = ProductReview.objects.create(
            influencer=self.influencer,
            product=self.product,
            rating=5,
        )

    # ------------------------------------------------------------------
    # H1: Indirect maker-checker bypasses closed
    # ------------------------------------------------------------------
    def test_h1_elevated_role_creation_invitation_and_reactivation_require_approval(self):
        mail.outbox.clear()
        self.client.force_authenticate(user=self.sa1)

        # 1. Custom role creation with elevated permission -> 202; normal perm added, elevated queued
        r_role = self.client.post(
            '/api/auth/admin/rbac/roles/',
            {
                'name': 'Hybrid Ops',
                'permission_codes': ['orders.view', 'payouts.approve'],
            },
            format='json',
        )
        self.assertEqual(r_role.status_code, status.HTTP_202_ACCEPTED)
        role_id = r_role.data['role']['id']
        role_obj = Role.objects.get(pk=role_id)
        self.assertTrue(role_obj.permissions.filter(code='orders.view').exists())
        self.assertFalse(role_obj.permissions.filter(code='payouts.approve').exists())

        # Second Super Admin approves -> elevated perm granted!
        appr_id = r_role.data['pending_approvals'][0]['id']
        self.client.force_authenticate(user=self.sa2)
        self.assertEqual(
            self.client.post(f'/api/auth/admin/rbac/approvals/{appr_id}/approve/', {}, format='json').status_code,
            status.HTTP_200_OK,
        )
        self.assertTrue(role_obj.permissions.filter(code='payouts.approve').exists())

        # 2. Elevated invitation (Super Admin role) -> 202; NO email sent until sa2 approves
        self.client.force_authenticate(user=self.sa1)
        r_inv = self.client.post(
            '/api/auth/admin/rbac/invitations/',
            {'email': 'new_sa@collabo.test', 'role_ids': [self.sa_role.id]},
            format='json',
        )
        self.assertEqual(r_inv.status_code, status.HTTP_202_ACCEPTED)
        self.assertEqual(len(mail.outbox), 0)
        self.assertFalse(EmployeeInvitation.objects.filter(email='new_sa@collabo.test').exists())

        inv_appr_id = r_inv.data['approval']['id']
        self.client.force_authenticate(user=self.sa2)
        self.assertEqual(
            self.client.post(f'/api/auth/admin/rbac/approvals/{inv_appr_id}/approve/', {}, format='json').status_code,
            status.HTTP_200_OK,
        )
        self.assertEqual(len(mail.outbox), 1)
        self.assertTrue(EmployeeInvitation.objects.filter(email='new_sa@collabo.test', status='pending').exists())

        # 3. Reactivating a deactivated elevated role assignment -> 202 until approved
        set_user_role_active(actor=self.sa1, target_user=self.fin, role=self.fin_role, is_active=False)
        self.client.force_authenticate(user=self.sa1)
        r_react = self.client.post(
            f'/api/auth/admin/rbac/employees/{self.fin.id}/roles/{self.fin_role.id}/status/',
            {'is_active': True},
            format='json',
        )
        self.assertEqual(r_react.status_code, status.HTTP_202_ACCEPTED)
        self.assertFalse(UserRole.objects.get(user=self.fin, role=self.fin_role).is_active)

        react_appr_id = r_react.data['approval']['id']
        self.client.force_authenticate(user=self.sa2)
        self.assertEqual(
            self.client.post(f'/api/auth/admin/rbac/approvals/{react_appr_id}/approve/', {}, format='json').status_code,
            status.HTTP_200_OK,
        )
        self.assertTrue(UserRole.objects.get(user=self.fin, role=self.fin_role).is_active)

    # ------------------------------------------------------------------
    # H2: Approval API authorization (bare is_staff & scoped visibility)
    # ------------------------------------------------------------------
    def test_h2_bare_staff_denied_and_action_specific_requester_permissions(self):
        # Create an approval request as Super Admin
        self.client.force_authenticate(user=self.sa1)
        self.client.post(
            '/api/ecommerce/settings/',
            {'global_commission_rate': 12},
            format='json',
        )

        # Bare is_staff=True with NO RBAC roles -> 403 on GET and POST
        self.client.force_authenticate(user=self.bare_staff)
        self.assertEqual(self.client.get('/api/auth/admin/rbac/approvals/').status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(
            self.client.post(
                '/api/auth/admin/rbac/approvals/',
                {'action_type': 'platform_commission', 'payload': {'global_commission_rate': 15}},
                format='json',
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Analyst cannot submit platform_commission request (403) and cannot see sa1's approval payload on GET
        self.client.force_authenticate(user=self.analyst)
        self.assertEqual(
            self.client.post(
                '/api/auth/admin/rbac/approvals/',
                {'action_type': 'platform_commission', 'payload': {'global_commission_rate': 15}},
                format='json',
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        r_list = self.client.get('/api/auth/admin/rbac/approvals/')
        self.assertEqual(r_list.status_code, status.HTTP_200_OK)
        self.assertEqual(r_list.data['count'], 0)

    # ------------------------------------------------------------------
    # H3: Additional sensitive actions & emergency session containment
    # ------------------------------------------------------------------
    def test_h3_additional_maker_checker_actions_and_emergency_containment(self):
        self.client.force_authenticate(user=self.sa1)

        # 1. User deletion -> 202 until approved
        r_del = self.client.delete(f'/api/auth/admin/delete-influencer/{self.buyer.id}/')
        self.assertEqual(r_del.status_code, status.HTTP_202_ACCEPTED)
        self.assertTrue(User.objects.filter(pk=self.buyer.id).exists())
        del_appr_id = r_del.data['approval']['id']
        self.client.force_authenticate(user=self.sa2)
        self.assertEqual(
            self.client.post(f'/api/auth/admin/rbac/approvals/{del_appr_id}/approve/', {}, format='json').status_code,
            status.HTTP_200_OK,
        )
        self.assertFalse(User.objects.filter(pk=self.buyer.id).exists())

        # 2. Privileged password reset -> 202, secret redacted in response & audit log
        self.client.force_authenticate(user=self.sa1)
        r_pw = self.client.post(
            f'/api/auth/admin/reset-password/{self.fin.id}/',
            {'new_password': 'NewSuperSecretPassword99!'},
            format='json',
        )
        self.assertEqual(r_pw.status_code, status.HTTP_202_ACCEPTED)
        self.assertEqual(r_pw.data['approval']['payload'].get('password_hash'), '[REDACTED]')
        self.assertNotIn('NewSuperSecretPassword99!', str(r_pw.data))
        for log in RBACAuditLog.objects.all():
            self.assertNotIn('NewSuperSecretPassword99!', str(log.changes))

        # Ordinary non-admin user password reset still works directly (200)
        r_pw_ord = self.client.post(
            f'/api/auth/admin/reset-password/{self.influencer.id}/',
            {'new_password': 'CustomerReset99!'},
            format='json',
        )
        self.assertEqual(r_pw_ord.status_code, status.HTTP_200_OK)

        # 3. Seller suspension -> 202 until approved
        r_sus = self.client.post(
            f'/api/auth/admin/suspend-seller/{self.seller.id}/',
            {'reason': 'Policy review'},
            format='json',
        )
        self.assertEqual(r_sus.status_code, status.HTTP_202_ACCEPTED)
        self.seller_profile.refresh_from_db()
        self.assertEqual(self.seller_profile.verification_status, 'approved')
        self.client.force_authenticate(user=self.sa2)
        self.assertEqual(
            self.client.post(f"/api/auth/admin/rbac/approvals/{r_sus.data['approval']['id']}/approve/", {}, format='json').status_code,
            status.HTTP_200_OK,
        )
        self.seller_profile.refresh_from_db()
        self.assertEqual(self.seller_profile.verification_status, 'suspended')

        # 4. Affiliate rate change -> 202 until approved
        self.client.force_authenticate(user=self.sa1)
        r_aff = self.client.put(
            f'/api/ecommerce/admin/affiliates/{self.review.id}/rates/',
            {'custom_discount_percent': 15, 'custom_commission_rate': 12},
            format='json',
        )
        self.assertEqual(r_aff.status_code, status.HTTP_202_ACCEPTED)
        self.review.refresh_from_db()
        self.assertIsNone(self.review.custom_commission_rate)
        self.client.force_authenticate(user=self.sa2)
        self.assertEqual(
            self.client.post(f"/api/auth/admin/rbac/approvals/{r_aff.data['approval']['id']}/approve/", {}, format='json').status_code,
            status.HTTP_200_OK,
        )
        self.review.refresh_from_db()
        self.assertEqual(self.review.custom_commission_rate, 12)

        # 5. Privileged employee deactivation -> 202 + IMMEDIATE emergency session revocation!
        self.client.force_authenticate(user=None)
        fin_login = self.client.post('/api/auth/login/', {'email': self.fin.email, 'password': 'Password123!'}, format='json')
        fin_token = fin_login.data['access']

        self.client.force_authenticate(user=self.sa1)
        r_deact = self.client.post(
            f'/api/auth/admin/rbac/employees/{self.fin.id}/status/',
            {'is_active': False, 'reason': 'Suspected compromise'},
            format='json',
        )
        self.assertEqual(r_deact.status_code, status.HTTP_202_ACCEPTED)
        self.assertGreaterEqual(r_deact.data['revoked_sessions_count'], 1)
        # Account still active pending 2nd approver, BUT compromised JWT is ALREADY dead (401)!
        self.client.force_authenticate(user=None)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {fin_token}')
        self.assertEqual(self.client.get('/api/auth/me/permissions/').status_code, status.HTTP_401_UNAUTHORIZED)

    # ------------------------------------------------------------------
    # M1: DB-backed global commission persistence
    # ------------------------------------------------------------------
    def test_m1_global_commission_persisted_in_database(self):
        self.client.force_authenticate(user=self.sa1)
        r = self.client.post('/api/ecommerce/settings/', {'global_commission_rate': 17}, format='json')
        self.assertEqual(r.status_code, status.HTTP_202_ACCEPTED)

        self.client.force_authenticate(user=self.sa2)
        self.assertEqual(
            self.client.post(f"/api/auth/admin/rbac/approvals/{r.data['approval']['id']}/approve/", {}, format='json').status_code,
            status.HTTP_200_OK,
        )
        self.assertEqual(StoreSettings.objects.get(pk=1).global_commission_rate, 17)
        get_r = self.client.get('/api/ecommerce/settings/')
        self.assertEqual(get_r.data['global_commission_rate'], 17)

    # ------------------------------------------------------------------
    # M2: Production FRONTEND_URL guard + SafeTokenRefreshView session enforcement
    # ------------------------------------------------------------------
    @override_settings(DEBUG=False, FRONTEND_URL='http://localhost:3000')
    def test_m2_production_frontend_url_never_emits_localhost(self):
        self.assertEqual(resolve_frontend_base_url(), 'https://collabokart.com')

    def test_m2_token_refresh_validates_session_and_legacy_migration(self):
        # 1. Session-bound refresh token rejected immediately after session revocation
        login = self.client.post('/api/auth/login/', {'email': self.fin.email, 'password': 'Password123!'}, format='json')
        refresh_tok = login.data['refresh']
        sid = login.data['session_id']

        ok_ref = self.client.post('/api/auth/token/refresh/', {'refresh': refresh_tok}, format='json')
        self.assertEqual(ok_ref.status_code, status.HTTP_200_OK)

        UserSession.objects.filter(session_id=sid).update(revoked=True)
        rev_ref = self.client.post('/api/auth/token/refresh/', {'refresh': refresh_tok}, format='json')
        self.assertEqual(rev_ref.status_code, status.HTTP_401_UNAUTHORIZED)

        # 2. Legacy refresh token (no session_id): allowed when JWT_REQUIRE_SESSION_ID=False, blocked when True
        legacy_refresh = str(RefreshToken.for_user(self.fin))
        with override_settings(JWT_REQUIRE_SESSION_ID=False):
            self.assertEqual(
                self.client.post('/api/auth/token/refresh/', {'refresh': legacy_refresh}, format='json').status_code,
                status.HTTP_200_OK,
            )
        with override_settings(JWT_REQUIRE_SESSION_ID=True):
            self.assertEqual(
                self.client.post('/api/auth/token/refresh/', {'refresh': legacy_refresh}, format='json').status_code,
                status.HTTP_401_UNAUTHORIZED,
            )

    # ------------------------------------------------------------------
    # L2: Public invitation acceptance rate throttling (10/hour)
    # ------------------------------------------------------------------
    def test_l2_invitation_accept_endpoint_throttled(self):
        self.client.force_authenticate(user=None)
        statuses = []
        for _ in range(11):
            r = self.client.post('/api/auth/invitations/accept/', {'token': 'invalid-token-test'}, format='json')
            statuses.append(r.status_code)
        self.assertEqual(statuses[:10], [status.HTTP_400_BAD_REQUEST] * 10)
        self.assertEqual(statuses[10], status.HTTP_429_TOO_MANY_REQUESTS)
