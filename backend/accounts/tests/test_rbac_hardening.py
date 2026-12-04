import re
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.exceptions import ValidationError
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import SellerProfile, UserSession
from accounts.rbac import assign_role_to_user, create_custom_role, revoke_role_from_user, user_has_permission
from accounts.rbac_models import EmployeeInvitation, RBACAuditLog, Role, SensitiveActionApproval, UserRole
from ecommerce.models import SellerPayout, WalletPayout

User = get_user_model()


def _extract_token(body: str) -> str:
    m = re.search(r'token=([A-Za-z0-9_\-]+)', body)
    assert m
    return m.group(1)


class RBACSecurityHardeningTestCase(APITestCase):
    """Phase 3.1 security hardening regression suite:
    - Mandatory maker-checker enforcement on all direct sensitive endpoints (even for Super Admin)
    - Approval payload immutability, duplicate idempotency, atomic rollback, requester/approver race checks
    - Multi-device SafeJWTAuthentication revocation, DB session deletion, live permission revocation
    - Invitation email ownership & zero token leakage in audit logs
    """

    def setUp(self):
        self.sa_role = Role.objects.get(slug='super-admin')
        self.fin_role = Role.objects.get(slug='finance-manager')
        self.ord_role = Role.objects.get(slug='order-manager')
        self.analyst_role = Role.objects.get(slug='analyst')

        self.sa1 = User.objects.create_user(
            username='sa1_h',
            email='sa1_h@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
            is_superuser=True,
            is_verified=True,
        )
        UserRole.objects.create(user=self.sa1, role=self.sa_role)

        self.sa2 = User.objects.create_user(
            username='sa2_h',
            email='sa2_h@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
            is_superuser=True,
            is_verified=True,
        )
        UserRole.objects.create(user=self.sa2, role=self.sa_role)

        self.fin1 = User.objects.create_user(
            username='fin1_h',
            email='fin1_h@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
            is_verified=True,
        )
        assign_role_to_user(actor=self.sa1, target_user=self.fin1, role=self.fin_role)

        self.fin2 = User.objects.create_user(
            username='fin2_h',
            email='fin2_h@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
            is_verified=True,
        )
        assign_role_to_user(actor=self.sa1, target_user=self.fin2, role=self.fin_role)

        self.emp = User.objects.create_user(
            username='emp_h',
            email='emp_h@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
            is_verified=True,
        )

        self.seller = User.objects.create_user(
            username='seller_h',
            email='seller_h@collabo.test',
            password='Password123!',
            user_type='seller',
            is_verified=True,
        )
        self.seller_profile = SellerProfile.objects.create(
            user=self.seller,
            store_name='Hardening Store',
            verification_status='approved',
        )
        self.seller_payout = SellerPayout.objects.create(
            seller=self.seller,
            amount=Decimal('2500.00'),
            status='pending',
        )
        self.wallet_payout = WalletPayout.objects.create(
            user=self.seller,
            amount=Decimal('800.00'),
            status='pending',
        )

    # ------------------------------------------------------------------
    # 1. Direct sensitive endpoints CANNOT bypass maker-checker (even Super Admin)
    # ------------------------------------------------------------------
    def test_super_admin_cannot_bypass_maker_checker_on_direct_endpoints(self):
        self.client.force_authenticate(user=self.sa1)

        # A. Seller payout -> 202 pending_approval (NOT executed)
        r_sp = self.client.post(
            f'/api/ecommerce/admin/seller-payouts/{self.seller_payout.id}/process/',
            {'action': 'complete', 'bank_reference': 'UTR-SP'},
            format='json',
        )
        self.assertEqual(r_sp.status_code, status.HTTP_202_ACCEPTED)
        self.seller_payout.refresh_from_db()
        self.assertEqual(self.seller_payout.status, 'pending')

        # Duplicate direct request blocked (400 idempotency)
        r_sp_dup = self.client.post(
            f'/api/ecommerce/admin/seller-payouts/{self.seller_payout.id}/process/',
            {'action': 'complete', 'bank_reference': 'UTR-SP'},
            format='json',
        )
        self.assertEqual(r_sp_dup.status_code, status.HTTP_400_BAD_REQUEST)

        # Super Admin cannot self-approve own payout request
        sp_appr_id = r_sp.data['approval']['id']
        self.assertEqual(
            self.client.post(f'/api/auth/admin/rbac/approvals/{sp_appr_id}/approve/', {}, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Second authorized approver (fin1) approves -> executes!
        self.client.force_authenticate(user=self.fin1)
        self.assertEqual(
            self.client.post(f'/api/auth/admin/rbac/approvals/{sp_appr_id}/approve/', {}, format='json').status_code,
            status.HTTP_200_OK,
        )
        self.seller_payout.refresh_from_db()
        self.assertEqual(self.seller_payout.status, 'completed')

        # B. Wallet payout -> 202 -> approved by second party
        self.client.force_authenticate(user=self.sa1)
        r_wp = self.client.post(
            f'/api/ecommerce/admin/wallet-payouts/{self.wallet_payout.id}/process/',
            {'action': 'complete', 'bank_reference': 'UTR-WP'},
            format='json',
        )
        self.assertEqual(r_wp.status_code, status.HTTP_202_ACCEPTED)
        self.wallet_payout.refresh_from_db()
        self.assertEqual(self.wallet_payout.status, 'pending')

        # C. Seller commission -> 202 -> unchanged until second-party approval
        r_sc = self.client.post(
            f'/api/auth/admin/seller-commission/{self.seller.id}/',
            {'commission_rate': '9.5'},
            format='json',
        )
        self.assertEqual(r_sc.status_code, status.HTTP_202_ACCEPTED)
        self.seller_profile.refresh_from_db()
        self.assertIsNone(self.seller_profile.commission_rate)

        # D. Platform global commission -> 202
        r_pc = self.client.post(
            '/api/ecommerce/settings/',
            {'global_commission_rate': 14},
            format='json',
        )
        self.assertEqual(r_pc.status_code, status.HTTP_202_ACCEPTED)

        # E. Elevated role assignment (Super Admin role) -> 202, NOT assigned until sa2 approves
        r_er = self.client.post(
            f'/api/auth/admin/rbac/employees/{self.emp.id}/roles/',
            {'role_ids': [self.sa_role.id]},
            format='json',
        )
        self.assertEqual(r_er.status_code, status.HTTP_202_ACCEPTED)
        self.assertFalse(UserRole.objects.filter(user=self.emp, role=self.sa_role).exists())
        er_appr_id = r_er.data['pending_approvals'][0]['id']

        # Non-Super Admin (fin1) cannot approve Super Admin role assignment
        self.client.force_authenticate(user=self.fin1)
        self.assertEqual(
            self.client.post(f'/api/auth/admin/rbac/approvals/{er_appr_id}/approve/', {}, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )
        # Second Super Admin (sa2) approves -> role assigned!
        self.client.force_authenticate(user=self.sa2)
        self.assertEqual(
            self.client.post(f'/api/auth/admin/rbac/approvals/{er_appr_id}/approve/', {}, format='json').status_code,
            status.HTTP_200_OK,
        )
        self.assertTrue(UserRole.objects.filter(user=self.emp, role=self.sa_role, is_active=True).exists())

        # F. Elevated permission grant (payouts.approve) -> 202
        custom = create_custom_role(actor=self.sa1, name='Custom Ops', permission_codes=['orders.view'])
        self.client.force_authenticate(user=self.sa1)
        r_ep = self.client.post(
            f'/api/auth/admin/rbac/roles/{custom.id}/permissions/grant/',
            {'permission_codes': ['payouts.approve']},
            format='json',
        )
        self.assertEqual(r_ep.status_code, status.HTTP_202_ACCEPTED)
        self.assertFalse(custom.permissions.filter(code='payouts.approve').exists())

    @override_settings(RBAC_MAKER_CHECKER={'enabled': True, 'seller_payout': True, 'payout_threshold': Decimal('10000')})
    def test_configurable_payout_threshold(self):
        # Payout of 2500 < 10000 threshold -> executes directly (200)
        self.client.force_authenticate(user=self.fin1)
        r = self.client.post(
            f'/api/ecommerce/admin/seller-payouts/{self.seller_payout.id}/process/',
            {'action': 'complete', 'bank_reference': 'SMALL-UTR'},
            format='json',
        )
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        self.seller_payout.refresh_from_db()
        self.assertEqual(self.seller_payout.status, 'completed')

    # ------------------------------------------------------------------
    # 2. Approval security: immutability, rollback, requester/approver state changes
    # ------------------------------------------------------------------
    def test_approval_immutability_rollback_and_permission_or_deactivation_race(self):
        self.client.force_authenticate(user=self.fin1)
        r = self.client.post(
            '/api/auth/admin/rbac/approvals/',
            {
                'action_type': 'seller_payout',
                'payload': {'payout_id': self.seller_payout.id, 'decision': 'complete'},
                'reason': 'Batch payout',
            },
            format='json',
        )
        appr = SensitiveActionApproval.objects.get(pk=r.data['id'])

        # 1. Payload is immutable after submission
        appr.payload = {'payout_id': self.seller_payout.id, 'decision': 'reject'}
        with self.assertRaises(ValidationError):
            appr.save()
        appr.refresh_from_db()

        # 2. If approver loses permission before approving -> 403
        revoke_role_from_user(actor=self.sa1, target_user=self.fin2, role=self.fin_role)
        self.client.force_authenticate(user=self.fin2)
        self.assertEqual(
            self.client.post(f'/api/auth/admin/rbac/approvals/{appr.id}/approve/', {}, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # 3. If requester is deactivated while approval is pending -> blocked (400) & not executed
        self.fin1.is_active = False
        self.fin1.save(update_fields=['is_active'])
        self.client.force_authenticate(user=self.sa1)
        res_inactive = self.client.post(f'/api/auth/admin/rbac/approvals/{appr.id}/approve/', {}, format='json')
        self.assertEqual(res_inactive.status_code, status.HTTP_400_BAD_REQUEST)
        appr.refresh_from_db()
        self.assertEqual(appr.status, 'pending')
        self.assertFalse(appr.executed)

        # 4. Atomic rollback on execution failure (payout already completed externally)
        self.fin1.is_active = True
        self.fin1.save(update_fields=['is_active'])
        self.seller_payout.status = 'completed'
        self.seller_payout.save(update_fields=['status'])
        res_fail = self.client.post(f'/api/auth/admin/rbac/approvals/{appr.id}/approve/', {}, format='json')
        self.assertEqual(res_fail.status_code, status.HTTP_400_BAD_REQUEST)
        appr.refresh_from_db()
        self.assertEqual(appr.status, 'pending')
        self.assertFalse(appr.executed)

    # ------------------------------------------------------------------
    # 3. Multi-device SafeJWTAuthentication revocation, DB deletion & live role removal
    # ------------------------------------------------------------------
    def test_multi_device_session_revocation_deletion_and_live_role_removal(self):
        # Two independent device logins for fin1
        l1 = self.client.post('/api/auth/login/', {'email': self.fin1.email, 'password': 'Password123!'}, format='json')
        l2 = self.client.post('/api/auth/login/', {'email': self.fin1.email, 'password': 'Password123!'}, format='json')
        tok1, sid1 = l1.data['access'], l1.data['session_id']
        tok2, sid2 = l2.data['access'], l2.data['session_id']

        # Revoke device 1 only
        self.client.force_authenticate(user=self.sa1)
        self.assertEqual(
            self.client.post(f'/api/auth/admin/rbac/employees/{self.fin1.id}/sessions/{sid1}/revoke/', {}, format='json').status_code,
            status.HTTP_200_OK,
        )

        # Device 1 -> 401; Device 2 -> 200
        self.client.force_authenticate(user=None)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {tok1}')
        self.assertEqual(self.client.get('/api/auth/me/permissions/').status_code, status.HTTP_401_UNAUTHORIZED)

        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {tok2}')
        self.assertEqual(self.client.get('/api/ecommerce/admin/seller-payouts/').status_code, status.HTTP_200_OK)

        # Live role removal -> immediate 403 on Device 2 without waiting for JWT expiry!
        revoke_role_from_user(actor=self.sa1, target_user=self.fin1, role=self.fin_role)
        self.assertEqual(self.client.get('/api/ecommerce/admin/seller-payouts/').status_code, status.HTTP_403_FORBIDDEN)

        # Deleting UserSession row directly also immediately invalidates Device 2 JWT (SafeJWTAuthentication)
        UserSession.objects.filter(session_id=sid2).delete()
        self.assertEqual(self.client.get('/api/auth/me/permissions/').status_code, status.HTTP_401_UNAUTHORIZED)

    # ------------------------------------------------------------------
    # 4. Invitation email mismatch & zero token leakage in audit logs
    # ------------------------------------------------------------------
    def test_invitation_email_ownership_and_no_token_in_audit_logs(self):
        mail.outbox.clear()
        self.client.force_authenticate(user=self.sa1)
        r = self.client.post(
            '/api/auth/admin/rbac/invitations/',
            {'email': 'exact@collabo.test', 'role_ids': [self.analyst_role.id]},
            format='json',
        )
        self.assertEqual(r.status_code, status.HTTP_201_CREATED)
        raw_token = _extract_token(mail.outbox[-1].body)
        inv = EmployeeInvitation.objects.get(pk=r.data['id'])

        # Ensure raw token and token_hash never appear in RBACAuditLog
        for log in RBACAuditLog.objects.all():
            serialized = str(log.changes) + str(log.reason) + str(log.target_label)
            self.assertNotIn(raw_token, serialized)
            self.assertNotIn(inv.token_hash, serialized)

        # Wrong email rejected on accept
        self.client.force_authenticate(user=None)
        mismatch = self.client.post(
            '/api/auth/invitations/accept/',
            {'token': raw_token, 'email': 'wrong@collabo.test', 'password': 'StrongPassword123!'},
            format='json',
        )
        self.assertEqual(mismatch.status_code, status.HTTP_400_BAD_REQUEST)

        # Exact email succeeds
        ok = self.client.post(
            '/api/auth/invitations/accept/',
            {'token': raw_token, 'email': 'exact@collabo.test', 'password': 'StrongPassword123!'},
            format='json',
        )
        self.assertEqual(ok.status_code, status.HTTP_200_OK)
        self.assertTrue(user_has_permission(User.objects.get(email='exact@collabo.test'), 'analytics.view'))
