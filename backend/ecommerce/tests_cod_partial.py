"""Tests for COD ₹50 handling fee and Partial COD (₹100 online advance waives ₹50 fee)."""

import hashlib
import hmac
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from ecommerce.models import Address, Cart, CartItem, Order, Product, StoreSettings

User = get_user_model()


@override_settings(RAZORPAY_KEY_ID='rzp_test_key', RAZORPAY_KEY_SECRET='test_secret_12345')
class CODFeeAndPartialCODTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        StoreSettings.objects.update_or_create(
            id=1,
            defaults={'shipping_charge': 0, 'free_shipping_threshold': 0},
        )
        self.seller = User.objects.create_user(
            username='cod_seller',
            email='cod_seller@collabo.co.in',
            password='StrongPassword123!',
            user_type='seller',
            is_verified=True,
        )
        self.buyer = User.objects.create_user(
            username='cod_buyer',
            email='cod_buyer@collabo.co.in',
            password='StrongPassword123!',
            user_type='buyer',
            is_verified=True,
        )
        self.address = Address.objects.create(
            user=self.buyer,
            name='Test Buyer',
            phone='9876543210',
            street_address='123 Main St',
            city='Kochi',
            state='Kerala',
            postal_code='682001',
        )
        self.product = Product.objects.create(
            seller=self.seller,
            name='Test Sealer',
            description='Mini sealer',
            price=Decimal('599.00'),
            discount_price=Decimal('400.00'),
            stock=20,
            status='approved',
            is_active=True,
            product_shipping_charge=Decimal('0.00'),
        )
        self.cheap_product = Product.objects.create(
            seller=self.seller,
            name='Small Cable Clip',
            description='Clip',
            price=Decimal('100.00'),
            discount_price=Decimal('80.00'),
            stock=20,
            status='approved',
            is_active=True,
            product_shipping_charge=Decimal('0.00'),
        )
        self.client.force_authenticate(user=self.buyer)

    def _add_to_cart(self, product, qty=1):
        cart, _ = Cart.objects.get_or_create(user=self.buyer)
        cart.items.all().delete()
        return CartItem.objects.create(cart=cart, product=product, quantity=qty)

    def _sign(self, order_id, payment_id):
        body = f'{order_id}|{payment_id}'
        return hmac.new(b'test_secret_12345', body.encode('utf-8'), hashlib.sha256).hexdigest()

    def test_full_cod_adds_50_rs_fee(self):
        item = self._add_to_cart(self.product, 1)  # ₹400
        resp = self.client.post(
            '/api/ecommerce/orders/',
            {
                'address': self.address.id,
                'payment_method': 'cod',
                'selected_items': [item.id],
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 201, resp.data)
        self.assertEqual(Decimal(resp.data['cod_fee']), Decimal('50.00'))
        self.assertEqual(Decimal(resp.data['final_amount']), Decimal('450.00'))
        self.assertEqual(Decimal(resp.data['online_paid_amount']), Decimal('0.00'))
        self.assertEqual(Decimal(resp.data['cod_remaining_amount']), Decimal('450.00'))
        self.assertEqual(resp.data['payment_status'], 'pending')

    def test_full_cod_rejected_for_orders_below_100(self):
        item = self._add_to_cart(self.cheap_product, 1)  # ₹80 (< ₹100)
        resp = self.client.post(
            '/api/ecommerce/orders/',
            {
                'address': self.address.id,
                'payment_method': 'cod',
                'selected_items': [item.id],
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(Order.objects.count(), 0)

    def test_partial_cod_blocked_without_razorpay_advance(self):
        item = self._add_to_cart(self.product, 1)
        resp = self.client.post(
            '/api/ecommerce/orders/',
            {
                'address': self.address.id,
                'payment_method': 'partial_cod',
                'selected_items': [item.id],
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(Order.objects.count(), 0)

    @patch('ecommerce.views.razorpay.Client')
    def test_partial_cod_100_online_waives_50_cod_fee(self, mock_rzp_cls):
        item = self._add_to_cart(self.product, 1)  # ₹400
        mock_client = mock_rzp_cls.return_value
        mock_client.payment.fetch.return_value = {
            'id': 'pay_partial_100',
            'order_id': 'order_partial_100',
            'status': 'captured',
            'amount': 10000,  # ₹100 in paise
        }
        mock_client.order.fetch.return_value = {
            'id': 'order_partial_100',
            'notes': {'user_id': str(self.buyer.id)},
        }

        resp = self.client.post(
            '/api/ecommerce/razorpay/verify-payment/',
            {
                'razorpay_order_id': 'order_partial_100',
                'razorpay_payment_id': 'pay_partial_100',
                'razorpay_signature': self._sign('order_partial_100', 'pay_partial_100'),
                'payment_method': 'partial_cod',
                'address': self.address.id,
                'selected_items': [item.id],
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 200, resp.data)
        order = Order.objects.get(order_id=resp.data['order_id'])
        self.assertEqual(order.payment_method, 'partial_cod')
        self.assertEqual(order.payment_status, 'partial')
        self.assertEqual(order.cod_fee, Decimal('0.00'))
        self.assertEqual(order.final_amount, Decimal('400.00'))
        self.assertEqual(order.online_paid_amount, Decimal('100.00'))
        self.assertEqual(order.cod_remaining_amount, Decimal('300.00'))

    @patch('ecommerce.views.razorpay.Client')
    def test_partial_cod_rejects_underpayment_below_100(self, mock_rzp_cls):
        item = self._add_to_cart(self.product, 1)  # ₹400
        mock_client = mock_rzp_cls.return_value
        mock_client.payment.fetch.return_value = {
            'id': 'pay_under_50',
            'order_id': 'order_under_50',
            'status': 'captured',
            'amount': 5000,  # Only ₹50 paid instead of ₹100
        }
        mock_client.order.fetch.return_value = {
            'id': 'order_under_50',
            'notes': {'user_id': str(self.buyer.id)},
        }

        resp = self.client.post(
            '/api/ecommerce/razorpay/verify-payment/',
            {
                'razorpay_order_id': 'order_under_50',
                'razorpay_payment_id': 'pay_under_50',
                'razorpay_signature': self._sign('order_under_50', 'pay_under_50'),
                'payment_method': 'partial_cod',
                'address': self.address.id,
                'selected_items': [item.id],
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(Order.objects.count(), 0)

    @patch('ecommerce.views.razorpay.Client')
    def test_partial_cod_rejected_for_orders_100_or_less(self, mock_rzp_cls):
        item = self._add_to_cart(self.cheap_product, 1)  # ₹80
        mock_client = mock_rzp_cls.return_value
        mock_client.payment.fetch.return_value = {
            'id': 'pay_small_100',
            'order_id': 'order_small_100',
            'status': 'captured',
            'amount': 10000,
        }
        mock_client.order.fetch.return_value = {
            'id': 'order_small_100',
            'notes': {'user_id': str(self.buyer.id)},
        }

        resp = self.client.post(
            '/api/ecommerce/razorpay/verify-payment/',
            {
                'razorpay_order_id': 'order_small_100',
                'razorpay_payment_id': 'pay_small_100',
                'razorpay_signature': self._sign('order_small_100', 'pay_small_100'),
                'payment_method': 'partial_cod',
                'address': self.address.id,
                'selected_items': [item.id],
            },
            format='json',
        )
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(Order.objects.count(), 0)
