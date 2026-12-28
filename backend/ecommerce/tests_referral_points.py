from decimal import Decimal
from unittest import mock

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.rbac_models import Role, UserRole
from . import referral_points
from .models import Address, Order, ReferralPointEntry, ReferralRound, StoreSettings

User = get_user_model()
_n = iter(range(1, 100000))


class ReferralPointsTests(TestCase):
    """The agreed rules: 20% on the first order and 10% after, only above Rs 500 of product
    value, final on delivery, taken back on cancel/return, counted per round."""

    def setUp(self):
        self.a = User.objects.create_user(email='a@example.com', username='alice', password='pass12345!', user_type='customer', phone='9000000001')
        self.b = User.objects.create_user(email='b@example.com', username='bob', password='pass12345!', user_type='customer', phone='9000000002',
                                          first_name='Bob', referred_by=self.a)
        self.admin = User.objects.create_user(email='m@example.com', username='admin1', password='pass12345!', user_type='admin')
        UserRole.objects.create(user=self.admin, role=Role.objects.get(slug='super-admin'))
        self.addr = Address.objects.create(user=self.b, name='Bob', phone='9000000002', street_address='12 Lake Road', city='Kochi',
                                           state='Kerala', postal_code='682001')
        self.client = APIClient()

    def order(self, buyer=None, final='1000', delivery='0', cod='0', address=None):
        buyer = buyer or self.b
        final = Decimal(final)
        return Order.objects.create(user=buyer, address=address or (self.addr if buyer == self.b else None), total_amount=final,
                                    discount_amount=0, delivery_charge=Decimal(delivery), cod_fee=Decimal(cod), final_amount=final,
                                    order_id=f'ORD-T{next(_n)}', status='processing')

    def set_status(self, order, new):
        order.refresh_from_db()
        order.status = new
        order.save()

    def entries(self, **kw):
        """The referrer's entries (the buyer's own first-order points are tested on their own)."""
        kw.setdefault('kind__in', ('first_order', 'order', 'reversal'))
        return list(ReferralPointEntry.objects.filter(**kw).order_by('id'))

    def round_total(self, user, rnd):
        return sum(e.points for e in ReferralPointEntry.objects.filter(earner=user, round=rnd, status='confirmed'))

    # --- how much

    def test_first_order_earns_20_percent_of_product_value(self):
        o = self.order(final='1149', delivery='49', cod='100')  # products 1000 after discounts
        (e,) = self.entries(order=o)
        self.assertEqual((e.earner, e.kind, e.status, e.order_value, e.rate, e.points), (self.a, 'first_order', 'pending', Decimal('1000.00'), Decimal('20.00'), Decimal('200.00')))

    def test_later_orders_earn_10_percent(self):
        self.order(final='800')
        o = self.order(final='749.95')
        (e,) = self.entries(order=o)
        self.assertEqual((e.kind, e.rate, e.points), ('order', Decimal('10.00'), Decimal('75.00')))  # 74.995 rounds half up

    def test_minimum_is_strictly_above_500_after_delivery_charge(self):
        self.assertEqual(self.entries(order=self.order(final='549', delivery='49')), [])  # products = 500.00 exactly
        self.assertEqual(self.entries(order=self.order(final='500.01')), self.entries(kind='order'))
        self.assertEqual(self.entries(kind='order')[0].points, Decimal('50.00'))

    def test_small_first_order_means_no_bonus_ever(self):
        self.assertEqual(self.entries(order=self.order(final='300')), [])
        (e,) = self.entries(order=self.order(final='1000'))
        self.assertEqual((e.kind, e.points), ('order', Decimal('100.00')))

    def test_first_placed_order_is_final_even_if_cancelled(self):
        first = self.order(final='1000')
        self.set_status(first, 'cancelled')
        (e,) = self.entries(order=self.order(final='1000'))
        self.assertEqual((e.kind, e.points), ('order', Decimal('100.00')))

    def test_orders_before_the_referral_existed_still_count_as_history(self):
        c = User.objects.create_user(email='c@example.com', username='carol', password='pass12345!', user_type='customer')
        self.order(buyer=c, final='900')        # before anyone referred her: nothing
        c.referred_by = self.a
        c.save()
        (e,) = self.entries(order=self.order(buyer=c, final='900'))
        self.assertEqual(e.kind, 'order')        # not her first order, so no 20%

    def test_unreferred_buyers_and_self_referrals_earn_no_referrer_points(self):
        self.order(buyer=self.a, final='5000')
        self.a.referred_by = self.a
        self.a.save()
        self.order(buyer=self.a, final='5000')
        self.assertEqual(self.entries(), [])
        self.assertEqual([e.kind for e in ReferralPointEntry.objects.all()], ['own_first_order'])  # only their own first order

    # --- the buyer's own first order

    def test_own_first_order_gives_the_buyer_10_percent_too(self):
        o = self.order(final='1149', delivery='49', cod='100')  # products 1000
        mine = ReferralPointEntry.objects.get(order=o, kind='own_first_order')
        self.assertEqual((mine.earner, mine.buyer, mine.rate, mine.points, mine.flagged), (self.b, self.b, Decimal('10.00'), Decimal('100.00'), False))
        self.assertEqual(self.entries(order=o)[0].points, Decimal('200.00'))  # the referrer still gets 20%

    def test_own_first_order_for_unreferred_users_and_only_once(self):
        c = User.objects.create_user(email='c@example.com', username='carol', password='pass12345!', user_type='customer')
        self.order(buyer=c, final='800')
        self.order(buyer=c, final='900')
        self.assertEqual([(e.earner, e.points) for e in ReferralPointEntry.objects.all()], [(c, Decimal('80.00'))])

    def test_own_first_order_needs_more_than_the_minimum_and_follows_the_order(self):
        small = self.order(final='500')
        self.order(final='5000')  # not the first any more: nothing for the buyer
        self.assertFalse(ReferralPointEntry.objects.filter(kind='own_first_order').exists())
        c = User.objects.create_user(email='c@example.com', username='carol', password='pass12345!', user_type='customer')
        o = self.order(buyer=c, final='600')
        rnd = referral_points.current_round()
        self.set_status(o, 'delivered')
        self.assertEqual(self.round_total(c, rnd), Decimal('60.00'))
        self.set_status(o, 'returned')
        self.assertEqual(self.round_total(c, rnd), 0)

    def test_own_first_order_rate_is_a_setting(self):
        StoreSettings.objects.update_or_create(pk=1, defaults={'referral_points_own_first_order_rate': Decimal('5')})
        o = self.order(final='1000')
        self.assertEqual(ReferralPointEntry.objects.get(order=o, kind='own_first_order').points, Decimal('50.00'))

    def test_setting_changes_apply_only_to_new_orders(self):
        old = self.order(final='1000')
        StoreSettings.objects.update_or_create(pk=1, defaults={'referral_points_rate': Decimal('15'), 'referral_points_min_order': Decimal('100')})
        new = self.order(final='200')
        self.assertEqual(self.entries(order=old)[0].points, Decimal('200.00'))
        self.assertEqual(self.entries(order=new)[0].points, Decimal('30.00'))

    # --- when

    def test_points_confirm_on_delivery_in_the_open_round(self):
        o = self.order(final='1000')
        rnd = referral_points.current_round()
        self.assertEqual(self.round_total(self.a, rnd), 0)
        self.set_status(o, 'shipped')
        self.set_status(o, 'delivered')
        (e,) = self.entries(order=o)
        self.assertEqual((e.status, e.round), ('confirmed', rnd))
        self.assertEqual(self.round_total(self.a, rnd), Decimal('200.00'))

    def test_delivered_after_a_new_round_counts_in_the_new_round(self):
        o = self.order(final='1000')
        r1 = referral_points.current_round()
        r2 = referral_points.start_new_round(self.admin)
        self.set_status(o, 'delivered')
        self.assertEqual((self.round_total(self.a, r1), self.round_total(self.a, r2)), (0, Decimal('200.00')))

    def test_cancel_before_delivery_removes_points(self):
        o = self.order(final='1000')
        self.set_status(o, 'cancelled')
        self.assertEqual(self.entries(order=o)[0].status, 'cancelled')

    def test_return_in_the_same_round_removes_points(self):
        o = self.order(final='1000')
        self.set_status(o, 'delivered')
        self.set_status(o, 'return_requested')
        self.set_status(o, 'returned')
        self.assertEqual(self.round_total(self.a, referral_points.current_round()), 0)

    def test_return_after_the_round_ended_deducts_in_the_current_round(self):
        o = self.order(final='1000')
        self.set_status(o, 'delivered')
        r1 = referral_points.current_round()
        r2 = referral_points.start_new_round(self.admin)
        self.set_status(o, 'returned')
        self.set_status(o, 'refunded')  # a second "lost" status must not deduct twice
        self.assertEqual(self.round_total(self.a, r1), Decimal('200.00'))  # ended round untouched
        self.assertEqual(self.round_total(self.a, r2), Decimal('-200.00'))
        self.assertEqual(len(self.entries(kind='reversal', earner=self.a)), 1)  # not deducted twice
        self.assertEqual(self.round_total(self.b, r2), Decimal('-100.00'))       # the buyer's own first-order points too

    def test_rejected_return_keeps_points(self):
        o = self.order(final='1000')
        self.set_status(o, 'delivered')
        self.set_status(o, 'return_requested')
        self.set_status(o, 'return_rejected')
        self.assertEqual(self.round_total(self.a, referral_points.current_round()), Decimal('200.00'))

    def test_customer_cancel_also_cancels_referral_wallet_cash(self):
        from .models import WalletTransaction
        o = self.order(final='1000')
        WalletTransaction.objects.create(user=self.a, order=o, amount=Decimal('50'), status='pending', level=1)
        self.client.force_authenticate(self.b)
        res = self.client.post(f'/api/ecommerce/orders/{o.pk}/cancel/', {'reason': 'Changed my mind', 'comment': 'no longer needed'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(list(WalletTransaction.objects.filter(order=o).values_list('status', flat=True)), ['cancelled'])

    def test_real_endpoints_admin_delivery_and_customer_cancel(self):
        o1, o2 = self.order(final='1000'), self.order(final='800')
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.patch(f'/api/ecommerce/orders/{o1.pk}/status/', {'status': 'delivered'}, format='json').status_code, 200)
        self.client.force_authenticate(self.b)
        res = self.client.post(f'/api/ecommerce/orders/{o2.pk}/cancel/', {'reason': 'Changed my mind', 'comment': 'no longer needed'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual([e.status for e in self.entries()], ['confirmed', 'cancelled'])

    # --- safety

    def test_a_points_error_never_blocks_an_order(self):
        with mock.patch.object(referral_points, 'record_order', side_effect=RuntimeError('boom')):
            o = self.order(final='1000')
        self.assertTrue(Order.objects.filter(pk=o.pk).exists())
        self.assertEqual(ReferralPointEntry.objects.count(), 0)

    def test_same_phone_or_address_is_flagged(self):
        Address.objects.create(user=self.a, name='A', phone='9111111111', street_address='12, Lake  Road', city='Kochi', state='Kerala', postal_code='682 001')
        (e,) = self.entries(order=self.order(final='1000'))
        self.assertTrue(e.flagged)
        self.assertEqual(e.flag_reason, 'Same delivery address as the referrer')
        self.b.phone = '+91 90000 00001'
        c = User.objects.create_user(email='c@example.com', username='carol', password='pass12345!', user_type='customer', phone='+91-9000000001'.replace('9000000001', '8000000001'), referred_by=self.a)
        far = Address.objects.create(user=c, name='C', phone='9000000001', street_address='Elsewhere 9', city='Pune', state='MH', postal_code='411001')
        (e2,) = self.entries(order=self.order(buyer=c, final='1000', address=far))
        self.assertEqual(e2.flag_reason, 'Same phone number as the referrer')


class ReferralPointsApiTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email='m@example.com', username='admin1', password='pass12345!', user_type='admin')
        UserRole.objects.create(user=self.admin, role=Role.objects.get(slug='super-admin'))
        self.client = APIClient()
        self.refs = [User.objects.create_user(email=f'r{i}@example.com', username=f'ref{i}', password='pass12345!', user_type='customer') for i in range(3)]
        self.buyers = []
        for i, (ref, amount) in enumerate([(0, '1000'), (1, '1000'), (2, '600')]):
            b = User.objects.create_user(email=f'b{i}@example.com', username=f'buyer{i}', password='pass12345!', user_type='customer',
                                         first_name=f'Friend{i}', referred_by=self.refs[ref])
            o = Order.objects.create(user=b, total_amount=Decimal(amount), final_amount=Decimal(amount), order_id=f'ORD-A{i}', status='processing')
            o.status = 'delivered'
            o.save()
            self.buyers.append(b)
        # a pending (undelivered) order for ref2
        Order.objects.create(user=self.buyers[2], total_amount=Decimal('2000'), final_amount=Decimal('2000'), order_id='ORD-A9', status='processing')

    def test_ranking_with_ties_and_pending(self):
        self.client.force_authenticate(self.admin)
        d = self.client.get('/api/ecommerce/admin/referral-points/ranking/').data
        rows = [(r['rank'], r['username'], r['points'], r['pending']) for r in d['results']]
        self.assertEqual(rows, [(1, 'ref0', '200.00', '0.00'), (1, 'ref1', '200.00', '0.00'), (3, 'ref2', '120.00', '200.00'),
                                (4, 'buyer0', '100.00', '0.00'), (4, 'buyer1', '100.00', '0.00'), (6, 'buyer2', '60.00', '0.00')])
        self.assertEqual(d['results'][3]['orders'], 0)  # a user's own first order isn't a friend's order
        self.assertEqual(d['results'][0]['friends'], 1)

    def test_rounds_reset_and_keep_history(self):
        self.client.force_authenticate(self.admin)
        r1 = self.client.get('/api/ecommerce/admin/referral-points/rounds/').data[0]
        self.assertEqual(self.client.post('/api/ecommerce/admin/referral-points/rounds/start/', {'current_round': 99}).status_code, 409)
        res = self.client.post('/api/ecommerce/admin/referral-points/rounds/start/', {'current_round': r1['number']})
        self.assertEqual((res.status_code, res.data['number']), (201, r1['number'] + 1))
        now = self.client.get('/api/ecommerce/admin/referral-points/ranking/').data
        self.assertEqual([(r['username'], r['points']) for r in now['results']], [('ref2', '0.00')])  # only pending carries over
        past = self.client.get('/api/ecommerce/admin/referral-points/ranking/', {'round': r1['id']}).data
        self.assertEqual([r['points'] for r in past['results']], ['200.00', '200.00', '120.00', '100.00', '100.00', '60.00'])
        detail = self.client.get(f'/api/ecommerce/admin/referral-points/users/{self.refs[0].id}/', {'round': r1['id']}).data
        self.assertEqual(detail['entries'][0]['order_id'], 'ORD-A0')

    def test_permissions(self):
        self.client.force_authenticate(self.buyers[0])
        for url in ('rounds/', 'ranking/', f'users/{self.refs[0].id}/'):
            self.assertEqual(self.client.get('/api/ecommerce/admin/referral-points/' + url).status_code, 403)
        self.assertEqual(self.client.post('/api/ecommerce/admin/referral-points/rounds/start/', {'current_round': 1}).status_code, 403)

    def test_user_sees_own_points_without_order_details(self):
        self.client.force_authenticate(self.refs[2])
        d = self.client.get('/api/ecommerce/referral-points/').data
        self.assertEqual((d['points'], d['pending']), ('120.00', '200.00'))
        self.assertEqual({e['friend'] for e in d['entries']}, {'Friend2'})
        self.assertNotIn('order_id', d['entries'][0])
        self.client.force_authenticate(self.buyers[0])
        own = self.client.get('/api/ecommerce/referral-points/').data
        self.assertEqual((own['points'], [(e['friend'], e['kind']) for e in own['entries']]), ('100.00', [('You', 'own_first_order')]))
        self.client.force_authenticate(self.refs[2])
        referral_points.start_new_round(self.admin)
        d = self.client.get('/api/ecommerce/referral-points/').data
        self.assertEqual((d['points'], [e['status'] for e in d['entries']]), ('0.00', ['pending']))  # last round's entries aren't listed

    def test_settings_validation(self):
        self.client.force_authenticate(self.admin)
        res = self.client.post('/api/ecommerce/store-settings/', {'referral_points_rate': '150'}, format='json')
        self.assertEqual(res.status_code, 400)
        res = self.client.post('/api/ecommerce/store-settings/', {'referral_points_rate': '12.5', 'referral_points_min_order': '400'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(ReferralRound.objects.count(), 1)
