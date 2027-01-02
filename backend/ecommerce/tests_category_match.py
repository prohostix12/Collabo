import json
import csv
import io

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from accounts.rbac_models import Role, UserRole
from .category_match import CategoryMatcher
from .models import Category, Product

User = get_user_model()

SITE = ['Home & Kitchen', 'Bath, Cleaning & Laundry', 'Beauty & Personal Care', 'Car Accessories', 'Jewellery & Watches',
        'Pooja, Festive & Gifting', 'Stationery & Office', 'Water Bottle']


class CategoryMatcherTests(SimpleTestCase):
    def setUp(self):
        self.m = CategoryMatcher(SITE)

    def test_exact_ignores_case_and_and_and_plurals(self):
        self.assertEqual(self.m.match(['home and kitchen']), ('Home & Kitchen', 'exact', 'home and kitchen'))
        self.assertEqual(self.m.match(['Water Bottles'])[:2], ('Water Bottle', 'exact'))

    def test_small_spelling_mistakes_are_corrected(self):
        for typo, right in (('Home & Kichen', 'Home & Kitchen'), ('Jewelery & Watches', 'Jewellery & Watches'),
                            ('Stationary & Office', 'Stationery & Office'), ('Car Accesories', 'Car Accessories')):
            self.assertEqual(self.m.match([typo], type_text=typo)[:2], (right, 'spelling'), typo)

    def test_different_words_are_not_a_spelling_mistake(self):
        # "hair" is not a typo of "car": goes by keyword to beauty instead.
        self.assertEqual(self.m.match(['Hair Accessories'], type_text='Hair Accessories')[:2], ('Beauty & Personal Care', 'keyword'))

    def test_shopify_path_maps_to_a_main_category_longest_start_wins(self):
        path = 'Home & Garden > Kitchen & Dining > Kitchen Tools & Utensils > Ice Cube Trays'
        self.assertEqual(self.m.match(['Ice Cube Tray', 'Ice Cube Trays'], taxonomy=path, type_text='Ice Cube Tray')[:2],
                         ('Home & Kitchen', 'shopify'))
        laundry = 'Home & Garden > Household Supplies > Laundry Supplies > Lint Removers'
        self.assertEqual(self.m.match([], taxonomy=laundry)[:2], ('Bath, Cleaning & Laundry', 'shopify'))

    def test_keywords_in_type_then_title(self):
        self.assertEqual(self.m.match(['Pooja Items'], type_text='Pooja Items')[:2], ('Pooja, Festive & Gifting', 'keyword'))
        self.assertEqual(self.m.match(['Uncategorized'], taxonomy='Uncategorized', type_text='Misc',
                                      title='Kids Steel Lunch Box')[:2], ('Home & Kitchen', 'keyword'))

    def test_rules_for_categories_not_on_the_site_are_ignored_then_default(self):
        m = CategoryMatcher(['Toys'], default_category='Toys')
        self.assertEqual(m.match(['Lunch Box'], type_text='Lunch Box', title='Lunch Box')[:2], ('Toys', 'default'))
        self.assertEqual(CategoryMatcher(['Toys']).match(['Lunch Box'], type_text='Lunch Box'), (None, '', ''))


class CategoryNameCheckTests(SimpleTestCase):
    """Tags come last; a vague category from the file gives way to a clear product name;
    the uploader's Type and a specific category path are kept."""

    def setUp(self):
        site = {'Home & Kitchen': None, 'Bath, Cleaning & Laundry': None, 'Home Improvement & Tools': None,
                'Stationery & Office': None, 'Toys, Games & Baby': None, 'Pooja, Festive & Gifting': None,
                'Electronics & Gadgets': None, 'Hardware': 'Home Improvement & Tools', 'Gift': 'Pooja, Festive & Gifting'}
        self.m = CategoryMatcher(list(site), main_of={k: v for k, v in site.items() if v})

    def shopify(self, title, path='', type_='', tags=()):
        names = [type_] + [p.strip() for p in reversed(path.split('>'))]
        return self.m.match(names, taxonomy=path, type_text=type_, title=title, tags=list(tags))[:2]

    def test_tags_only_when_nothing_else_matches(self):
        kitchen = 'Home & Garden > Kitchen & Dining > Kitchen Tools & Utensils'
        self.assertEqual(self.shopify('Steel Spoon Set', kitchen, tags=['Gift', '18%']), ('Home & Kitchen', 'shopify'))
        self.assertEqual(self.shopify('Mystery Thing', 'Uncategorized', tags=['Gift']), ('Gift', 'tag'))

    def test_vague_category_gives_way_to_a_clear_name(self):
        plumbing = 'Hardware > Plumbing > Plumbing Fixtures > Shower'
        self.assertEqual(self.shopify('High Pressure Shower Head – Adjustable', plumbing), ('Bath, Cleaning & Laundry', 'keyword'))
        self.assertEqual(self.shopify('Rechargeable LED Torch Light – 4 Modes', 'Hardware > Tools'), ('Electronics & Gadgets', 'keyword'))
        # the name's last word decides: a racket set stays where the file put it ("rack" isn't "Racket")
        self.assertEqual(self.shopify('Kids Badminton Racket Set – Lightweight', 'Home & Garden'), ('Home & Kitchen', 'shopify'))

    def test_type_and_specific_paths_are_kept(self):
        self.assertEqual(self.shopify('Lemon Squeezer – Citrus Juicer', type_='Hardware'), ('Hardware', 'exact'))
        office = 'Office Supplies > General Office Supplies > Tape Dispensers'
        self.assertEqual(self.shopify('Tape Dispenser Cutter – Heavy Duty', office), ('Stationery & Office', 'shopify'))

    def test_specific_phrases_beat_single_words(self):
        for title, cat in (('Putty Knife Scraper with Handle', 'Home Improvement & Tools'),
                           ('Insulated Casserole Set – 3 Piece Gift Pack', 'Home & Kitchen'),
                           ('8.5 Inch LCD Writing Tablet for Kids', 'Stationery & Office'),
                           ('Mini Die-Cast Racing Toy Cars', 'Toys, Games & Baby')):
            self.assertEqual(self.m.match([], title=title)[:2], (cat, 'keyword'), title)


class BulkUploadReportTests(TestCase):
    def setUp(self):
        Category.objects.all().delete()
        for name in SITE:
            Category.objects.create(name=name)
        self.admin = User.objects.create_user(email='admin@example.com', username='admin', password='pass12345!', user_type='admin')
        UserRole.objects.create(user=self.admin, role=Role.objects.get(slug='product-manager'))
        Product.objects.create(seller=self.admin, name='Old Bottle', category='Water Bottle', price=50, description='d')
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def rows(self):
        def row(name, type_='', category='', **kw):
            return {'Handle': name.lower().replace(' ', '-'), 'Title': name, 'Type': type_, 'Product Category': category,
                    'Variant Price': '100', 'Image Src': 'https://example.com/a.jpg', 'Vendor': 'V', **kw}
        return [
            row('Ice Tray', 'Ice Cube Tray', 'Home & Garden > Kitchen & Dining > Kitchen Tools & Utensils > Ice Cube Trays'),
            row('Thali', 'Pooja Items', 'Uncategorized'),
            row('Typo Mug', 'Home & Kichen'),
            row('Old Bottle', 'Water Bottle'),
            row('Mystery', 'Zzz', 'Uncategorized'),
            row('Free', 'Home & Kitchen', **{'Variant Price': '0'}),
        ]

    def preview(self, rows, **extra):
        buf = io.StringIO()
        w = csv.DictWriter(buf, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
        f = SimpleUploadedFile('p.csv', buf.getvalue().encode(), content_type='text/csv')
        return self.client.post(reverse('import-shopify-csv'), {'file': f, 'dry_run': 'true', **extra}, format='multipart')

    def report(self, check_id, **params):
        res = self.client.get(reverse('import-report'), {'check_id': check_id, 'output': 'csv', **params})
        self.assertEqual(res.status_code, 200, getattr(res, 'data', ''))
        self.text = res.content.decode('utf-8-sig')
        rows = list(csv.DictReader(io.StringIO(self.text)))
        return [r for r in rows if r['Result'] in ('Will be added', 'Already exists', 'Skipped')]

    def test_preview_finds_categories_and_says_how(self):
        res = self.preview(self.rows())
        self.assertEqual(res.status_code, 200, res.data)
        by_name = {i['name']: i for i in res.data['items']}
        self.assertEqual((by_name['Ice Tray']['category'], by_name['Ice Tray']['category_how']), ('Home & Kitchen', 'shopify'))
        self.assertEqual((by_name['Thali']['category'], by_name['Thali']['category_how']), ('Pooja, Festive & Gifting', 'keyword'))
        self.assertEqual((by_name['Typo Mug']['category'], by_name['Typo Mug']['category_how']), ('Home & Kitchen', 'spelling'))
        self.assertEqual(by_name['Old Bottle']['status'], 'duplicate')
        self.assertEqual([by_name[n]['status'] for n in ('Mystery', 'Free')], ['skipped', 'skipped'])
        self.assertEqual(res.data['category_matches'], {'shopify': 1, 'keyword': 1, 'spelling': 1})
        self.assertEqual(res.data['upload_id'], res.data['check_id'])

    def test_report_lists_skipped_and_existing_with_reasons_and_file_columns(self):
        check_id = self.preview(self.rows()).data['check_id']
        rows = self.report(check_id)
        self.assertEqual([(r['Product name'], r['Result']) for r in rows],
                         [('Mystery', 'Skipped'), ('Free', 'Skipped'), ('Old Bottle', 'Already exists')])
        self.assertIn('No existing category matches "Zzz"', rows[0]['Reason (details)'])
        self.assertEqual([r['Why'] for r in rows], ['No matching category', 'Invalid price', 'Same name as a product in the store (no SKU to compare)'])
        self.assertIn('Why,Products', self.text)  # a count per reason at the bottom
        self.assertIn('No matching category,1', self.text)
        self.assertIn('Invalid price', rows[1]['Reason (details)'])
        self.assertEqual((rows[2]['Existing product name'], rows[2]['Line in file']), ('Old Bottle', '5'))
        self.assertEqual(rows[0]['Handle'], 'mystery')  # the file's own columns follow
        full = self.report(check_id, kind='all')
        self.assertEqual(len(full), 6)
        ice = next(r for r in full if r['Product name'] == 'Ice Tray')
        self.assertEqual((ice['Category used'], ice['How the category was found']), ('Home & Kitchen', 'From Shopify category'))
        # With a default category, the unmatched product is no longer skipped.
        rows = self.report(check_id, default_category='Home & Kitchen')
        self.assertEqual([r['Product name'] for r in rows], ['Free', 'Old Bottle'])

    def test_excel_report_is_formatted(self):
        import openpyxl
        rows = self.rows()
        rows[0]['Body (HTML)'] = '<p>Line one</p>\n<p>Line two</p>'
        for r in rows:
            r['Unused Column'] = ''
        check_id = self.preview(rows).data['check_id']
        res = self.client.get(reverse('import-report'), {'check_id': check_id, 'kind': 'all'})
        self.assertEqual(res.status_code, 200)
        self.assertRegex(res['Content-Disposition'], r'filename="bulk-upload-report-p-all-\d{4}-\d{2}-\d{2}-\d{4}\.xlsx"')
        wb = openpyxl.load_workbook(io.BytesIO(res.content))
        self.assertEqual(wb.sheetnames, ['Products', 'Summary'])
        ws = wb['Products']
        head = [c.value for c in ws[1]]
        self.assertEqual(head[:5], ['Line in file', 'Result', 'Why', 'Product name', 'Reason (details)'])
        self.assertNotIn('Unused Column', head)  # columns empty for every product are left out
        self.assertEqual(ws.freeze_panes, 'E2')
        self.assertEqual(ws.column_dimensions['D'].width, 55)
        values = [c.value for row in ws.iter_rows(min_row=2) for c in row if isinstance(c.value, str)]
        self.assertFalse(any('\n' in v for v in values))  # every row stays one line high
        body = next(v for v in values if 'Line one' in v)
        self.assertEqual(body, '<p>Line one</p> <p>Line two</p>')
        self.assertEqual(ws.max_row, 7)
        summary = {r[0]: r[1] for r in wb['Summary'].iter_rows(values_only=True) if r and r[0]}
        self.assertEqual((summary['Will be added'], summary['Already exist'], summary['Skipped']), (3, 1, 2))
        self.assertEqual(summary['File'], 'p.csv')
        self.assertEqual(wb['Summary']['A1'].value, 'Bulk upload report')

    def test_report_works_when_nothing_is_new_and_only_for_the_uploader(self):
        res = self.preview([self.rows()[3]])
        self.assertEqual(res.data['new_count'], 0)
        self.assertNotIn('upload_id', res.data)
        self.assertEqual([r['Result'] for r in self.report(res.data['check_id'])], ['Already exists'])
        self.client.force_authenticate(User.objects.create_user(
            email='s@example.com', username='s', password='pass12345!', user_type='seller'))
        self.assertEqual(self.client.get(reverse('import-report'), {'check_id': res.data['check_id']}).status_code, 400)

    def test_batched_import_uses_the_same_matching(self):
        preview = self.preview(self.rows()).data
        res = self.client.post(reverse('import-shopify-csv'), {'upload_id': preview['upload_id'], 'offset': 0, 'limit': 50}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['created_count'], 3)
        self.assertEqual(Product.objects.get(name='Ice Tray').category, 'Home & Kitchen')
        self.assertEqual(Product.objects.get(name='Thali').category, 'Pooja, Festive & Gifting')


class BulkUploadSameSkuTests(TestCase):
    """Already exists only when the name AND the SKU match one product. Only the name, or only
    the SKU, matching: skipped, saying which. With no SKU on one side, the name decides."""

    def setUp(self):
        Category.objects.all().delete()
        Category.objects.create(name='Home & Kitchen')
        self.admin = User.objects.create_user(email='admin@example.com', username='admin', password='pass12345!', user_type='admin')
        UserRole.objects.create(user=self.admin, role=Role.objects.get(slug='product-manager'))
        self.seller = User.objects.create_user(email='s@example.com', username='s', password='pass12345!', user_type='seller')
        mk = lambda name, seller, **kw: Product.objects.create(seller=seller, name=name, category='Home & Kitchen',
                                                               price=50, description='d', **kw)
        self.mug = mk('Old Mug', self.seller, sku='MUG-1')
        shirt = mk('Old Shirt', self.seller)
        from .models import ProductVariant
        ProductVariant.objects.create(product=shirt, attributes={'Size': 'M'}, price=50, stock=1, sku='SHIRT-M')
        self.bear = mk('Old Bear', self.seller, specifications=[{'name': 'SKU', 'value': 'bear_old'}])
        self.lamp = mk('Old Lamp', self.seller)  # no SKU
        self.client = APIClient()

    def preview(self, user, rows):
        self.client.force_authenticate(user)
        buf = io.StringIO()
        w = csv.DictWriter(buf, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
        f = SimpleUploadedFile('p.csv', buf.getvalue().encode(), content_type='text/csv')
        res = self.client.post(reverse('import-shopify-csv'), {'file': f, 'dry_run': 'true'}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        return {(i['name'], i['line']): i for i in res.data['items']}

    def row(self, name, sku):
        self.n = getattr(self, 'n', 0) + 1  # one handle per row: rows sharing a handle are one product's options
        return {'Handle': f'{name.lower().replace(" ", "-")}-{self.n}', 'Title': name, 'Type': 'Home & Kitchen',
                'Variant SKU': sku, 'Variant Price': '100', 'Image Src': 'https://example.com/a.jpg'}

    def test_name_and_sku_compared_with_the_store(self):
        items = self.preview(self.seller, [
            self.row('Old Mug', ' mug-1 '),     # 2: same name, same SKU (other case, spaces) -> exists
            self.row('old shirt', 'SHIRT-M'),   # 3: same name, the SKU of one of its variants -> exists
            self.row('Old Bear', 'BEAR_OLD'),   # 4: SKU kept in the specifications -> exists
            self.row('Old Mug', 'MUG-2'),       # 5: same name, different SKU -> skipped
            self.row('New Mug', 'MUG-1'),       # 6: same SKU, different name -> skipped
            self.row('Old Lamp', 'LAMP-1'),     # 7: the store's product has no SKU -> exists by name
            self.row('Old Bear', ''),           # 8: the file has no SKU -> exists by name
            self.row('Bowl', 'BOWL-1'),         # 9: new
        ])
        status = {k[1]: i['status'] for k, i in items.items()}
        self.assertEqual(status, {2: 'duplicate', 3: 'duplicate', 4: 'duplicate', 5: 'skipped', 6: 'skipped',
                                  7: 'duplicate', 8: 'duplicate', 9: 'new'})
        by_line = {k[1]: i for k, i in items.items()}
        self.assertEqual(by_line[2]['why'], 'Same name and SKU as a product in the store')
        self.assertEqual(by_line[2]['existing_id'], self.mug.id)
        self.assertEqual(by_line[5]['why'], 'Same name, different SKU')
        self.assertIn(f'product #{self.mug.id} "Old Mug", but a different SKU (store: "MUG-1", file: "MUG-2")', by_line[5]['reason'])
        self.assertEqual(by_line[6]['why'], 'Same SKU, different name')
        self.assertIn(f'SKU "MUG-1" is already used by product #{self.mug.id} "Old Mug", which has a different name', by_line[6]['reason'])
        self.assertEqual(by_line[7]['why'], 'Same name as a product in the store (no SKU to compare)')
        self.assertIn('which has no SKU to compare', by_line[7]['reason'])
        self.assertIn('the file has no SKU to compare', by_line[8]['reason'])

    def test_name_and_sku_compared_within_the_file(self):
        items = self.preview(self.admin, [
            self.row('Plate', 'PLATE-9'),   # 2: new
            self.row('Plate', 'plate-9'),   # 3: same name and SKU as line 2 -> exists (repeat)
            self.row('Plate', 'PLATE-10'),  # 4: same name, another SKU -> skipped
            self.row('Cup', 'PLATE-9'),     # 5: same SKU, another name -> skipped
            self.row('Bowl', ''),           # 6: new
            self.row('Bowl', ''),           # 7: repeat by name
        ])
        by_line = {k[1]: i for k, i in items.items()}
        self.assertEqual({n: i['status'] for n, i in by_line.items()},
                         {2: 'new', 3: 'duplicate', 4: 'skipped', 5: 'skipped', 6: 'new', 7: 'duplicate'})
        self.assertEqual([by_line[n]['why'] for n in (3, 4, 5, 7)],
                         ['Repeated in this file', 'Same name, different SKU in this file',
                          'Same SKU, different name in this file', 'Repeated in this file'])
        self.assertIn('Line 2 of this file has the same name with a different SKU', by_line[4]['reason'])
        self.assertIn('used by line 2 of this file for a different product ("Plate")', by_line[5]['reason'])

    def test_a_seller_is_only_compared_with_their_own_products(self):
        other = User.objects.create_user(email='o@example.com', username='o', password='pass12345!', user_type='seller')
        self.assertEqual(self.preview(other, [self.row('New Mug', 'MUG-1')])[('New Mug', 2)]['status'], 'new')
        self.assertEqual(self.preview(self.seller, [self.row('New Mug', 'MUG-1')])[('New Mug', 2)]['status'], 'skipped')

    def test_collabo_template_sku_in_specifications(self):
        def row(name, specs):
            return {'Product Name': name, 'Category': 'Home & Kitchen', 'Price': '100', 'Main Image': 'https://example.com/a.jpg',
                    'Description': 'd', 'Specifications': specs}
        items = self.preview(self.seller, [row('Old Mug', 'SKU: MUG-1 | Colour: Red'), row('Old Mug', 'SKU: MUG-7'),
                                           row('Teapot', 'SKU: mug-1')])
        self.assertEqual([i['status'] for i in items.values()], ['duplicate', 'skipped', 'skipped'])


class UploadAnywayTests(TestCase):
    """Products skipped only because their name or SKU matches another product can be
    ticked "Upload anyway" in the preview; the recheck, the import and the report follow it."""

    def setUp(self):
        Category.objects.all().delete()
        Category.objects.create(name='Home & Kitchen')
        self.admin = User.objects.create_user(email='admin@example.com', username='admin', password='pass12345!', user_type='admin')
        UserRole.objects.create(user=self.admin, role=Role.objects.get(slug='product-manager'))
        Product.objects.create(seller=self.admin, name='Old Mug', category='Home & Kitchen', price=50, description='d', sku='MUG-1')
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def check(self, **extra):
        rows = [{'Handle': h, 'Title': t, 'Type': 'Home & Kitchen', 'Variant SKU': sku, 'Variant Price': price,
                 'Image Src': 'https://example.com/a.jpg'}
                for h, t, sku, price in (('a', 'Old Mug', 'MUG-2', '100'),     # same name, other SKU
                                         ('b', 'Tea Cup', 'MUG-1', '100'),     # same SKU, other name
                                         ('c', 'Old Mug', 'MUG-1', '100'),     # already exists
                                         ('d', 'Free Cup', 'CUP-0', '0'))]     # invalid price
        buf = io.StringIO()
        w = csv.DictWriter(buf, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
        f = SimpleUploadedFile('p.csv', buf.getvalue().encode(), content_type='text/csv')
        res = self.client.post(reverse('import-shopify-csv'), {'file': f, 'dry_run': 'true', **extra}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        return res.data

    def test_only_name_or_sku_matches_can_be_uploaded_anyway(self):
        data = self.check()
        by = {i['handle']: i for i in data['items']}
        self.assertEqual([by[h]['status'] for h in 'abcd'], ['skipped', 'skipped', 'duplicate', 'skipped'])
        self.assertEqual([bool(by[h].get('can_upload_anyway')) for h in 'abcd'], [True, True, False, False])
        self.assertEqual(data['can_upload_anyway_count'], 2)

    def test_recheck_import_and_report_follow_the_ticks(self):
        check_id = self.check()['check_id']
        res = self.client.post(reverse('import-shopify-csv'),
                               {'dry_run': 'true', 'check_id': check_id, 'upload_anyway': ['a', 'c', 'd']}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        by = {i['handle']: i for i in res.data['items']}
        # Only the name/SKU skip is overridden; an exact match or a bad price stays as it was.
        self.assertEqual([by[h]['status'] for h in 'abcd'], ['new', 'skipped', 'duplicate', 'skipped'])
        self.assertEqual((by['a']['upload_anyway'], by['a']['anyway_why']), (True, 'Same name, different SKU'))
        self.assertEqual((res.data['new_count'], res.data['upload_anyway_count'], res.data['can_upload_anyway_count']), (1, 1, 1))

        report = self.client.get(reverse('import-report'), {'check_id': check_id, 'output': 'csv', 'kind': 'all',
                                                            'upload_anyway': '["a"]'})
        rows = {r['Product name'] + r['Line in file']: r for r in csv.DictReader(io.StringIO(report.content.decode('utf-8-sig')))
                if r['Result'] in ('Will be added', 'Already exists', 'Skipped')}
        self.assertEqual(rows['Old Mug2']['Why'], 'Will be added (uploaded anyway: same name, different sku)')

        res = self.client.post(reverse('import-shopify-csv'), {'upload_id': check_id, 'offset': 0, 'limit': 50,
                                                               'upload_anyway': ['a', 'b']}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['created_count'], 2)
        self.assertEqual(sorted(Product.objects.filter(seller=self.admin).values_list('name', 'sku')),
                         [('Old Mug', 'MUG-1'), ('Old Mug', 'MUG-2'), ('Tea Cup', 'MUG-1')])


class PreviewItemsTests(SimpleTestCase):
    def test_products_needing_a_category_are_never_cut_off(self):
        from .views import _preview_items
        items = [{'status': 'skipped', 'n': i} for i in range(300)] + [{'status': 'skipped', 'n': 300, 'category_missing': True}]
        kept = _preview_items(items)
        self.assertEqual(len(kept), 300)
        self.assertIn(300, [i['n'] for i in kept])
        self.assertEqual([i['n'] for i in kept], sorted(i['n'] for i in kept))  # file order kept

    def test_late_skipped_products_still_reach_the_preview(self):
        from .views import _preview_items
        items = [{'status': 'new', 'n': i} for i in range(305)] + [{'status': 'skipped', 'n': 305}, {'status': 'duplicate', 'n': 306}]
        kept = _preview_items(items)
        self.assertEqual(sum(1 for i in kept if i['status'] == 'new'), 300)
        self.assertEqual([i['n'] for i in kept if i['status'] != 'new'], [305, 306])  # in file order


class WhyLabelTests(SimpleTestCase):
    def test_short_labels(self):
        from .views import _why
        cases = [
            ({'status': 'skipped', 'reason': 'Same name as product #5 "Mug", but a different SKU', 'why': 'Same name, different SKU'}, 'Same name, different SKU'),
            ({'status': 'skipped', 'reason': "Only photo rows: no Title, price or SKU (this product's main row is missing from the file)"}, 'Only photo rows (main row missing)'),
            ({'status': 'duplicate', 'reason': 'Already in the store', 'why': 'Same name and SKU as a product in the store'}, 'Same name and SKU as a product in the store'),
            ({'status': 'new', 'reason': ''}, 'Will be added'),
        ]
        for item, label in cases:
            self.assertEqual(_why(item), label, item)


class ChooseCategoryInPreviewTests(TestCase):
    """Products skipped because their category wasn't found can be given one in the preview."""

    def setUp(self):
        Category.objects.all().delete()
        for name in ('Home & Kitchen', 'Toys'):
            Category.objects.create(name=name)
        self.admin = User.objects.create_user(email='admin@example.com', username='admin', password='pass12345!', user_type='admin')
        UserRole.objects.create(user=self.admin, role=Role.objects.get(slug='product-manager'))
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def preview(self):
        rows = [{'Handle': h, 'Title': t, 'Type': typ, 'Variant Price': '100', 'Image Src': 'https://example.com/a.jpg'}
                for h, t, typ in (('mug', 'Steel Mug', 'Home & Kitchen'), ('zz-1', 'Mystery Thing', 'Zzz'), ('zz-2', 'Other Thing', 'Qqq'))]
        buf = io.StringIO()
        w = csv.DictWriter(buf, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
        f = SimpleUploadedFile('p.csv', buf.getvalue().encode(), content_type='text/csv')
        res = self.client.post(reverse('import-shopify-csv'), {'file': f, 'dry_run': 'true'}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        return res.data

    def recheck(self, check_id, overrides):
        res = self.client.post(reverse('import-shopify-csv'), {'dry_run': 'true', 'check_id': check_id, 'category_overrides': overrides}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        return res.data

    def test_choose_a_category_then_import(self):
        first = self.preview()
        items = {i['handle']: i for i in first['items']}
        self.assertTrue(items['zz-1']['category_missing'])
        self.assertFalse(items['mug'].get('category_missing'))
        self.assertEqual((first['new_count'], first['skipped_count'], first['category_missing_count']), (1, 2, 2))
        self.assertEqual([i['handle'] for i in first['items']], ['mug', 'zz-1', 'zz-2'])  # file order

        again = self.recheck(first['check_id'], {'zz-1': 'Toys', 'zz-2': 'No Such Category'})
        items = {i['handle']: i for i in again['items']}
        self.assertEqual((items['zz-1']['status'], items['zz-1']['category'], items['zz-1']['category_how']), ('new', 'Toys', 'chosen'))
        self.assertEqual(items['zz-2']['status'], 'skipped')  # an unknown category is ignored
        self.assertEqual((again['new_count'], again['skipped_count'], again['check_id'], again['upload_id']),
                         (2, 1, first['check_id'], first['check_id']))

        report = self.client.get(reverse('import-report'), {'check_id': first['check_id'], 'kind': 'all', 'output': 'csv',
                                                            'category_overrides': json.dumps({'zz-1': 'Toys'})})
        row = next(r for r in csv.DictReader(io.StringIO(report.content.decode('utf-8-sig'))) if r['Product name'] == 'Mystery Thing')
        self.assertEqual((row['Result'], row['Category used'], row['How the category was found']), ('Will be added', 'Toys', 'Chosen by you in the preview'))

        res = self.client.post(reverse('import-shopify-csv'), {'upload_id': again['upload_id'], 'offset': 0, 'limit': 50,
                                                               'category_overrides': {'zz-1': 'Toys'}}, format='json')
        self.assertEqual((res.status_code, res.data['created_count']), (200, 2))
        self.assertEqual(Product.objects.get(name='Mystery Thing').category, 'Toys')
        self.assertFalse(Product.objects.filter(name='Other Thing').exists())


class CopyrightCompanyNameTests(TestCase):
    def test_saved_copyright_gets_the_llp_name(self):
        import importlib
        from django.apps import apps as django_apps
        from .models import StoreSettings
        StoreSettings.objects.all().delete()
        s = StoreSettings.objects.create(pk=1, copyright_text='© 2026 Collabo Marketplace Inc. All rights reserved.')
        importlib.import_module('ecommerce.migrations.0075_copyright_company_name').use_llp_name(django_apps, None)
        s.refresh_from_db()
        self.assertEqual(s.copyright_text, '© 2026 COLLABO E COM LLP. All rights reserved.')


class CompressedUploadTests(TestCase):
    """The website gzips CSV files before sending them; the server unpacks them."""

    def setUp(self):
        Category.objects.all().delete()
        Category.objects.create(name='Home & Kitchen')
        self.admin = User.objects.create_user(email='admin@example.com', username='admin', password='pass12345!', user_type='admin')
        UserRole.objects.create(user=self.admin, role=Role.objects.get(slug='product-manager'))
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        buf = io.StringIO()
        w = csv.DictWriter(buf, fieldnames=['Handle', 'Title', 'Type', 'Variant Price', 'Image Src'])
        w.writeheader()
        for i in range(3):
            w.writerow({'Handle': f'mug-{i}', 'Title': f'Mug {i}', 'Type': 'Home & Kitchen', 'Variant Price': '100', 'Image Src': 'https://example.com/a.jpg'})
        self.csv = buf.getvalue().encode()

    def post(self, name, data):
        f = SimpleUploadedFile(name, data, content_type='application/gzip')
        return self.client.post(reverse('import-shopify-csv'), {'file': f, 'dry_run': 'true'}, format='multipart')

    def test_gzipped_csv_gives_the_same_preview(self):
        import gzip
        plain = self.post('p.csv', self.csv).data
        packed = self.post('p.csv.gz', gzip.compress(self.csv)).data
        self.assertEqual((packed['new_count'], packed['skipped_count']), (plain['new_count'], plain['skipped_count']))
        self.assertEqual(packed['new_count'], 3)
        rep = self.client.get(reverse('import-report'), {'check_id': packed['check_id'], 'kind': 'all'})
        import openpyxl
        summary = {r[0]: r[1] for r in openpyxl.load_workbook(io.BytesIO(rep.content))['Summary'].iter_rows(values_only=True) if r and r[0]}
        self.assertEqual(summary['File'], 'p.csv')  # the original name, without .gz

    def test_too_big_once_unpacked_or_broken_is_refused(self):
        import gzip
        from . import views
        old = views.MAX_IMPORT_BYTES
        views.MAX_IMPORT_BYTES = 50
        try:
            res = self.post('p.csv.gz', gzip.compress(self.csv))
        finally:
            views.MAX_IMPORT_BYTES = old
        self.assertEqual(res.status_code, 400)
        self.assertIn('too large', res.data['error'])
        self.assertEqual(self.post('p.csv.gz', b'not gzip at all').status_code, 400)
