from decimal import Decimal

from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import SellerProfile
from accounts.rbac import assign_role_to_user
from accounts.rbac_models import RBACAuditLog, Role, UserRole
from ecommerce.models import Category, Order, OrderItem, Product, ProductVariant, SellerPayout
from support.models import SupportTicket

User = get_user_model()


class RBACEndpointIntegrationTestCase(APITestCase):
    """End-to-end integration tests verifying granular RBAC across existing Collabo admin endpoints,
    plus regression checks for customer, seller, order, inventory, and payout workflows."""

    def setUp(self):
        self.super_admin = User.objects.create_user(
            username='sa_int',
            email='sa_int@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
            is_superuser=True,
            is_verified=True,
        )
        UserRole.objects.create(user=self.super_admin, role=Role.objects.get(slug='super-admin'))

        # Bare is_staff=True user with NO RBAC roles -> must NOT have unrestricted access
        self.bare_staff = User.objects.create_user(
            username='bare_staff',
            email='bare_staff@collabo.test',
            password='Password123!',
            user_type='admin',
            is_staff=True,
            is_verified=True,
        )

        # Create one admin employee per non-Super-Admin role
        self.role_users = {}
        for slug in (
            'product-manager',
            'order-manager',
            'inventory-manager',
            'finance-manager',
            'customer-support',
            'marketing-manager',
            'seller-manager',
            'analyst',
        ):
            u = User.objects.create_user(
                username=slug.replace('-', '_'),
                email=f'{slug}@collabo.test',
                password='Password123!',
                user_type='admin',
                is_staff=True,
                is_verified=True,
            )
            assign_role_to_user(actor=self.super_admin, target_user=u, role=Role.objects.get(slug=slug))
            self.role_users[slug] = u

        # Approved seller + pending seller + customer
        self.seller = User.objects.create_user(
            username='seller_ok',
            email='seller_ok@collabo.test',
            password='Password123!',
            user_type='seller',
            is_verified=True,
        )
        self.seller_profile = SellerProfile.objects.create(
            user=self.seller,
            store_name='Acme Store',
            verification_status='approved',
        )

        self.pending_seller = User.objects.create_user(
            username='seller_pending',
            email='seller_pending@collabo.test',
            password='Password123!',
            user_type='buyer',
            is_verified=True,
        )
        SellerProfile.objects.create(
            user=self.pending_seller,
            store_name='Pending Shop',
            verification_status='pending',
        )

        self.buyer = User.objects.create_user(
            username='buyer_int',
            email='buyer_int@collabo.test',
            password='Password123!',
            user_type='buyer',
            is_verified=True,
        )
        self.other_buyer = User.objects.create_user(
            username='buyer_other',
            email='buyer_other@collabo.test',
            password='Password123!',
            user_type='buyer',
            is_verified=True,
        )

        # Fixtures: Category, Product (pending & approved), Variant, Order, Payout, SupportTicket
        self.category = Category.objects.create(name='Sneakers')
        self.pending_product = Product.objects.create(
            seller=self.seller,
            name='Pending Shoe',
            brand='Collabo',
            category='Sneakers',
            price=Decimal('1999.00'),
            discount_price=Decimal('1499.00'),
            stock=10,
            status='pending',
        )
        self.approved_product = Product.objects.create(
            seller=self.seller,
            name='Approved Shoe',
            brand='Collabo',
            category='Sneakers',
            price=Decimal('2499.00'),
            discount_price=Decimal('1999.00'),
            stock=15,
            status='approved',
        )
        self.variant = ProductVariant.objects.create(
            product=self.approved_product,
            seller=self.seller,
            sku='SHOE-BLK-42',
            price=Decimal('1999.00'),
            stock=8,
            attributes={'Size': '42', 'Color': 'Black'},
        )
        self.order = Order.objects.create(
            user=self.buyer,
            total_amount=Decimal('1999.00'),
            discount_amount=Decimal('0.00'),
            final_amount=Decimal('1999.00'),
            status='pending',
            payment_status='pending',
        )
        OrderItem.objects.create(
            order=self.order,
            product=self.approved_product,
            variant=self.variant,
            quantity=1,
            price=Decimal('1999.00'),
        )
        self.payout = SellerPayout.objects.create(
            seller=self.seller,
            amount=Decimal('1200.00'),
            status='pending',
        )
        self.ticket = SupportTicket.objects.create(
            user=self.buyer,
            subject='Where is my order?',
            message='Need tracking update.',
            category='order',
        )

    # ------------------------------------------------------------------
    # 1. Bare is_staff=True user has NO automatic unrestricted access
    # ------------------------------------------------------------------
    def test_bare_staff_without_rbac_role_is_denied(self):
        self.client.force_authenticate(user=self.bare_staff)
        checks = [
            ('get', '/api/auth/admin/all-sellers/'),
            ('get', '/api/auth/admin/platform-overview/'),
            ('get', '/api/ecommerce/admin/analytics/'),
            ('get', '/api/ecommerce/admin/seller-payouts/'),
            ('post', f'/api/ecommerce/products/{self.pending_product.id}/approve/'),
            ('post', f'/api/ecommerce/admin/seller-payouts/{self.payout.id}/process/'),
            ('post', f'/api/support/tickets/{self.ticket.id}/reply/'),
            ('get', '/api/payments/admin/payments/'),
        ]
        for method, url in checks:
            resp = getattr(self.client, method)(url, {}, format='json')
            self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN, f'bare_staff should get 403 on {method} {url}')

    # ------------------------------------------------------------------
    # 2. Product Manager vs Inventory Manager vs Seller Manager
    # ------------------------------------------------------------------
    def test_product_inventory_and_seller_manager_boundaries(self):
        # Product Manager: CAN approve products & create categories; CANNOT process payouts or approve sellers
        self.client.force_authenticate(user=self.role_users['product-manager'])
        r_approve = self.client.post(f'/api/ecommerce/products/{self.pending_product.id}/approve/')
        self.assertEqual(r_approve.status_code, status.HTTP_200_OK)
        self.assertTrue(RBACAuditLog.objects.filter(actor=self.role_users['product-manager'], action='sensitive_action').exists())

        r_cat = self.client.post('/api/ecommerce/categories/', {'name': 'Boots'}, format='json')
        self.assertEqual(r_cat.status_code, status.HTTP_201_CREATED)

        self.assertEqual(
            self.client.post(f'/api/ecommerce/admin/seller-payouts/{self.payout.id}/process/', {'action': 'complete'}, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.post(f'/api/auth/admin/approve-seller/{self.pending_seller.id}/').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Inventory Manager: CAN adjust variant stock; CANNOT process payouts or approve sellers
        self.client.force_authenticate(user=self.role_users['inventory-manager'])
        r_stock = self.client.post(
            f'/api/ecommerce/product-variants/{self.variant.id}/adjust-stock/',
            {'delta': 5, 'note': 'Restock'},
            format='json',
        )
        self.assertEqual(r_stock.status_code, status.HTTP_200_OK)
        self.variant.refresh_from_db()
        self.assertEqual(self.variant.stock, 13)
        self.assertEqual(
            self.client.post(f'/api/ecommerce/admin/seller-payouts/{self.payout.id}/process/', {'action': 'complete'}, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Seller Manager: CAN approve seller; CANNOT set seller commission or process payouts
        self.client.force_authenticate(user=self.role_users['seller-manager'])
        r_seller = self.client.post(f'/api/auth/admin/approve-seller/{self.pending_seller.id}/')
        self.assertEqual(r_seller.status_code, status.HTTP_200_OK)
        self.assertEqual(
            self.client.post(f'/api/auth/admin/seller-commission/{self.seller.id}/', {'commission_rate': '12.5'}, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )

    # ------------------------------------------------------------------
    # 3. Order Manager, Finance Manager, Support, Marketing, Analyst
    # ------------------------------------------------------------------
    def test_order_finance_support_marketing_and_analyst_boundaries(self):
        # Order Manager: CAN update order status; CANNOT process payouts or edit global commission
        self.client.force_authenticate(user=self.role_users['order-manager'])
        r_ord = self.client.patch(
            f'/api/ecommerce/orders/{self.order.id}/status/',
            {'status': 'processing'},
            format='json',
        )
        self.assertEqual(r_ord.status_code, status.HTTP_200_OK)
        self.assertEqual(
            self.client.post(f'/api/ecommerce/admin/seller-payouts/{self.payout.id}/process/', {'action': 'complete'}, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Finance Manager: CAN submit seller commission & payout (routed to maker-checker 202); CANNOT reply to support tickets
        self.client.force_authenticate(user=self.role_users['finance-manager'])
        r_comm = self.client.post(
            f'/api/auth/admin/seller-commission/{self.seller.id}/',
            {'commission_rate': '8.5'},
            format='json',
        )
        self.assertEqual(r_comm.status_code, status.HTTP_202_ACCEPTED)
        self.assertTrue(r_comm.data['approval_required'])
        r_pay = self.client.post(
            f'/api/ecommerce/admin/seller-payouts/{self.payout.id}/process/',
            {'action': 'complete', 'bank_reference': 'UTR12345'},
            format='json',
        )
        self.assertEqual(r_pay.status_code, status.HTTP_202_ACCEPTED)
        self.assertTrue(r_pay.data['approval_required'])
        self.assertTrue(RBACAuditLog.objects.filter(actor=self.role_users['finance-manager'], action='approval_requested').count() >= 2)
        self.assertEqual(
            self.client.post(f'/api/support/tickets/{self.ticket.id}/reply/', {'admin_reply': 'Hi'}, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Customer Support: CAN reply to ticket & view statistics; CANNOT process payouts
        self.client.force_authenticate(user=self.role_users['customer-support'])
        r_reply = self.client.post(
            f'/api/support/tickets/{self.ticket.id}/reply/',
            {'admin_reply': 'Your parcel is on the way.'},
            format='json',
        )
        self.assertEqual(r_reply.status_code, status.HTTP_200_OK)
        self.assertEqual(
            self.client.get('/api/ecommerce/admin/seller-payouts/').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Marketing Manager: CAN view newsletter subscribers; CANNOT process payouts
        self.client.force_authenticate(user=self.role_users['marketing-manager'])
        self.assertEqual(
            self.client.get('/api/ecommerce/newsletter/broadcast/').status_code,
            status.HTTP_200_OK,
        )
        self.assertEqual(
            self.client.get('/api/ecommerce/admin/seller-payouts/').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Analyst: CAN view analytics & platform overview; CANNOT create categories or approve products
        self.client.force_authenticate(user=self.role_users['analyst'])
        self.assertEqual(self.client.get('/api/ecommerce/admin/analytics/').status_code, status.HTTP_200_OK)
        self.assertEqual(self.client.get('/api/auth/admin/platform-overview/').status_code, status.HTTP_200_OK)
        self.assertEqual(
            self.client.post('/api/ecommerce/categories/', {'name': 'Forbidden'}, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )

    # ------------------------------------------------------------------
    # 4. Super Admin full access & preserved customer/seller workflows
    # ------------------------------------------------------------------
    def test_super_admin_and_customer_seller_regression(self):
        # Super Admin reaches all admin endpoints
        self.client.force_authenticate(user=self.super_admin)
        self.assertEqual(self.client.get('/api/ecommerce/admin/analytics/').status_code, status.HTTP_200_OK)
        self.assertEqual(self.client.get('/api/ecommerce/admin/seller-payouts/').status_code, status.HTTP_200_OK)
        self.assertEqual(self.client.get('/api/auth/admin/all-sellers/').status_code, status.HTTP_200_OK)
        self.assertEqual(self.client.get('/api/payments/admin/payments/').status_code, status.HTTP_200_OK)

        # Public storefront browsing works unauthenticated
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.get('/api/ecommerce/products/').status_code, status.HTTP_200_OK)
        self.assertEqual(self.client.get('/api/ecommerce/categories/').status_code, status.HTTP_200_OK)

        # Approved seller can manage own product & stock, but cannot approve own product
        self.client.force_authenticate(user=self.seller)
        r_edit = self.client.patch(
            f'/api/ecommerce/products/{self.approved_product.id}/',
            {'name': 'Approved Shoe v2'},
            format='json',
        )
        self.assertEqual(r_edit.status_code, status.HTTP_200_OK)
        r_self_approve = self.client.post(f'/api/ecommerce/products/{self.pending_product.id}/approve/')
        self.assertEqual(r_self_approve.status_code, status.HTTP_403_FORBIDDEN)

        # Buyer can cancel own order (reverting variant stock), while other buyer cannot
        self.client.force_authenticate(user=self.other_buyer)
        r_other = self.client.post(
            f'/api/ecommerce/orders/{self.order.id}/cancel/',
            {'reason': 'Hack', 'comment': 'Should fail'},
            format='json',
        )
        self.assertIn(r_other.status_code, (status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND))

        self.client.force_authenticate(user=self.buyer)
        stock_before = self.variant.stock
        r_cancel = self.client.post(
            f'/api/ecommerce/orders/{self.order.id}/cancel/',
            {'reason': 'Changed mind', 'comment': 'Ordering another size'},
            format='json',
        )
        self.assertEqual(r_cancel.status_code, status.HTTP_200_OK)
        self.variant.refresh_from_db()
        self.assertEqual(self.variant.stock, stock_before + 1)
