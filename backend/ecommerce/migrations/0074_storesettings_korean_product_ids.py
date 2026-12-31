from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('ecommerce', '0073_inventory_import_not_found_rows'),
    ]

    operations = [
        migrations.AddField(
            model_name='storesettings',
            name='korean_product_ids',
            field=models.JSONField(blank=True, default=list, help_text='Products the admin picked for the Korean Favorites section, in display order (up to 24). They come first; products found by searching "korean" follow.'),
        ),
    ]
