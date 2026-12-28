"""Group categories under main categories from a two-column CSV.

    python manage.py apply_category_tree            # preview only, changes nothing
    python manage.py apply_category_tree --apply    # make the changes

Each row is "category, main category". The category becomes a subcategory of the
main category; a row whose two names are the same marks a main category. Main
categories that don't exist yet are created. Products are not touched: they keep
their category, which is now a subcategory. Running it again changes nothing.
"""
import csv
import os

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from ecommerce.models import Category

DEFAULT_FILE = os.path.join(os.path.dirname(__file__), '..', '..', 'data', 'category_tree.csv')


def read_tree(path):
    """[(category, main category)] from the CSV, with its header skipped."""
    try:
        with open(path, encoding='utf-8-sig', newline='') as f:
            rows = [r for r in csv.reader(f) if r and any(c.strip() for c in r)]
    except OSError as e:
        raise CommandError(f'Could not read {path}: {e}')
    if rows and rows[0][0].strip().lower() in ('category', 'current_category_on_your_site', 'subcategory'):
        rows = rows[1:]
    pairs, seen = [], {}
    for n, row in enumerate(rows, start=2):
        if len(row) < 2 or not row[0].strip() or not row[1].strip():
            raise CommandError(f'Row {n}: needs a category and a main category')
        sub, main = row[0].strip(), row[1].strip()
        if seen.get(sub.lower(), main.lower()) != main.lower():
            raise CommandError(f'Row {n}: "{sub}" is listed under two different main categories')
        seen[sub.lower()] = main.lower()
        pairs.append((sub, main))
    mains = {m.lower() for _, m in pairs}
    for sub, main in pairs:
        if sub.lower() != main.lower() and sub.lower() in mains:
            raise CommandError(f'"{sub}" is a main category, so it can\'t also be under "{main}"')
    return pairs


class Command(BaseCommand):
    help = 'Group categories under main categories from a CSV (preview unless --apply).'

    def add_arguments(self, parser):
        parser.add_argument('csv_file', nargs='?', default=DEFAULT_FILE)
        parser.add_argument('--apply', action='store_true', help='Make the changes (without it, only a preview is shown).')

    def handle(self, *args, csv_file, apply, **options):
        pairs = read_tree(csv_file)
        by_name = {c.name.lower(): c for c in Category.objects.all()}
        next_order = max([c.order for c in by_name.values()] + [0]) + 1

        create, make_main, move, unchanged, missing = [], [], [], 0, []
        main_names = list(dict.fromkeys(m for _, m in pairs))
        for main in main_names:
            cat = by_name.get(main.lower())
            if cat is None:
                create.append(main)
            elif cat.parent_id is not None:
                make_main.append(cat)
        for sub, main in pairs:
            if sub.lower() == main.lower():
                continue
            cat = by_name.get(sub.lower())
            if cat is None:
                missing.append(sub)
                continue
            parent = by_name.get(main.lower())
            if parent is not None and cat.parent_id == parent.id:
                unchanged += 1
            else:
                move.append((cat, main))
        listed = {s.lower() for s, _ in pairs} | {m.lower() for m in main_names}
        untouched = sorted(c.name for c in by_name.values() if c.name.lower() not in listed)

        out = self.stdout.write
        out(f'Main categories: {len(main_names)} ({len(create)} new)')
        for name in create:
            out(f'  + create main category "{name}"')
        for cat in make_main:
            out(f'  * "{cat.name}" becomes a main category again')
        out(f'Subcategories to place: {len(move)}  (already in place: {unchanged})')
        for cat, main in move:
            out(f'  - "{cat.name}" -> under "{main}"')
        if missing:
            out(self.style.WARNING(f'Not found on the site, skipped: {", ".join(missing)}'))
        if untouched:
            out(f'Not in the file, left as they are: {", ".join(untouched)}')

        if not apply:
            out(self.style.WARNING('Preview only: nothing was changed. Run again with --apply to make these changes.'))
            return
        with transaction.atomic():
            for i, name in enumerate(create):
                by_name[name.lower()] = Category.objects.create(name=name, order=next_order + i)
            for cat in make_main:
                cat.parent = None
                cat.save(update_fields=['parent'])
            for cat, main in move:
                cat.parent = by_name[main.lower()]
                cat.save(update_fields=['parent'])
        out(self.style.SUCCESS(f'Done: {len(create)} main categories created, {len(move)} subcategories placed.'))
