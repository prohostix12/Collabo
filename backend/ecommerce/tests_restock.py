from decimal import Decimal
from unittest import mock

from django.core import mail
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accounts.models import SellerProfile, User
from accounts.rbac_models import Role, UserRole

from .models import Product, ProductVariant, StockAlert
from .restock import send_restock_alerts


class RestockBase(TestCase):
    def setUp(self):
        self.seller = User.objects.create_user(email='rs_seller@example.com', username='rs_seller', password='pass12345!', user_type='seller')
        SellerProfile.objects.create(user=self.seller, store_name='Restock Store', verification_status='approved')
        self.product = Product.objects.create(seller=self.seller, name='Neck Massager', category='Health',
                                              price=Decimal('999'), discount_price=Decimal('799'), stock=0, status='approved')
        self.buyer = User.objects.create_user(email='rs_buyer@example.com', username='rs_buyer', password='pass12345!',
                                              user_type='buyer', phone='9876543210', first_name='Asha')
        self.c = APIClient()
        self.c.force_authenticate(self.buyer)
        self.url = f'/api/ecommerce/products/{self.product.pk}/notify-me/'

    def restock(self, n=5):
        Product.objects.filter(pk=self.product.pk).update(stock=n)   # .update() fires no signals — polling must still catch it


class NotifyMeApi(RestockBase):
    def test_subscribe_is_idempotent_and_status_reflects_it(self):
        self.assertFalse(self.c.get(self.url).json()['subscribed'])
        r = self.c.post(self.url, {}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json(), {'subscribed': True, 'email': True, 'whatsapp': True})
        self.assertEqual(self.c.post(self.url, {}, format='json').status_code, 200)
        self.assertEqual(StockAlert.objects.count(), 1)
        self.assertTrue(self.c.get(self.url).json()['subscribed'])

    def test_cannot_subscribe_to_in_stock_or_unapproved_items(self):
        self.restock()
        self.assertEqual(self.c.post(self.url, {}, format='json').status_code, 400)
        Product.objects.filter(pk=self.product.pk).update(stock=0, status='pending')
        self.assertEqual(self.c.post(self.url, {}, format='json').status_code, 400)
        self.assertEqual(StockAlert.objects.count(), 0)

    def test_login_required(self):
        self.assertEqual(APIClient().post(self.url, {}, format='json').status_code, 401)

    def test_unsubscribe(self):
        self.c.post(self.url, {}, format='json')
        self.assertFalse(self.c.delete(self.url).json()['subscribed'])
        self.assertEqual(StockAlert.objects.count(), 0)

    def test_variant_from_another_product_rejected(self):
        other = Product.objects.create(seller=self.seller, name='Other', category='Health', price=Decimal('10'), stock=0, status='approved')
        v = ProductVariant.objects.create(product=other, attributes={'size': 'M'}, price=Decimal('10'), stock=0)
        self.assertEqual(self.c.post(self.url, {'variant': v.pk}, format='json').status_code, 400)


class RestockSending(RestockBase):
    def test_nothing_sent_while_still_out_of_stock(self):
        self.c.post(self.url, {}, format='json')
        self.assertEqual(send_restock_alerts(), 0)
        self.assertEqual(len(mail.outbox), 0)

    def test_restock_emails_once_and_marks_notified(self):
        self.c.post(self.url, {}, format='json')
        self.restock()
        self.assertEqual(send_restock_alerts(), 1)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn('Neck Massager', mail.outbox[0].subject)
        self.assertEqual(mail.outbox[0].to, ['rs_buyer@example.com'])
        self.assertIn(f'?pid={self.product.pk}', mail.outbox[0].body)
        a = StockAlert.objects.get()
        self.assertIsNotNone(a.notified_at)
        self.assertTrue(a.email_sent)
        # running again never re-sends
        self.assertEqual(send_restock_alerts(), 0)
        self.assertEqual(len(mail.outbox), 1)
        # and the shopper can subscribe afresh for the next sell-out
        Product.objects.filter(pk=self.product.pk).update(stock=0)
        self.assertEqual(self.c.post(self.url, {}, format='json').status_code, 201)

    def test_inactive_product_does_not_notify(self):
        self.c.post(self.url, {}, format='json')
        Product.objects.filter(pk=self.product.pk).update(stock=5, is_active=False)
        self.assertEqual(send_restock_alerts(), 0)

    def test_variant_alert_waits_for_that_variant(self):
        m = ProductVariant.objects.create(product=self.product, attributes={'size': 'M'}, price=Decimal('799'), stock=0)
        l = ProductVariant.objects.create(product=self.product, attributes={'size': 'L'}, price=Decimal('799'), stock=0)
        self.assertEqual(self.c.post(self.url, {'variant': m.pk}, format='json').status_code, 201)
        ProductVariant.objects.filter(pk=l.pk).update(stock=3)
        Product.objects.filter(pk=self.product.pk).update(stock=3)   # product aggregate >0 because of L only
        self.assertEqual(send_restock_alerts(), 0)
        ProductVariant.objects.filter(pk=m.pk).update(stock=2)
        self.assertEqual(send_restock_alerts(), 1)
        self.assertIn('(M)', mail.outbox[0].body)

    @override_settings(GUPSHUP_TEMPLATE_BACK_IN_STOCK='tmpl-123')
    def test_whatsapp_sent_with_template_when_configured(self):
        self.c.post(self.url, {}, format='json')
        self.restock()
        with mock.patch('ecommerce.gupshup._send_template', return_value=True) as send:
            send_restock_alerts()
        send.assert_called_once()
        phone, template, params = send.call_args[0]
        self.assertEqual((phone, template), ('9876543210', 'tmpl-123'))
        self.assertEqual(params, ['Asha', 'Neck Massager', f'?pid={self.product.pk}'])
        self.assertTrue(StockAlert.objects.get().whatsapp_sent)

    @override_settings(GUPSHUP_TEMPLATE_BACK_IN_STOCK='')
    def test_no_whatsapp_without_template_but_email_still_goes(self):
        self.c.post(self.url, {}, format='json')
        self.restock()
        with mock.patch('ecommerce.gupshup._send_template') as send:
            send_restock_alerts()
        send.assert_not_called()
        a = StockAlert.objects.get()
        self.assertTrue(a.email_sent)
        self.assertFalse(a.whatsapp_sent)


class AdminSummary(RestockBase):
    def test_counts_per_product_and_permissions(self):
        for i in range(3):
            u = User.objects.create_user(email=f'w{i}@example.com', username=f'w{i}', password='pass12345!', user_type='buyer')
            c = APIClient(); c.force_authenticate(u)
            c.post(self.url, {}, format='json')
        admin = User.objects.create_user(email='rs_admin@example.com', username='rs_admin', password='pass12345!',
                                         user_type='admin', is_staff=True, is_superuser=True)
        UserRole.objects.create(user=admin, role=Role.objects.get(slug='super-admin'))
        a = APIClient(); a.force_authenticate(admin)
        r = a.get('/api/ecommerce/admin/stock-alerts/')
        self.assertEqual(r.status_code, 200, r.content)
        body = r.json()
        self.assertEqual(body['totals'], {'waiting': 3, 'notified': 0, 'products_waiting': 1})
        self.assertEqual(body['products'][0]['product_id'], self.product.pk)
        self.assertEqual((body['products'][0]['waiting'], body['products'][0]['store']), (3, 'Restock Store'))
        self.restock()
        send_restock_alerts()
        body = a.get('/api/ecommerce/admin/stock-alerts/?show=all').json()
        self.assertEqual(body['totals']['notified'], 3)
        self.assertEqual(body['products'][0]['notified'], 3)
        self.assertEqual(a.get('/api/ecommerce/admin/stock-alerts/').json()['products'], [])   # nobody still waiting
        # buyers can't see it
        self.assertEqual(self.c.get('/api/ecommerce/admin/stock-alerts/').status_code, 403)
