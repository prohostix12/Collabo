from datetime import timedelta

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.rbac import assign_role_to_user, create_custom_role
from accounts.rbac_models import Permission, RBACAuditLog, Role, UserRole

User = get_user_model()


class RBACAdminAPITestCase(APITestCase):
    """Isolated API tests for all Collabo RBAC endpoints, security guards, pagination, and login compatibility."""

    def setUp(self):
        self.super_admin_role = Role.objects.get(slug='super-admin')
        self.product_mgr_role = Role.objects.get(slug='product-manager')
        self.order_mgr_role = Role.objects.get(slug='order-manager')
        self.finance_mgr_role = Role.objects.get(slug='finance-manager')
        self.analyst_role = Role.objects.get(slug='analyst')

        self.super_admin = User.objects.create_user(
            username='sa_api',
            email='sa_api@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
            is_superuser=True,
            is_verified=True,
        )
        UserRole.objects.create(user=self.super_admin, role=self.super_admin_role)

        self.emp1 = User.objects.create_user(
            username='emp_one',
            email='emp_one@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
            is_verified=True,
        )
        self.emp2 = User.objects.create_user(
            username='emp_two',
            email='emp_two@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
            is_verified=True,
        )
        self.buyer = User.objects.create_user(
            username='buyer_api',
            email='buyer_api@collabo.test',
            password='Password123!',
            user_type='buyer',
            is_staff=False,
            is_verified=True,
        )

    # ------------------------------------------------------------------
    # 1. Authentication & Authorization guards
    # ------------------------------------------------------------------
    def test_unauthenticated_and_unauthorized_access_blocked(self):
        endpoints = [
            '/api/auth/admin/rbac/roles/',
            '/api/auth/admin/rbac/permissions/',
            '/api/auth/admin/rbac/employees/',
            '/api/auth/admin/rbac/audit-logs/',
            '/api/auth/me/permissions/',
        ]
        # Anonymous -> 401
        for url in endpoints:
            resp = self.client.get(url)
            self.assertEqual(resp.status_code, status.HTTP_401_UNAUTHORIZED, f'Expected 401 on {url}')

        # Buyer -> 403 on all admin RBAC endpoints
        self.client.force_authenticate(user=self.buyer)
        for url in endpoints[:-1]:
            resp = self.client.get(url)
            self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN, f'Expected 403 for buyer on {url}')

        # Analyst -> 403 on role management and audit logs
        assign_role_to_user(actor=self.super_admin, target_user=self.emp1, role=self.analyst_role)
        self.client.force_authenticate(user=self.emp1)
        for url in endpoints[:-1]:
            resp = self.client.get(url)
            self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN, f'Expected 403 for analyst on {url}')

    # ------------------------------------------------------------------
    # 2. Role Management APIs
    # ------------------------------------------------------------------
    def test_role_crud_status_and_system_role_protection(self):
        self.client.force_authenticate(user=self.super_admin)

        # List all seeded roles
        resp = self.client.get('/api/auth/admin/rbac/roles/')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data['count'], 9)

        # Filter by search
        resp = self.client.get('/api/auth/admin/rbac/roles/?search=Finance')
        self.assertEqual(resp.data['count'], 1)
        self.assertEqual(resp.data['results'][0]['slug'], 'finance-manager')

        # Create custom role
        resp = self.client.post(
            '/api/auth/admin/rbac/roles/',
            {
                'name': 'Catalog QA',
                'description': 'Checks catalog quality',
                'permission_codes': ['products.view', 'inventory.view'],
                'reason': 'New QA team',
            },
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        role_id = resp.data['id']
        self.assertFalse(resp.data['is_system'])
        self.assertEqual(resp.data['permissions_count'], 2)

        # Duplicate name rejected
        dup = self.client.post(
            '/api/auth/admin/rbac/roles/',
            {'name': 'Catalog QA', 'permission_codes': ['products.view']},
            format='json',
        )
        self.assertEqual(dup.status_code, status.HTTP_400_BAD_REQUEST)

        # View role detail
        detail = self.client.get(f'/api/auth/admin/rbac/roles/{role_id}/')
        self.assertEqual(detail.status_code, status.HTTP_200_OK)
        self.assertEqual(len(detail.data['permissions']), 2)

        # Edit custom role
        patch = self.client.patch(
            f'/api/auth/admin/rbac/roles/{role_id}/',
            {'name': 'Catalog QA Lead', 'description': 'Updated description'},
            format='json',
        )
        self.assertEqual(patch.status_code, status.HTTP_200_OK)
        self.assertEqual(patch.data['name'], 'Catalog QA Lead')

        # Deactivate & reactivate custom role
        deact = self.client.post(
            f'/api/auth/admin/rbac/roles/{role_id}/status/',
            {'is_active': False, 'reason': 'Temporary pause'},
            format='json',
        )
        self.assertEqual(deact.status_code, status.HTTP_200_OK)
        self.assertFalse(deact.data['is_active'])

        react = self.client.post(
            f'/api/auth/admin/rbac/roles/{role_id}/status/',
            {'is_active': True},
            format='json',
        )
        self.assertEqual(react.status_code, status.HTTP_200_OK)
        self.assertTrue(react.data['is_active'])

        # Cannot edit or delete protected system roles
        sys_patch = self.client.patch(
            f'/api/auth/admin/rbac/roles/{self.product_mgr_role.id}/',
            {'name': 'Hacked Role'},
            format='json',
        )
        self.assertEqual(sys_patch.status_code, status.HTTP_403_FORBIDDEN)

        sys_del = self.client.delete(f'/api/auth/admin/rbac/roles/{self.product_mgr_role.id}/')
        self.assertEqual(sys_del.status_code, status.HTTP_403_FORBIDDEN)

        # Cannot deactivate the only active Super Admin role
        sa_deact = self.client.post(
            f'/api/auth/admin/rbac/roles/{self.super_admin_role.id}/status/',
            {'is_active': False},
            format='json',
        )
        self.assertEqual(sa_deact.status_code, status.HTTP_400_BAD_REQUEST)

        # Delete custom role succeeds and records audit log
        del_resp = self.client.delete(f'/api/auth/admin/rbac/roles/{role_id}/')
        self.assertEqual(del_resp.status_code, status.HTTP_200_OK)
        self.assertTrue(RBACAuditLog.objects.filter(action='role_deleted').exists())

    # ------------------------------------------------------------------
    # 3. Permission Management APIs & Anti-Escalation
    # ------------------------------------------------------------------
    def test_permissions_grouped_and_grant_revoke_with_escalation_guard(self):
        self.client.force_authenticate(user=self.super_admin)

        # List grouped permissions
        resp = self.client.get('/api/auth/admin/rbac/permissions/')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data['total'], 105)
        self.assertEqual(len(resp.data['modules']), 15)

        # Filter by module
        mod_resp = self.client.get('/api/auth/admin/rbac/permissions/?module=orders')
        self.assertEqual(mod_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(mod_resp.data['total'], 7)

        # View role permissions
        role_perms = self.client.get(f'/api/auth/admin/rbac/roles/{self.analyst_role.id}/permissions/')
        self.assertEqual(role_perms.status_code, status.HTTP_200_OK)
        self.assertGreater(role_perms.data['count'], 0)

        # Create custom role, grant & revoke permissions
        custom = create_custom_role(
            actor=self.super_admin,
            name='Support L2',
            permission_codes=['support.view'],
        )
        grant = self.client.post(
            f'/api/auth/admin/rbac/roles/{custom.id}/permissions/grant/',
            {'permission_codes': ['orders.view', 'orders.edit'], 'reason': 'L2 escalation'},
            format='json',
        )
        self.assertEqual(grant.status_code, status.HTTP_200_OK)
        self.assertEqual(grant.data['permissions_count'], 3)

        revoke = self.client.post(
            f'/api/auth/admin/rbac/roles/{custom.id}/permissions/revoke/',
            {'permission_codes': ['orders.edit']},
            format='json',
        )
        self.assertEqual(revoke.status_code, status.HTTP_200_OK)
        self.assertEqual(revoke.data['permissions_count'], 2)

        # Delegated admin with roles.manage + products.view CANNOT grant payouts.approve
        delegated = create_custom_role(
            actor=self.super_admin,
            name='Delegated Role Admin',
            permission_codes=['roles.view', 'roles.edit', 'roles.manage', 'products.view'],
        )
        assign_role_to_user(actor=self.super_admin, target_user=self.emp1, role=delegated)

        self.client.force_authenticate(user=self.emp1)
        esc = self.client.post(
            f'/api/auth/admin/rbac/roles/{custom.id}/permissions/grant/',
            {'permission_codes': ['products.view', 'payouts.approve']},
            format='json',
        )
        self.assertEqual(esc.status_code, status.HTTP_403_FORBIDDEN)
        # Ensure atomic rollback: products.view was NOT partially granted
        self.assertFalse(custom.permissions.filter(code='products.view').exists())
        # Ensure escalation_blocked audit log persisted outside rolled-back transaction
        self.assertTrue(
            RBACAuditLog.objects.filter(actor=self.emp1, action='escalation_blocked').exists()
        )

    # ------------------------------------------------------------------
    # 4. Employee Role Management APIs
    # ------------------------------------------------------------------
    def test_employee_role_assignment_status_revoke_and_guards(self):
        self.client.force_authenticate(user=self.super_admin)

        # List employees (should include admin/staff only, never buyer, never password)
        emp_list = self.client.get('/api/auth/admin/rbac/employees/')
        self.assertEqual(emp_list.status_code, status.HTTP_200_OK)
        emails = {e['email'] for e in emp_list.data['results']}
        self.assertIn(self.emp1.email, emails)
        self.assertNotIn(self.buyer.email, emails)
        self.assertNotIn('password', emp_list.data['results'][0])
        self.assertNotIn('phone', emp_list.data['results'][0])

        # Assign multiple roles to emp1
        assign_resp = self.client.post(
            f'/api/auth/admin/rbac/employees/{self.emp1.id}/roles/',
            {
                'role_ids': [self.product_mgr_role.id, self.order_mgr_role.id],
                'notes': 'Covers catalog and orders',
            },
            format='json',
        )
        self.assertEqual(assign_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(assign_resp.data['role_assignments']), 2)

        # Cannot assign admin role to a buyer
        buyer_assign = self.client.post(
            f'/api/auth/admin/rbac/employees/{self.buyer.id}/roles/',
            {'role_ids': [self.analyst_role.id]},
            format='json',
        )
        self.assertEqual(buyer_assign.status_code, status.HTTP_400_BAD_REQUEST)

        # Deactivate a role assignment
        deact = self.client.post(
            f'/api/auth/admin/rbac/employees/{self.emp1.id}/roles/{self.order_mgr_role.id}/status/',
            {'is_active': False, 'reason': 'Role rotation'},
            format='json',
        )
        self.assertEqual(deact.status_code, status.HTTP_200_OK)
        self.assertFalse(deact.data['is_active'])

        # Revoke role assignment
        rev = self.client.delete(
            f'/api/auth/admin/rbac/employees/{self.emp1.id}/roles/{self.order_mgr_role.id}/'
        )
        self.assertEqual(rev.status_code, status.HTTP_200_OK)
        self.assertEqual(len(rev.data['role_assignments']), 1)

        # Protect last active Super Admin from revocation or deactivation
        sa_rev = self.client.delete(
            f'/api/auth/admin/rbac/employees/{self.super_admin.id}/roles/{self.super_admin_role.id}/'
        )
        self.assertEqual(sa_rev.status_code, status.HTTP_400_BAD_REQUEST)

        # Non-Super Admin with roles.manage cannot self-assign or assign Super Admin
        delegated = create_custom_role(
            actor=self.super_admin,
            name='HR Admin',
            permission_codes=['roles.manage', 'products.view'],
        )
        assign_role_to_user(actor=self.super_admin, target_user=self.emp2, role=delegated)
        self.client.force_authenticate(user=self.emp2)

        self_assign = self.client.post(
            f'/api/auth/admin/rbac/employees/{self.emp2.id}/roles/',
            {'role_ids': [self.analyst_role.id]},
            format='json',
        )
        self.assertEqual(self_assign.status_code, status.HTTP_403_FORBIDDEN)

        sa_assign = self.client.post(
            f'/api/auth/admin/rbac/employees/{self.emp1.id}/roles/',
            {'role_ids': [self.super_admin_role.id]},
            format='json',
        )
        self.assertEqual(sa_assign.status_code, status.HTTP_403_FORBIDDEN)

    # ------------------------------------------------------------------
    # 5. Current User Permissions & Existing Login/JWT Compatibility
    # ------------------------------------------------------------------
    def test_login_profile_and_me_permissions_compatibility(self):
        assign_role_to_user(actor=self.super_admin, target_user=self.emp1, role=self.finance_mgr_role)

        # Existing JWT login endpoint
        login_resp = self.client.post(
            '/api/auth/login/',
            {'email': self.emp1.email, 'password': 'Password123!'},
            format='json',
        )
        self.assertEqual(login_resp.status_code, status.HTTP_200_OK)
        self.assertIn('access', login_resp.data)
        self.assertIn('refresh', login_resp.data)
        self.assertIn('session_id', login_resp.data)

        user_payload = login_resp.data['user']
        self.assertFalse(user_payload['is_super_admin'])
        self.assertEqual([r['slug'] for r in user_payload['roles']], ['finance-manager'])
        self.assertIn('payouts.approve', user_payload['permissions'])

        # Use real JWT token on /api/auth/profile/ and /api/auth/me/permissions/
        access = login_resp.data['access']
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {access}')

        profile_resp = self.client.get('/api/auth/profile/')
        self.assertEqual(profile_resp.status_code, status.HTTP_200_OK)
        self.assertIn('payouts.approve', profile_resp.data['permissions'])

        me_perms = self.client.get('/api/auth/me/permissions/')
        self.assertEqual(me_perms.status_code, status.HTTP_200_OK)
        self.assertTrue(me_perms.data['is_admin'])
        self.assertFalse(me_perms.data['is_super_admin'])
        self.assertIn('payouts.approve', me_perms.data['permissions'])

        # Buyer login still works cleanly with empty RBAC arrays
        self.client.credentials()
        buyer_login = self.client.post(
            '/api/auth/login/',
            {'email': self.buyer.email, 'password': 'Password123!'},
            format='json',
        )
        self.assertEqual(buyer_login.status_code, status.HTTP_200_OK)
        self.assertEqual(buyer_login.data['user']['roles'], [])
        self.assertEqual(buyer_login.data['user']['permissions'], [])

    # ------------------------------------------------------------------
    # 6. RBAC Audit Logs: Read-Only, Filtering, Pagination
    # ------------------------------------------------------------------
    def test_audit_logs_read_only_filtering_and_pagination(self):
        # Generate several audit events
        assign_role_to_user(actor=self.super_admin, target_user=self.emp1, role=self.finance_mgr_role)
        assign_role_to_user(actor=self.super_admin, target_user=self.emp2, role=self.order_mgr_role)
        create_custom_role(actor=self.super_admin, name='Audit Test Role', permission_codes=['orders.view'])

        # Order Manager lacks audit_logs.view -> 403
        self.client.force_authenticate(user=self.emp2)
        denied = self.client.get('/api/auth/admin/rbac/audit-logs/')
        self.assertEqual(denied.status_code, status.HTTP_403_FORBIDDEN)

        # Finance Manager has audit_logs.view -> 200
        self.client.force_authenticate(user=self.emp1)
        allowed = self.client.get('/api/auth/admin/rbac/audit-logs/?page_size=2')
        self.assertEqual(allowed.status_code, status.HTTP_200_OK)
        self.assertEqual(len(allowed.data['results']), 2)
        self.assertGreaterEqual(allowed.data['count'], 3)
        self.assertIsNotNone(allowed.data['next'])

        # Filter by action
        by_action = self.client.get('/api/auth/admin/rbac/audit-logs/?action=role_created')
        self.assertEqual(by_action.data['count'], 1)
        self.assertEqual(by_action.data['results'][0]['action'], 'role_created')

        # Filter by employee (target_user)
        by_emp = self.client.get(f'/api/auth/admin/rbac/audit-logs/?employee={self.emp2.id}')
        self.assertEqual(by_emp.data['count'], 1)
        self.assertEqual(by_emp.data['results'][0]['target_user_email'], self.emp2.email)

        # Filter by role slug
        by_role = self.client.get('/api/auth/admin/rbac/audit-logs/?role=order-manager')
        self.assertEqual(by_role.data['count'], 1)

        # Filter by date range
        today = timezone.now().date().isoformat()
        tomorrow = (timezone.now().date() + timedelta(days=1)).isoformat()
        in_range = self.client.get(f'/api/auth/admin/rbac/audit-logs/?date_from={today}&date_to={today}')
        self.assertGreaterEqual(in_range.data['count'], 3)
        out_range = self.client.get(f'/api/auth/admin/rbac/audit-logs/?date_from={tomorrow}')
        self.assertEqual(out_range.data['count'], 0)

        # Strictly read-only: POST/PUT/PATCH/DELETE -> 405
        self.client.force_authenticate(user=self.super_admin)
        for method in ('post', 'put', 'patch', 'delete'):
            res = getattr(self.client, method)('/api/auth/admin/rbac/audit-logs/', {}, format='json')
            self.assertEqual(res.status_code, status.HTTP_405_METHOD_NOT_ALLOWED)

