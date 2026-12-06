"""Initialize a CLEAN production database: 0 students/crew, 1 Owner admin
from the environment, and 10 available machines. Wipes all demo data.

Usage:
    python manage.py init_production                 # ADMIN_EMAIL/ADMIN_PASSWORD from env
    python manage.py init_production --password X    # explicit password (local prep)
"""
import os
import secrets
import string
from decimal import Decimal

from django.core.management.base import BaseCommand, CommandError
from django.contrib.sessions.models import Session
from django.utils import timezone


class Command(BaseCommand):
    help = 'Reset the database for production: 1 owner account + 10 clean machines, no demo data.'

    def add_arguments(self, parser):
        parser.add_argument('--password', type=str, default=None,
                            help='Admin password (overrides ADMIN_PASSWORD env).')
        parser.add_argument('--if-empty', action='store_true', default=False,
                            help='Only initialize when no users or machines exist yet (safe for deploy build commands).')

    def handle(self, *args, **options):
        from core.models import (User, Machine, UsageRecord, Payment, Penalty,
                                 Voucher, FaultReport, QueueEntry, Notification,
                                 WalletTransaction, PushSubscription,
                                 HoldingBasketItem, Feedback, LoginActivity, AuditLog)

        if options.get('if_empty') and (User.objects.exists() or Machine.objects.exists()):
            self.stdout.write('Database already initialized (--if-empty skipped).')
            return

        now = timezone.now()

        # ---- 1. wipe all demo/transactional data ----
        wiped = {
            'sessions': Session.objects.all().delete()[0],
            'usage records': UsageRecord.objects.all().delete()[0],
            'payments': Payment.objects.all().delete()[0],
            'penalties': Penalty.objects.all().delete()[0],
            'vouchers': Voucher.objects.all().delete()[0],
            'fault reports': FaultReport.objects.all().delete()[0],
            'queue entries': QueueEntry.objects.all().delete()[0],
            'notifications': Notification.objects.all().delete()[0],
            'wallet transactions': WalletTransaction.objects.all().delete()[0],
            'push subscriptions': PushSubscription.objects.all().delete()[0],
            'holding basket items': HoldingBasketItem.objects.all().delete()[0],
            'feedback': Feedback.objects.all().delete()[0],
            'login activity': LoginActivity.objects.all().delete()[0],
            'audit log': AuditLog.objects.all().delete()[0],
        }
        # every non-owner user (students, demo bots, demo crew) is removed
        wiped['non-owner users'] = User.objects.exclude(role=User.Role.OWNER).delete()[0]

        # leftover uploaded fault photos
        from django.conf import settings
        import glob
        media_files = glob.glob(os.path.join(str(settings.MEDIA_ROOT), 'faults', '*'))
        for f in media_files:
            try:
                os.remove(f)
            except OSError:
                pass

        # ---- 2. exactly one Owner admin ----
        admin_email = (os.environ.get('ADMIN_EMAIL')
                       or 'admin@washerq.app').strip().lower()
        password = options.get('password') or os.environ.get('ADMIN_PASSWORD')
        generated = False
        if not password:
            # local prep without env: generate a strong one and TELL the operator
            alphabet = string.ascii_letters + string.digits
            password = ''.join(secrets.choice(alphabet) for _ in range(16))
            generated = True

        owner = User.objects.filter(username=admin_email).first()
        if owner:
            owner.role = User.Role.OWNER
            owner.first_name = 'Admin'
            owner.is_staff = True
            owner.is_superuser = True
            owner.is_suspended = False
        else:
            owner = User(username=admin_email, email=admin_email,
                         role=User.Role.OWNER, first_name='Admin',
                         is_staff=True, is_superuser=True)
        owner.set_password(password)
        owner.save()
        # any OTHER owner accounts are removed so there is exactly one admin
        User.objects.filter(role=User.Role.OWNER).exclude(pk=owner.pk).delete()

        # ---- 3. ten machines (9 available + W4 out of order) ----
        for i in range(1, 6):
            status = Machine.Status.OUT_OF_ORDER if i == 4 else Machine.Status.AVAILABLE
            Machine.objects.update_or_create(
                code=f'W{i}',
                defaults=dict(machine_type=Machine.Type.WASHER, cycle_minutes=45,
                              fee_rm=Decimal('5.00'), status=status,
                              current_user=None, hold_expires_at=None,
                              cycle_started_at=None, cycle_ends_at=None,
                              cycle_finished_at=None, collect_deadline=None,
                              heartbeat_at=now, demo_offline=False),
            )
        w4 = Machine.objects.get(code='W4')
        FaultReport.objects.create(
            machine=w4,
            reported_by=owner,
            kind=FaultReport.Kind.LEAK,
            description='Soap suds overflowing from the washer door mid-cycle. Technician notified.',
            photo='/faults/washer-soap-overflow.png',
            status=FaultReport.Status.OPEN,
        )
        for i in range(1, 6):
            Machine.objects.update_or_create(
                code=f'D{i}',
                defaults=dict(machine_type=Machine.Type.DRYER, cycle_minutes=35,
                              fee_rm=Decimal('6.00'), status=Machine.Status.AVAILABLE,
                              current_user=None, hold_expires_at=None,
                              cycle_started_at=None, cycle_ends_at=None,
                              cycle_finished_at=None, collect_deadline=None,
                              heartbeat_at=now, demo_offline=False),
            )

        # remove any machine outside the canonical W1-W5 / D1-D5 set
        from django.db.models import Q
        canonical = [f'W{i}' for i in range(1, 6)] + [f'D{i}' for i in range(1, 6)]
        Machine.objects.exclude(code__in=canonical).delete()

        # ---- report ----
        self.stdout.write(self.style.SUCCESS('Production database initialized.'))
        self.stdout.write('  Users: %d (owner only) | students: %d | crew: %d' % (
            User.objects.count(),
            User.objects.filter(role=User.Role.STUDENT).count(),
            User.objects.filter(role=User.Role.CREW).count()))
        self.stdout.write('  Machines: %d available of %d' % (
            Machine.objects.filter(status=Machine.Status.AVAILABLE).count(),
            Machine.objects.count()))
        self.stdout.write('  Admin: %s' % admin_email)
        self.stdout.write('  Cleaned: ' + ', '.join(f'{k} ({v})' for k, v in wiped.items() if v))
        if media_files:
            self.stdout.write('  Removed %d leftover upload file(s).' % len(media_files))
        if generated:
            self.stdout.write(self.style.WARNING(
                '\n  ADMIN_PASSWORD was not set. Generated password: %s\n'
                '  CHANGE IT IMMEDIATELY after first login (or re-run with\n'
                '  ADMIN_PASSWORD in the environment / --password).' % password))
