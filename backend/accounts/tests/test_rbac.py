from django.contrib.auth import get_user_model
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import IntegrityError, transaction
from django.test import TestCase
from rest_framework.test import APIRequestFactory

from accounts.rbac import (
    HasRBACPermission,
    IsSuperAdmin,
    assign_role_to_user,
    create_custom_role,
    get_user_permissions,
    get_user_roles,
    grant_permission_to_role,
    is_super_admin,
    log_sensitive_admin_action,
    require_rbac_permission,
    revoke_permission_from_role,
    revoke_role_from_user,
    set_role_active,
    set_user_role_active,
    user_has_all_permissions,
    user_has_any_permission,
    user_has_permission,
)
from accounts.rbac_defaults import DEFAULT_ACTIONS, DEFAULT_MODULES, DEFAULT_ROLES
from accounts.rbac_models import Permission, RBACAuditLog, Role, RolePermission, UserRole

User = get_user_model()


class RBACFoundationTestCase(TestCase):
    """Comprehensive tests for Collabo RBAC models, seeding, constraints, and anti-escalation guards."""

    def setUp(self):
        self.super_admin_role = Role.objects.get(slug='super-admin')
        self.product_mgr_role = Role.objects.get(slug='product-manager')
        self.order_mgr_role = Role.objects.get(slug='order-manager')
        self.inventory_mgr_role = Role.objects.get(slug='inventory-manager')
        self.finance_mgr_role = Role.objects.get(slug='finance-manager')
        self.support_role = Role.objects.get(slug='customer-support')
        self.marketing_role = Role.objects.get(slug='marketing-manager')
        self.seller_mgr_role = Role.objects.get(slug='seller-manager')
        self.analyst_role = Role.objects.get(slug='analyst')

        self.super_admin = User.objects.create_user(
            username='superadmin',
            email='superadmin@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
            is_superuser=True,
        )
        UserRole.objects.create(user=self.super_admin, role=self.super_admin_role)

        self.emp1 = User.objects.create_user(
            username='emp1',
            email='emp1@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
        )
        self.emp2 = User.objects.create_user(
            username='emp2',
            email='emp2@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
        )
        self.buyer = User.objects.create_user(
            username='buyer1',
            email='buyer1@collabo.test',
            password='Password123!',
            user_type='buyer',
            is_staff=False,
        )

    # ------------------------------------------------------------------
    # 1. Seeded roles, permissions & least-privilege matrix
    # ------------------------------------------------------------------
    def test_seeded_default_roles_and_permissions(self):
        expected_perm_count = len(DEFAULT_MODULES) * len(DEFAULT_ACTIONS)
        self.assertEqual(Permission.objects.count(), expected_perm_count)

        expected_slugs = {r['slug'] for r in DEFAULT_ROLES}
        actual_slugs = set(Role.objects.filter(is_system=True).values_list('slug', flat=True))
        self.assertEqual(actual_slugs, expected_slugs)
        self.assertEqual(len(actual_slugs), 9)

        # Super Admin has all active permissions
        self.assertTrue(is_super_admin(self.super_admin))
        self.assertEqual(len(get_user_permissions(self.super_admin)), expected_perm_count)

    def test_least_privilege_for_non_super_admin_roles(self):
        # Analyst: view & export only, never edit/delete/approve/manage
        assign_role_to_user(actor=self.super_admin, target_user=self.emp1, role=self.analyst_role)
        analyst_perms = get_user_permissions(self.emp1)
        self.assertIn('analytics.view', analyst_perms)
        self.assertIn('analytics.export', analyst_perms)
        for code in analyst_perms:
            action = code.split('.')[1]
            self.assertIn(action, {'view', 'export'}, f'Analyst should not have {code}')
        self.assertFalse(user_has_permission(self.emp1, 'orders.approve'))
        self.assertFalse(user_has_permission(self.emp1, 'roles.manage'))

        # Order Manager: can approve orders, cannot approve payouts or manage roles
        assign_role_to_user(actor=self.super_admin, target_user=self.emp2, role=self.order_mgr_role)
        self.assertTrue(user_has_permission(self.emp2, 'orders.approve'))
        self.assertFalse(user_has_permission(self.emp2, 'payouts.approve'))
        self.assertFalse(user_has_permission(self.emp2, 'roles.manage'))

    # ------------------------------------------------------------------
    # 2. Multiple employees per role & multiple roles per employee
    # ------------------------------------------------------------------
    def test_multiple_employees_per_role_and_multiple_roles_per_employee(self):
        assign_role_to_user(actor=self.super_admin, target_user=self.emp1, role=self.product_mgr_role)
        assign_role_to_user(actor=self.super_admin, target_user=self.emp2, role=self.product_mgr_role)
        self.assertEqual(self.product_mgr_role.user_assignments.filter(is_active=True).count(), 2)

        # emp1 also gets Finance Manager -> union of permissions
        assign_role_to_user(actor=self.super_admin, target_user=self.emp1, role=self.finance_mgr_role)
        self.assertEqual(get_user_roles(self.emp1).count(), 2)
        self.assertTrue(user_has_all_permissions(self.emp1, ['products.create', 'payouts.approve']))

    # ------------------------------------------------------------------
    # 3. Custom roles & configurable permissions
    # ------------------------------------------------------------------
    def test_custom_role_and_configurable_permissions(self):
        custom = create_custom_role(
            actor=self.super_admin,
            name='Catalog Auditor',
            description='Reviews product listings and audit logs.',
            permission_codes=['products.view', 'audit_logs.view'],
            reason='Initial compliance role',
        )
        self.assertFalse(custom.is_system)
        self.assertFalse(custom.is_super_admin)
        self.assertEqual(custom.slug, 'catalog-auditor')

        assign_role_to_user(actor=self.super_admin, target_user=self.emp1, role=custom)
        self.assertTrue(user_has_permission(self.emp1, 'products.view'))
        self.assertTrue(user_has_permission(self.emp1, 'audit_logs.view'))
        self.assertFalse(user_has_permission(self.emp1, 'products.export'))

        export_perm = Permission.objects.get(code='products.export')
        grant_permission_to_role(actor=self.super_admin, role=custom, permission=export_perm)
        self.assertTrue(user_has_permission(self.emp1, 'products.export'))

        revoke_permission_from_role(actor=self.super_admin, role=custom, permission=export_perm)
        self.assertFalse(user_has_permission(self.emp1, 'products.export'))

        # Custom roles can be deleted; system roles cannot
        with self.assertRaises(ValidationError):
            self.product_mgr_role.delete()
        custom.delete()
        self.assertFalse(Role.objects.filter(slug='catalog-auditor').exists())

    # ------------------------------------------------------------------
    # 4. Activating / deactivating roles, assignments & employees
    # ------------------------------------------------------------------
    def test_activation_and_deactivation_flows(self):
        assign_role_to_user(actor=self.super_admin, target_user=self.emp1, role=self.inventory_mgr_role)
        self.assertTrue(user_has_permission(self.emp1, 'inventory.manage'))

        # Deactivate the role itself -> permissions revoked immediately
        set_role_active(actor=self.super_admin, role=self.inventory_mgr_role, is_active=False)
        self.assertFalse(user_has_permission(self.emp1, 'inventory.manage'))

        # Reactivate role -> permissions restored
        set_role_active(actor=self.super_admin, role=self.inventory_mgr_role, is_active=True)
        self.assertTrue(user_has_permission(self.emp1, 'inventory.manage'))

        # Deactivate employee's specific assignment
        assignment = set_user_role_active(
            actor=self.super_admin,
            target_user=self.emp1,
            role=self.inventory_mgr_role,
            is_active=False,
        )
        self.assertIsNotNone(assignment.deactivated_at)
        self.assertFalse(user_has_permission(self.emp1, 'inventory.manage'))

        # Reactivate assignment
        assignment = set_user_role_active(
            actor=self.super_admin,
            target_user=self.emp1,
            role=self.inventory_mgr_role,
            is_active=True,
        )
        self.assertIsNone(assignment.deactivated_at)
        self.assertTrue(user_has_permission(self.emp1, 'inventory.manage'))

        # Deactivate employee account -> loses all permissions
        self.emp1.is_active = False
        self.emp1.save(update_fields=['is_active'])
        self.assertFalse(user_has_permission(self.emp1, 'inventory.manage'))
        self.assertEqual(get_user_permissions(self.emp1), set())

    # ------------------------------------------------------------------
    # 5. Privilege escalation prevention & audit logging
    # ------------------------------------------------------------------
    def test_non_admin_cannot_receive_admin_role(self):
        with self.assertRaises(ValidationError):
            assign_role_to_user(actor=self.super_admin, target_user=self.buyer, role=self.analyst_role)

    def test_non_super_admin_cannot_assign_super_admin_or_unheld_permissions(self):
        # Give emp1 a delegated custom role with roles.manage + products.view (NOT payouts.approve)
        delegated = create_custom_role(
            actor=self.super_admin,
            name='Delegated Manager',
            permission_codes=['roles.manage', 'roles.create', 'roles.edit', 'products.view'],
        )
        assign_role_to_user(actor=self.super_admin, target_user=self.emp1, role=delegated)

        # 1. Cannot assign Super Admin role
        with self.assertRaises(PermissionDenied):
            assign_role_to_user(actor=self.emp1, target_user=self.emp2, role=self.super_admin_role)

        # 2. Cannot assign Finance Manager (contains payouts.approve which emp1 does not hold)
        with self.assertRaises(PermissionDenied):
            assign_role_to_user(actor=self.emp1, target_user=self.emp2, role=self.finance_mgr_role)

        # 3. Cannot grant unheld permission to a role
        payout_perm = Permission.objects.get(code='payouts.approve')
        with self.assertRaises(PermissionDenied):
            grant_permission_to_role(actor=self.emp1, role=delegated, permission=payout_perm)

        # 4. Cannot self-assign a role
        small_role = create_custom_role(
            actor=self.super_admin,
            name='Product Viewer',
            permission_codes=['products.view'],
        )
        with self.assertRaises(PermissionDenied):
            assign_role_to_user(actor=self.emp1, target_user=self.emp1, role=small_role)

        # 5. CAN assign a subset role whose permissions emp1 holds to another employee
        assign_role_to_user(actor=self.emp1, target_user=self.emp2, role=small_role)
        self.assertTrue(user_has_permission(self.emp2, 'products.view'))

        # Verify all 4 blocked escalation attempts were logged
        blocked_count = RBACAuditLog.objects.filter(
            actor=self.emp1, action='escalation_blocked'
        ).count()
        self.assertEqual(blocked_count, 4)

    def test_cannot_remove_or_deactivate_last_super_admin(self):
        with self.assertRaises(ValidationError):
            set_user_role_active(
                actor=self.super_admin,
                target_user=self.super_admin,
                role=self.super_admin_role,
                is_active=False,
            )
        with self.assertRaises(ValidationError):
            revoke_role_from_user(
                actor=self.super_admin,
                target_user=self.super_admin,
                role=self.super_admin_role,
            )
        with self.assertRaises(ValidationError):
            set_role_active(actor=self.super_admin, role=self.super_admin_role, is_active=False)

    def test_audit_log_is_immutable_and_records_sensitive_actions(self):
        log = log_sensitive_admin_action(
            actor=self.super_admin,
            target_label='Seller Payout #42',
            changes={'amount': '15000.00', 'status': 'paid'},
            reason='Verified bank settlement',
            ip_address='127.0.0.1',
        )
        self.assertEqual(log.action, 'sensitive_action')
        log.reason = 'Tampered reason'
        with self.assertRaises(ValidationError):
            log.save()

    # ------------------------------------------------------------------
    # 6. Unique constraints & DB integrity
    # ------------------------------------------------------------------
    def test_unique_constraints(self):
        perm = Permission.objects.first()
        with self.assertRaises((ValidationError, IntegrityError)):
            with transaction.atomic():
                Permission.objects.create(
                    module=perm.module,
                    action=perm.action,
                    code=perm.code,
                    name='Duplicate',
                )

        RolePermission.objects.get_or_create(role=self.analyst_role, permission=perm)
        with self.assertRaises((ValidationError, IntegrityError)):
            with transaction.atomic():
                RolePermission.objects.create(role=self.analyst_role, permission=perm)

        UserRole.objects.create(user=self.emp1, role=self.analyst_role)
        with self.assertRaises((ValidationError, IntegrityError)):
            with transaction.atomic():
                UserRole.objects.create(user=self.emp1, role=self.analyst_role)

    # ------------------------------------------------------------------
    # 7. DRF permission classes
    # ------------------------------------------------------------------
    def test_drf_permission_classes(self):
        factory = APIRequestFactory()
        assign_role_to_user(actor=self.super_admin, target_user=self.emp1, role=self.order_mgr_role)

        req_emp = factory.get('/api/admin/orders/')
        req_emp.user = self.emp1

        req_super = factory.get('/api/admin/orders/')
        req_super.user = self.super_admin

        req_buyer = factory.get('/api/admin/orders/')
        req_buyer.user = self.buyer

        order_approve_perm = require_rbac_permission('orders.approve')()
        payout_approve_perm = require_rbac_permission('payouts.approve')()
        super_perm = IsSuperAdmin()

        self.assertTrue(order_approve_perm.has_permission(req_emp, None))
        self.assertFalse(payout_approve_perm.has_permission(req_emp, None))
        self.assertFalse(super_perm.has_permission(req_emp, None))

        self.assertTrue(order_approve_perm.has_permission(req_super, None))
        self.assertTrue(payout_approve_perm.has_permission(req_super, None))
        self.assertTrue(super_perm.has_permission(req_super, None))

        self.assertFalse(order_approve_perm.has_permission(req_buyer, None))
        self.assertFalse(super_perm.has_permission(req_buyer, None))

        # Test view-attribute style HasRBACPermission
        class DummyView:
            rbac_permissions = ['orders.view', 'orders.approve']

        self.assertTrue(HasRBACPermission().has_permission(req_emp, DummyView()))
        self.assertTrue(user_has_any_permission(self.emp1, ['payouts.approve', 'orders.view']))

