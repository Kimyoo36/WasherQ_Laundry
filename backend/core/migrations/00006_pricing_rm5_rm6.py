from django.db import migrations

from core.migrations._pricing_helpers import update_fees, restore_fees


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0005_usagerecord_combo_dryer_user_wallet_balance_and_more'),
    ]

    operations = [
        migrations.RunPython(update_fees, restore_fees),
    ]
