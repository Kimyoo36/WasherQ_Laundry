"""Django-side IoT simulation + business-rule ticks.

In production the MQTT broker (Eclipse Mosquitto) + Django Channels push real
machine events; in this dev build a management command / thread advances the
same state transitions on a timer so the UI behaves identically.

Every function here runs inside a transaction with select_for_update() on the
Machine row, which is the row-locking required by the SRS ("two students cannot
book the same machine") on both SQLite (serialised writes) and MySQL/InnoDB.
"""
import logging
import random
from django.db.models import Max
from datetime import timedelta
from django.db import transaction
from django.utils import timezone
from django.conf import settings

from .models import (Machine, QueueEntry, UsageRecord, Payment, Penalty, Voucher,
                     User, Notification, WalletTransaction, AuditLog, HoldingBasketItem)
from decimal import Decimal

log = logging.getLogger(__name__)

RULES = settings.LAUNDRY


def now():
    return timezone.now()


def _email(user, subject, message):
    """Critical alerts by email (console backend in dev, SMTP in production)."""
    from django.core.mail import send_mail
    if not user or not user.email:
        return
    try:
        send_mail(subject, message, settings.DEFAULT_FROM_EMAIL, [user.email], fail_silently=True)
    except Exception:
        pass


@transaction.atomic
def tick():
    """Advance all machine state machines. Idempotent; safe to call often."""
    _expire_holds()
    _combo_handoff()
    _ending_soon_alerts()
    _penalty_warning_alerts()
    _finish_cycles()
    _charge_penalties()
    _expire_heartbeats()
    _assign_free_machines()


@transaction.atomic
def _expire_holds():
    for m in Machine.objects.select_for_update().filter(status=Machine.Status.RESERVED):
        if m.hold_expires_at and m.hold_expires_at <= now():
            m.status = Machine.Status.AVAILABLE
            m.current_user = None
            m.hold_expires_at = None
            m.save(update_fields=['status', 'current_user', 'hold_expires_at', 'updated_at'])
            log.info('hold expired for %s', m.code)


@transaction.atomic
def _finish_cycles():
    for m in Machine.objects.select_for_update().filter(status=Machine.Status.IN_USE):
        if m.cycle_ends_at and m.cycle_ends_at <= now():
            m.status = Machine.Status.FINISHED
            m.cycle_finished_at = now()
            m.collect_deadline = now() + timedelta(minutes=RULES['COLLECT_GRACE_MINUTES'])
            m.save(update_fields=['status', 'cycle_finished_at', 'collect_deadline', 'updated_at'])
            if m.current_user_id:
                UsageRecord.objects.filter(machine=m, user_id=m.current_user_id, ended_at__isnull=True) \
                    .update(ended_at=now())
                # completed cycle = one use; voucher every 10th use
                u = User.objects.select_for_update().get(pk=m.current_user_id)
                u.uses_count += 1
                u.save(update_fields=['uses_count'])
                if u.uses_count % RULES['VOUCHER_EVERY_USES'] == 0:
                    Voucher.objects.create(user=u, issued_for_use=u.uses_count)
                    log.info('voucher issued to %s after %d uses', u.username, u.uses_count)
                # in-app alert + critical email (cycle ended)
                Notification.objects.create(
                    user=u, kind='cycle_end', machine=m,
                    message='%s finished. Collect within %d minutes to avoid the RM1 penalty.'
                            % (m.name, RULES['COLLECT_GRACE_MINUTES']))
                _email(u, f'Your laundry on %s is done' % m.code,
                       'Your cycle on %s has finished. Please collect your laundry within '
                       '%d minutes to avoid the RM1 late-collection penalty.'
                       % (m.code, RULES['COLLECT_GRACE_MINUTES']))
            log.info('cycle finished on %s', m.code)


@transaction.atomic
def refund_faulted_cycle(machine, actor=None):
    """When an IN_USE machine is taken Out of Order: refund that cycle's fee
    to the student's Campus Wallet, log the ledger row + audit entry, and
    notify them. Safe to call when the machine was not running (no-op)."""
    m = Machine.objects.select_for_update().get(pk=machine.pk)
    if not m.current_user_id or not m.cycle_started_at:
        return None
    usage = UsageRecord.objects.filter(machine=m, user_id=m.current_user_id,
                                       ended_at__isnull=True).order_by('-started_at').first()
    if not usage:
        return None
    # close the interrupted cycle and refund the fee
    usage.ended_at = now()
    usage.save(update_fields=['ended_at'])
    u = User.objects.select_for_update().get(pk=m.current_user_id)
    u.wallet_balance = (u.wallet_balance or Decimal('0.00')) + usage.fee_rm
    u.save(update_fields=['wallet_balance'])
    WalletTransaction.objects.create(
        user=u, kind=WalletTransaction.Kind.REFUND, amount_rm=usage.fee_rm,
        balance_after=u.wallet_balance, notes='Auto-refund: %s broke down mid-cycle' % m.code)
    Notification.objects.create(
        user=u, kind='refund', machine=m,
        message='RM %s was refunded to your Campus Wallet — %s broke down during your cycle. No further action needed.'
                % (usage.fee_rm, m.code))
    AuditLog.objects.create(
        actor=actor, action='fault_refund', target=m.code,
        details='RM %s refunded to %s' % (usage.fee_rm, u.username))
    # the machine returns to service with a clean state
    m.status = Machine.Status.OUT_OF_ORDER
    m.current_user = None
    m.cycle_started_at = None
    m.cycle_ends_at = None
    m.hold_expires_at = None
    m.save(update_fields=['status', 'current_user', 'cycle_started_at', 'cycle_ends_at',
                          'hold_expires_at', 'updated_at'])
    return usage


@transaction.atomic
def _combo_handoff():
    """Wash + Dry combo: about 10 minutes before the wash ends, queue the
    student for a dryer (or reserve one outright if free) so they can move
    clothes straight over. Fires once per usage record."""
    from django.db.models import Q
    window_start = now() + timedelta(minutes=10)
    running = Machine.objects.select_for_update().filter(
        status=Machine.Status.IN_USE, cycle_ends_at__gte=now(), cycle_ends_at__lte=window_start)
    for m in running:
        if m.machine_type != Machine.Type.WASHER or not m.current_user_id:
            continue
        usage = UsageRecord.objects.filter(machine=m, user_id=m.current_user_id,
                                           ended_at__isnull=True).order_by('-started_at').first()
        if not usage or not usage.combo_dryer or usage.combo_handed_off:
            continue
        # already queued or already has a dryer (any active state)? nothing to do
        if QueueEntry.objects.filter(user_id=m.current_user_id, machine_type=Machine.Type.DRYER).exists():
            continue
        if Machine.objects.filter(current_user_id=m.current_user_id,
                                  machine_type=Machine.Type.DRYER,
                                  status__in=[Machine.Status.RESERVED, Machine.Status.IN_USE,
                                              Machine.Status.FINISHED]).exists():
            continue
        free = Machine.objects.select_for_update().filter(
            machine_type=Machine.Type.DRYER, status=Machine.Status.AVAILABLE).first()
        if free:
            free.status = Machine.Status.RESERVED
            free.current_user_id = m.current_user_id
            free.hold_expires_at = now() + timedelta(minutes=RULES['HOLD_MINUTES'] + 5)
            free.save(update_fields=['status', 'current_user', 'hold_expires_at', 'updated_at'])
            Notification.objects.create(
                user_id=m.current_user_id, kind='your_turn', machine=free,
                message='Combo hand-off: %s is now held for you — move your clothes over when the wash ends.' % free.name)
        else:
            max_pos = QueueEntry.objects.select_for_update().filter(
                machine_type=Machine.Type.DRYER).aggregate(mx=Max('position'))['mx']
            QueueEntry.objects.create(user_id=m.current_user_id, machine_type=Machine.Type.DRYER,
                                      position=(max_pos or 0) + 1)
            Notification.objects.create(
                user_id=m.current_user_id, kind='combo_queued', machine=m,
                message='Combo hand-off: you are queued for a dryer for when your wash on %s ends.' % m.code)
        usage.combo_handed_off = True
        usage.save(update_fields=['combo_handed_off'])


@transaction.atomic
def _ending_soon_alerts():
    """5 minutes before cycle end: one-time 'ending_soon' alert per cycle."""
    horizon = now() + timedelta(minutes=5)
    for m in Machine.objects.select_for_update().filter(
            status=Machine.Status.IN_USE, cycle_ends_at__gte=now(), cycle_ends_at__lte=horizon):
        if not m.current_user_id or not m.cycle_ends_at or not m.cycle_started_at:
            continue
        already = Notification.objects.filter(user_id=m.current_user_id, kind='ending_soon',
                                              machine=m, created_at__gte=m.cycle_started_at).exists()
        if already:
            continue
        Notification.objects.create(
            user_id=m.current_user_id, kind='ending_soon', machine=m,
            message='Your cycle on %s finishes in 5 minutes.' % m.code)


@transaction.atomic
def _penalty_warning_alerts():
    """5 minutes before the collect deadline: one-time 'penalty_warning' alert."""
    horizon = now() + timedelta(minutes=5)
    for m in Machine.objects.select_for_update().filter(
            status=Machine.Status.FINISHED, collect_deadline__gte=now(),
            collect_deadline__lte=horizon):
        if not m.current_user_id or not m.collect_deadline or not m.cycle_finished_at:
            continue
        already = Notification.objects.filter(user_id=m.current_user_id, kind='penalty_warning',
                                              machine=m, created_at__gte=m.cycle_finished_at).exists()
        if already:
            continue
        Notification.objects.create(
            user_id=m.current_user_id, kind='penalty_warning', machine=m,
            message='Collect laundry from %s within 5 minutes to avoid the RM 1 late penalty.' % m.code)


@transaction.atomic
def _charge_penalties():
    grace = timedelta(minutes=RULES['COLLECT_GRACE_MINUTES'])
    for m in Machine.objects.select_for_update().filter(status=Machine.Status.FINISHED):
        if not m.current_user_id or not m.cycle_finished_at:
            continue
        # IoT heartbeat lost -> pause penalties for this machine
        lost = timedelta(seconds=RULES['HEARTBEAT_LOST_SECONDS'])
        if m.heartbeat_at is None or (now() - m.heartbeat_at) > lost:
            continue
        if now() > m.cycle_finished_at + grace:
            usage = UsageRecord.objects.filter(machine=m, user_id=m.current_user_id, ended_at__isnull=False) \
                .order_by('-ended_at').first()
            if usage and not Penalty.objects.filter(usage=usage).exists():
                Penalty.objects.create(usage=usage, user_id=m.current_user_id, amount_rm=RULES['PENALTY_RM'])
                log.info('penalty charged on %s', m.code)
                u = User.objects.filter(pk=m.current_user_id).first()
                _email(u, 'RM1 late-collection penalty (%s)' % m.code,
                       'Your laundry on %s was not collected within 20 minutes. An RM1 penalty '
                       'has been charged to your account. You can pay it from My History.' % m.code)


@transaction.atomic
def _expire_heartbeats():
    """In production each IoT controller publishes an MQTT heartbeat every ~30 s and
    a missed heartbeat window genuinely marks a machine unknown. In this dev build
    there is no broker, so machines simulate a healthy heartbeat on every tick and
    only machines flagged demo_offline lose their signal. With LAUNDRY_SIMULATION
    disabled (production) only the real heartbeat_at field decides."""
    simulate = getattr(settings, 'LAUNDRY_SIMULATION', False)
    for m in Machine.objects.select_for_update():
        if m.status == Machine.Status.OUT_OF_ORDER:
            continue
        offline_flag = simulate and getattr(m, 'demo_offline', False)
        if offline_flag:
            if m.status != Machine.Status.UNKNOWN:
                m.status = Machine.Status.UNKNOWN
                m.heartbeat_at = None
                m.save(update_fields=['status', 'heartbeat_at', 'updated_at'])
                log.info('heartbeat lost on %s', m.code)
        elif simulate:
            m.heartbeat_at = now()
            m.save(update_fields=['heartbeat_at'])
        else:
            # production: a genuinely stale heartbeat marks the machine unknown
            lost = timedelta(seconds=RULES['HEARTBEAT_LOST_SECONDS'])
            if m.heartbeat_at and (now() - m.heartbeat_at) > lost and                     m.status not in (Machine.Status.UNKNOWN, Machine.Status.OUT_OF_ORDER):
                m.status = Machine.Status.UNKNOWN
                m.save(update_fields=['status', 'updated_at'])
    # clear unknown when the flag is gone (heartbeat restored)
    for m in Machine.objects.select_for_update().filter(status=Machine.Status.UNKNOWN):
        if simulate and not getattr(m, 'demo_offline', False):
            m.status = Machine.Status.AVAILABLE
            m.heartbeat_at = now()
            m.save(update_fields=['status', 'heartbeat_at', 'updated_at'])


@transaction.atomic
def _assign_free_machines():
    """A finished machine that is collected (or a machine that frees up) goes to
    the next queued student, marked notified=True for the 'Your turn' pop-up."""
    for m in Machine.objects.select_for_update().filter(status=Machine.Status.AVAILABLE):
        head = QueueEntry.objects.filter(machine_type=m.machine_type).order_by('position').first()
        if not head:
            continue
        # hold it for the head-of-queue student
        m.status = Machine.Status.RESERVED
        m.current_user = head.user
        m.hold_expires_at = now() + timedelta(minutes=RULES['HOLD_MINUTES'])
        m.save(update_fields=['status', 'current_user', 'hold_expires_at', 'updated_at'])
        # persist a your-turn notification (read by /api/alerts/)
        Notification.objects.create(
            user=head.user, kind='your_turn', machine=m,
            message='Your turn! %s is now held for you for %d minutes.'
                    % (m.name, RULES['HOLD_MINUTES']))
        QueueEntry.objects.filter(pk=head.pk).delete()
        log.info('%s auto-assigned to queued user %s', m.code, head.user.username)


@transaction.atomic
def heartbeat(machine_code):
    """IoT controller check-in. Unknown status is cleared when the signal returns."""
    m = Machine.objects.select_for_update().get(code=machine_code)
    m.heartbeat_at = now()
    if m.status == Machine.Status.UNKNOWN:
        m.status = Machine.Status.AVAILABLE
    m.save(update_fields=['heartbeat_at', 'status', 'updated_at'])
    return m


@transaction.atomic
def collect(machine, user):
    """Student collected their laundry -> machine becomes available."""
    m = Machine.objects.select_for_update().get(pk=machine.pk)
    UsageRecord.objects.filter(machine=m, user=user, collected_at__isnull=True) \
        .update(collected_at=now())
    m.status = Machine.Status.AVAILABLE
    m.current_user = None
    m.cycle_finished_at = None
    m.collect_deadline = None
    m.save(update_fields=['status', 'current_user', 'cycle_finished_at', 'collect_deadline', 'updated_at'])
    return m


import time as _time
_last_bot = {'t': 0.0}

def simulate_traffic():
    """Gentle background bot activity so the live board is not static.
    At most one bot action per 60 s, and only when plenty of machines are
    free — never steals the last bookable machine from a real student."""
    if _time.time() - _last_bot['t'] < 60:
        return
    _last_bot['t'] = _time.time()
    free = Machine.objects.filter(status=Machine.Status.AVAILABLE)
    by_type = {}
    for m in free:
        by_type.setdefault(m.machine_type, []).append(m)
    # only start a bot machine when 3+ of that type are free
    for machines in by_type.values():
        if len(machines) >= 3 and random.random() < 0.35:
            with transaction.atomic():
                m = Machine.objects.select_for_update().filter(
                    pk=machines[0].pk, status=Machine.Status.AVAILABLE).first()
                if m:
                    _bot_start(m)
            return
    # bots also collect their finished laundry
    fin = Machine.objects.filter(status=Machine.Status.FINISHED).first()
    if fin and fin.current_user and fin.current_user.username.startswith('demo.bot')             and random.random() < 0.4:
        with transaction.atomic():
            collect(fin, fin.current_user)


def _bot_start(m):
    from .models import User
    bot, _ = User.objects.get_or_create(
        username='demo.bot%d' % random.randint(1, 5),
        defaults={'role': User.Role.STUDENT, 'first_name': 'Demo'},
    )
    m.status = Machine.Status.IN_USE
    m.current_user = bot
    m.cycle_started_at = now()
    m.cycle_ends_at = now() + timedelta(minutes=m.cycle_minutes)
    m.save(update_fields=['status', 'current_user', 'cycle_started_at', 'cycle_ends_at', 'updated_at'])
    UsageRecord.objects.create(user=bot, machine=m, started_at=now(), fee_rm=m.fee_rm)
