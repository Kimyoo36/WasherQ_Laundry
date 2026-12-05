"""Tests for the Online Laundry UKM backend: pricing, combo auto-handoff,
campus wallet + fault refunds, 5-minute reminder notifications, the holding
basket workflow, and peak-hour aggregation."""
from datetime import timedelta
from decimal import Decimal

from django.test import TestCase, Client
from django.utils import timezone

from core.models import (User, Machine, UsageRecord, Payment, Penalty,
                         QueueEntry, Notification, WalletTransaction,
                         HoldingBasketItem, AuditLog)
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
