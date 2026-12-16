from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('accounts', '0038_user_date_of_birth'),
    ]

    operations = [
        migrations.AddField(
            model_name='sellerprofile',
            name='store_visible',
            field=models.BooleanField(db_default=True, default=True, help_text='Seller switch: show the public storefront page at /store/<slug>'),
        ),
    ]
