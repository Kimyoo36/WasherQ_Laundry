"""Seed demo data for the Online Laundry UKM system.

Demo users are per the SRS (section 3d): 6 students, 1 owner, 2 crew.
All demo passwords: Demo@1234. Controlled by SHOW_DEMO_ACCOUNTS for the
login panel; the accounts themselves exist so the docs match the demo.
"""
import os
import random
from datetime import timedelta
from decimal import Decimal

from django.core.management.base import BaseCommand
from django.utils import timezone
from django.db import transaction

from core.models import (
    User, Machine, UsageRecord, Payment, Penalty, Voucher,
    FaultReport, LoginActivity,
)
from django.core.mail import send_mail

DEMO_PASSWORD = 'Demo@1234'

STUDENTS = [
    # username, full name, matric, uses_count, demo note
    ('aisyah.rahman@siswa.ukm.edu.my', 'Aisyah Rahman', 'A187001', 0, 'New account'),
    ('daniel.lim@siswa.ukm.edu.my', 'Daniel Lim', 'A187002', 4, 'Active booking on a washer'),
    ('nurul.huda@siswa.ukm.edu.my', 'Nurul Huda', 'A187003', 9, 'Next cycle issues the RM1 voucher'),
    ('farid.hakim@siswa.ukm.edu.my', 'Farid Hakim', 'A187004', 12, 'Has 1 claimed RM1 voucher'),
    ('siti.mariam@siswa.ukm.edu.my', 'Siti Mariam', 'A187005', 7, 'Queued on a dryer at position 2'),
    ('kevin.tan@siswa.ukm.edu.my', 'Kevin Tan', 'A187006', 5, 'Has 1 unpaid RM1 late penalty'),
]
ADMINS = [
    ('owner@onlinelaundry.ukm.edu.my', 'Encik Razak', User.Role.OWNER),
    ('hafiz.crew@onlinelaundry.ukm.edu.my', 'Hafiz Ismail', User.Role.CREW),
    ('rosnah.crew@onlinelaundry.ukm.edu.my', 'Rosnah Yusof', User.Role.CREW),
]


class Command(BaseCommand):
    help = 'Seed the 9 demo users and sample data'

    def handle(self, *args, **options):
        random.seed(20261204)
        now = timezone.now()

        # ---- accounts ----
        owner = User.objects.filter(username=ADMINS[0][0]).first()
        if not owner:
            owner = User.objects.create(
                username=ADMINS[0][0], first_name='Encik', last_name='Razak',
                email=ADMINS[0][0], role=User.Role.OWNER, is_staff=True,
            )
        owner.set_password(DEMO_PASSWORD)
        owner.save()

        crew = {}
        for uname, name, role in ADMINS[1:]:
            u = User.objects.filter(username=uname).first()
            if not u:
                u = User.objects.create(username=uname, first_name=name.split()[0],
                                        last_name=' '.join(name.split()[1:]),
                                        email=uname, role=role)
            u.set_password(DEMO_PASSWORD)
            u.save()
            crew[uname.split('.')[0]] = u

        students = {}
        for uname, name, matric, uses, note in STUDENTS:
            u = User.objects.filter(username=uname).first()
            if not u:
                u = User.objects.create(
                    username=uname, first_name=name.split()[0],
                    last_name=' '.join(name.split()[1:]), email=uname,
                    matric_number=matric, phone=f'01{random.randint(10000000, 99999999)}',
                )
            u.role = User.Role.STUDENT
            u.uses_count = uses
            u.set_password(DEMO_PASSWORD)
            u.save()
            students[matric] = u

        aisyah, daniel, nurul = students['A187001'], students['A187002'], students['A187003']
        farid, siti, kevin = students['A187004'], students['A187005'], students['A187006']

        # demo wallet balances so the Campus Wallet can be tested immediately
        daniel.wallet_balance = Decimal('20.00')
        daniel.save(update_fields=['wallet_balance'])
        farid.wallet_balance = Decimal('10.00')
        farid.save(update_fields=['wallet_balance'])

        # ---- machines ----
        for i in range(1, 6):
            Machine.objects.update_or_create(
                code=f'W{i}',
                defaults=dict(machine_type=Machine.Type.WASHER, cycle_minutes=45,
                              fee_rm=Decimal('5.00'), heartbeat_at=now),
            )
        for i in range(1, 6):
            Machine.objects.update_or_create(
                code=f'D{i}',
                defaults=dict(machine_type=Machine.Type.DRYER, cycle_minutes=35,
                              fee_rm=Decimal('6.00'), heartbeat_at=now),
            )
        machines = {m.code: m for m in Machine.objects.all()}

        # clean board before re-seeding states (all dependent rows too)
        from core.models import Notification, WalletTransaction, HoldingBasketItem
        UsageRecord.objects.all().delete()
        Payment.objects.all().delete()
        Voucher.objects.all().delete()
        Penalty.objects.all().delete()
        Notification.objects.all().delete()
        WalletTransaction.objects.all().delete()
        HoldingBasketItem.objects.all().delete()
        QueueEntry_delete = None
        from core.models import QueueEntry
        QueueEntry.objects.all().delete()

        for m in Machine.objects.all():
            m.status = Machine.Status.AVAILABLE
            m.current_user = None
            m.demo_offline = False
            m.heartbeat_at = now
            m.cycle_started_at = m.cycle_ends_at = None
            m.hold_expires_at = m.cycle_finished_at = m.collect_deadline = None
            m.save()

        # ---- board per the demo notes ----
        # Daniel: active booking (hold) on a washer
        w1 = machines['W1']
        w1.status = Machine.Status.RESERVED
        w1.current_user = daniel
        w1.hold_expires_at = now + timedelta(minutes=9)
        w1.save()

        # background life: two running machines (other students)
        def start(code, u, minutes_in):
            m = machines[code]
            m.status = Machine.Status.IN_USE
            m.current_user = u
            m.cycle_started_at = now - timedelta(minutes=minutes_in)
            m.cycle_ends_at = m.cycle_started_at + timedelta(minutes=m.cycle_minutes)
            m.save()
            UsageRecord.objects.create(user=u, machine=m,
                                       started_at=m.cycle_started_at, fee_rm=m.fee_rm)
        start('W2', nurul, 22)     # Nurul's 10th cycle is running -> voucher on finish
        start('D1', aisyah, 15)

        # Kevin: finished washer, collected late -> unpaid RM1 penalty
        w3 = machines['W3']
        w3.status = Machine.Status.FINISHED
        w3.current_user = kevin
        w3.cycle_started_at = now - timedelta(minutes=75)
        w3.cycle_finished_at = now - timedelta(minutes=30)
        w3.collect_deadline = now - timedelta(minutes=10)   # 20-min grace already passed
        w3.save()
        kev_usage = UsageRecord.objects.create(
            user=kevin, machine=w3, started_at=w3.cycle_started_at,
            ended_at=w3.cycle_finished_at, fee_rm=w3.fee_rm)
        Penalty.objects.create(usage=kev_usage, user=kevin, amount_rm=Decimal('1.00'))

        # ---- fault reports with evidence photos ----
        # clear ALL seeded faults so re-running seed never leaves duplicates
        FaultReport.objects.all().delete()

        # W4: out of order — open fault reported by Siti with a photo
        w4 = machines['W4']
        w4.status = Machine.Status.OUT_OF_ORDER
        w4.save()
        FaultReport.objects.create(
            machine=w4, reported_by=siti, kind=FaultReport.Kind.FAULTY,
            description='Soap suds overflowing from the washer door mid-cycle and '
                        'spilling onto the floor. Please check the detergent drawer and drain.',
            photo='/faults/washer-soap-overflow.png',
            status=FaultReport.Status.OPEN,
        )

        # D4: IoT signal lost (status unknown demo)
        d4 = machines['D4']
        d4.demo_offline = True
        d4.save()

        # Queue demo: only meaningful when every dryer is non-available, otherwise
        # the engine instantly auto-assigns a free dryer and empties the queue (H10).
        # D1 (Aisyah), D3 (Farid) and D5 (Kevin) are IN_USE, D4 is offline, and D2
        # is OUT_OF_ORDER on a fault reported by Daniel with a photo — all five
        # dryers are non-available, so the queue demo (nurul #1, siti #2) holds.
        d2 = machines['D2']
        d2.status = Machine.Status.OUT_OF_ORDER
        d2.save()
        FaultReport.objects.create(
            machine=d2, reported_by=daniel, kind=FaultReport.Kind.FAULTY,
            description='Dryer door latch is broken and will not close properly, '
                        'so the cycle cannot start.',
            photo='/faults/dryer-door-fault.png',
            status=FaultReport.Status.IN_REPAIR, assigned_to=crew['hafiz'],
        )
        start('D5', kevin, 10)
        d3 = machines['D3']
        d3.status = Machine.Status.IN_USE
        d3.current_user = farid
        d3.cycle_started_at = now - timedelta(minutes=5)
        d3.cycle_ends_at = d3.cycle_started_at + timedelta(minutes=d3.cycle_minutes)
        d3.save()
        from core.models import UsageRecord as _UR
        _UR.objects.get_or_create(user=farid, machine=d3, started_at=d3.cycle_started_at,
                                  defaults={'fee_rm': d3.fee_rm})
        QueueEntry.objects.create(machine_type=Machine.Type.DRYER, user=nurul, position=1)
        QueueEntry.objects.create(machine_type=Machine.Type.DRYER, user=siti, position=2)

        # Farid: one claimed (unused) RM1 voucher
        Voucher.objects.create(user=farid, issued_for_use=10,
                               claimed_at=now - timedelta(days=1))

        # ---- usage history (14 days, all demo students) ----
        today0 = timezone.localtime(now).replace(hour=0, minute=0, second=0, microsecond=0)
        washers = [machines[f'W{i}'] for i in (1, 2, 3, 5)]  # W4 is faulty
        dryers = [machines[f'D{i}'] for i in (1, 2, 3, 5)]

        def busy_hour(h):
            morning = 2.7 ** -((h - 11) ** 2 / 8)
            evening = 1.15 * 2.7 ** -((h - 20) ** 2 / 8)
            return max(0.0, morning + evening)

        demo_students = [u for _, _, _, _, _ in [] ] or list(students.values())
        records = []
        for days_ago in range(14, 0, -1):
            day = today0 - timedelta(days=days_ago)
            factor = 0.5 if day.weekday() >= 5 else 1.0
            for h in range(8, 23):
                n = round(busy_hour(h) * factor * (2 + random.random() * 2))
                for _ in range(n):
                    u = random.choice(demo_students)
                    m = random.choice(washers) if random.random() < 0.6 else random.choice(dryers)
                    t = day + timedelta(hours=h, minutes=random.randint(0, 59))
                    records.append(UsageRecord(
                        user=u, machine=m, started_at=t,
                        ended_at=t + timedelta(minutes=m.cycle_minutes),
                        collected_at=t + timedelta(minutes=m.cycle_minutes + random.randint(2, 25)),
                        fee_rm=m.fee_rm,
                    ))
        UsageRecord.objects.bulk_create(records)
        Payment.objects.bulk_create([
            Payment(user=r.user, method=random.choice(['fpx', 'ewallet']),
                    amount_rm=r.fee_rm, status=Payment.Status.SUCCESS,
                    purpose='wash_fee', usage=r)
            for r in records[::2]
        ])

        # Farid's 10th-use voucher trail in history
        farid_usages = sorted(
            [r for r in records if r.user == farid], key=lambda r: r.started_at)
        if len(farid_usages) >= 10:
            tenth = farid_usages[9]
            Voucher.objects.get_or_create(
                user=farid, issued_for_use=10,
                defaults=dict(issued_at=tenth.ended_at or tenth.started_at),
            )

        # a couple of paid penalties in history
        late = [r for r in records if r.collected_at and r.ended_at
                and (r.collected_at - r.ended_at) > timedelta(minutes=20)][:4]
        for r in late:
            p = Penalty.objects.create(usage=r, user=r.user, amount_rm=Decimal('1.00'), paid=True)
            Payment.objects.create(user=r.user, method='fpx', amount_rm=Decimal('1.00'),
                                   status=Payment.Status.SUCCESS, purpose='penalty', usage=r)

        # ---- resolved fault for the crew history ----
        d5 = machines['D5']
        FaultReport.objects.get_or_create(
            machine=d5, kind=FaultReport.Kind.DIRTY,
            description='Lint filter clogged, drum smells musty.',
            defaults=dict(status=FaultReport.Status.RESOLVED, reported_by=kevin,
                          assigned_to=crew['hafiz'], resolved_at=now - timedelta(days=2),
                          resolution_notes='Cleaned lint filter and drum; sanitised gasket.'),
        )

        # ---- login activity ----
        if LoginActivity.objects.count() < 20:
            actions = ['login', 'login', 'login', 'failed_login', 'logout', 'signup']
            devices = [
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0',
                'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/130.0 Mobile',
                'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Safari/17.5',
                'Mozilla/5.0 (Macintosh; Intel Mac OS X 14) Safari/17.4',
            ]
            rows = []
            r_t = []
            pool = demo_students + [owner] + list(crew.values())
            for i in range(50):
                u = random.choice(pool)
                t = now - timedelta(minutes=random.randint(1, 60 * 24 * 7))
                r_t.append(t)
                rows.append(LoginActivity(
                    user=u, username=u.username, role=u.role,
                    action=random.choice(actions),
                    status='failed' if random.random() < 0.15 else 'success',
                    ip_address=f'10.11.{random.randint(1, 254)}.{random.randint(1, 254)}',
                    device=random.choice(devices),
                ))
            for r in rows:
                if r.action == 'failed_login':
                    r.status = 'failed'
            LoginActivity.objects.bulk_create(rows)
            # auto_now_add ignores the timestamp on create; set it per row after
            for i, r in enumerate(rows):
                LoginActivity.objects.filter(pk=r.pk).update(timestamp=r_t[i])

        self.stdout.write(self.style.SUCCESS(
            'Seeded: %d users, %d machines, %d usage records, %d penalties, '
            '%d vouchers, %d faults, %d login activities' % (
                User.objects.count(), Machine.objects.count(),
                UsageRecord.objects.count(), Penalty.objects.count(),
                Voucher.objects.count(), FaultReport.objects.count(),
                LoginActivity.objects.count(),
            )))
        self.stdout.write('All demo accounts use password: %s' % DEMO_PASSWORD)
