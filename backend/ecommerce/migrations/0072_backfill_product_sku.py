from django.db import migrations


def copy_sku_from_specifications(apps, schema_editor):
    """Products imported from Shopify kept their SKU only as a "SKU" entry in
    `specifications`. Copy it into the new sku field so inventory uploads can find them."""
    Product = apps.get_model('ecommerce', 'Product')
    batch = []
    for product in Product.objects.filter(sku='').only('id', 'specifications').iterator(chunk_size=1000):
        for spec in product.specifications or []:
            if isinstance(spec, dict) and str(spec.get('name', '')).strip().lower() == 'sku':
                value = str(spec.get('value') or '').strip()[:64]
                if value:
                    product.sku = value
                    batch.append(product)
                break
        if len(batch) >= 500:
            Product.objects.bulk_update(batch, ['sku'])
            batch = []
    if batch:
        Product.objects.bulk_update(batch, ['sku'])


class Migration(migrations.Migration):

    dependencies = [
        ('ecommerce', '0071_inventory_import'),
    ]

    operations = [
        migrations.RunPython(copy_sku_from_specifications, migrations.RunPython.noop),
    ]
