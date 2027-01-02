import csv
import importlib
import io

from django.apps import apps as django_apps
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from accounts.rbac_models import Role, UserRole
from .models import InventoryImport, InventoryImportChange, InventoryMovement, Product, ProductVariant

User = get_user_model()

HEADER = ['Source File', 'Title', 'Option1 Name', 'Option1 Value', 'Option2 Name', 'Option2 Value', 'Option3 Name',
          'Option3 Value', 'SKU', 'HS Code', 'COO', 'Location', 'Bin name', 'Incoming (not editable)',
          'Unavailable (not editable)', 'Committed (not editable)', 'Available (not editable)', 'On hand (current)',
          'On hand (new)']


def line(title, sku, available, hs='', coo='', option='Default Title', on_hand_new='', src='inventory_export_1.csv'):
    return {'Source File': src, 'Title': title, 'Option1 Name': 'Title', 'Option1 Value': option, 'SKU': sku,
            'HS Code': hs, 'COO': coo, 'Location': 'Shop Location', 'Available (not editable)': available,
            'On hand (current)': available, 'On hand (new)': on_hand_new, 'Incoming (not editable)': '0'}


def make_csv(rows):
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=HEADER)
    w.writeheader()
    for r in rows:
        w.writerow(r)
    return SimpleUploadedFile('inventory.csv', buf.getvalue().encode(), content_type='text/csv')


class InventoryImportTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email='admin@example.com', username='admin', password='pass12345!', user_type='admin')
        UserRole.objects.create(user=self.admin, role=Role.objects.get(slug='product-manager'))
        self.seller = User.objects.create_user(email='s@example.com', username='seller1', password='pass12345!', user_type='seller')
        self.other = User.objects.create_user(email='o@example.com', username='seller2', password='pass12345!', user_type='seller')
        mk = lambda name, seller, **kw: Product.objects.create(
            seller=seller, name=name, category='Toys', price=100, description='d', **kw)
        self.rose = mk('Foil Rose', self.seller, stock=5, sku='rose_1pc')
        # SKU only in specifications, like products the Shopify import made before this change.
        self.bear = mk('Bear Keychain', self.seller, stock=2, specifications=[{'name': 'SKU', 'value': 'bear_old'}])
        self.cup = mk('Plastic Cup', self.other, stock=9, sku='cup_4pc')
        self.client = APIClient()

    def preview(self, user, rows):
        self.client.force_authenticate(user)
        return self.client.post(reverse('inventory-import'), {'file': make_csv(rows), 'dry_run': 'true'}, format='multipart')

    def apply_all(self, preview, limit=2):
        offset, import_id = 0, None
        while offset is not None:
            body = {'upload_id': preview['upload_id'], 'offset': offset, 'limit': limit}
            if import_id:
                body['import_id'] = import_id
            res = self.client.post(reverse('inventory-import'), body, format='json')
            self.assertEqual(res.status_code, 200, res.data)
            import_id, offset = res.data['import_id'], res.data['next_offset']
        return InventoryImport.objects.get(pk=import_id)

    def file_rows(self):
        return [
            line('Foil Rose', 'rose_1pc', '239', hs='67021000', coo='CN'),
            line('Bear Keychain', 'bear_new', '78', hs='63079090', coo='CN'),
            line('Plastic Cup', 'cup_4pc', '144'),
            line('Never Uploaded', 'ghost_sku', '10'),
            {h: '' for h in HEADER},  # the blank lines Shopify exports end with
        ]

    def test_preview_changes_nothing_and_reports_every_line(self):
        res = self.preview(self.admin, self.file_rows())
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['total_rows'], 4)
        self.assertEqual((res.data['updated'], res.data['not_found']), (3, 1))
        self.rose.refresh_from_db()
        self.assertEqual(self.rose.stock, 5)
        self.assertFalse(InventoryImport.objects.exists())
        bear = next(i for i in res.data['items'] if i['sku'] == 'bear_new')
        self.assertEqual(bear['matched_by'], 'title')
        self.assertEqual(bear['changes']['sku'], {'old': '', 'new': 'bear_new'})

    def test_apply_updates_products_and_records_every_change(self):
        preview = self.preview(self.admin, self.file_rows()).data
        imp = self.apply_all(preview)
        self.assertEqual((imp.status, imp.total_rows, imp.updated_count, imp.not_found_count), ('completed', 4, 3, 1))
        self.assertEqual(imp.uploaded_by, self.admin)

        self.rose.refresh_from_db()
        self.assertEqual((self.rose.stock, self.rose.hs_code, self.rose.country_of_origin, self.rose.stock_location),
                         (239, '67021000', 'CN', 'Shop Location'))
        self.bear.refresh_from_db()
        self.assertEqual((self.bear.stock, self.bear.sku), (78, 'bear_new'))
        self.assertEqual(self.bear.specifications, [{'name': 'SKU', 'value': 'bear_new'}])

        rec = InventoryImportChange.objects.get(upload=imp, product=self.rose)
        self.assertEqual(rec.changes['stock'], {'old': 5, 'new': 239, 'column': 'Available (not editable)'})
        self.assertEqual(rec.changes['hs_code'], {'old': '', 'new': '67021000'})
        self.assertEqual((rec.row_number, rec.source_file, rec.matched_by), (2, 'inventory_export_1.csv', 'sku'))
        self.assertEqual(InventoryImportChange.objects.get(upload=imp, sku='ghost_sku').status, 'not_found')

        mv = InventoryMovement.objects.get(product=self.rose)
        self.assertEqual((mv.change, mv.resulting_stock, mv.reason, mv.actor), (234, 239, 'inventory_import', self.admin))

        # Uploading the same file again changes nothing and says so.
        res = self.preview(self.admin, self.file_rows())
        self.assertEqual((res.data['updated'], res.data['unchanged']), (0, 3))
        self.assertIsNone(res.data['upload_id'])

        csv_text = self.client.get(reverse('inventory-import-download', args=[imp.id])).content.decode('utf-8-sig')
        self.assertIn('Stock before,Stock after', csv_text)
        self.assertIn('5,239', csv_text)

    def test_on_hand_new_wins_over_available(self):
        preview = self.preview(self.admin, [line('Foil Rose', 'rose_1pc', '239', on_hand_new='50')]).data
        self.apply_all(preview)
        self.rose.refresh_from_db()
        self.assertEqual(self.rose.stock, 50)

    def test_seller_only_reaches_own_products(self):
        res = self.preview(self.seller, self.file_rows())
        cup = next(i for i in res.data['items'] if i['sku'] == 'cup_4pc')
        self.assertEqual(cup['status'], 'not_found')
        self.apply_all(res.data)
        self.cup.refresh_from_db()
        self.assertEqual(self.cup.stock, 9)

    def test_sku_on_two_products_is_skipped_not_guessed(self):
        Product.objects.create(seller=self.other, name='Another Rose', category='Toys', price=1, description='d', sku='rose_1pc')
        res = self.preview(self.admin, [line('Foil Rose', 'rose_1pc', '239')])
        self.assertEqual(res.data['skipped'], 1)
        self.assertIn('2 products have this SKU', res.data['items'][0]['message'])

    def test_variant_line_updates_variant_stock(self):
        shirt = Product.objects.create(seller=self.seller, name='Shirt', category='Toys', price=100, description='d')
        v = ProductVariant.objects.create(product=shirt, attributes={'Size': 'M'}, price=100, stock=1, sku='shirt_m')
        ProductVariant.objects.create(product=shirt, attributes={'Size': 'L'}, price=100, stock=1, sku='shirt_l')
        rows = [line('Shirt', 'shirt_m', '30', option='M'), line('Shirt', '', '7', option='L'),
                line('Shirt', '', '5'),  # no option: which variant is meant is unknown
                line('Shirt', 'shirt_new_l', '3', option='L')]  # a name match never replaces a variant's own SKU
        res = self.preview(self.seller, rows)
        self.assertEqual((res.data['updated'], res.data['skipped'], res.data['not_found']), (2, 1, 1))
        self.apply_all(res.data)
        v.refresh_from_db()
        shirt.refresh_from_db()
        self.assertEqual(v.stock, 30)
        self.assertEqual(ProductVariant.objects.get(attributes={'Size': 'L'}).sku, 'shirt_l')
        self.assertEqual(shirt.stock, 37)
        self.assertEqual(InventoryMovement.objects.get(variant=v).change, 29)

    def test_history_is_visible_to_admins_and_the_uploader_only(self):
        self.apply_all(self.preview(self.seller, self.file_rows()).data)
        self.apply_all(self.preview(self.admin, self.file_rows()).data)
        self.client.force_authenticate(self.admin)
        res = self.client.get(reverse('inventory-imports'))
        self.assertEqual(res.data['count'], 2)
        res = self.client.get(reverse('inventory-import-changes'), {'field': 'stock'})
        self.assertTrue(all('stock' in c['changes'] for c in res.data['results']))
        self.client.force_authenticate(self.seller)
        self.assertEqual(self.client.get(reverse('inventory-imports')).data['count'], 1)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(reverse('inventory-imports')).data['count'], 0)
        self.client.force_authenticate(User.objects.create_user(
            email='b@example.com', username='buyer', password='pass12345!', user_type='customer'))
        res = self.client.post(reverse('inventory-import'), {'file': make_csv(self.file_rows())}, format='multipart')
        self.assertEqual(res.status_code, 403)

    def test_backfill_copies_sku_out_of_specifications(self):
        migration = importlib.import_module('ecommerce.migrations.0072_backfill_product_sku')
        migration.copy_sku_from_specifications(django_apps, None)
        self.bear.refresh_from_db()
        self.assertEqual(self.bear.sku, 'bear_old')

    def test_products_list_shows_and_filters_upload_changes(self):
        self.apply_all(self.preview(self.admin, self.file_rows()).data)
        self.client.force_authenticate(self.seller)
        res = self.client.get('/api/ecommerce/products/', {'seller': self.seller.id, 'with_upload_changes': 1,
                                                          'inventory_upload': 'latest', 'page_size': 50})
        rows = {p['id']: p for p in res.data['results']}
        self.assertEqual(set(rows), {self.rose.id, self.bear.id})
        rose = rows[self.rose.id]
        self.assertEqual((rose['stock'], rose['sku'], rose['hs_code']), (239, 'rose_1pc', '67021000'))
        self.assertEqual(rose['last_upload_change']['changes']['stock'], {'old': 5, 'new': 239, 'column': 'Available (not editable)'})
        # Searching by SKU finds the product; buyers never get upload details.
        res = self.client.get('/api/ecommerce/products/', {'seller': self.seller.id, 'q': 'bear_new'})
        self.assertEqual([p['id'] for p in res.data['results']], [self.bear.id])
        self.client.force_authenticate(None)
        res = self.client.get('/api/ecommerce/products/', {'with_upload_changes': 1, 'inventory_upload': 'latest'})
        self.assertTrue(all(p['last_upload_change'] is None for p in res.data['results']))

    def test_same_name_never_takes_another_lines_sku(self):
        # Two different mats share a name; only No.4 is on the site.
        mat = Product.objects.create(seller=self.seller, name='Floor Mat', category='Toys', price=1, description='d',
                                     stock=10, sku='mat_no4')
        rows = [line('Floor Mat', 'mat_no3', '5'), line('Floor Mat', 'mat_no4', '7'), line('Floor Mat', 'mat_no4', '9')]
        res = self.preview(self.seller, rows)
        by_sku = [(i['sku'], i['status']) for i in res.data['items']]
        self.assertEqual(by_sku, [('mat_no3', 'not_found'), ('mat_no4', 'updated'), ('mat_no4', 'skipped')])
        self.apply_all(res.data, limit=1)  # one line per batch: the repeat is caught across batches too
        mat.refresh_from_db()
        self.assertEqual((mat.sku, mat.stock), ('mat_no4', 7))
        self.assertEqual(InventoryImportChange.objects.filter(product=mat, status='updated').count(), 1)

    def not_found_csv(self, res):
        self.assertEqual(res.status_code, 200, getattr(res, 'data', res.content[:200]))
        self.assertIn('not-in-catalog-inventory.csv', res['Content-Disposition'])
        rows = list(csv.reader(io.StringIO(res.content.decode('utf-8-sig'))))
        return rows[0], [r for r in rows[1:] if len(r) > 2]

    def test_preview_download_lists_lines_not_in_catalog_with_every_column(self):
        # Nothing in this file will update: the check is kept anyway, so the download works.
        res = self.preview(self.admin, [line('Never Uploaded', 'ghost_sku', '10', hs='1234')])
        self.assertEqual((res.data['updated'], res.data['not_found']), (0, 1))
        self.assertIsNone(res.data['upload_id'])
        header, rows = self.not_found_csv(self.client.get(reverse('inventory-preview-not-found'), {'check_id': res.data['check_id'], 'output': 'csv'}))
        self.assertEqual(header, ['Line', 'Reason', *HEADER])
        self.assertEqual(len(rows), 1)
        got = dict(zip(header, rows[0]))
        self.assertEqual((got['Line'], got['Title'], got['SKU'], got['HS Code'], got['Incoming (not editable)']),
                         ('2', 'Never Uploaded', 'ghost_sku', '1234', '0'))
        self.assertIn('No product with this SKU or name', got['Reason'])
        # Another user can't use someone else's check.
        self.client.force_authenticate(self.seller)
        res = self.client.get(reverse('inventory-preview-not-found'), {'check_id': res.data['check_id']})
        self.assertEqual(res.status_code, 400)

    def test_history_download_lists_lines_not_in_catalog(self):
        imp = self.apply_all(self.preview(self.admin, self.file_rows()).data)
        self.assertEqual(imp.file_columns, HEADER)
        header, rows = self.not_found_csv(self.client.get(reverse('inventory-import-not-found', args=[imp.id]), {'output': 'csv'}))
        self.assertEqual(header, ['Line', 'Reason', *HEADER])
        self.assertEqual([dict(zip(header, r))['SKU'] for r in rows], ['ghost_sku'])
        self.assertEqual(dict(zip(header, rows[0]))['Location'], 'Shop Location')
        # Uploads made before whole lines were kept still give name and SKU.
        InventoryImportChange.objects.filter(upload=imp).update(row_data={})
        InventoryImport.objects.filter(pk=imp.pk).update(file_columns=[])
        header, rows = self.not_found_csv(self.client.get(reverse('inventory-import-not-found', args=[imp.id]), {'output': 'csv'}))
        self.assertEqual(header, ['Line', 'Reason', 'Source File', 'Title', 'SKU'])
        self.assertEqual(rows[0][2:], ['inventory_export_1.csv', 'Never Uploaded', 'ghost_sku'])
        # Other sellers can't download it.
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(reverse('inventory-import-not-found', args=[imp.id])).status_code, 404)


    def test_not_found_download_is_a_formatted_excel_file(self):
        import openpyxl
        res = self.preview(self.admin, [line('Never Uploaded', 'ghost_sku', '10', hs='1234'), line('Foil Rose', 'rose_1pc', '239')])
        res = self.client.get(reverse('inventory-preview-not-found'), {'check_id': res.data['check_id']})
        self.assertEqual(res.status_code, 200)
        self.assertRegex(res['Content-Disposition'], r'filename="not-in-catalog-inventory-\d{4}-\d{2}-\d{2}-\d{4}\.xlsx"')
        wb = openpyxl.load_workbook(io.BytesIO(res.content))
        self.assertEqual(wb.sheetnames, ['Products', 'Summary'])
        ws = wb['Products']
        head = [c.value for c in ws[1]]
        self.assertEqual(head[:5], ['Line', 'Why', 'Title', 'SKU', 'Reason (details)'])
        self.assertNotIn('On hand (new)', head)  # empty for every line, so left out
        self.assertEqual(ws.freeze_panes, 'D2')
        row = dict(zip(head, [c.value for c in ws[2]]))
        self.assertEqual((row['Line'], row['Why'], row['Title'], row['SKU']), (2, 'Not in the catalog', 'Never Uploaded', 'ghost_sku'))
        self.assertEqual(row['Available (not editable)'], 10)  # a number, not text
        self.assertEqual(ws.max_row, 2)
        summary = {r[0]: r[1] for r in wb['Summary'].iter_rows(values_only=True) if r and r[0]}
        self.assertEqual((summary['Lines in the file'], summary['Not in the catalog'], summary['File']), (2, 1, 'inventory.csv'))
        self.assertEqual(wb['Summary']['A1'].value, 'Inventory upload: products not in the catalog')
