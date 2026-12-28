import io
import os
import tempfile
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.rbac_models import Role, UserRole
from .models import Category, Product

User = get_user_model()


class CategoryTreeTests(TestCase):
    """Main categories with subcategories: API rules, filtering and the CSV command."""

    def setUp(self):
        Category.objects.all().delete()
        self.admin = User.objects.create_user(email='a@example.com', username='a', password='pass12345!', user_type='admin')
        UserRole.objects.create(user=self.admin, role=Role.objects.get(slug='product-manager'))
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        self.seller = User.objects.create_user(email='s@example.com', username='s', password='pass12345!', user_type='seller')

    def product(self, name, category):
        return Product.objects.create(seller=self.seller, name=name, category=category, price=Decimal('100'), stock=5)

    def run_command(self, rows, *args):
        f = tempfile.NamedTemporaryFile('w', suffix='.csv', delete=False, encoding='utf-8', newline='')
        f.write('current_category_on_your_site,merge_into\n' + ''.join(f'"{a}","{b}"\n' for a, b in rows))
        f.close()
        self.addCleanup(os.remove, f.name)
        out = io.StringIO()
        call_command('apply_category_tree', f.name, *args, stdout=out)
        return out.getvalue()

    def test_parent_rules(self):
        main = Category.objects.create(name='Toys, Games & Baby')
        sub = Category.objects.create(name='Board Games', parent=main)
        other = Category.objects.create(name='Kitchen')

        res = self.client.post('/api/ecommerce/categories/', {'name': 'Robot Toys', 'parent': main.id}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['parent'], main.id)
        self.assertEqual(self.client.get(f'/api/ecommerce/categories/{sub.id}/').data['parent'], main.id)

        for target, parent, why in ((other, sub.id, 'is a subcategory'), (main, other.id, 'has subcategories'), (other, other.id, 'own main')):
            res = self.client.patch(f'/api/ecommerce/categories/{target.id}/', {'parent': parent}, format='json')
            self.assertEqual(res.status_code, 400, why)
            self.assertIn(why, str(res.data['parent']))
        self.assertEqual(self.client.patch(f'/api/ecommerce/categories/{sub.id}/', {'parent': None}, format='json').status_code, 200)
        self.assertIsNone(Category.objects.get(pk=sub.pk).parent)

    def test_deleting_a_main_keeps_its_subcategories(self):
        main = Category.objects.create(name='Main')
        sub = Category.objects.create(name='Sub', parent=main)
        main.delete()
        sub.refresh_from_db()
        self.assertIsNone(sub.parent)

    def test_filtering_by_main_includes_subcategories(self):
        main = Category.objects.create(name='Toys, Games & Baby')
        Category.objects.create(name='Board Games', parent=main)
        Category.objects.create(name='Kitchen')
        self.product('Chess', 'Board Games')
        self.product('Rattle', 'Toys, Games & Baby')
        self.product('Pan', 'Kitchen')

        def names(cat):
            res = self.client.get('/api/ecommerce/products/', {'category': cat, 'page_size': 50})
            return sorted(p['name'] for p in res.data['results'])

        self.assertEqual(names('Toys, Games & Baby'), ['Chess', 'Rattle'])
        self.assertEqual(names('Board Games'), ['Chess'])
        self.assertEqual(names('Kitchen'), ['Pan'])

    def test_command_previews_then_applies_once(self):
        Category.objects.create(name='Home & Kitchen', order=3)
        for n in ('Water Bottle', 'Toys', 'Board Games', 'Unlisted'):
            Category.objects.create(name=n)
        self.product('Bottle', 'Water Bottle')
        rows = [('Home & Kitchen', 'Home & Kitchen'), ('Water Bottle', 'Home & Kitchen'),
                ('Toys', 'Toys, Games & Baby'), ('Board Games', 'Toys, Games & Baby'), ('Ghost', 'Toys, Games & Baby')]

        out = self.run_command(rows)
        self.assertIn('Preview only', out)
        self.assertIn('+ create main category "Toys, Games & Baby"', out)
        self.assertIn('skipped: Ghost', out)
        self.assertIn('left as they are: Unlisted', out)
        self.assertFalse(Category.objects.filter(parent__isnull=False).exists())
        self.assertFalse(Category.objects.filter(name='Toys, Games & Baby').exists())

        self.run_command(rows, '--apply')
        tree = {c.name: c.parent.name if c.parent else None for c in Category.objects.select_related('parent')}
        self.assertEqual(tree, {'Home & Kitchen': None, 'Water Bottle': 'Home & Kitchen', 'Toys': 'Toys, Games & Baby',
                                'Board Games': 'Toys, Games & Baby', 'Toys, Games & Baby': None, 'Unlisted': None})
        self.assertEqual(Category.objects.get(name='Toys, Games & Baby').order, 4)
        self.assertEqual(Product.objects.get(name='Bottle').category, 'Water Bottle')

        again = self.run_command(rows, '--apply')
        self.assertIn('0 main categories created, 0 subcategories placed', again)

    def test_command_rejects_a_contradictory_file(self):
        with self.assertRaisesMessage(CommandError, 'two different main categories'):
            self.run_command([('Socks', 'Fashion'), ('Socks', 'Sports')])
        with self.assertRaisesMessage(CommandError, 'is a main category'):
            self.run_command([('Fashion', 'Lifestyle'), ('Socks', 'Fashion')])

    def test_bundled_file_matches_itself(self):
        out = io.StringIO()
        call_command('apply_category_tree', stdout=out)
        self.assertIn('Main categories: 16 (16 new)', out.getvalue())
