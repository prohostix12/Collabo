from django.db import migrations, models

# Without the final full stop, so the one after "Inc" stays: "... LLP. All rights reserved."
OLD_NAMES = ('CollaboCart Marketplace Inc', 'Collabo Marketplace Inc')
NEW_NAME = 'COLLABO E COM LLP'


def use_llp_name(apps, schema_editor):
    """The company's registered name is COLLABO E COM LLP; update a saved copyright
    text that still names the old placeholder company. Other wording is left alone."""
    StoreSettings = apps.get_model('ecommerce', 'StoreSettings')
    for row in StoreSettings.objects.all():
        text = row.copyright_text or ''
        new = text
        for old in OLD_NAMES:
            new = new.replace(old, NEW_NAME)
        if new != text:
            row.copyright_text = new
            row.save(update_fields=['copyright_text'])


class Migration(migrations.Migration):

    dependencies = [
        ('ecommerce', '0074_storesettings_korean_product_ids'),
    ]

    operations = [
        migrations.AlterField(
            model_name='storesettings',
            name='copyright_text',
            field=models.CharField(default='© 2026 COLLABO E COM LLP. All rights reserved.', max_length=200),
        ),
        migrations.RunPython(use_llp_name, migrations.RunPython.noop),
    ]
