"""Stage 7 regression tests: all 13 maker-checker gates, sole Super Admin protection, and self-approval defense."""

from django.contrib.auth import get_user_model
from django.core.exceptions import PermissionDenied, ValidationError
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.rbac import assign_role_to_user, revoke_role_from_user
from accounts.rbac_models import Role, SensitiveActionApproval
from accounts.rbac_phase3 import (
    approve_sensitive_action,
    create_sensitive_approval_request,
    get_maker_checker_config,
    set_employee_active,
)

User = get_user_model()

EXPECTED_13_MAKER_CHECKER_GATES = (
    'seller_payout',
    'wallet_payout',
    'platform_commission',
    'seller_commission',
    'elevated_role_assignment',
    'elevated_permission_grant',
    'elevated_invitation',
    'elevated_role_reactivation',
    'user_delete',
    'admin_password_reset',
    'seller_suspend',
    'affiliate_rate_change',
    'privileged_employee_deactivate',
)


class Stage7RBACHardeningTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.sa_role = Role.objects.get(slug='super-admin')
        self.sole_sa = User.objects.create_user(
            username='sole_sa_stage7',
            email='sole_sa_stage7@collabo.co.in',
            password='StrongPassword123!',
            user_type='seller',
            is_staff=True,
            is_superuser=True,
            is_active=True,
        )
        assign_role_to_user(actor=self.sole_sa, target_user=self.sole_sa, role=self.sa_role)

    def test_all_13_maker_checker_action_gates_enabled_by_default(self):
        cfg = get_maker_checker_config()
        self.assertTrue(cfg.get('enabled'), 'RBAC_MAKER_CHECKER_ENABLED must default to True')
        choice_keys = {key for key, _ in SensitiveActionApproval._meta.get_field('action_type').choices}
        self.assertEqual(set(EXPECTED_13_MAKER_CHECKER_GATES), choice_keys)
        for gate in EXPECTED_13_MAKER_CHECKER_GATES:
            self.assertTrue(cfg.get(gate), f'Maker-checker gate "{gate}" must remain enabled')

    def test_sole_active_super_admin_cannot_be_deactivated_or_stripped_via_service_or_api(self):
        # Service-level deactivation must fail
        with self.assertRaises((ValidationError, PermissionDenied)):
            set_employee_active(actor=self.sole_sa, target_user=self.sole_sa, is_active=False)

        # Service-level role revocation must fail
        with self.assertRaises((ValidationError, PermissionDenied)):
            revoke_role_from_user(actor=self.sole_sa, target_user=self.sole_sa, role=self.sa_role)

        # API-level deactivation must be rejected (400/403) and keep sole SA active
        self.client.force_authenticate(user=self.sole_sa)
        resp = self.client.post(
            f'/api/auth/admin/rbac/employees/{self.sole_sa.id}/status/',
            {'is_active': False, 'revoke_sessions': True},
            format='json',
        )
        self.assertIn(resp.status_code, (400, 403))
        self.sole_sa.refresh_from_db()
        self.assertTrue(self.sole_sa.is_active)

    def test_super_admin_cannot_self_approve_sensitive_action(self):
        approval = create_sensitive_approval_request(
            requester=self.sole_sa,
            action_type='platform_commission',
            payload={'global_commission_rate': 12},
            reason='Stage 7 self-approval test',
        )
        with self.assertRaises(PermissionDenied):
            approve_sensitive_action(
                approver=self.sole_sa,
                approval_id=approval.id,
                decision_note='Attempt self-approve',
            )

        self.client.force_authenticate(user=self.sole_sa)
        resp = self.client.post(
            f'/api/auth/admin/rbac/approvals/{approval.id}/approve/',
            {'note': 'Attempt API self-approve'},
            format='json',
        )
        self.assertEqual(resp.status_code, 403)
        approval.refresh_from_db()
        self.assertEqual(approval.status, 'pending')
