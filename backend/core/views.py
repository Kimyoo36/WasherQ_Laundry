import csv
from datetime import timedelta

from django.contrib.auth import authenticate, login, logout
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import Count, Q
from django.http import HttpResponse
from django.utils import timezone
from django.conf import settings
from rest_framework import generics
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import (
    User, Machine, QueueEntry, UsageRecord, Payment, Penalty, Voucher,
    FaultReport, LoginActivity, AuditLog,
)
from .serializers import (
    UserSerializer, RegisterSerializer, MachineSerializer, QueueSerializer,
    UsageSerializer, PaymentSerializer, PenaltySerializer, VoucherSerializer,
    FaultSerializer, LoginActivitySerializer, AuditLogSerializer,
)
from . import engine

RULES = settings.LAUNDRY


def client_meta(request):
    ip = request.META.get('HTTP_X_FORWARDED_FOR', '')
    ip = ip.split(',')[0].strip() or request.META.get('REMOTE_ADDR', '')
    device = request.META.get('HTTP_USER_AGENT', '')[:250]
    return ip, device


def log_activity(request, user, username, role, action, status_):
    ip, device = client_meta(request)
    LoginActivity.objects.create(
        user=user, username=username, role=role, action=action,
        status=status_, ip_address=ip, device=device,
    )


def audit(actor, action, target='', details=''):
    AuditLog.objects.create(actor=actor, action=action, target=target, details=details)


# ---------------------------------------------------------------- auth

class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        engine.tick()
        return Response(UserSerializer(request.user).data)


class LoginView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        ident = (request.data.get('username') or '').strip().lower()
        password = request.data.get('password') or ''
        expect_admin = bool(request.data.get('admin'))
        remember = bool(request.data.get('remember'))

        if not ident or not password:
            return Response({'detail': 'Matric number/email and password are required.'}, 400)

        try:
            user = User.objects.get(Q(username__iexact=ident) | Q(matric_number__iexact=ident))
        except User.DoesNotExist:
            log_activity(request, None, ident, '', LoginActivity.Action.FAILED_LOGIN, 'failed')
            return Response({'detail': 'Invalid credentials.'}, 401)

        if user.is_locked():
            remaining = int((user.locked_until - timezone.now()).total_seconds() // 60) + 1
            log_activity(request, user, user.username, user.role, LoginActivity.Action.LOGIN, 'locked')
            return Response({'detail': f'Account locked. Try again in {remaining} minute(s).'}, 423)

        if user.is_suspended:
            log_activity(request, user, user.username, user.role, LoginActivity.Action.LOGIN, 'failed')
            return Response({'detail': 'This account is suspended. Contact the laundry owner.'}, 403)

        is_admin_role = user.role in (User.Role.OWNER, User.Role.CREW)
        if expect_admin != is_admin_role:
            if expect_admin:
                return Response({'detail': 'This is not an admin account. Use the student login.'}, 403)
            return Response({'detail': 'Admin accounts must use "Login as Admin".'}, 403)

        auth_user = authenticate(request, username=user.username, password=password)
        if auth_user is None:
            user.failed_attempts += 1
            if user.failed_attempts >= RULES['FAILED_ATTEMPTS_LOCK']:
                user.locked_until = timezone.now() + timedelta(minutes=RULES['LOCK_MINUTES'])
                user.failed_attempts = 0
                user.save(update_fields=['failed_attempts', 'locked_until'])
                log_activity(request, user, user.username, user.role, LoginActivity.Action.LOCKOUT, 'locked')
                return Response({'detail': 'Too many failed attempts. Account locked for 15 minutes.'}, 423)
            user.save(update_fields=['failed_attempts'])
            log_activity(request, user, user.username, user.role, LoginActivity.Action.FAILED_LOGIN, 'failed')
            return Response({'detail': 'Invalid credentials.'}, 401)

        user.failed_attempts = 0
        user.save(update_fields=['failed_attempts'])
        login(request, user)
        if not remember:
            request.session.set_expiry(0)
        log_activity(request, user, user.username, user.role, LoginActivity.Action.LOGIN, 'success')
        engine.tick()

        route = {'owner': '/admin/dashboard', 'crew': '/crew/faults', 'student': '/student/status'}[user.role]
        return Response({'user': UserSerializer(user).data, 'redirect': route})


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        reason = request.data.get('reason', 'manual')  # manual | auto
        action = LoginActivity.Action.LOGOUT if reason == 'manual' else LoginActivity.Action.AUTO_LOGOUT
        log_activity(request, request.user, request.user.username, request.user.role,
                     action, 'success')
        logout(request)
        return Response({'detail': 'Logged out.'})


class RegisterView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        ser = RegisterSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        user = ser.save()
        log_activity(request, user, user.username, user.role, LoginActivity.Action.SIGNUP, 'success')
        login(request, user)
        return Response({'user': UserSerializer(user).data, 'redirect': '/student/status'}, 201)


@api_view(['GET'])
@permission_classes([AllowAny])
def public_board(request):
    """Read-only mini preview for the login page: counts only, no booking."""
    engine.tick()
    machines = Machine.objects.all()
    washers = [m for m in machines if m.machine_type == 'washer']
    dryers = [m for m in machines if m.machine_type == 'dryer']
    free = lambda ms: sum(1 for m in ms if m.status == Machine.Status.AVAILABLE)
    return Response({
        'washers': len(washers), 'dryers': len(dryers),
        'washers_available': free(washers), 'dryers_available': free(dryers),
        'machines': [MachineSerializer(m).data for m in machines],
        'updated_at': timezone.now(),
    })


DEMO_USERS = [
    # username, name, role, note
    ('aisyah.rahman@siswa.ukm.edu.my', 'Aisyah Rahman', 'student', 'New account'),
    ('daniel.lim@siswa.ukm.edu.my', 'Daniel Lim', 'student', 'Active booking on a washer'),
    ('nurul.huda@siswa.ukm.edu.my', 'Nurul Huda', 'student', 'Next cycle issues the RM1 voucher'),
    ('farid.hakim@siswa.ukm.edu.my', 'Farid Hakim', 'student', 'Has 1 claimed RM1 voucher'),
    ('siti.mariam@siswa.ukm.edu.my', 'Siti Mariam', 'student', 'Queued on a dryer at position 2'),
    ('kevin.tan@siswa.ukm.edu.my', 'Kevin Tan', 'student', 'Has 1 unpaid RM1 late penalty'),
    ('owner@onlinelaundry.ukm.edu.my', 'Encik Razak', 'owner', 'Owner'),
    ('hafiz.crew@onlinelaundry.ukm.edu.my', 'Hafiz Ismail', 'crew', 'Maintenance Crew'),
    ('rosnah.crew@onlinelaundry.ukm.edu.my', 'Rosnah Yusof', 'crew', 'Maintenance Crew'),
]


@api_view(['GET'])
@permission_classes([AllowAny])
def demo_accounts(request):
    """Demo accounts for the login page autofill panel.
    Disabled in production via SHOW_DEMO_ACCOUNTS=false."""
    if not settings.SHOW_DEMO_ACCOUNTS:
        return Response({'enabled': False, 'users': []})
    return Response({
        'enabled': True,
        'password': 'Demo@1234',
        'users': [{'username': u, 'name': n, 'role': r, 'note': note}
                  for u, n, r, note in DEMO_USERS],
    })


def email_alert(user, subject, message):
    """Critical alerts by email (cycle ended, penalty warning).
    Console backend in dev; SMTP in production (see settings EMAIL)."""
    if not user or not user.email:
        return
    try:
        send_mail(subject, message, 'laundry@ukm.edu.my', [user.email], fail_silently=True)
    except Exception:
        pass


# ---------------------------------------------------------------- student board

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def board(request):
    engine.tick()
    engine.simulate_traffic()
    machines = [MachineSerializer(m).data for m in Machine.objects.all().order_by('code')]
    me = request.user
    my_queues = QueueSerializer(
        QueueEntry.objects.filter(user=me), many=True).data
    my_penalties = PenaltySerializer(
        Penalty.objects.filter(user=me, paid=False, reversed_at__isnull=True), many=True).data
    my_voucher = Voucher.objects.filter(user=me, claimed_at__isnull=True, used_at__isnull=True).count()
    queue_counts = {
        t: QueueEntry.objects.filter(machine_type=t).count()
        for t in (Machine.Type.WASHER, Machine.Type.DRYER)
    }
    return Response({
        'machines': machines,
        'my_queues': my_queues,
        'queue_counts': queue_counts,
        'my_penalties': my_penalties,
        'unclaimed_vouchers': my_voucher,
        'uses_to_next_voucher': me.uses_to_next_voucher,
        'now': timezone.now(),
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def book(request, pk):
    me = request.user
    if me.role != User.Role.STUDENT:
        return Response({'detail': 'Only students can book machines.'}, 403)
    try:
        with transaction.atomic():
            m = Machine.objects.select_for_update().get(pk=pk)
            if m.status != Machine.Status.AVAILABLE:
                return Response({'detail': f'{m.code} is no longer available.'}, 409)
            # one active booking/queue per machine type
            if Machine.objects.select_for_update().filter(
                    current_user=me, machine_type=m.machine_type,
                    status__in=[Machine.Status.RESERVED, Machine.Status.IN_USE, Machine.Status.FINISHED]).exists():
                return Response({'detail': f'You already have an active {m.machine_type}.'}, 409)
            QueueEntry.objects.filter(user=me, machine_type=m.machine_type).delete()
            m.status = Machine.Status.RESERVED
            m.current_user = me
            m.hold_expires_at = timezone.now() + timedelta(minutes=RULES['HOLD_MINUTES'])
            m.save(update_fields=['status', 'current_user', 'hold_expires_at', 'updated_at'])
            data = MachineSerializer(m).data
    except Machine.DoesNotExist:
        return Response({'detail': 'Machine not found.'}, 404)
    data['hold_minutes'] = RULES['HOLD_MINUTES']
    return Response(data)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def cancel_booking(request, pk):
    try:
        with transaction.atomic():
            m = Machine.objects.select_for_update().get(pk=pk)
            if m.current_user != request.user or m.status != Machine.Status.RESERVED:
                return Response({'detail': 'This hold is not yours to release.'}, 403)
            m.status = Machine.Status.AVAILABLE
            m.current_user = None
            m.hold_expires_at = None
            m.save(update_fields=['status', 'current_user', 'hold_expires_at', 'updated_at'])
    except Machine.DoesNotExist:
        return Response({'detail': 'Machine not found.'}, 404)
    engine._assign_free_machines()
    return Response(MachineSerializer(m).data)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def pay(request, pk):
    """Payment-gateway checkout (ToyyibPay/Billplz sandbox in production).
    Creates a Payment, starts the cycle, applies an unclaimed voucher if asked."""
    me = request.user
    method = request.data.get('method', 'fpx')
    use_voucher = bool(request.data.get('use_voucher'))
    fail = request.data.get('fail') is True  # sandbox: simulate a declined payment

    try:
        with transaction.atomic():
            m = Machine.objects.select_for_update().get(pk=pk)
            if m.current_user != me or m.status != Machine.Status.RESERVED:
                return Response({'detail': 'Your hold on this machine has expired.'}, 409)

            amount = m.fee_rm
            voucher = None
            if use_voucher:
                voucher = Voucher.objects.select_for_update().filter(
                    user=me, claimed_at__isnull=True, used_at__isnull=True).first()
                if not voucher:
                    return Response({'detail': 'No voucher available.'}, 400)

            payment = Payment.objects.create(
                user=me, method=method, amount_rm=amount,
                status=Payment.Status.FAILED if fail else Payment.Status.SUCCESS,
                purpose='wash_fee',
            )
            if fail:
                return Response({'detail': 'Payment was declined by the gateway. '
                                           'Your hold is still active — try again.',
                                 'payment': PaymentSerializer(payment).data}, 402)

            usage = UsageRecord.objects.create(
                user=me, machine=m, started_at=timezone.now(),
                fee_rm=amount, voucher_applied=bool(voucher),
            )
            payment.usage = usage
            payment.save(update_fields=['usage'])
            if voucher:
                voucher.claimed_at = timezone.now()
                voucher.used_at = timezone.now()
                voucher.used_on_usage = usage
                voucher.save(update_fields=['claimed_at', 'used_at', 'used_on_usage'])

            m.status = Machine.Status.IN_USE
            m.cycle_started_at = timezone.now()
            m.cycle_ends_at = timezone.now() + timedelta(minutes=m.cycle_minutes)
            m.hold_expires_at = None
            m.save(update_fields=['status', 'cycle_started_at', 'cycle_ends_at',
                                  'hold_expires_at', 'updated_at'])
            QueueEntry.objects.filter(user=me, machine_type=m.machine_type).delete()
            data = {'payment': PaymentSerializer(payment).data,
                    'machine': MachineSerializer(m).data,
                    'usage': UsageSerializer(usage).data}
    except Machine.DoesNotExist:
        return Response({'detail': 'Machine not found.'}, 404)
    return Response(data)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def collect(request, pk):
    me = request.user
    try:
        m = Machine.objects.get(pk=pk)
    except Machine.DoesNotExist:
        return Response({'detail': 'Machine not found.'}, 404)
    if m.current_user != me or m.status != Machine.Status.FINISHED:
        return Response({'detail': 'This machine is not waiting for your collection.'}, 403)
    engine.collect(m, me)
    engine._assign_free_machines()
    return Response(MachineSerializer(m).data)


# ---------------------------------------------------------------- queue

@api_view(['POST', 'GET'])
@permission_classes([IsAuthenticated])
def queue(request):
    me = request.user
    if request.method == 'GET':
        entries = QueueEntry.objects.order_by('machine_type', 'position')
        return Response(QueueSerializer(entries, many=True).data)

    machine_type = request.data.get('machine_type')
    if machine_type not in (Machine.Type.WASHER, Machine.Type.DRYER):
        return Response({'detail': 'machine_type must be washer or dryer.'}, 400)
    if Machine.objects.filter(current_user=me, machine_type=machine_type,
                              status__in=[Machine.Status.RESERVED, Machine.Status.IN_USE,
                                          Machine.Status.FINISHED]).exists():
        return Response({'detail': f'You already have an active {machine_type}.'}, 409)
    if QueueEntry.objects.filter(user=me, machine_type=machine_type).exists():
        return Response({'detail': 'You are already in this queue.'}, 409)
    with transaction.atomic():
        last = QueueEntry.objects.select_for_update().filter(machine_type=machine_type) \
            .aggregate(pos=Count('id'))['pos']
        QueueEntry.objects.create(user=me, machine_type=machine_type, position=(last or 0) + 1)
        # free machine? assign immediately
    engine._assign_free_machines()
    entry = QueueEntry.objects.get(user=me, machine_type=machine_type)
    return Response(QueueSerializer(entry).data, 201)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def leave_queue(request):
    QueueEntry.objects.filter(user=request.user).delete()
    # re-pack positions
    for mt in (Machine.Type.WASHER, Machine.Type.DRYER):
        for i, e in enumerate(QueueEntry.objects.filter(machine_type=mt).order_by('position'), start=1):
            if e.position != i:
                e.position = i
                e.save(update_fields=['position'])
    return Response({'detail': 'Left the queue.'})


# ---------------------------------------------------------------- student pages

class MyUsageView(generics.ListAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = UsageSerializer

    def get_queryset(self):
        return UsageRecord.objects.filter(user=self.request.user)


class MyPaymentsView(generics.ListAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = PaymentSerializer

    def get_queryset(self):
        return Payment.objects.filter(user=self.request.user)


class MyVouchersView(generics.ListAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = VoucherSerializer

    def get_queryset(self):
        return Voucher.objects.filter(user=self.request.user)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def claim_voucher(request, pk):
    v = Voucher.objects.filter(pk=pk, user=request.user,
                               claimed_at__isnull=True, used_at__isnull=True).first()
    if not v:
        return Response({'detail': 'Voucher not available.'}, 404)
    v.claimed_at = timezone.now()
    v.save(update_fields=['claimed_at'])
    return Response(VoucherSerializer(v).data)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def pay_penalty(request, pk):
    p = Penalty.objects.select_for_update().filter(pk=pk, user=request.user).first()
    if not p:
        return Response({'detail': 'Penalty not found.'}, 404)
    if p.paid:
        return Response({'detail': 'Already paid.'}, 409)
    method = request.data.get('method', 'fpx')
    if request.data.get('fail') is True:
        Payment.objects.create(user=request.user, method=method,
                               amount_rm=p.amount_rm, status=Payment.Status.FAILED,
                               purpose='penalty')
        return Response({'detail': 'Payment was declined by the gateway.'}, 402)
    p.paid = True
    p.save(update_fields=['paid'])
    Payment.objects.create(user=request.user, method=method, amount_rm=p.amount_rm,
                           status=Payment.Status.SUCCESS, purpose='penalty', usage=p.usage)
    return Response(PenaltySerializer(p).data)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def alerts(request):
    """In-page alert inbox (web-push backup): events aimed at the current user."""
    me = request.user
    out = []
    for m in Machine.objects.filter(current_user=me):
        if m.status == Machine.Status.FINISHED:
            out.append({'type': 'cycle_end', 'machine': m.code,
                        'message': f'{m.name} finished. Collect within '
                                   f'{RULES["COLLECT_GRACE_MINUTES"]} minutes to avoid the RM1 penalty.',
                        'at': m.cycle_finished_at})
        elif m.status == Machine.Status.RESERVED and m.hold_expires_at:
            out.append({'type': 'hold_reminder', 'machine': m.code,
                        'message': f'Confirm payment for {m.name} before the 15-minute hold expires.',
                        'at': m.hold_expires_at})
    for q in QueueEntry.objects.filter(user=me, notified=True):
        out.append({'type': 'your_turn', 'machine': None,
                    'message': 'Your turn! A machine is being held for you.',
                    'at': q.joined_at})
    return Response(out)


class ReportFaultView(generics.CreateAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = FaultSerializer

    def perform_create(self, serializer):
        serializer.save(reported_by=self.request.user)
        audit(self.request.user, 'report_fault',
              serializer.instance.machine.code, serializer.instance.description[:120])


# ---------------------------------------------------------------- crew

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def crew_tasks(request):
    if request.user.role not in (User.Role.CREW, User.Role.OWNER):
        return Response({'detail': 'Crew access only.'}, 403)
    faults = FaultReport.objects.exclude(status=FaultReport.Status.RESOLVED)
    resolved = FaultReport.objects.filter(status=FaultReport.Status.RESOLVED)[:10]
    unknown = Machine.objects.filter(status=Machine.Status.UNKNOWN)
    return Response({
        'tasks': FaultSerializer(faults, many=True).data,
        'resolved': FaultSerializer(resolved, many=True).data,
        'offline': [MachineSerializer(m).data for m in unknown],
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def update_fault(request, pk):
    me = request.user
    if me.role not in (User.Role.CREW, User.Role.OWNER):
        return Response({'detail': 'Crew access only.'}, 403)
    f = FaultReport.objects.filter(pk=pk).first()
    if not f:
        return Response({'detail': 'Fault not found.'}, 404)
    new_status = request.data.get('status')
    if new_status not in FaultReport.Status.values:
        return Response({'detail': 'Invalid status.'}, 400)
    if new_status == FaultReport.Status.RESOLVED and me.role != User.Role.CREW:
        return Response({'detail': 'Only the maintenance crew can mark a fault resolved.'}, 403)
    f.status = new_status
    f.resolution_notes = request.data.get('notes', f.resolution_notes)
    if new_status == FaultReport.Status.RESOLVED:
        f.resolved_at = timezone.now()
        f.assigned_to = me
    f.save()
    if new_status == FaultReport.Status.RESOLVED and f.machine.status == Machine.Status.OUT_OF_ORDER:
        with transaction.atomic():
            m = Machine.objects.select_for_update().get(pk=f.machine_id)
            m.status = Machine.Status.AVAILABLE
            m.save(update_fields=['status', 'updated_at'])
        engine._assign_free_machines()
    audit(me, 'update_fault', f.machine.code, f'status -> {new_status}')
    return Response(FaultSerializer(f).data)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def restore_machine(request, pk):
    """Crew marks a status-unknown machine back online (heartbeat restored)."""
    me = request.user
    if me.role not in (User.Role.CREW, User.Role.OWNER):
        return Response({'detail': 'Crew access only.'}, 403)
    try:
        with transaction.atomic():
            m = Machine.objects.select_for_update().get(pk=pk)
            m.heartbeat_at = timezone.now()
            if m.status == Machine.Status.UNKNOWN:
                m.status = Machine.Status.AVAILABLE
            m.save(update_fields=['heartbeat_at', 'status', 'updated_at'])
    except Machine.DoesNotExist:
        return Response({'detail': 'Machine not found.'}, 404)
    engine._assign_free_machines()
    audit(me, 'restore_machine', m.code, 'heartbeat restored')
    return Response(MachineSerializer(m).data)


# ---------------------------------------------------------------- admin dashboard

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def dashboard(request):
    if request.user.role != User.Role.OWNER:
        return Response({'detail': 'Owner access only.'}, 403)
    engine.tick()
    now = timezone.now()
    today0 = now.replace(hour=0, minute=0, second=0, microsecond=0)
    week_ago = today0 - timedelta(days=13)

    uses_today = UsageRecord.objects.filter(started_at__gte=today0).count()
    penalties = Penalty.objects.filter(reversed_at__isnull=True)
    vouchers = Voucher.objects
    open_faults = FaultReport.objects.exclude(status=FaultReport.Status.RESOLVED)

    # utilisation: busy machine-minutes / (10 machines x 14 h x 14 days)
    busy_min = sum(
        (u.ended_at - u.started_at).total_seconds() / 60
        for u in UsageRecord.objects.filter(started_at__gte=week_ago) if u.ended_at)
    cap_min = 10 * 14 * 60 * 14
    util = round(100 * busy_min / cap_min, 1) if cap_min else 0

    # usage per day (14 days)
    days, per_day = [], []
    for i in range(13, -1, -1):
        d0 = today0 - timedelta(days=i)
        d1 = d0 + timedelta(days=1)
        days.append(d0.strftime('%d %b'))
        per_day.append(UsageRecord.objects.filter(started_at__gte=d0, started_at__lt=d1).count())

    # peak hours (total by hour of day, last 14 days, 08:00-22:00)
    hours, per_hour = [], []
    for h in range(8, 23):
        hours.append(f'{h:02d}:00')
        per_hour.append(UsageRecord.objects.filter(
            started_at__gte=week_ago, started_at__hour=h).count())

    # utilisation per machine
    per_machine = []
    for m in Machine.objects.order_by('code'):
        per_machine.append({
            'code': m.code,
            'uses': UsageRecord.objects.filter(machine=m, started_at__gte=week_ago).count(),
            'status': m.status,
        })

    # queue joins per day (activity trend)
    queue_trend = []
    for i in range(13, -1, -1):
        d0 = today0 - timedelta(days=i)
        d1 = d0 + timedelta(days=1)
        qs = QueueEntry.objects.filter(joined_at__gte=d0, joined_at__lt=d1).count()
        queue_trend.append({'day': d0.strftime('%d %b'), 'joins': qs})

    return Response({
        'cards': {
            'uses_today': uses_today,
            'utilisation_pct': min(util, 99.9),
            'penalties_rm': float(sum(p.amount_rm for p in penalties)),
            'penalties_count': penalties.count(),
            'vouchers_issued': vouchers.count(),
            'vouchers_used': vouchers.filter(used_at__isnull=False).count(),
            'open_faults': open_faults.count(),
            'students': User.objects.filter(role=User.Role.STUDENT).count(),
        },
        'charts': {
            'usage_per_day': {'labels': days, 'values': per_day},
            'peak_hours': {'labels': hours, 'values': per_hour},
            'per_machine': per_machine,
            'queue_trend': queue_trend,
        },
    })


class LoginActivityView(generics.ListAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = LoginActivitySerializer

    def get_queryset(self):
        if self.request.user.role != User.Role.OWNER:
            return LoginActivity.objects.none()
        qs = LoginActivity.objects.all()
        q = self.request.query_params.get('q')
        if q:
            qs = qs.filter(Q(username__icontains=q) | Q(ip_address__icontains=q)
                           | Q(device__icontains=q))
        role = self.request.query_params.get('role')
        if role:
            qs = qs.filter(role=role)
        action = self.request.query_params.get('action')
        if action:
            qs = qs.filter(action=action)
        status_ = self.request.query_params.get('status')
        if status_:
            qs = qs.filter(status=status_)
        date = self.request.query_params.get('date')
        if date:
            qs = qs.filter(timestamp__date=date)
        return qs[:500]

    def list(self, request, *args, **kwargs):
        if request.query_params.get('export') == 'csv':
            rows = self.get_queryset()
            resp = HttpResponse(content_type='text/csv')
            resp['Content-Disposition'] = 'attachment; filename="login_activity.csv"'
            w = csv.writer(resp)
            w.writerow(['id', 'user', 'role', 'action', 'status', 'timestamp', 'ip_address', 'device'])
            for r in rows:
                w.writerow([r.id, r.username, r.role, r.action, r.status,
                            r.timestamp.strftime('%Y-%m-%d %H:%M:%S'), r.ip_address or '', r.device])
            return resp
        return super().list(request, *args, **kwargs)


class MachinesAdminView(generics.ListCreateAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = MachineSerializer

    def get_queryset(self):
        return Machine.objects.order_by('code')

    def create(self, request, *args, **kwargs):
        if request.user.role != User.Role.OWNER:
            return Response({'detail': 'Owner access only.'}, 403)
        resp = super().create(request, *args, **kwargs)
        audit(request.user, 'add_machine', request.data.get('code', ''), str(request.data))
        return resp


class MachineDetailView(generics.RetrieveUpdateAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = MachineSerializer

    def get_queryset(self):
        return Machine.objects.all()

    def update(self, request, *args, **kwargs):
        if request.user.role != User.Role.OWNER:
            return Response({'detail': 'Owner access only.'}, 403)
        obj = self.get_object()
        resp = super().update(request, *args, **kwargs)
        audit(request.user, 'edit_machine', obj.code, str(request.data))
        return resp


class StudentsAdminView(generics.ListAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = UserSerializer

    def get_queryset(self):
        if self.request.user.role != User.Role.OWNER:
            return User.objects.none()
        qs = User.objects.filter(role=User.Role.STUDENT)
        q = self.request.query_params.get('q')
        if q:
            qs = qs.filter(Q(username__icontains=q) | Q(matric_number__icontains=q)
                           | Q(first_name__icontains=q))
        return qs


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def admin_user_action(request, pk):
    if request.user.role != User.Role.OWNER:
        return Response({'detail': 'Owner access only.'}, 403)
    u = User.objects.filter(pk=pk).first()
    if not u:
        return Response({'detail': 'User not found.'}, 404)
    act = request.data.get('action')
    if act == 'suspend':
        u.is_suspended = True
        u.save(update_fields=['is_suspended'])
    elif act == 'activate':
        u.is_suspended = False
        u.save(update_fields=['is_suspended'])
    elif act == 'reset_password':
        import secrets as _s
        pw = _s.token_hex(5)
        u.set_password(pw)
        u.failed_attempts = 0
        u.locked_until = None
        u.save(update_fields=['password', 'failed_attempts', 'locked_until'])
        audit(request.user, 'reset_password', u.username, '')
        return Response({'detail': 'Password reset.', 'temp_password': pw})
    else:
        return Response({'detail': 'Unknown action.'}, 400)
    audit(request.user, act, u.username, '')
    return Response(UserSerializer(u).data)


class PenaltiesAdminView(generics.ListAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = PenaltySerializer

    def get_queryset(self):
        if self.request.user.role != User.Role.OWNER:
            return Penalty.objects.none()
        return Penalty.objects.all()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def reverse_penalty(request, pk):
    if request.user.role != User.Role.OWNER:
        return Response({'detail': 'Owner access only.'}, 403)
    p = Penalty.objects.filter(pk=pk).first()
    if not p:
        return Response({'detail': 'Penalty not found.'}, 404)
    reason = (request.data.get('reason') or '').strip()
    if not reason:
        return Response({'detail': 'A reason is required to reverse a penalty.'}, 400)
    p.reversed_at = timezone.now()
    p.reversed_by = request.user
    p.reverse_reason = reason
    p.save(update_fields=['reversed_at', 'reversed_by', 'reverse_reason'])
    audit(request.user, 'reverse_penalty', f'penalty#{p.pk}', reason)
    return Response(PenaltySerializer(p).data)


class VouchersAdminView(generics.ListAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = VoucherSerializer

    def get_queryset(self):
        if self.request.user.role != User.Role.OWNER:
            return Voucher.objects.none()
        return Voucher.objects.select_related('user')


class FaultsAdminView(generics.ListAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = FaultSerializer

    def get_queryset(self):
        if self.request.user.role not in (User.Role.OWNER, User.Role.CREW):
            return FaultReport.objects.none()
        return FaultReport.objects.all()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def assign_fault(request, pk):
    if request.user.role != User.Role.OWNER:
        return Response({'detail': 'Owner access only.'}, 403)
    f = FaultReport.objects.filter(pk=pk).first()
    if not f:
        return Response({'detail': 'Fault not found.'}, 404)
    crew_id = request.data.get('crew_id')
    crew = User.objects.filter(pk=crew_id, role=User.Role.CREW).first()
    if not crew:
        return Response({'detail': 'Crew member not found.'}, 404)
    f.assigned_to = crew
    f.save(update_fields=['assigned_to'])
    audit(request.user, 'assign_fault', f.machine.code, f'to {crew.username}')
    return Response(FaultSerializer(f).data)


class AuditLogView(generics.ListAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = AuditLogSerializer

    def get_queryset(self):
        if self.request.user.role != User.Role.OWNER:
            return AuditLog.objects.none()
        return AuditLog.objects.all()[:300]


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def crew_list(request):
    if request.user.role != User.Role.OWNER:
        return Response({'detail': 'Owner access only.'}, 403)
    return Response(UserSerializer(User.objects.filter(role=User.Role.CREW), many=True).data)
