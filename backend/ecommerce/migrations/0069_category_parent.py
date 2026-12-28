from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('ecommerce', '0068_vendor_return_policy_pdf'),
    ]

    operations = [
        migrations.AddField(
            model_name='category',
            name='parent',
            field=models.ForeignKey(
                blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL,
                related_name='subcategories', to='ecommerce.category',
                help_text='Main category this one is listed under. Empty for a main category.',
            ),
        ),
    ]
