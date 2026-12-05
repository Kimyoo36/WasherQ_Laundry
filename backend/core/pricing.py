"""Pricing helpers shared by the data migration and tests.
Washers RM 5.00 / Dryers RM 6.00."""
from decimal import Decimal


def update_fees(apps, schema_editor):
    Machine = apps.get_model('core', 'Machine') if apps else __import__(
        'core.models', fromlist=['Machine']).Machine
    Machine.objects.filter(machine_type='washer').update(fee_rm=Decimal('5.00'))
    Machine.objects.filter(machine_type='dryer').update(fee_rm=Decimal('6.00'))


def restore_fees(apps, schema_editor):
    Machine = apps.get_model('core', 'Machine') if apps else __import__(
        'core.models', fromlist=['Machine']).Machine
    Machine.objects.filter(machine_type='washer').update(fee_rm=Decimal('3.00'))
    Machine.objects.filter(machine_type='dryer').update(fee_rm=Decimal('2.00'))
