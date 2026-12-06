from django.db import migrations
from django.utils import timezone


def restore_machines_and_mark_w4_broken(apps, schema_editor):
    Machine = apps.get_model('core', 'Machine')
    FaultReport = apps.get_model('core', 'FaultReport')
    User = apps.get_model('core', 'User')
    now = timezone.now()

    # Recover any machines stuck Offline (unknown) when no physical MQTT broker is attached
    Machine.objects.filter(status='unknown').update(status='available', heartbeat_at=now)
    Machine.objects.exclude(status='out_of_order').update(heartbeat_at=now)

    # Mark W4 as the 1 broken (out_of_order) machine with an open fault report
    w4 = Machine.objects.filter(code='W4').first()
    if w4:
        w4.status = 'out_of_order'
        w4.current_user = None
        w4.hold_expires_at = None
        w4.cycle_started_at = None
        w4.cycle_ends_at = None
        w4.cycle_finished_at = None
        w4.collect_deadline = None
        w4.save()
        if not FaultReport.objects.filter(machine=w4).exclude(status='resolved').exists():
            owner = User.objects.filter(role='owner').first()
            FaultReport.objects.create(
                machine=w4,
                reported_by=owner,
                kind='leak',
                description='Soap suds overflowing from the washer door mid-cycle. Technician notified.',
                photo='/faults/washer-soap-overflow.png',
                status='open',
            )


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0010_alter_faultreport_kind'),
    ]

    operations = [
        migrations.RunPython(restore_machines_and_mark_w4_broken, migrations.RunPython.noop),
    ]
