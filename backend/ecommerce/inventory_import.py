"""Inventory file upload.

Updates stock, SKU, HS code, country of origin, location and bin of products that
already exist, from an inventory sheet: a Shopify inventory export, or any .csv/.xlsx
with the same column names. Products are never created here; that is the catalog
bulk upload's job.

How a line finds its product (only among products the uploader may manage):
  1. the SKU matches a variant's SKU, or else a product's SKU;
  2. otherwise the Title matches the product name exactly (ignoring case). For a
     product with variants, the Option values must also match one variant.
A line matching more than one product is skipped rather than guessed.

Every line, including the ones that found nothing, is saved as an
InventoryImportChange with the old and new value of each changed field. A line that
found no product also keeps its whole row from the file, so the products missing from
the catalog can be downloaded (from the preview, or later from the upload history). Stock changes
also go into InventoryMovement like any other stock change. Admins see every upload;
a seller sees their own.
"""
import csv
import io
import json
import os
import re
import time
import uuid
from collections import Counter

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import generics, permissions, serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from accounts.rbac import user_has_any_permission
from .models import InventoryImport, InventoryImportChange, InventoryMovement, Product, ProductVariant
from .views import IMPORT_DIR, MAX_IMPORT_BYTES, MAX_IMPORT_MB, _read_upload_rows, _report_file_name, _report_now, _report_xlsx, _unpack_upload

MAX_ROWS = 20000
DEFAULT_BATCH = 500
MAX_BATCH = 1000
EDIT_PERMS = ('inventory.edit', 'inventory.manage', 'products.edit', 'products.manage')
VIEW_PERMS = ('inventory.view', 'inventory.manage', 'products.view', 'products.manage', 'audit_logs.view')

SKU_COLUMNS = ('SKU', 'Variant SKU')
TITLE_COLUMNS = ('Title', 'Product Name', 'Name')
# The first of these with a value is the new stock. Shopify's "Available" is what can
# still be sold (on hand minus units already ordered), which is what Collabo's stock means.
STOCK_COLUMNS = ('On hand (new)', 'Available (not editable)', 'Available', 'On hand (current)', 'Stock', 'Quantity')
# (field, file columns, max length). A blank cell leaves the field as it is.
CODE_FIELDS = (
    ('hs_code', ('HS Code', 'HSN Code', 'HSN'), 20),
    ('country_of_origin', ('COO', 'Country of Origin'), 60),
    ('stock_location', ('Location',), 100),
    ('bin_name', ('Bin name', 'Bin'), 100),
)
FIELD_LABELS = {
    'stock': 'Stock', 'sku': 'SKU', 'hs_code': 'HS Code', 'country_of_origin': 'Country of Origin',
    'stock_location': 'Location', 'bin_name': 'Bin',
}
KEPT_COLUMNS = {c.lower() for c in (
    *SKU_COLUMNS, *TITLE_COLUMNS, *STOCK_COLUMNS, 'Source File',
    'Option1 Value', 'Option2 Value', 'Option3 Value',
    *(col for _, cols, _ in CODE_FIELDS for col in cols),
)}


def _can_upload(user):
    return user.user_type == 'seller' or user_has_any_permission(user, EDIT_PERMS)


def _is_admin(user):
    return user_has_any_permission(user, EDIT_PERMS + VIEW_PERMS)


def _cell(row, *names):
    for n in names:
        v = str(row.get(n.lower()) or '').strip()
        if v:
            return v
    return ''


def _stock_from(row):
    """(new stock, column it came from), or (None, '') when the line has no stock."""
    for col in STOCK_COLUMNS:
        raw = _cell(row, col)
        if raw:
            try:
                return max(0, int(float(raw.replace(',', '')))), col
            except ValueError:
                return 'bad', col
    return None, ''


def _options(row):
    vals = (_cell(row, f'Option{i} Value') for i in (1, 2, 3))
    return {v.lower() for v in vals if v and v.lower() != 'default title'}


# ---------------------------------------------------------------- storage between requests

def _upload_path(user, upload_id):
    if not re.fullmatch(r'[0-9a-f]{32}', upload_id or ''):
        return None
    return os.path.join(IMPORT_DIR, f'inv-{user.id}-{upload_id}.json')


def _store(user, file_name, rows, columns=(), whole=None):
    os.makedirs(IMPORT_DIR, exist_ok=True)
    cutoff = time.time() - 24 * 3600
    for name in os.listdir(IMPORT_DIR):
        path = os.path.join(IMPORT_DIR, name)
        try:
            if os.path.getmtime(path) < cutoff:
                os.remove(path)
        except OSError:
            pass
    upload_id = uuid.uuid4().hex
    with open(_upload_path(user, upload_id), 'w', encoding='utf-8') as f:
        json.dump({'file_name': file_name, 'rows': rows, 'columns': list(columns), 'whole': whole or {}}, f)
    return upload_id


def _load(user, upload_id):
    """The stored preview of one file, or None when it has expired."""
    path = _upload_path(user, upload_id)
    if not (path and os.path.exists(path)):
        return None, None
    with open(path, encoding='utf-8') as fh:
        return path, json.load(fh)


def _parse(upload):
    """(lines, columns, whole). lines is [(line number, row with lower-case keys)] for the
    lines that hold something; whole maps each of those line numbers (as text) to the
    line as it is in the file: its non-empty cells under the file's own column names."""
    header, rows = _read_upload_rows(upload)
    names = {h.lower() for h in header}
    if not names & {c.lower() for c in SKU_COLUMNS} and not names & {c.lower() for c in TITLE_COLUMNS}:
        raise ValueError('The file needs a SKU or a Title column. Upload the inventory export, not the product file.')
    out, whole = [], {}
    for i, r in enumerate(rows, start=2):
        row = {k.lower(): str(v).strip() for k, v in r.items() if k and k.lower() in KEPT_COLUMNS and str(v or '').strip()}
        if _cell(row, *SKU_COLUMNS) or _cell(row, *TITLE_COLUMNS):
            out.append([i, row])
            whole[str(i)] = {k: str(v).strip() for k, v in r.items() if k and str(v or '').strip()}
        if len(out) > MAX_ROWS:
            raise ValueError(f'The file has more than {MAX_ROWS:,} lines. Split it into smaller files.')
    return out, [h for h in header if h], whole


# ---------------------------------------------------------------- matching

PRODUCT_FIELDS = ('id', 'name', 'sku', 'stock', 'hs_code', 'country_of_origin', 'stock_location', 'bin_name', 'seller')
VARIANT_FIELDS = ('id', 'product', 'seller', 'sku', 'stock', 'attributes', 'hs_code', 'country_of_origin',
                  'stock_location', 'bin_name')


class _Lookups:
    """Products and variants the lines of one batch can match, read in a few queries."""

    def __init__(self, user, rows):
        products = Product.objects.all() if _is_admin(user) else Product.objects.filter(seller=user)
        variants = ProductVariant.objects.filter(product__in=products)
        raw_skus = {_cell(r, *SKU_COLUMNS) for _, r in rows} - {''}
        raw_titles = {_cell(r, *TITLE_COLUMNS) for _, r in rows} - {''}
        skus = {s.lower() for s in raw_skus}
        # Plain IN lookups (the SKU one uses its index). Lower() on both columns made the
        # database scan every product for every batch. The upper/lower forms cover
        # files that change the case of a SKU or name.
        sku_keys = raw_skus | skus | {s.upper() for s in raw_skus}
        title_keys = raw_titles | {t.lower() for t in raw_titles} | {t.title() for t in raw_titles}

        self.products, self.by_sku, self.by_title = {}, {}, {}
        found = list(products.filter(sku__in=sku_keys).only(*PRODUCT_FIELDS))
        found += list(products.filter(name__in=title_keys).exclude(sku__in=sku_keys).only(*PRODUCT_FIELDS))
        # Products whose SKU is still only written in their specifications.
        spec_only = []
        for p in products.filter(sku='').exclude(specifications=[]).only(*PRODUCT_FIELDS, 'specifications'):
            for s in p.specifications or []:
                if isinstance(s, dict) and str(s.get('name', '')).strip().lower() == 'sku':
                    v = str(s.get('value') or '').strip().lower()
                    if v in skus:
                        spec_only.append((v, p))
                    break
        ids = {p.id for p in found} | {p.id for _, p in spec_only}
        has_variants = set(ProductVariant.objects.filter(product_id__in=ids).values_list('product_id', flat=True).distinct())
        for p in found:
            if p.id in self.products:
                continue
            p.n_variants = p.id in has_variants
            self.products[p.id] = p
            if p.sku:
                self.by_sku.setdefault(p.sku.lower(), []).append(p)
            self.by_title.setdefault(p.name.strip().lower(), []).append(p)
        for v, p in spec_only:
            p.n_variants = p.id in has_variants
            if p.id not in self.products:
                self.products[p.id] = p
                self.by_title.setdefault(p.name.strip().lower(), []).append(p)
            if p not in self.by_sku.get(v, []):
                self.by_sku.setdefault(v, []).append(self.products[p.id])

        self.variant_by_sku, self.variants_of = {}, {}
        with_variants = [pid for pid, p in self.products.items() if p.n_variants]
        for v in variants.filter(Q(sku__in=sku_keys) | Q(product_id__in=with_variants)).only(*VARIANT_FIELDS):
            if v.sku.lower() in skus:
                self.variant_by_sku.setdefault(v.sku.lower(), []).append(v)
            self.variants_of.setdefault(v.product_id, []).append(v)
        self.variant_products = {p.id: p for p in Product.objects.filter(
            id__in={v.product_id for vs in self.variant_by_sku.values() for v in vs}).only('id', 'name')}

    def match(self, row):
        """{'kind': 'product'|'variant', 'obj', 'matched_by', 'name'} or {'status', 'message'}."""
        sku, title = _cell(row, *SKU_COLUMNS), _cell(row, *TITLE_COLUMNS)
        if sku:
            vs = self.variant_by_sku.get(sku.lower(), [])
            if len(vs) > 1:
                return {'status': 'skipped', 'message': f'SKU is used by {len(vs)} variants of different sellers'}
            if vs:
                v = vs[0]
                return {'kind': 'variant', 'obj': v, 'matched_by': 'sku', 'name': self.variant_products[v.product_id].name}
            ps = self.by_sku.get(sku.lower(), [])
            if len(ps) > 1:
                return {'status': 'skipped', 'message': f'{len(ps)} products have this SKU. Fix the duplicates first.'}
            if ps:
                return self._product_or_variant(ps[0], row, 'sku')
        if title:
            ps = self.by_title.get(title.lower(), [])
            if len(ps) > 1:
                return {'status': 'skipped', 'message': f'{len(ps)} products have this name. Give them SKUs to tell them apart.'}
            if ps:
                return self._product_or_variant(ps[0], row, 'title')
        return {'status': 'not_found', 'message': 'No product with this SKU or name. Upload it in the product bulk upload first.'}

    def _product_or_variant(self, p, row, matched_by):
        target = None
        if not p.n_variants:
            target = {'kind': 'product', 'obj': p, 'matched_by': matched_by, 'name': p.name}
        else:
            wanted = _options(row)
            for v in (self.variants_of.get(p.id, []) if wanted else []):
                if {str(x).strip().lower() for x in (v.attributes or {}).values()} == wanted:
                    target = {'kind': 'variant', 'obj': v, 'matched_by': matched_by, 'name': p.name}
                    break
        if target:
            # Products can share a name (e.g. "Floor Mat" No.3 and No.4). A name match must
            # never give a product that already has its own SKU another line's SKU.
            sku, own = _cell(row, *SKU_COLUMNS), target['obj'].sku
            if matched_by == 'title' and sku and own and own.lower() != sku.lower():
                return {'status': 'not_found', 'message': f'No product has this SKU. Product #{p.id} has the same name but its own SKU ({own}), so it was left alone.'}
            return target
        return {'status': 'skipped', 'message': 'This product has variants and no variant matches this line. Use the variant SKU.'}


def _diff(row, obj):
    """(changes, problem). changes is {field: {'old', 'new'}} for fields that differ."""
    changes = {}
    new_stock, col = _stock_from(row)
    if new_stock == 'bad':
        return {}, f'Stock in "{col}" is not a number'
    if new_stock is not None and new_stock != obj.stock:
        changes['stock'] = {'old': obj.stock, 'new': new_stock, 'column': col}
    sku = _cell(row, *SKU_COLUMNS)[:64]
    if sku and sku != obj.sku:
        changes['sku'] = {'old': obj.sku, 'new': sku}
    for field, cols, size in CODE_FIELDS:
        v = _cell(row, *cols)[:size]
        if v and v != (getattr(obj, field) or ''):
            changes[field] = {'old': getattr(obj, field) or '', 'new': v}
    return changes, ''


def _plan(lk, line, row, seen):
    """seen maps (kind, id) to the line that already matched it in this file."""
    m = lk.match(row)
    base = {'row_number': line, 'source_file': _cell(row, 'Source File')[:120], 'sku': _cell(row, *SKU_COLUMNS)[:64],
            'product_name': (m.get('name') or _cell(row, *TITLE_COLUMNS))[:255], 'matched_by': m.get('matched_by', '')}
    if 'status' in m:
        return {**base, 'status': m['status'], 'message': m['message'], 'changes': {}}
    obj = m['obj']
    base.update(kind=m['kind'], id=obj.id, product_id=obj.product_id if m['kind'] == 'variant' else obj.id)
    key = (m['kind'], obj.id)
    if key in seen:
        return {**base, 'status': 'skipped', 'changes': {},
                'message': f'Line {seen[key]} of this file already matched this product; only the first line is used.'}
    seen[key] = line
    changes, problem = _diff(row, obj)
    if problem:
        return {**base, 'status': 'skipped', 'message': problem, 'changes': {}}
    return {**base, 'status': 'updated' if changes else 'unchanged', 'message': '', 'changes': changes}


def _public(plan):
    return {k: v for k, v in plan.items() if k not in ('kind',)}


def _sample(plans, limit=300):
    """Preview lines worth showing: changes first, then the lines that did nothing."""
    order = {'updated': 0, 'skipped': 1, 'not_found': 2, 'unchanged': 3}
    picked = sorted(plans, key=lambda p: order[p['status']])[:limit]
    return [_public(p) for p in sorted(picked, key=lambda p: p['row_number'])]


def _counts(plans):
    c = {'updated': 0, 'unchanged': 0, 'not_found': 0, 'skipped': 0}
    for p in plans:
        c[p['status']] += 1
    fields = {}
    for p in plans:
        for f in p['changes']:
            fields[f] = fields.get(f, 0) + 1
    return c, fields


# ---------------------------------------------------------------- applying

def _set_spec_sku(specs, sku):
    specs = [dict(s) if isinstance(s, dict) else s for s in (specs or [])]
    for s in specs:
        if isinstance(s, dict) and str(s.get('name', '')).strip().lower() == 'sku':
            s['value'] = sku
            return specs
    return specs + [{'name': 'SKU', 'value': sku}]


def _seen_in(imp):
    """Products earlier batches of this upload already matched."""
    seen = {}
    for line, pid, vid in InventoryImportChange.objects.filter(upload=imp, product__isnull=False).values_list(
            'row_number', 'product_id', 'variant_id'):
        seen[('variant', vid) if vid else ('product', pid)] = line
    return seen


def _apply(user, imp, lk, batch, whole=None):
    seen = _seen_in(imp)
    plans = [_plan(lk, line, row, seen) for line, row in batch]
    product_ids = [p['id'] for p in plans if p.get('kind') == 'product' and p['status'] == 'updated']
    variant_ids = [p['id'] for p in plans if p.get('kind') == 'variant' and p['status'] == 'updated']
    rows_by_line = {line: row for line, row in batch}
    movements, records = [], []
    now = timezone.now()
    with transaction.atomic():
        # Lock and re-read, so a sale made since the preview is not overwritten blindly.
        locked_p = {p.id: p for p in Product.objects.select_for_update().filter(id__in=product_ids).only(
            *PRODUCT_FIELDS, 'specifications')}
        locked_v = {v.id: v for v in ProductVariant.objects.select_for_update().filter(id__in=variant_ids)}
        for plan in plans:
            if plan['status'] == 'updated':
                obj = (locked_p if plan['kind'] == 'product' else locked_v).get(plan['id'])
                if obj is None:
                    plan.update(status='skipped', message='The product was deleted during the upload', changes={})
                else:
                    changes, _ = _diff(rows_by_line[plan['row_number']], obj)
                    plan['changes'] = changes
                    if not changes:
                        plan['status'] = 'unchanged'
                    elif not _save(obj, plan, changes, now):
                        plan.update(status='skipped', changes={},
                                    message=f'SKU {changes["sku"]["new"]} is already used by another variant')
                    else:
                        if 'stock' in changes:
                            movements.append(InventoryMovement(
                                product_id=plan['product_id'],
                                variant_id=obj.id if plan['kind'] == 'variant' else None,
                                change=changes['stock']['new'] - changes['stock']['old'],
                                resulting_stock=changes['stock']['new'], reason='inventory_import', actor=user,
                                note=f'Inventory upload #{imp.id}, line {plan["row_number"]}'[:255]))
            records.append(InventoryImportChange(
                upload=imp, row_number=plan['row_number'], source_file=plan['source_file'],
                product_id=plan.get('product_id') if plan.get('kind') else None,
                variant_id=plan['id'] if plan.get('kind') == 'variant' else None,
                product_name=plan['product_name'], sku=plan['sku'], matched_by=plan['matched_by'],
                status=plan['status'], changes=plan['changes'], message=plan['message'][:255],
                row_data=_row_data(plan, rows_by_line, whole) if plan['status'] == 'not_found' else {}))
        InventoryMovement.objects.bulk_create(movements)
        InventoryImportChange.objects.bulk_create(records, batch_size=500)
        counts, _ = _counts(plans)
        imp.total_rows += len(plans)
        imp.updated_count += counts['updated']
        imp.unchanged_count += counts['unchanged']
        imp.not_found_count += counts['not_found']
        imp.skipped_count += counts['skipped']
        cols = {p['changes']['stock']['column'] for p in plans if 'stock' in p['changes']}
        if cols and not imp.stock_column:
            imp.stock_column = ', '.join(sorted(cols))[:40]
        imp.save()
    return plans


def _row_data(plan, rows_by_line, whole):
    """The line as it was in the file. Files previewed before whole rows were kept only
    have the columns the upload reads."""
    line = plan['row_number']
    return (whole or {}).get(str(line)) or rows_by_line.get(line) or {}


def _save(obj, plan, changes, now):
    values = {f: c['new'] for f, c in changes.items()}
    if plan['kind'] == 'variant':
        for f, v in values.items():
            setattr(obj, f, v)
        try:
            with transaction.atomic():
                obj.save()  # also refreshes the product's total stock
        except IntegrityError:  # the new SKU belongs to another of the seller's variants
            return False
        return True
    if 'sku' in values:
        values['specifications'] = _set_spec_sku(obj.specifications, values['sku'])
    Product.objects.filter(pk=obj.pk).update(**values, updated_at=now)
    return True


# ---------------------------------------------------------------- endpoints

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def import_inventory(request):
    """
    Step 1, preview: multipart 'file' (+ dry_run=true). Checks every line, saves
    nothing, and returns what would change plus an upload_id.
    Step 2, apply: {upload_id, offset, limit, import_id}. Applies that slice of the
    previewed file. The first call (offset 0) opens the upload record and returns its
    import_id; send it back with the later slices. next_offset is null after the last.
    """
    user = request.user
    if not _can_upload(user):
        return Response({'error': 'Only sellers or inventory admins can upload inventory'}, status=status.HTTP_403_FORBIDDEN)

    upload_id = str(request.data.get('upload_id', '')).strip()
    if not upload_id:
        try:
            f = _unpack_upload(request.FILES.get('file'))
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        if not f:
            return Response({'error': 'Choose the inventory file to upload.'}, status=status.HTTP_400_BAD_REQUEST)
        if not f.name.lower().endswith(('.csv', '.xlsx')):
            return Response({'error': 'Upload a .csv or .xlsx file'}, status=status.HTTP_400_BAD_REQUEST)
        if f.size > MAX_IMPORT_BYTES:
            return Response({'error': f'File is too large (max {MAX_IMPORT_MB} MB). Split it into smaller files.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            rows, columns, whole = _parse(f)
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        if not rows:
            return Response({'error': 'The file has no inventory lines.'}, status=status.HTTP_400_BAD_REQUEST)
        plans, seen = [], {}
        for i in range(0, len(rows), 2000):
            chunk = rows[i:i + 2000]
            lk = _Lookups(user, chunk)  # once per chunk, not once per line
            plans.extend(_plan(lk, line, row, seen) for line, row in chunk)
        counts, fields = _counts(plans)
        # Kept even when nothing will update, so the lines that found no product can
        # still be downloaded (check_id). upload_id is only given when there is
        # something to apply.
        check_id = _store(user, f.name, rows, columns, whole)
        return Response({
            'dry_run': True, 'file_name': f.name, 'total_rows': len(rows), **counts,
            'field_counts': fields, 'items': _sample(plans),
            'upload_id': check_id if counts['updated'] else None, 'check_id': check_id,
            'batch_size': DEFAULT_BATCH,
        })

    path, saved = _load(user, upload_id)
    if saved is None:
        return Response({'error': 'This upload has expired. Choose the file and preview it again.'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        offset = max(0, int(request.data.get('offset', 0)))
        limit = max(1, min(int(request.data.get('limit', DEFAULT_BATCH)), MAX_BATCH))
    except (TypeError, ValueError):
        return Response({'error': 'offset and limit must be whole numbers'}, status=status.HTTP_400_BAD_REQUEST)
    rows = saved['rows']

    import_id = request.data.get('import_id')
    if import_id:
        imp = InventoryImport.objects.filter(pk=import_id, uploaded_by=user, status='running').first()
        if not imp:
            return Response({'error': 'Upload record not found'}, status=status.HTTP_400_BAD_REQUEST)
    elif offset == 0:
        imp = InventoryImport.objects.create(uploaded_by=user, file_name=saved.get('file_name', '')[:255],
                                             file_columns=saved.get('columns') or [])
    else:
        return Response({'error': 'import_id is required after the first batch'}, status=status.HTTP_400_BAD_REQUEST)

    batch = rows[offset:offset + limit]
    plans = _apply(user, imp, _Lookups(user, batch), batch, saved.get('whole')) if batch else []
    next_offset = offset + limit if offset + limit < len(rows) else None
    if next_offset is None:
        imp.status, imp.finished_at = 'completed', timezone.now()
        imp.save(update_fields=['status', 'finished_at'])
        try:
            os.remove(path)
        except OSError:
            pass
    counts, fields = _counts(plans)
    return Response({
        'dry_run': False, 'import_id': imp.id, 'total_rows': len(rows), 'offset': offset,
        'next_offset': next_offset, **counts, 'field_counts': fields,
        'items': [_public(p) for p in plans if p['status'] != 'unchanged'][:100],
    })


class InventoryImportSerializer(serializers.ModelSerializer):
    uploaded_by_username = serializers.ReadOnlyField(source='uploaded_by.username')

    class Meta:
        model = InventoryImport
        fields = ['id', 'uploaded_by', 'uploaded_by_username', 'file_name', 'status', 'stock_column', 'total_rows',
                  'updated_count', 'unchanged_count', 'not_found_count', 'skipped_count', 'created_at', 'finished_at']
        read_only_fields = fields


class InventoryImportChangeSerializer(serializers.ModelSerializer):
    uploaded_by_username = serializers.ReadOnlyField(source='upload.uploaded_by.username')
    file_name = serializers.ReadOnlyField(source='upload.file_name')

    class Meta:
        model = InventoryImportChange
        fields = ['id', 'upload', 'file_name', 'uploaded_by_username', 'row_number', 'source_file', 'product',
                  'variant', 'product_name', 'sku', 'matched_by', 'status', 'changes', 'message', 'created_at']
        read_only_fields = fields


def _visible_imports(user):
    qs = InventoryImport.objects.select_related('uploaded_by')
    return qs if _is_admin(user) else qs.filter(uploaded_by=user)


class InventoryImportListView(generics.ListAPIView):
    """Inventory uploads, newest first: all of them for admins, a seller's own otherwise."""
    serializer_class = InventoryImportSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return _visible_imports(self.request.user)


class InventoryImportChangeListView(generics.ListAPIView):
    """Line-by-line record of inventory uploads. Filters: ?upload=, ?product=,
    ?status=updated|unchanged|not_found|skipped, ?field=stock|sku|..., ?search= (name or SKU)."""
    serializer_class = InventoryImportChangeSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        p = self.request.query_params
        qs = InventoryImportChange.objects.select_related('upload', 'upload__uploaded_by').filter(
            upload__in=_visible_imports(self.request.user))
        if p.get('upload', '').isdigit():
            qs = qs.filter(upload_id=p['upload'])
        if p.get('product', '').isdigit():
            qs = qs.filter(product_id=p['product']).order_by('-created_at', 'row_number')
        if p.get('status') in dict(InventoryImportChange.STATUS_CHOICES):
            qs = qs.filter(status=p['status'])
        if p.get('field') in FIELD_LABELS:
            qs = qs.filter(changes__has_key=p['field'])
        q = p.get('search', '').strip()
        if q:
            qs = qs.filter(Q(product_name__icontains=q) | Q(sku__icontains=q))
        return qs


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def download_inventory_import(request, pk):
    """Every line of one upload as a CSV, one column pair (old/new) per field."""
    imp = _visible_imports(request.user).filter(pk=pk).first()
    if not imp:
        return Response({'error': 'Not found'}, status=status.HTTP_404_NOT_FOUND)
    out = io.StringIO()
    w = csv.writer(out)
    fields = list(FIELD_LABELS)
    w.writerow(['Line', 'Source File', 'Product ID', 'Variant ID', 'Product', 'SKU in file', 'Matched by', 'Result',
                *[f'{FIELD_LABELS[f]} {side}' for f in fields for side in ('before', 'after')], 'Note'])
    labels = dict(InventoryImportChange.STATUS_CHOICES)
    for c in imp.changes.all().iterator(chunk_size=2000):
        cells = []
        for f in fields:
            ch = (c.changes or {}).get(f)
            cells += [ch['old'], ch['new']] if ch else ['', '']
        w.writerow([c.row_number, c.source_file, c.product_id or '', c.variant_id or '', c.product_name, c.sku,
                    c.matched_by, labels.get(c.status, c.status), *cells, c.message])
    who = imp.uploaded_by.username if imp.uploaded_by else 'unknown'
    w.writerow([])
    w.writerow([f'Upload #{imp.id} of {imp.file_name} by {who} on {timezone.localtime(imp.created_at):%Y-%m-%d %H:%M}'])
    resp = HttpResponse(('\ufeff' + out.getvalue()).encode('utf-8'), content_type='text/csv; charset=utf-8')
    resp['Content-Disposition'] = f'attachment; filename="inventory-upload-{imp.id}-changes.csv"'
    return resp


# ---------------------------------------------------------------- lines not in the catalog

def _why_not_found(reason):
    return 'Same name, different SKU' if 'same name but its own SKU' in (reason or '') else 'Not in the catalog'


def _not_found_file(request, columns, lines, file_name, note, summary):
    """The lines that found no product, as a formatted Excel file (or ?output=csv):
    Line, Why, Title, SKU and the full reason first, then the file's own columns."""
    if request.query_params.get('output') == 'csv':
        return _not_found_csv(columns, lines, file_name, note)
    lines = list(lines)
    cols = list(dict.fromkeys(columns))
    for _, _, data in lines:
        cols += [k for k in data if k not in cols]
    title_col = next((c for c in cols if c.lower() in {t.lower() for t in TITLE_COLUMNS}), 'Title')
    sku_col = next((c for c in cols if c.lower() in {t.lower() for t in SKU_COLUMNS}), 'SKU')
    rest = [c for c in cols if c not in (title_col, sku_col)]
    header = ['Line', 'Why', 'Title', 'SKU', 'Reason (details)', *rest]
    rows = [[line, _why_not_found(reason), data.get(title_col, ''), data.get(sku_col, ''), reason, *[data.get(c, '') for c in rest]]
            for line, reason, data in lines]
    why = Counter(_why_not_found(reason) for _, reason, _ in lines)
    now, checked = _report_now()
    content = _report_xlsx(header, rows, summary, why, file_name, checked, title='Inventory upload: products not in the catalog',
                           fixed=5, freeze='D2', numeric={'Line': int})
    resp = HttpResponse(content, content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    resp['Content-Disposition'] = f'attachment; filename="{_report_file_name("not-in-catalog", file_name or "inventory", "", now)}.xlsx"'
    return resp


def _not_found_csv(columns, lines, file_name, note):
    """CSV of the lines that found no product: Line, Reason, then the file's own columns,
    so it can be filled in and used for the product bulk upload."""
    lines = list(lines)
    cols = list(dict.fromkeys(columns))
    for _, _, data in lines:  # columns of rows the header does not list (older uploads)
        cols += [k for k in data if k not in cols]
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(['Line', 'Reason', *cols])
    for line, reason, data in lines:
        w.writerow([line, reason, *[data.get(c, '') for c in cols]])
    w.writerow([])
    w.writerow([note])
    base = re.sub(r'[^A-Za-z0-9._-]+', '-', os.path.splitext(file_name or 'inventory')[0]).strip('-') or 'inventory'
    resp = HttpResponse(('\ufeff' + out.getvalue()).encode('utf-8'), content_type='text/csv; charset=utf-8')
    resp['Content-Disposition'] = f'attachment; filename="not-in-catalog-{base}.csv"'
    return resp


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def download_preview_not_found(request):
    """?check_id= from a preview: the file's lines that match no product, checked again
    now, with every column of the file. Works before (or without) applying the upload."""
    _, saved = _load(request.user, str(request.query_params.get('check_id', '')).strip())
    if saved is None:
        return Response({'error': 'This check has expired. Choose the file and check it again.'}, status=status.HTTP_400_BAD_REQUEST)
    rows, whole, plans, seen = saved['rows'], saved.get('whole') or {}, [], {}
    for i in range(0, len(rows), 2000):
        chunk = rows[i:i + 2000]
        lk = _Lookups(request.user, chunk)
        plans.extend(_plan(lk, line, row, seen) for line, row in chunk)
    rows_by_line = {line: row for line, row in rows}
    missing = [(p['row_number'], p['message'], _row_data(p, rows_by_line, whole)) for p in plans if p['status'] == 'not_found']
    note = f'{len(missing):,} of {len(rows):,} lines of {saved.get("file_name", "the file")} match no product (checked {timezone.localtime():%Y-%m-%d %H:%M})'
    summary = [('Lines in the file', len(rows)), ('Not in the catalog', len(missing))]
    return _not_found_file(request, saved.get('columns') or [], missing, saved.get('file_name', ''), note, summary)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def download_import_not_found(request, pk):
    """The lines of one finished upload that matched no product, with every column of the
    file. Uploads made before whole lines were kept give their Title, SKU and Source File."""
    imp = _visible_imports(request.user).filter(pk=pk).first()
    if not imp:
        return Response({'error': 'Not found'}, status=status.HTTP_404_NOT_FOUND)
    missing = []
    for c in imp.changes.filter(status='not_found').iterator(chunk_size=2000):
        data = c.row_data or {k: v for k, v in (('Source File', c.source_file), ('Title', c.product_name), ('SKU', c.sku)) if v}
        missing.append((c.row_number, c.message, data))
    who = imp.uploaded_by.username if imp.uploaded_by else 'unknown'
    note = f'{len(missing):,} lines of upload #{imp.id} ({imp.file_name}, by {who} on {timezone.localtime(imp.created_at):%Y-%m-%d %H:%M}) matched no product'
    summary = [('Upload', f'#{imp.id} by {who}, {_report_now(imp.created_at)[1]}'),
               ('Lines in the upload', imp.total_rows), ('Not in the catalog', len(missing))]
    return _not_found_file(request, imp.file_columns or [], missing, imp.file_name, note, summary)
