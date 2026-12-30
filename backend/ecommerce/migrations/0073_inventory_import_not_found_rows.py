from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('ecommerce', '0072_backfill_product_sku'),
    ]

    operations = [
        migrations.AddField(
            model_name='inventoryimport',
            name='file_columns',
            field=models.JSONField(blank=True, default=list, help_text="The file's column names, in file order"),
        ),
        migrations.AddField(
            model_name='inventoryimportchange',
            name='row_data',
            field=models.JSONField(blank=True, default=dict, help_text='The whole line as it was in the file, kept for lines that found no product'),
        ),
    ]
