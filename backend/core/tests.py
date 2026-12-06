"""Tests for the WasherQ Laundry backend: pricing, combo auto-handoff,
campus wallet + fault refunds, 5-minute reminder notifications, the holding
basket workflow, and peak-hour aggregation."""
from datetime import timedelta
from decimal import Decimal

from django.test import TestCase, Client
from django.utils import timezone

from core.models import (User, Machine, UsageRecord, Payment, Penalty,
                         QueueEntry, Notification, WalletTransaction,
                         HoldingBasketItem, AuditLog, FaultReport, Feedback)
from core import engine


def make_student(username, **kw):
    return User.objects.create(
        username=username, email=username, role=User.Role.STUDENT,
        matric_number=kw.pop('matric', 'A18%04d' % User.objects.count()),
        password='pbkdf2_sha256$fake', **kw)


class PricingTests(TestCase):
    def test_default_fees_rm5_rm6(self):
        # model default (washer baseline) + explicit dryer price
        w = Machine.objects.create(code='WT', machine_type='washer')
        d = Machine.objects.create(code='DT', machine_type='dryer', fee_rm=Decimal('6.00'))
        self.assertEqual(w.fee_rm, Decimal('5.00'))
        self.assertEqual(d.fee_rm, Decimal('6.00'))
        # the pricing data migration updates existing rows per type
        from core import pricing as _pricing_helpers
        _pricing_helpers.update_fees(None, None)

        self.assertEqual(w.fee_rm, Decimal('5.00'))
        self.assertEqual(d.fee_rm, Decimal('6.00'))

    def test_peak_hours_endpoint_public(self):
        Machine.objects.create(code='WT2', machine_type='washer', fee_rm=Decimal('7.00'))
        c = Client()
        r = c.get('/api/board/peak-hours/')
        self.assertEqual(r.status_code, 200)


class ComboHandoffTests(TestCase):
    def setUp(self):
        self.student = make_student('combo@siswa.ukm.edu.my')
        self.w = Machine.objects.create(code='W1', machine_type='washer')
        Machine.objects.create(code='D1', machine_type='dryer')
        # a wash 6 minutes from ending with combo_dryer=True
        self.usage = UsageRecord.objects.create(
            user=self.student, machine=self.w, started_at=timezone.now(),
            fee_rm=self.w.fee_rm, combo_dryer=True)
        self.w.status = Machine.Status.IN_USE
        self.w.current_user = self.student
        self.w.cycle_started_at = timezone.now()
        self.w.cycle_ends_at = timezone.now() + timedelta(minutes=6)
        self.w.save()

    def test_combo_queues_dryer_10min_before_end(self):
        engine.tick()
        # machine is free -> directly reserved for the student
        d = Machine.objects.get(code='D1')
        self.assertEqual(d.status, Machine.Status.RESERVED)
        self.assertEqual(d.current_user, self.student)
        self.assertTrue(Notification.objects.filter(
            user=self.student, kind='your_turn').exists())

    def test_no_combo_no_handoff(self):
        self.usage.combo_dryer = False
        self.usage.save()
        d = Machine.objects.get(code='D1')
        d.status = Machine.Status.IN_USE  # make dryers busy
        d.save()
        engine.tick()
        self.assertFalse(QueueEntry.objects.filter(
            user=self.student, machine_type='dryer').exists())


class EndingSoonTests(TestCase):
    def test_ending_soon_and_penalty_warning_fire_once(self):
        s = make_student('remind@siswa.ukm.edu.my')
        w = Machine.objects.create(code='W9', machine_type='washer')
        UsageRecord.objects.create(user=s, machine=w, started_at=timezone.now(), fee_rm=w.fee_rm)
        w.status = Machine.Status.IN_USE
        w.current_user = s
        w.cycle_started_at = timezone.now() - timedelta(minutes=40)
        w.cycle_ends_at = timezone.now() + timedelta(minutes=4)
        w.save()
        engine.tick()
        self.assertTrue(Notification.objects.filter(
            user=s, kind='ending_soon', machine=w).exists())
        engine.tick()
        self.assertEqual(Notification.objects.filter(
            user=s, kind='ending_soon', machine=w).count(), 1)  # fires once

        # finished with deadline 4 minutes away -> penalty_warning
        w.status = Machine.Status.FINISHED
        w.cycle_ends_at = None
        w.cycle_finished_at = timezone.now()
        w.collect_deadline = timezone.now() + timedelta(minutes=4)
        w.save()
        engine.tick()
        self.assertTrue(Notification.objects.filter(
            user=s, kind='penalty_warning', machine=w).exists())


class WalletTests(TestCase):
    def setUp(self):
        self.s = make_student('wallet@siswa.ukm.edu.my', wallet_balance=Decimal('10.00'))
        self.w = Machine.objects.create(code='W1', machine_type='washer')
        self.c = Client(SERVER_NAME='localhost')
        self.c.force_login(self.s)

    def test_wallet_view_and_topup(self):
        r = self.c.get('/api/me/wallet/')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(Decimal(r.json()['balance']), Decimal('10.00'))
        r = self.c.post('/api/me/wallet/topup/', {'amount': '20'})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(Decimal(r.json()['balance']), Decimal('30.00'))
        r = self.c.post('/api/me/wallet/topup/', {'amount': '15'})
        self.assertEqual(r.status_code, 400)  # presets only

    def test_wallet_pays_wash(self):
        self.w.status = Machine.Status.RESERVED
        self.w.current_user = self.s
        self.w.hold_expires_at = timezone.now() + timedelta(minutes=10)
        self.w.save()
        r = self.c.post(f'/api/machines/{self.w.id}/pay/', {'method': 'wallet'})
        self.assertEqual(r.status_code, 200, r.json())
        self.s.refresh_from_db()
        self.assertEqual(self.s.wallet_balance, Decimal('5.00'))  # 10 - 5
        self.assertTrue(WalletTransaction.objects.filter(
            user=self.s, kind='payment').exists())

    def test_wallet_insufficient(self):
        self.s.wallet_balance = Decimal('1.00')
        self.s.save()
        self.w.status = Machine.Status.RESERVED
        self.w.current_user = self.s
        self.w.hold_expires_at = timezone.now() + timedelta(minutes=10)
        self.w.save()
        r = self.c.post(f'/api/machines/{self.w.id}/pay/', {'method': 'wallet'})
        self.assertEqual(r.status_code, 402)

    def test_fault_auto_refund(self):
        self.w.status = Machine.Status.IN_USE
        self.w.current_user = self.s
        self.w.cycle_started_at = timezone.now()
        self.w.cycle_ends_at = timezone.now() + timedelta(minutes=30)
        self.w.save()
        UsageRecord.objects.create(user=self.s, machine=self.w,
                                   started_at=timezone.now(), fee_rm=self.w.fee_rm)
        engine.refund_faulted_cycle(self.w)
        self.s.refresh_from_db()
        self.assertEqual(self.s.wallet_balance, Decimal('15.00'))  # 10 + 5 refund
        self.assertTrue(WalletTransaction.objects.filter(
            user=self.s, kind='refund').exists())
        self.assertTrue(Notification.objects.filter(user=self.s, kind='refund').exists())
        self.assertTrue(AuditLog.objects.filter(action='fault_refund').exists())
        self.w.refresh_from_db()
        self.assertEqual(self.w.status, Machine.Status.OUT_OF_ORDER)
        self.assertIsNone(self.w.current_user)


class HoldingBasketTests(TestCase):
    def setUp(self):
        self.s = make_student('basket@siswa.ukm.edu.my')
        self.crew = User.objects.create(username='crew@onlinelaundry.ukm.edu.my',
                                        role=User.Role.CREW, password='x')
        self.w = Machine.objects.create(code='W1', machine_type='washer')
        # overdue finished machine
        self.usage = UsageRecord.objects.create(
            user=self.s, machine=self.w, started_at=timezone.now() - timedelta(hours=2),
            ended_at=timezone.now() - timedelta(hours=1), fee_rm=self.w.fee_rm)
        self.w.status = Machine.Status.FINISHED
        self.w.current_user = self.s
        self.w.cycle_finished_at = timezone.now() - timedelta(hours=1)
        self.w.collect_deadline = timezone.now() - timedelta(minutes=30)
        self.w.save()
        self.c = Client(SERVER_NAME='localhost')

    def test_move_to_basket_flow(self):
        self.c.force_login(self.crew)
        r = self.c.post('/api/basket/', {'machine_id': self.w.id, 'basket_number': 3,
                                         'notes': 'towel + shirts'})
        self.assertEqual(r.status_code, 201, r.json())
        self.w.refresh_from_db()
        self.assertEqual(self.w.status, Machine.Status.AVAILABLE)   # machine freed
        self.assertIsNone(self.w.current_user)
        self.assertTrue(Notification.objects.filter(user=self.s, kind='basket_moved').exists())
        self.assertTrue(AuditLog.objects.filter(action='move_to_basket').exists())
        self.usage.refresh_from_db()
        self.assertIsNotNone(self.usage.collected_at)  # no penalty for the student

    def test_cannot_move_before_grace_passes(self):
        self.w.collect_deadline = timezone.now() + timedelta(minutes=5)
        self.w.save()
        self.c.force_login(self.crew)
        r = self.c.post('/api/basket/', {'machine_id': self.w.id, 'basket_number': 1})
        self.assertEqual(r.status_code, 409)

    def test_student_cannot_move(self):
        self.c.force_login(self.s)
        r = self.c.post('/api/basket/', {'machine_id': self.w.id, 'basket_number': 1})
        self.assertEqual(r.status_code, 403)

    def test_student_claims_basket_item(self):
        self.c.force_login(self.crew)
        self.c.post('/api/basket/', {'machine_id': self.w.id, 'basket_number': 3})
        item = HoldingBasketItem.objects.get(user=self.s)
        self.c.force_login(self.s)
        r = self.c.post(f'/api/basket/{item.id}/claim/')
        self.assertEqual(r.status_code, 200)
        item.refresh_from_db()
        self.assertIsNotNone(item.claimed_at)


class PeakHoursTests(TestCase):
    def test_aggregation_shape(self):
        # two uses today at the current hour
        for i in range(2):
            UsageRecord.objects.create(
                user=make_student('ph%d@siswa.ukm.edu.my' % i),
                machine=Machine.objects.create(code='WP%d' % i, machine_type='washer'),
                started_at=timezone.now(), fee_rm=Decimal('5.00'))
        c = Client()
        r = c.get('/api/board/peak-hours/')
        self.assertEqual(r.status_code, 200)
        data = r.json()
        self.assertEqual(len(data['labels']), 15)
        self.assertEqual(len(data['weekday']), 15)
        self.assertIn('quietest_hours', data)


class FaultReportRegressionTests(TestCase):
    """ERR-01/ERR-02: fault reports must save, take the machine OOO and refund
    an interrupted cycle via the API (not just engine calls)."""

    def setUp(self):
        self.s = make_student('faulty@siswa.ukm.edu.my', wallet_balance=Decimal('0.00'))
        self.w = Machine.objects.create(code='W1', machine_type='washer')
        self.c = Client(SERVER_NAME='localhost')

    def test_report_creates_and_marks_ooo(self):
        self.c.force_login(self.s)
        r = self.c.post('/api/faults/report/', {
            'machine': self.w.id, 'kind': 'faulty', 'description': 'Leaking badly.'})
        self.assertEqual(r.status_code, 201, r.json())
        self.w.refresh_from_db()
        self.assertEqual(self.w.status, Machine.Status.OUT_OF_ORDER)

    def test_report_on_running_machine_auto_refunds(self):
        self.w.status = Machine.Status.IN_USE
        self.w.current_user = self.s
        self.w.cycle_started_at = timezone.now()
        self.w.cycle_ends_at = timezone.now() + timedelta(minutes=30)
        self.w.save()
        UsageRecord.objects.create(user=self.s, machine=self.w,
                                   started_at=timezone.now(), fee_rm=self.w.fee_rm)
        self.c.force_login(self.s)
        r = self.c.post('/api/faults/report/', {
            'machine': self.w.id, 'kind': 'faulty', 'description': 'Died mid-wash.'})
        self.assertEqual(r.status_code, 201)
        self.s.refresh_from_db()
        self.assertEqual(self.s.wallet_balance, Decimal('5.00'))  # fee refunded
        self.assertTrue(WalletTransaction.objects.filter(
            user=self.s, kind='refund').exists())
        self.assertTrue(Notification.objects.filter(user=self.s, kind='refund').exists())


class WalletPenaltyRegressionTests(TestCase):
    """ERR-04: wallet payment for penalties must check + deduct + log."""

    def setUp(self):
        self.s = make_student('penalty@siswa.ukm.edu.my', wallet_balance=Decimal('5.00'))
        self.w = Machine.objects.create(code='W1', machine_type='washer')
        self.usage = UsageRecord.objects.create(
            user=self.s, machine=self.w, started_at=timezone.now() - timedelta(hours=2),
            ended_at=timezone.now() - timedelta(hours=1), fee_rm=self.w.fee_rm)
        self.pen = Penalty.objects.create(usage=self.usage, user=self.s,
                                          amount_rm=Decimal('1.00'))
        self.c = Client(SERVER_NAME='localhost')

    def test_wallet_pays_penalty_and_deducts(self):
        self.c.force_login(self.s)
        r = self.c.post(f'/api/penalties/{self.pen.id}/pay/', {'method': 'wallet'})
        self.assertEqual(r.status_code, 200, r.json())
        self.s.refresh_from_db()
        self.assertEqual(self.s.wallet_balance, Decimal('4.00'))  # 5 - 1
        self.pen.refresh_from_db()
        self.assertTrue(self.pen.paid)
        self.assertTrue(WalletTransaction.objects.filter(
            user=self.s, kind='penalty').exists())

    def test_wallet_penalty_insufficient(self):
        self.s.wallet_balance = Decimal('0.50')
        self.s.save()
        self.c.force_login(self.s)
        r = self.c.post(f'/api/penalties/{self.pen.id}/pay/', {'method': 'wallet'})
        self.assertEqual(r.status_code, 402)
        self.pen.refresh_from_db()
        self.assertFalse(self.pen.paid)  # not marked paid for free

    def test_invalid_method_rejected(self):
        self.c.force_login(self.s)
        r = self.c.post(f'/api/penalties/{self.pen.id}/pay/', {'method': 'crypto'})
        self.assertEqual(r.status_code, 400)


class PushUnsubscribeRegressionTests(TestCase):
    """ERR-05: POST /api/push/unsubscribe/ must delete, not re-subscribe."""

    def setUp(self):
        self.s = make_student('push@siswa.ukm.edu.my')
        from core.models import PushSubscription
        PushSubscription.objects.create(
            user=self.s, endpoint='https://push.example/sub/1',
            p256dh='key', auth='auth')
        self.c = Client(SERVER_NAME='localhost')

    def test_unsubscribe_post_deletes(self):
        self.c.force_login(self.s)
        r = self.c.post('/api/push/unsubscribe/', {'endpoint': 'https://push.example/sub/1'})
        self.assertEqual(r.status_code, 200)
        from core.models import PushSubscription
        self.assertEqual(PushSubscription.objects.filter(user=self.s).count(), 0)


class PayInvalidMachineRegressionTests(TestCase):
    """ERR-07: pay() on a nonexistent machine returns 404, not 500."""

    def test_pay_404_on_bad_id_with_combo(self):
        s = make_student('badid@siswa.ukm.edu.my')
        c = Client(SERVER_NAME='localhost')
        c.force_login(s)
        r = c.post('/api/machines/9999/pay/', {'combo_dryer': True, 'method': 'fpx'})
        self.assertEqual(r.status_code, 404)


class FaultPhotoUploadTests(TestCase):
    """Multipart photo upload, validation, and GET own reports."""

    def setUp(self):
        self.s = make_student('photo@siswa.ukm.edu.my')
        self.w = Machine.objects.create(code='W1', machine_type='washer')
        self.c = Client(SERVER_NAME='localhost')

    def _png(self, size_kb=1):
        import io
        from django.core.files.uploadedfile import SimpleUploadedFile
        # 1x1 valid PNG
        data = bytes.fromhex(
            '89504e470d0a1a0a0000000d4948445200000001000000010806000000'
            '1f15c4890000000d49444154789c6360000002000155a2b6ea0000000049454e44ae426082')
        if size_kb > 1:
            data = data + bytes(size_kb * 1024)  # zero padding
        return SimpleUploadedFile('fault.png', data, content_type='image/png')

    def test_upload_saves_media_file_and_returns_url(self):
        self.c.force_login(self.s)
        r = self.c.post('/api/faults/report/', {
            'machine': self.w.id, 'kind': 'faulty',
            'description': 'Door latch broken badly.', 'photo_file': self._png(),
        }, format='multipart')
        self.assertEqual(r.status_code, 201, r.json())
        f = FaultReport.objects.get(pk=r.json()['id'])
        self.assertTrue(f.photo.startswith('/media/faults/'))
        self.assertTrue(f.photo.endswith('.png'))
        # the file exists on disk under MEDIA_ROOT
        import os
        from django.conf import settings
        path = os.path.join(str(settings.MEDIA_ROOT), f.photo.replace('/media/', ''))
        self.assertTrue(os.path.exists(path), path)
        # machine went out of order
        self.w.refresh_from_db()
        self.assertEqual(self.w.status, Machine.Status.OUT_OF_ORDER)

    def test_upload_rejects_non_image(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        bad = SimpleUploadedFile('bad.txt', b'not an image', content_type='text/plain')
        self.c.force_login(self.s)
        r = self.c.post('/api/faults/report/', {
            'machine': self.w.id, 'kind': 'faulty',
            'description': 'Something is off.', 'photo_file': bad,
        }, format='multipart')
        self.assertEqual(r.status_code, 400)
        self.assertIn('image', str(r.json()))

    def test_upload_rejects_oversized_file(self):
        self.c.force_login(self.s)
        r = self.c.post('/api/faults/report/', {
            'machine': self.w.id, 'kind': 'faulty',
            'description': 'Huge photo attached.', 'photo_file': self._png(size_kb=6200),
        }, format='multipart')
        self.assertEqual(r.status_code, 400)
        self.assertIn('5 MB', str(r.json()))

    def test_get_returns_only_own_reports_with_photo(self):
        other = make_student('other@siswa.ukm.edu.my')
        FaultReport.objects.create(
            machine=self.w, reported_by=other, kind=FaultReport.Kind.FAULTY,
            description="Someone else's report.", photo='/faults/washer-soap-overflow.png')
        FaultReport.objects.create(
            machine=Machine.objects.create(code='W2', machine_type='washer'),
            reported_by=self.s, kind=FaultReport.Kind.FAULTY,
            description='My own report.', photo='/faults/dryer-door-fault.png')
        self.c.force_login(self.s)
        r = self.c.get('/api/faults/report/')
        self.assertEqual(r.status_code, 200)
        rows = r.json()
        self.assertEqual(len(rows), 1)  # only mine
        self.assertEqual(rows[0]['photo'], '/faults/dryer-door-fault.png')
        self.assertEqual(rows[0]['reported_by'], self.s.id)


class FeedbackTests(TestCase):
    """Star feedback: submission, validation, one-per-cycle, isolation from
    FaultReport (never marks machines out of order)."""

    def setUp(self):
        self.s = make_student('rate@siswa.ukm.edu.my')
        self.w = Machine.objects.create(code='W1', machine_type='washer')
        self.usage = UsageRecord.objects.create(
            user=self.s, machine=self.w, started_at=timezone.now() - timedelta(hours=1),
            ended_at=timezone.now() - timedelta(minutes=15), fee_rm=self.w.fee_rm)
        self.c = Client(SERVER_NAME='localhost')

    def test_submit_and_list_own_feedback(self):
        self.c.force_login(self.s)
        r = self.c.post('/api/me/feedback/', {'rating': 4, 'comment': 'Smooth.',
                                              'usage': self.usage.id})
        self.assertEqual(r.status_code, 201, r.json())
        self.assertEqual(r.json()['rating'], 4)
        self.assertEqual(Feedback.objects.count(), 1)
        r = self.c.get('/api/me/feedback/')
        self.assertEqual(len(r.json()), 1)
        self.assertEqual(r.json()[0]['username'], self.s.username)

    def test_invalid_rating_rejected(self):
        self.c.force_login(self.s)
        for bad in (0, 6, 'three'):
            r = self.c.post('/api/me/feedback/', {'rating': bad})
            self.assertEqual(r.status_code, 400, bad)
        # missing rating entirely
        r = self.c.post('/api/me/feedback/', {})
        self.assertEqual(r.status_code, 400)

    def test_one_feedback_per_cycle(self):
        self.c.force_login(self.s)
        self.c.post('/api/me/feedback/', {'rating': 5, 'usage': self.usage.id})
        r = self.c.post('/api/me/feedback/', {'rating': 3, 'usage': self.usage.id})
        self.assertEqual(r.status_code, 409)
        self.assertEqual(Feedback.objects.count(), 1)

    def test_feedback_never_blocks_machine_or_creates_task(self):
        self.c.force_login(self.s)
        r = self.c.post('/api/me/feedback/', {
            'rating': 1, 'comment': 'Terrible!', 'usage': self.usage.id,
            'machine': self.w.id})
        self.assertEqual(r.status_code, 201)
        self.w.refresh_from_db()
        self.assertEqual(self.w.status, Machine.Status.AVAILABLE)  # never OOO
        self.assertEqual(FaultReport.objects.count(), 0)           # no crew task

    def test_admin_stats_and_students_blocked_from_admin(self):
        Feedback.objects.create(user=self.s, machine=self.w, rating=5)
        Feedback.objects.create(user=self.s, machine=self.w, rating=3)
        self.c.force_login(self.s)
        r = self.c.get('/api/admin/feedback/')
        self.assertEqual(r.status_code, 403)
        owner = User.objects.create(username='owner@onlinelaundry.ukm.edu.my',
                                    role=User.Role.OWNER, password='x')
        self.c.force_login(owner)
        r = self.c.get('/api/admin/feedback/')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()['stats']['total'], 2)
        self.assertEqual(r.json()['stats']['average'], 4.0)


class FaultKindTests(TestCase):
    """Blocking kinds take machines out of order (+ refund); non-blocking kinds
    never block booking."""

    def setUp(self):
        self.s = make_student('kinds@siswa.ukm.edu.my', wallet_balance=Decimal('10.00'))
        self.c = Client(SERVER_NAME='localhost')

    def _machine(self, code):
        return Machine.objects.create(code=code, machine_type='washer')

    def test_blocking_kinds_mark_ooo(self):
        for kind in ('mechanical', 'leak', 'not_heating', 'faulty'):
            m = self._machine('W' + kind[:3])
            self.c.force_login(self.s)
            r = self.c.post('/api/faults/report/', {
                'machine': m.id, 'kind': kind, 'description': 'Something is broken.'})
            self.assertEqual(r.status_code, 201, (kind, r.json()))
            m.refresh_from_db()
            self.assertEqual(m.status, Machine.Status.OUT_OF_ORDER, kind)

    def test_non_blocking_kinds_do_not_mark_ooo(self):
        for kind in ('payment_error', 'unattended', 'dirty'):
            m = self._machine('W' + kind[:4])
            self.c.force_login(self.s)
            r = self.c.post('/api/faults/report/', {
                'machine': m.id, 'kind': kind, 'description': 'Staff should look at this.'})
            self.assertEqual(r.status_code, 201, (kind, r.json()))
            m.refresh_from_db()
            self.assertEqual(m.status, Machine.Status.AVAILABLE, kind)
            self.assertEqual(FaultReport.objects.filter(machine=m).count(), 1)

    def test_blocking_kind_on_running_machine_refunds(self):
        m = self._machine('WRF')
        m.status = Machine.Status.IN_USE
        m.current_user = self.s
        m.cycle_started_at = timezone.now()
        m.cycle_ends_at = timezone.now() + timedelta(minutes=30)
        m.save()
        UsageRecord.objects.create(user=self.s, machine=m,
                                   started_at=timezone.now(), fee_rm=m.fee_rm)
        self.c.force_login(self.s)
        r = self.c.post('/api/faults/report/', {
            'machine': m.id, 'kind': 'leak', 'description': 'Water everywhere.'})
        self.assertEqual(r.status_code, 201)
        self.s.refresh_from_db()
        self.assertEqual(self.s.wallet_balance, Decimal('15.00'))  # 10 + 5 refund

    def test_kind_label_in_response(self):
        m = self._machine('WLB')
        self.c.force_login(self.s)
        r = self.c.post('/api/faults/report/', {
            'machine': m.id, 'kind': 'payment_error', 'description': 'Paid, no start.'})
        self.assertEqual(r.json()['kind_label'], 'Payment / Start error')


class SeedAvailabilityTests(TestCase):
    """The seeded demo board must leave bookable washers AND dryers, with the
    D2 photo fault resolved and W4's open."""

    def test_seed_availability(self):
        from django.core.management import call_command
        call_command('seed', verbosity=0)
        from core import engine
        engine.tick()
        washers = Machine.objects.filter(machine_type='washer')
        dryers = Machine.objects.filter(machine_type='dryer')
        self.assertGreaterEqual(washers.filter(status=Machine.Status.AVAILABLE).count(), 2)
        self.assertGreaterEqual(dryers.filter(status=Machine.Status.AVAILABLE).count(), 2)
        d2 = Machine.objects.get(code='D2')
        self.assertEqual(d2.status, Machine.Status.AVAILABLE)
        d2f = FaultReport.objects.get(machine=d2)
        self.assertEqual(d2f.status, FaultReport.Status.RESOLVED)
        self.assertEqual(d2f.photo, '/faults/dryer-door-fault.png')
        w4 = Machine.objects.get(code='W4')
        self.assertEqual(w4.status, Machine.Status.OUT_OF_ORDER)
        w4f = FaultReport.objects.get(machine=w4)
        self.assertEqual(w4f.status, FaultReport.Status.OPEN)
        self.assertEqual(w4f.photo, '/faults/washer-soap-overflow.png')


class UniversalValidationTests(TestCase):
    """Universal university email + student ID validation on registration."""

    def _register(self, email, matric, first='Test'):
        c = Client(SERVER_NAME='localhost')
        return c.post('/api/auth/register/', {
            'first_name': first, 'matric_number': matric, 'email': email,
            'phone': '0112345678', 'password': 'StrongPass1',
            'confirm_password': 'StrongPass1', 'pdpa_consent': True,
        })

    def test_accepts_university_emails_and_varied_ids(self):
        cases = [
            ('new.student@siswa.ukm.edu.my', 'B220001'),
            ('student@mit.edu', '2023123456'),
            ('lee@u.nus.edu', 'A21EC0012'),
            ('s@student.unsw.edu.au', 'U2101234'),
            ('a@ox.ac.uk', '154321'),
            ('b@student.usm.my', '154322'),
            ('c@guate.utm.my', '154323'),
        ]
        for i, (email, matric) in enumerate(cases):
            r = self._register(email, matric, first='T%d' % i)
            self.assertEqual(r.status_code, 201, (email, matric, r.json()))

    def test_rejects_non_university_emails(self):
        for i, email in enumerate(['x@gmail.com', 'y@hotmail.org', 'z@company.com.my']):
            r = self._register(email, 'C2200%02d' % i)
            self.assertEqual(r.status_code, 400, email)
            self.assertIn('university student email', str(r.json()))
        # syntactically invalid addresses get the generic message
        r = self._register('not-an-email', 'C220099')
        self.assertEqual(r.status_code, 400)

    def test_rejects_bad_student_ids(self):
        for i, matric in enumerate(['ab', '1', 'BAD_ID_1']):
            r = self._register('u%d@siswa.ukm.edu.my' % i, matric)
            self.assertEqual(r.status_code, 400, matric)
            self.assertIn('Student / Matric ID', str(r.json()))
        # over-length IDs are rejected by the field limit before the regex
        r = self._register('u9@siswa.ukm.edu.my', '123456789012345678901234567890123')
        self.assertEqual(r.status_code, 400)

    def test_extra_domains_env_whitelist(self):
        from django.test import override_settings
        with override_settings(EXTRA_STUDENT_EMAIL_DOMAINS=['mycollege.edu.xx', 'poly.ac.zz']):
            from core.serializers import is_university_email
            self.assertTrue(is_university_email('a@mycollege.edu.xx'))
            self.assertTrue(is_university_email('b@dept.poly.ac.zz'))
            self.assertFalse(is_university_email('c@gmail.com'))

    def test_duplicate_email_and_matric_rejected(self):
        self._register('dup@siswa.ukm.edu.my', 'D220001')
        r = self._register('dup@siswa.ukm.edu.my', 'D220002')
        self.assertEqual(r.status_code, 400)
        r = self._register('other@siswa.ukm.edu.my', 'D220001')
        self.assertEqual(r.status_code, 400)


class PreDeploymentHardeningTests(TestCase):
    """v2 QA fixes: secure defaults, magic-byte photo validation, wallet cap,
    IsOwner guard, feedback machine derivation."""

    def setUp(self):
        self.s = make_student('hard@siswa.ukm.edu.my')
        self.owner = User.objects.create(username='owner@onlinelaundry.ukm.edu.my',
                                         role=User.Role.OWNER, password='x')
        self.c = Client(SERVER_NAME='localhost')

    def test_demo_accounts_endpoint_removed(self):
        # the endpoint no longer exists at all (removed from urls)
        r = self.c.get('/api/public/demo-accounts/')
        self.assertEqual(r.status_code, 404)

    def test_upload_rejects_disguised_script(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        # HTML/SVG payload declared as image/png
        bad = SimpleUploadedFile('evil.png', b'<script>alert(1)</script>',
                                 content_type='image/png')
        w = Machine.objects.create(code='WX', machine_type='washer')
        self.c.force_login(self.s)
        r = self.c.post('/api/faults/report/', {
            'machine': w.id, 'kind': 'mechanical',
            'description': 'Fake image attached.', 'photo_file': bad,
        }, format='multipart')
        self.assertEqual(r.status_code, 400)
        self.assertIn('valid', str(r.json()))

    def test_plain_photo_string_whitelist(self):
        w = Machine.objects.create(code='WY', machine_type='washer')
        self.c.force_login(self.s)
        r = self.c.post('/api/faults/report/', {
            'machine': w.id, 'kind': 'mechanical',
            'description': 'Bad photo path.', 'photo': 'javascript:alert(1)',
        })
        self.assertEqual(r.status_code, 400)
        # our own media paths pass
        r = self.c.post('/api/faults/report/', {
            'machine': w.id, 'kind': 'unattended',
            'description': 'Clothes left inside.', 'photo': '/faults/dryer-door-fault.png',
        })
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.json()['photo'], '/faults/dryer-door-fault.png')

    def test_wallet_cap_rm500(self):
        self.s.wallet_balance = Decimal('490.00')
        self.s.save()
        self.c.force_login(self.s)
        r = self.c.post('/api/me/wallet/topup/', {'amount': '20'})
        self.assertEqual(r.status_code, 400)  # 490 + 20 > 500
        r = self.c.post('/api/me/wallet/topup/', {'amount': '10'})
        self.assertEqual(r.status_code, 200)  # 500 exactly is fine

    def test_admin_machines_owner_only(self):
        m = Machine.objects.create(code='WZ', machine_type='washer')
        self.c.force_login(self.s)
        r = self.c.get('/api/admin/machines/')
        self.assertEqual(r.status_code, 403)
        r = self.c.get(f'/api/admin/machines/{m.id}/')
        self.assertEqual(r.status_code, 403)
        self.c.force_login(self.owner)
        r = self.c.get('/api/admin/machines/')
        self.assertEqual(r.status_code, 200)

    def test_feedback_derives_machine_from_usage(self):
        w = Machine.objects.create(code='WF', machine_type='washer')
        usage = UsageRecord.objects.create(
            user=self.s, machine=w, started_at=timezone.now() - timedelta(hours=1),
            ended_at=timezone.now() - timedelta(minutes=30), fee_rm=w.fee_rm)
        self.c.force_login(self.s)
        r = self.c.post('/api/me/feedback/', {'rating': 5, 'usage': usage.id})
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.json()['machine'], w.id)
        self.assertEqual(r.json()['machine_code'], 'WF')

    def test_suspended_user_cannot_report_fault(self):
        self.s.is_suspended = True
        self.s.save()
        w = Machine.objects.create(code='WS', machine_type='washer')
        self.c.force_login(self.s)
        r = self.c.post('/api/faults/report/', {
            'machine': w.id, 'kind': 'mechanical', 'description': 'Should be blocked.'})
        self.assertEqual(r.status_code, 403)
        w.refresh_from_db()
        self.assertEqual(w.status, Machine.Status.AVAILABLE)


class InitProductionTests(TestCase):
    """The production initializer: exactly 1 owner, 0 students, 10 machines."""

    def test_init_production_clean_state(self):
        from django.core.management import call_command
        # pre-populate with demo noise
        make_student('noise@siswa.ukm.edu.my')
        from core.models import (User, Machine, UsageRecord, Feedback, Notification,
                                 HoldingBasketItem, LoginActivity)
        m = Machine.objects.create(code='WN', machine_type='washer')
        UsageRecord.objects.create(user=User.objects.exclude(role='owner').first(),
                                   machine=m, started_at=timezone.now(), fee_rm=m.fee_rm)
        Notification.objects.create(user=User.objects.exclude(role='owner').first(),
                                    kind='cycle_end', message='x')
        HoldingBasketItem.objects.create(user=User.objects.exclude(role='owner').first(),
                                        basket_number=1)
        Feedback.objects.create(user=User.objects.exclude(role='owner').first(), rating=5)
        LoginActivity.objects.create(username='noise', action='login')

        import os
        from django.test import override_settings
        with override_settings():
            os.environ['ADMIN_EMAIL'] = 'boss@university.edu'
            os.environ['ADMIN_PASSWORD'] = 'Str0ng-Pr0d-Pass'
            call_command('init_production', verbosity=0)
            os.environ.pop('ADMIN_EMAIL')
            os.environ.pop('ADMIN_PASSWORD')

        self.assertEqual(User.objects.count(), 1)
        owner = User.objects.get()
        self.assertEqual(owner.role, User.Role.OWNER)
        self.assertEqual(owner.username, 'boss@university.edu')
        self.assertTrue(owner.is_staff and owner.is_superuser)
        self.assertTrue(owner.check_password('Str0ng-Pr0d-Pass'))
        self.assertEqual(User.objects.filter(role=User.Role.STUDENT).count(), 0)
        self.assertEqual(User.objects.filter(role=User.Role.CREW).count(), 0)

        self.assertEqual(Machine.objects.count(), 10)
        self.assertEqual(Machine.objects.filter(status=Machine.Status.AVAILABLE).count(), 9)
        self.assertEqual(Machine.objects.get(code='W4').status, Machine.Status.OUT_OF_ORDER)
        washers = Machine.objects.filter(machine_type='washer')
        dryers = Machine.objects.filter(machine_type='dryer')
        self.assertTrue(all(w.fee_rm == Decimal('5.00') and w.cycle_minutes == 45 for w in washers))
        self.assertTrue(all(d.fee_rm == Decimal('6.00') and d.cycle_minutes == 35 for d in dryers))
        self.assertTrue(all(m.current_user is None and m.hold_expires_at is None
                            and m.cycle_started_at is None and m.demo_offline is False
                            for m in Machine.objects.all()))
        # transactional tables wiped
        for model in (UsageRecord, Feedback, Notification, HoldingBasketItem, LoginActivity):
            self.assertEqual(model.objects.count(), 0, model.__name__)

    def test_empty_dashboard_renders_with_zero_data(self):
        """Owner dashboard must not crash / NaN with a completely empty DB."""
        from django.core.management import call_command
        call_command('init_production', verbosity=0, password='x' * 12)
        owner = User.objects.get()
        c = Client(SERVER_NAME='localhost')
        c.force_login(owner)
        r = c.get('/api/admin/dashboard/')
        self.assertEqual(r.status_code, 200)
        cards = r.json()['cards']
        self.assertEqual(cards['uses_today'], 0)
        self.assertEqual(cards['utilisation_pct'], 0.0)
        self.assertEqual(cards['penalties_rm'], 0.0)
        self.assertEqual(cards['vouchers_issued'], 0)
        self.assertEqual(cards['open_faults'], 1)
        self.assertEqual(cards['students'], 0)
        # charts: 15 hour buckets, no None/NaN
        self.assertEqual(len(r.json()['charts']['peak_hours']['values']), 15)
        self.assertTrue(all(v == 0 for v in r.json()['charts']['usage_per_day']['values']))
        # admin lists render cleanly (not 500)
        for path in ('/api/admin/penalties/', '/api/admin/vouchers/',
                     '/api/admin/audit/', '/api/admin/students/'):
            resp = c.get(path)
            self.assertEqual(resp.status_code, 200, path)
            self.assertEqual(resp.json(), [], path)
        faults_resp = c.get('/api/admin/faults/')
        self.assertEqual(faults_resp.status_code, 200)
        self.assertEqual(len(faults_resp.json()), 1)
        # feedback stats endpoint handles zero rows
        r = c.get('/api/admin/feedback/')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()['stats']['total'], 0)

    def test_public_board_all_available(self):
        from django.core.management import call_command
        call_command('init_production', verbosity=0, password='x' * 12)
        c = Client(SERVER_NAME='localhost')
        r = c.get('/api/public/board/')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()['washers_available'], 4)
        self.assertEqual(r.json()['dryers_available'], 5)
        self.assertEqual(len(r.json()['machines']), 10)

    def test_machines_stay_online_without_mqtt_hardware(self):
        """With LAUNDRY_SIMULATION=False and IOT_HEARTBEAT_REQUIRED=False,
        machines must not flip to Offline after 90s and UNKNOWN recovers."""
        from django.test import override_settings
        w = Machine.objects.create(
            code='W9', machine_type='washer', status=Machine.Status.UNKNOWN,
            heartbeat_at=timezone.now() - timedelta(minutes=10))
        with override_settings(LAUNDRY_SIMULATION=False, IOT_HEARTBEAT_REQUIRED=False):
            engine.tick()
        w.refresh_from_db()
        self.assertEqual(w.status, Machine.Status.AVAILABLE)
