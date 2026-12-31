import csv
import io
import os
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import SellerProfile
from accounts.rbac_models import Role, UserRole
from . import views
from .models import Category, Product

User = get_user_model()


class ProductListTests(TestCase):
    """Server-side paging, filtering, stats and export for the product lists."""

    def setUp(self):
        self.admin = User.objects.create_user(email='a@example.com', username='a', password='pass12345!', user_type='admin')
        UserRole.objects.create(user=self.admin, role=Role.objects.get(slug='product-manager'))
        self.seller = User.objects.create_user(email='s@example.com', username='s', password='pass12345!', user_type='seller')
        SellerProfile.objects.filter(user=self.seller).update(verification_status='approved')
        self.other = User.objects.create_user(email='o@example.com', username='o', password='pass12345!', user_type='seller')
        self.client = APIClient()

        def mk(name, **kw):
            kw.setdefault('seller', self.seller)
            kw.setdefault('delivery', 'Standard delivery in 5-7 days')
            return Product.objects.create(name=name, category=kw.pop('category', 'Toys'), price=kw.pop('price', Decimal('100')),
                                          stock=kw.pop('stock', 250), description='d', **kw)
        self.live = mk('Live kite', discount_price=Decimal('80'))
        self.low = mk('Low ball', stock=3, delivery='Free delivery by Tomorrow')
        self.out = mk('Out yoyo', stock=0, category='Kitchen')
        self.hidden = mk('Hidden top', is_active=False)
        self.pending = mk('Pending drum', status='pending')
        self.rejected = mk('Rejected doll', status='rejected')
        self.others = mk('Other pan', seller=self.other, category='Kitchen', price=Decimal('500'))

    def names(self, params, user=None):
        self.client.force_authenticate(user or self.admin)
        res = self.client.get('/api/ecommerce/products/', params)
        self.assertEqual(res.status_code, 200, res.data)
        return sorted(p['name'] for p in res.data['results'])

    def test_status_and_stock_filters(self):
        cases = {
            'approved': ['Live kite', 'Low ball', 'Other pan'],
            'inactive': ['Hidden top'],
            'out_of_stock': ['Out yoyo'],
            'pending': ['Pending drum'],
            'rejected': ['Rejected doll'],
        }
        for status_, expected in cases.items():
            self.assertEqual(self.names({'list_status': status_}), expected, status_)
        self.assertEqual(self.names({'stock_level': 'low_stock'}), ['Low ball'])
        self.assertEqual(self.names({'stock_level': 'out_of_stock'}), ['Out yoyo'])
        self.assertEqual(len(self.names({'stock_level': 'in_stock'})), 5)

    def test_low_stock_means_fewer_than_200(self):
        Product.objects.create(seller=self.seller, name='Edge 199', category='Toys', price=Decimal('10'), stock=199, description='d')
        Product.objects.create(seller=self.seller, name='Edge 200', category='Toys', price=Decimal('10'), stock=200, description='d')
        self.assertEqual(self.names({'stock_level': 'low_stock'}), ['Edge 199', 'Low ball'])
        self.assertIn('Edge 200', self.names({'stock_level': 'in_stock'}))
        self.client.force_authenticate(self.admin)
        res = self.client.get('/api/ecommerce/products/export/', {'kind': 'inventory', 'q': 'Edge'})
        health = {r[1]: r[7] for r in csv.reader(io.StringIO(res.content.decode('utf-8-sig'))) if r and r[0].isdigit()}
        self.assertEqual(health, {'Edge 199': 'Low Stock', 'Edge 200': 'In Stock'})

    def test_search_vendor_discount_and_price(self):
        self.assertEqual(self.names({'q': 'kitchen'}), ['Other pan', 'Out yoyo'])
        self.assertEqual(self.names({'q': str(self.low.id)}), ['Low ball'])
        self.assertEqual(self.names({'min_discount': '15'}), ['Live kite'])
        self.assertEqual(self.names({'free_delivery': 'true'}), ['Low ball'])
        # price filters use what the buyer pays (the sale price when there is one)
        self.assertEqual(self.names({'max_price': '90'}), ['Live kite'])
        self.assertEqual(self.names({'ids': f'{self.out.id},{self.low.id}'}), ['Low ball', 'Out yoyo'])

    def test_seller_sees_only_own_and_buyers_only_live(self):
        mine = self.names({'seller': self.seller.id}, user=self.seller)
        self.assertEqual(len(mine), 6)
        self.client.logout()
        self.client.force_authenticate(None)
        res = self.client.get('/api/ecommerce/products/', {'list_status': 'pending'})
        self.assertEqual(res.data['count'], 0)

    def test_paging_is_stable_and_complete(self):
        for i in range(40):
            Product.objects.create(seller=self.seller, name=f'Bulk {i:02d}', category='Toys', price=Decimal('10'), stock=1,
                                   description='d', rating=Decimal('4.0'))
        self.client.force_authenticate(self.admin)
        seen = []
        for ordering in ('-rating,id', 'stock,id', '-stock_value,id', 'name,id'):
            seen = []
            for page in range(1, 6):
                res = self.client.get('/api/ecommerce/products/', {'page': page, 'page_size': 10, 'ordering': ordering})
                if res.status_code == 404:
                    break
                seen += [p['id'] for p in res.data['results']]
            self.assertEqual(len(seen), 47, ordering)
            self.assertEqual(len(set(seen)), 47, ordering)
        res = self.client.get('/api/ecommerce/products/', {'page_size': 3, 'ordering': '-stock_value,id'})
        self.assertEqual(res.data['results'][0]['name'], 'Other pan')  # 250 x 500 is worth the most

    def test_catalog_stats(self):
        self.client.force_authenticate(self.admin)
        d = self.client.get('/api/ecommerce/products/catalog-stats/').data
        self.assertEqual((d['total'], d['approved'], d['pending'], d['rejected'], d['inactive']), (7, 5, 1, 1, 1))
        self.assertEqual((d['out_of_stock'], d['low_stock'], d['healthy']), (1, 1, 5))
        self.assertEqual(d['total_units'], 250 * 5 + 3)
        self.assertEqual(d['total_value'], 250 * 80 + 3 * 100 + 250 * 100 * 3 + 250 * 500)
        self.assertEqual(d['low_stock_limit'], 200)
        self.assertEqual(d['categories'], ['Kitchen', 'Toys'])
        self.client.force_authenticate(self.seller)
        self.assertEqual(self.client.get('/api/ecommerce/products/catalog-stats/', {'seller': self.seller.id}).data['total'], 6)
        self.assertEqual(self.client.get('/api/ecommerce/products/catalog-stats/', {'seller': self.other.id}).status_code, 403)
        self.assertEqual(self.client.get('/api/ecommerce/products/catalog-stats/').status_code, 403)

    def test_export_follows_filters(self):
        self.client.force_authenticate(self.admin)
        res = self.client.get('/api/ecommerce/products/export/', {'list_status': 'approved'})
        rows = list(csv.reader(io.StringIO(res.content.decode('utf-8-sig'))))
        self.assertEqual(rows[0], ['ID', 'Name', 'Category', 'Price', 'Sell Price', 'Stock', 'Status'])
        self.assertEqual(sorted(r[1] for r in rows[1:]), ['Live kite', 'Low ball', 'Other pan'])
        res = self.client.get('/api/ecommerce/products/export/', {'kind': 'inventory', 'stock_level': 'out_of_stock'})
        rows = list(csv.reader(io.StringIO(res.content.decode('utf-8-sig'))))
        self.assertEqual(rows[1][1:], ['Out yoyo', '', 'Kitchen', '100.00', '0', '0.00', 'Out of Stock', '', '', '', ''])
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get('/api/ecommerce/products/export/', {'seller': self.seller.id}).status_code, 403)


class BatchedImportTests(TestCase):
    """A big upload is previewed once, then imported in batches."""

    def setUp(self):
        Category.objects.all().delete()
        Category.objects.create(name='Toys')
        self.admin = User.objects.create_user(email='a@example.com', username='a', password='pass12345!', user_type='admin')
        UserRole.objects.create(user=self.admin, role=Role.objects.get(slug='product-manager'))
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def upload(self, n, **extra):
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(['Product Name', 'Category', 'Price', 'Main Image', 'Description'])
        for i in range(n):
            w.writerow([f'Item {i:04d}', 'Toys', '100', 'https://example.com/a.jpg', 'd'])
        f = SimpleUploadedFile('p.csv', buf.getvalue().encode(), content_type='text/csv')
        return self.client.post('/api/ecommerce/products/import-csv/', {'file': f, **extra}, format='multipart')

    def batch(self, upload_id, offset, limit=200):
        return self.client.post('/api/ecommerce/products/import-csv/', {'upload_id': upload_id, 'offset': offset, 'limit': limit})

    def test_preview_then_batches_import_everything_once(self):
        prev = self.upload(450, dry_run='true')
        self.assertEqual((prev.data['new_count'], prev.data['total_groups']), (450, 450))
        uid = prev.data['upload_id']
        self.assertFalse(Product.objects.exists())

        offsets, created = [0], 0
        while offsets[-1] is not None:
            res = self.batch(uid, offsets[-1])
            self.assertEqual(res.status_code, 200, res.data)
            created += res.data['created_count']
            offsets.append(res.data['next_offset'])
        self.assertEqual(offsets, [0, 200, 400, None])
        self.assertEqual((created, Product.objects.count()), (450, 450))
        # the stored rows are removed after the last batch
        self.assertEqual(self.batch(uid, 0).status_code, 400)

    def test_rerunning_a_batch_skips_existing(self):
        uid = self.upload(10, dry_run='true').data['upload_id']
        self.assertEqual(self.batch(uid, 0, 5).data['created_count'], 5)
        res = self.batch(uid, 0, 5)
        self.assertEqual((res.status_code, res.data['created_count'], res.data['duplicate_count']), (200, 0, 5))
        self.assertEqual(self.batch(uid, 5, 5).data['created_count'], 5)
        self.assertEqual(Product.objects.count(), 10)

    def test_upload_ids_are_private_and_checked(self):
        uid = self.upload(3, dry_run='true').data['upload_id']
        other = User.objects.create_user(email='b@example.com', username='b', password='pass12345!', user_type='admin')
        UserRole.objects.create(user=other, role=Role.objects.get(slug='product-manager'))
        self.client.force_authenticate(other)
        self.assertEqual(self.batch(uid, 0).status_code, 400)
        self.assertEqual(self.batch('../../etc/passwd', 0).status_code, 400)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.batch(uid, 0).data['created_count'], 3)

    def test_file_limits(self):
        old = views.MAX_IMPORT_PRODUCTS
        views.MAX_IMPORT_PRODUCTS = 5
        try:
            res = self.upload(6, dry_run='true')
        finally:
            views.MAX_IMPORT_PRODUCTS = old
        self.assertEqual(res.status_code, 400)
        self.assertIn('at most 5', res.data['error'])
        self.assertEqual(views.MAX_IMPORT_PRODUCTS, 10000)
        self.assertEqual(views.MAX_IMPORT_BYTES, 25 * 1024 * 1024)  # nginx allows 25M on the server
        old = views.MAX_IMPORT_BYTES
        views.MAX_IMPORT_BYTES = 10
        try:
            res = self.upload(2, dry_run='true')
        finally:
            views.MAX_IMPORT_BYTES = old
        self.assertEqual(res.status_code, 400)
        self.assertIn('File is too large', res.data['error'])

    def test_single_request_import_still_works(self):
        res = self.upload(3)
        self.assertEqual((res.status_code, res.data['created_count']), (201, 3))

    def tearDown(self):
        for name in os.listdir(views.IMPORT_DIR) if os.path.isdir(views.IMPORT_DIR) else []:
            if name.startswith((f'{self.admin.id}-',)):
                try:
                    os.remove(os.path.join(views.IMPORT_DIR, name))
                except OSError:
                    pass
