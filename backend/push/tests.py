from decimal import Decimal
from types import SimpleNamespace
from unittest import mock

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accounts.models import SellerProfile, User

from . import events, fcm
from .models import DeviceToken


def user(n='u1'):
    return User.objects.create_user(email=f'{n}@example.com', username=n, password='pass12345!', user_type='buyer')


class DeviceRegistration(TestCase):
    def setUp(self):
        self.u = user()
        self.c = APIClient()
        self.c.force_authenticate(self.u)

    def test_register_update_and_forget(self):
        r = self.c.post('/api/push/devices/', {'token': 'tok-1', 'platform': 'android'}, format='json')
        self.assertEqual(r.status_code, 201)
        self.assertEqual(self.c.post('/api/push/devices/', {'token': 'tok-1', 'platform': 'android'}, format='json').status_code, 200)
        self.assertEqual(DeviceToken.objects.count(), 1)
        self.c.delete('/api/push/devices/', {'token': 'tok-1'}, format='json')
        self.assertEqual(DeviceToken.objects.count(), 0)

    def test_phone_moves_to_the_account_that_logged_in_last(self):
        self.c.post('/api/push/devices/', {'token': 'shared-phone'}, format='json')
        other = user('u2')
        c2 = APIClient(); c2.force_authenticate(other)
        c2.post('/api/push/devices/', {'token': 'shared-phone', 'platform': 'ios'}, format='json')
        d = DeviceToken.objects.get()
        self.assertEqual((d.user, d.platform), (other, 'ios'))

    def test_validation_and_login_required(self):
        self.assertEqual(self.c.post('/api/push/devices/', {'token': ''}, format='json').status_code, 400)
        self.assertEqual(self.c.post('/api/push/devices/', {'token': 'x', 'platform': 'windows'}, format='json').status_code, 400)
        self.assertEqual(APIClient().post('/api/push/devices/', {'token': 'x'}, format='json').status_code, 401)

    def test_cannot_delete_someone_elses_device(self):
        DeviceToken.objects.create(user=user('u3'), token='theirs')
        self.c.delete('/api/push/devices/', {'token': 'theirs'}, format='json')
        self.assertEqual(DeviceToken.objects.count(), 1)


class Resp:
    def __init__(self, code, body=None):
        self.status_code, self._body, self.text = code, body or {}, str(body)

    def json(self):
        return self._body


@override_settings(FIREBASE_CREDENTIALS_FILE='/fake/firebase.json')
class Sending(TestCase):
    def setUp(self):
        self.u = user()
        DeviceToken.objects.create(user=self.u, token='good')
        DeviceToken.objects.create(user=self.u, token='dead')
        self.session = mock.Mock()
        patcher = mock.patch.object(fcm, '_client', return_value=(self.session, 'collabo-test'))
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_sends_to_every_device_and_drops_dead_tokens(self):
        def post(url, json, timeout):
            self.assertEqual(url, 'https://fcm.googleapis.com/v1/projects/collabo-test/messages:send')
            self.assertEqual(json['message']['data'], {'route': '/orders/7'})
            self.assertEqual(json['message']['notification']['title'], 'Hello')
            if json['message']['token'] == 'dead':
                return Resp(404, {'error': {'status': 'NOT_FOUND', 'details': [{'errorCode': 'UNREGISTERED'}]}})
            return Resp(200, {'name': 'ok'})
        self.session.post.side_effect = post
        self.assertEqual(fcm.send_to_user_now(self.u, 'Hello', 'World', '/orders/7'), 1)
        self.assertEqual(list(DeviceToken.objects.values_list('token', flat=True)), ['good'])

    def test_temporary_errors_keep_the_token(self):
        self.session.post.return_value = Resp(503, {'error': {'status': 'UNAVAILABLE'}})
        self.assertEqual(fcm.send_to_user_now(self.u, 'a', 'b'), 0)
        self.assertEqual(DeviceToken.objects.count(), 2)

    def test_network_error_never_raises(self):
        self.session.post.side_effect = ConnectionError('down')
        self.assertEqual(fcm.send_to_user_now(self.u, 'a', 'b'), 0)


class NotConfigured(TestCase):
    @override_settings(FIREBASE_CREDENTIALS_FILE='')
    def test_noop_without_credentials(self):
        u = user()
        DeviceToken.objects.create(user=u, token='t')
        with mock.patch.object(fcm, '_client') as client:
            self.assertEqual(fcm.send_to_user_now(u, 'a', 'b'), 0)
            fcm.send_to_user(u, 'a', 'b')
        client.assert_not_called()


class EventWording(TestCase):
    def setUp(self):
        self.order = SimpleNamespace(pk=42, order_id='ORD123', user='U', status='shipped', shipping_provider='Delhivery')

    def test_order_events(self):
        with mock.patch.object(events, 'send_to_user') as send:
            events.order_event(self.order, created=True)
            events.order_event(self.order, old_status='processing')
            events.order_event(self.order, old_status='shipped')            # no change → nothing
            self.order.status = 'processing'
            events.order_event(self.order, old_status='pending')            # not a customer-facing step
        self.assertEqual(send.call_count, 2)
        placed, shipped = send.call_args_list
        self.assertEqual(placed.args[1], 'Order placed 🎉')
        self.assertEqual(placed.args[3], '/orders/42')
        self.assertEqual(shipped.args[2], 'Order ORD123 has been shipped with Delhivery.')

    def test_events_never_raise(self):
        with mock.patch.object(events, 'send_to_user', side_effect=RuntimeError):
            events.order_event(self.order, created=True)   # must not raise


class RestockPush(TestCase):
    def test_back_in_stock_push_opens_the_product(self):
        from ecommerce.models import Product, StockAlert
        from ecommerce.restock import send_restock_alerts
        seller = User.objects.create_user(email='ps@example.com', username='ps', password='pass12345!', user_type='seller')
        SellerProfile.objects.create(user=seller, store_name='S', verification_status='approved')
        p = Product.objects.create(seller=seller, name='Lamp', category='Home', price=Decimal('10'), stock=0, status='approved')
        buyer = user('b1')
        StockAlert.objects.create(product=p, user=buyer)
        Product.objects.filter(pk=p.pk).update(stock=3)
        with mock.patch.object(events, 'send_to_user') as send:
            send_restock_alerts()
        send.assert_called_once()
        self.assertEqual(send.call_args.args[0], buyer)
        self.assertEqual(send.call_args.args[3], f'/product/{p.pk}')
