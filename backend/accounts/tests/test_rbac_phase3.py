import re
from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core import mail
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import SellerProfile, UserSession
from accounts.rbac import assign_role_to_user, create_custom_role, user_has_permission
from accounts.rbac_models import EmployeeInvitation, RBACAuditLog, Role, SensitiveActionApproval, UserRole
from ecommerce.models import SellerPayout

User = get_user_model()


def _extract_token_from_mail(mail_body: str) -> str:
    m = re.search(r'token=([A-Za-z0-9_\-]+)', mail_body)
    assert m, f'No token found in email body: {mail_body}'
    return m.group(1)


class RBACPhase3TestCase(APITestCase):
    """Tests for Phase 3: Employee Invitations, Session Revocation, and Maker-Checker Approvals."""

    def setUp(self):
        self.super_admin_role = Role.objects.get(slug='super-admin')
        self.finance_role = Role.objects.get(slug='finance-manager')
        self.order_role = Role.objects.get(slug='order-manager')
        self.analyst_role = Role.objects.get(slug='analyst')

        self.super_admin = User.objects.create_user(
            username='sa_p3',
            email='sa_p3@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
            is_superuser=True,
            is_verified=True,
        )
        UserRole.objects.create(user=self.super_admin, role=self.super_admin_role)

        self.finance_emp = User.objects.create_user(
            username='fin_p3',
            email='fin_p3@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
            is_verified=True,
        )
        assign_role_to_user(actor=self.super_admin, target_user=self.finance_emp, role=self.finance_role)

        self.order_emp = User.objects.create_user(
            username='ord_p3',
            email='ord_p3@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
            is_verified=True,
        )
        assign_role_to_user(actor=self.super_admin, target_user=self.order_emp, role=self.order_role)

        self.seller = User.objects.create_user(
            username='seller_p3',
            email='seller_p3@collabo.test',
            password='Password123!',
            user_type='seller',
            is_verified=True,
        )
        self.seller_profile = SellerProfile.objects.create(
            user=self.seller,
            store_name='Phase3 Store',
            verification_status='approved',
        )
        self.payout = SellerPayout.objects.create(
            seller=self.seller,
            amount=Decimal('5000.00'),
            status='pending',
        )

    # ------------------------------------------------------------------
    # 1. Employee Invitations: create, duplicate, resend, cancel, expiry, single-use, escalation
    # ------------------------------------------------------------------
    def test_employee_invitation_full_lifecycle_and_security(self):
        mail.outbox.clear()
        self.client.force_authenticate(user=self.super_admin)

        # Create invitation with 2 roles
        resp = self.client.post(
            '/api/auth/admin/rbac/invitations/',
            {
                'email': 'newstaff@collabo.test',
                'role_ids': [self.order_role.id, self.analyst_role.id],
                'expires_in_hours': 48,
                'notes': 'Welcome aboard',
            },
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        inv_id = resp.data['id']
        # Never expose raw token or token_hash in API response
        self.assertNotIn('token', resp.data)
        self.assertNotIn('token_hash', resp.data)
        self.assertEqual(len(mail.outbox), 1)
        first_token = _extract_token_from_mail(mail.outbox[-1].body)

        # Duplicate pending invitation rejected
        dup = self.client.post(
            '/api/auth/admin/rbac/invitations/',
            {'email': 'newstaff@collabo.test', 'role_ids': [self.analyst_role.id]},
            format='json',
        )
        self.assertEqual(dup.status_code, status.HTTP_400_BAD_REQUEST)

        # Resend rotates token (old token becomes invalid)
        resend = self.client.post(f'/api/auth/admin/rbac/invitations/{inv_id}/resend/', {}, format='json')
        self.assertEqual(resend.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 2)
        second_token = _extract_token_from_mail(mail.outbox[-1].body)
        self.assertNotEqual(first_token, second_token)

        # Old token rejected
        self.client.force_authenticate(user=None)
        old_accept = self.client.post(
            '/api/auth/invitations/accept/',
            {'token': first_token, 'username': 'newstaff', 'password': 'StrongPassword123!'},
            format='json',
        )
        self.assertEqual(old_accept.status_code, status.HTTP_400_BAD_REQUEST)

        # New token succeeds and assigns both roles
        ok_accept = self.client.post(
            '/api/auth/invitations/accept/',
            {'token': second_token, 'username': 'newstaff', 'password': 'StrongPassword123!'},
            format='json',
        )
        self.assertEqual(ok_accept.status_code, status.HTTP_200_OK)
        new_user = User.objects.get(email='newstaff@collabo.test')
        self.assertTrue(new_user.is_staff)
        self.assertTrue(user_has_permission(new_user, 'orders.approve'))
        self.assertTrue(user_has_permission(new_user, 'analytics.export'))

        # Single-use: replaying second_token fails
        replay = self.client.post(
            '/api/auth/invitations/accept/',
            {'token': second_token, 'username': 'newstaff2', 'password': 'StrongPassword123!'},
            format='json',
        )
        self.assertEqual(replay.status_code, status.HTTP_400_BAD_REQUEST)

        # Cancel & Expiry checks
        self.client.force_authenticate(user=self.super_admin)
        inv2 = self.client.post(
            '/api/auth/admin/rbac/invitations/',
            {'email': 'cancelled@collabo.test', 'role_ids': [self.analyst_role.id]},
            format='json',
        )
        inv2_token = _extract_token_from_mail(mail.outbox[-1].body)
        cancel_resp = self.client.post(f"/api/auth/admin/rbac/invitations/{inv2.data['id']}/cancel/", {}, format='json')
        self.assertEqual(cancel_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(cancel_resp.data['status'], 'cancelled')

        self.client.force_authenticate(user=None)
        self.assertEqual(
            self.client.post(
                '/api/auth/invitations/accept/',
                {'token': inv2_token, 'password': 'StrongPassword123!'},
                format='json',
            ).status_code,
            status.HTTP_400_BAD_REQUEST,
        )

        # Expired invitation rejected
        self.client.force_authenticate(user=self.super_admin)
        inv3 = self.client.post(
            '/api/auth/admin/rbac/invitations/',
            {'email': 'expired@collabo.test', 'role_ids': [self.analyst_role.id]},
            format='json',
        )
        inv3_token = _extract_token_from_mail(mail.outbox[-1].body)
        EmployeeInvitation.objects.filter(pk=inv3.data['id']).update(expires_at=timezone.now() - timedelta(hours=1))
        self.client.force_authenticate(user=None)
        self.assertEqual(
            self.client.post(
                '/api/auth/invitations/accept/',
                {'token': inv3_token, 'password': 'StrongPassword123!'},
                format='json',
            ).status_code,
            status.HTTP_400_BAD_REQUEST,
        )

        # Non-Super Admin cannot invite with Super Admin role
        delegated = create_custom_role(
            actor=self.super_admin,
            name='Limited HR',
            permission_codes=['users.manage', 'roles.manage', 'orders.view'],
        )
        assign_role_to_user(actor=self.super_admin, target_user=self.order_emp, role=delegated)
        self.client.force_authenticate(user=self.order_emp)
        esc = self.client.post(
            '/api/auth/admin/rbac/invitations/',
            {'email': 'escalate@collabo.test', 'role_ids': [self.super_admin_role.id]},
            format='json',
        )
        self.assertEqual(esc.status_code, status.HTTP_403_FORBIDDEN)
        self.assertTrue(RBACAuditLog.objects.filter(actor=self.order_emp, action='escalation_blocked').exists())

    # ------------------------------------------------------------------
    # 2. Session Revocation & Employee Deactivation
    # ------------------------------------------------------------------
    def test_session_revocation_and_deactivation_immediately_block_jwt(self):
        # Employee logs in with real JWT -> creates UserSession
        login = self.client.post(
            '/api/auth/login/',
            {'email': self.finance_emp.email, 'password': 'Password123!'},
            format='json',
        )
        self.assertEqual(login.status_code, status.HTTP_200_OK)
        access = login.data['access']
        session_id = login.data['session_id']

        # Token works before revocation
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {access}')
        self.assertEqual(self.client.get('/api/auth/me/permissions/').status_code, status.HTTP_200_OK)

        # Super Admin lists & revokes that exact session
        self.client.credentials()
        self.client.force_authenticate(user=self.super_admin)
        sess_list = self.client.get(f'/api/auth/admin/rbac/employees/{self.finance_emp.id}/sessions/')
        self.assertEqual(sess_list.status_code, status.HTTP_200_OK)
        self.assertGreaterEqual(len(sess_list.data['sessions']), 1)

        rev = self.client.post(
            f'/api/auth/admin/rbac/employees/{self.finance_emp.id}/sessions/{session_id}/revoke/',
            {'reason': 'Lost laptop'},
            format='json',
        )
        self.assertEqual(rev.status_code, status.HTTP_200_OK)
        self.assertTrue(RBACAuditLog.objects.filter(action='session_revoked', target_user=self.finance_emp).exists())

        # Revoked JWT is IMMEDIATELY rejected (401)
        self.client.force_authenticate(user=None)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {access}')
        self.assertEqual(self.client.get('/api/auth/me/permissions/').status_code, status.HTTP_401_UNAUTHORIZED)

        # Fresh login + deactivate employee -> revokes all sessions automatically
        self.client.credentials()
        login2 = self.client.post(
            '/api/auth/login/',
            {'email': self.finance_emp.email, 'password': 'Password123!'},
            format='json',
        )
        access2 = login2.data['access']

        self.client.force_authenticate(user=self.super_admin)
        deact = self.client.post(
            f'/api/auth/admin/rbac/employees/{self.finance_emp.id}/status/',
            {'is_active': False, 'revoke_sessions': True, 'reason': 'Offboarded'},
            format='json',
        )
        self.assertEqual(deact.status_code, status.HTTP_202_ACCEPTED)
        self.assertTrue(deact.data['approval_required'])
        self.assertGreaterEqual(deact.data['revoked_sessions_count'], 1)
        self.assertFalse(UserSession.objects.filter(user=self.finance_emp, revoked=False).exists())

        self.client.force_authenticate(user=None)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {access2}')
        self.assertEqual(self.client.get('/api/auth/me/permissions/').status_code, status.HTTP_401_UNAUTHORIZED)

    # ------------------------------------------------------------------
    # 3. Sensitive Action Maker-Checker Approvals
    # ------------------------------------------------------------------
    def test_sensitive_action_approvals_maker_checker_and_atomic_execution(self):
        # Order Manager submits seller payout approval request
        self.client.force_authenticate(user=self.order_emp)
        req = self.client.post(
            '/api/auth/admin/rbac/approvals/',
            {
                'action_type': 'seller_payout',
                'payload': {'payout_id': self.payout.id, 'decision': 'complete', 'bank_reference': 'UTR999'},
                'reason': 'Verified invoice settlement',
            },
            format='json',
        )
        self.assertEqual(req.status_code, status.HTTP_201_CREATED)
        approval_id = req.data['id']
        self.assertEqual(req.data['status'], 'pending')
        self.assertFalse(req.data['executed'])

        # 1. Self-approval blocked (403)
        self_appr = self.client.post(
            f'/api/auth/admin/rbac/approvals/{approval_id}/approve/',
            {'decision_note': 'Approving my own request'},
            format='json',
        )
        self.assertEqual(self_appr.status_code, status.HTTP_403_FORBIDDEN)

        # 2. Payout is STILL pending (not executed yet)
        self.payout.refresh_from_db()
        self.assertEqual(self.payout.status, 'pending')

        # 3. Authorized Finance Manager approves -> executes atomically
        self.client.force_authenticate(user=self.finance_emp)
        appr = self.client.post(
            f'/api/auth/admin/rbac/approvals/{approval_id}/approve/',
            {'decision_note': 'Settlement verified in bank'},
            format='json',
        )
        self.assertEqual(appr.status_code, status.HTTP_200_OK)
        self.assertEqual(appr.data['status'], 'approved')
        self.assertTrue(appr.data['executed'])

        self.payout.refresh_from_db()
        self.assertEqual(self.payout.status, 'completed')
        self.assertEqual(self.payout.bank_reference, 'UTR999')

        # 4. Duplicate approval / repeated execution blocked (400)
        dup_appr = self.client.post(
            f'/api/auth/admin/rbac/approvals/{approval_id}/approve/',
            {'decision_note': 'Retry'},
            format='json',
        )
        self.assertEqual(dup_appr.status_code, status.HTTP_400_BAD_REQUEST)

        # 5. Seller commission approval executed cleanly by Super Admin
        self.client.force_authenticate(user=self.finance_emp)
        comm_req = self.client.post(
            '/api/auth/admin/rbac/approvals/',
            {
                'action_type': 'seller_commission',
                'payload': {'user_id': self.seller.id, 'commission_rate': '7.5'},
                'reason': 'Preferred partner rate',
            },
            format='json',
        )
        self.assertEqual(comm_req.status_code, status.HTTP_201_CREATED)

        # Order Manager lacks finance.edit/finance.manage -> 403
        self.client.force_authenticate(user=self.order_emp)
        self.assertEqual(
            self.client.post(f"/api/auth/admin/rbac/approvals/{comm_req.data['id']}/approve/", {}, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Super Admin approves -> executes commission update
        self.client.force_authenticate(user=self.super_admin)
        comm_ok = self.client.post(f"/api/auth/admin/rbac/approvals/{comm_req.data['id']}/approve/", {}, format='json')
        self.assertEqual(comm_ok.status_code, status.HTTP_200_OK)
        self.seller_profile.refresh_from_db()
        self.assertEqual(self.seller_profile.commission_rate, Decimal('7.50'))

        # 6. Reject & Cancel workflows (Finance Manager has finance.manage to submit platform_commission)
        self.client.force_authenticate(user=self.finance_emp)
        c_req = self.client.post(
            '/api/auth/admin/rbac/approvals/',
            {
                'action_type': 'platform_commission',
                'payload': {'global_commission_rate': 15},
                'reason': 'Test cancel',
            },
            format='json',
        )
        c_res = self.client.post(f"/api/auth/admin/rbac/approvals/{c_req.data['id']}/cancel/", {}, format='json')
        self.assertEqual(c_res.status_code, status.HTTP_200_OK)
        self.assertEqual(c_res.data['status'], 'cancelled')
        self.assertFalse(c_res.data['executed'])

        self.assertTrue(RBACAuditLog.objects.filter(action='approval_approved').exists())
        self.assertTrue(RBACAuditLog.objects.filter(action='approval_executed').exists())
        self.assertTrue(RBACAuditLog.objects.filter(action='approval_cancelled').exists())

