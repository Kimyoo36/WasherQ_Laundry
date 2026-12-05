import csv
from datetime import timedelta

from django.contrib.auth import authenticate, login, logout
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import Count, Max, Q
from django.http import HttpResponse
from django.utils import timezone
from django.conf import settings
from rest_framework import generics
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated, BasePermission


class IsOwner(BasePermission):
    """Owner-only endpoints (machine management)."""
    message = 'Owner access only.'

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated
                    and request.user.role == User.Role.OWNER)


class NotSuspended(BasePermission):
    """Suspension must take effect immediately, not only at next login."""
    message = 'This account is suspended. Contact the laundry owner.'

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and not request.user.is_suspended)
from decimal import Decimal

from rest_framework import serializers

from rest_framework.response import Response
from rest_framework.views import APIView

from .models import (
    User, Machine, QueueEntry, UsageRecord, Payment, Penalty, Voucher,
    FaultReport, LoginActivity, AuditLog, Notification, WalletTransaction,
    PushSubscription, HoldingBasketItem, Feedback,
)
from .serializers import (
    UserSerializer, RegisterSerializer, MachineSerializer, QueueSerializer,
    UsageSerializer, PaymentSerializer, PenaltySerializer, VoucherSerializer,
    FaultSerializer, LoginActivitySerializer, AuditLogSerializer,
    FeedbackSerializer,
)
from . import engine

RULES = settings.LAUNDRY


def client_meta(request):
    # prefer X-Real-IP (set by our nginx); else the LAST hop of X-Forwarded-For,
    # which proxies append and the client cannot forge.
    ip = request.META.get('HTTP_X_REAL_IP', '')
    if not ip:
        xff = request.META.get('HTTP_X_FORWARDED_FOR', '')
        ip = xff.split(',')[-1].strip() if xff else ''
    if not ip:
        ip = request.META.get('REMOTE_ADDR', '')
    try:
        import ipaddress
        ipaddress.ip_address(ip)
    except ValueError:
        ip = ''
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

        # password is verified BEFORE any account-state response, so a probing
        # caller learns nothing about existence/roles/suspension without it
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

        if user.is_locked():
            log_activity(request, user, user.username, user.role, LoginActivity.Action.FAILED_LOGIN, 'locked')
            return Response({'detail': 'Invalid credentials.'}, 401)

        if user.is_suspended:
            log_activity(request, user, user.username, user.role, LoginActivity.Action.FAILED_LOGIN, 'failed')
            return Response({'detail': 'Invalid credentials.'}, 401)

        is_admin_role = user.role in (User.Role.OWNER, User.Role.CREW)
        if expect_admin != is_admin_role:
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
    """Read-only mini preview for the login page: counts only, no booking.
    No engine.tick() here: anonymous traffic must not take row locks."""
    machines = Machine.objects.all()
    washers = [m for m in machines if m.machine_type == 'washer']
    dryers = [m for m in machines if m.machine_type == 'dryer']
    free = lambda ms: sum(1 for m in ms if m.status == Machine.Status.AVAILABLE)

    class PublicMachineSerializer(MachineSerializer):
        # never expose who is using a machine to anonymous visitors
        current_user = serializers.SerializerMethodField()
        def get_current_user(self, obj):
            return None

    return Response({
        'washers': len(washers), 'dryers': len(dryers),
        'washers_available': free(washers), 'dryers_available': free(dryers),
        'machines': [PublicMachineSerializer(m).data for m in machines],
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
        return Response({'enabled': False, 'users': []}, status=404)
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
@permission_classes([IsAuthenticated, NotSuspended])
def board(request):
    engine.tick()
    if settings.LAUNDRY_SIMULATION:
        engine.simulate_traffic()
    machines = [MachineSerializer(m).data for m in Machine.objects.all().order_by('code')]
    me = request.user
    my_queues = QueueSerializer(
        QueueEntry.objects.filter(user=me), many=True).data
    my_penalties = PenaltySerializer(
        Penalty.objects.filter(user=me, paid=False, reversed_at__isnull=True), many=True).data
    my_voucher = Voucher.objects.filter(user=me, used_at__isnull=True).count()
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
@permission_classes([IsAuthenticated, NotSuspended])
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
@permission_classes([IsAuthenticated, NotSuspended])
def pay(request, pk):
    """Payment-gateway checkout (ToyyibPay/Billplz sandbox in production).
    Creates a Payment, starts the cycle, applies an unclaimed voucher if asked."""
    me = request.user
    method = request.data.get('method', 'fpx')
    if method not in Payment.Method.values:
        return Response({'detail': 'Unsupported payment method.'}, 400)
    combo_requested = bool(request.data.get('combo_dryer'))
    use_voucher = bool(request.data.get('use_voucher'))
    fail = request.data.get('fail') is True  # sandbox: simulate a declined payment

    try:
        with transaction.atomic():
            m = Machine.objects.select_for_update().get(pk=pk)
            combo_dryer = combo_requested and m.machine_type == Machine.Type.WASHER
            if m.current_user != me or m.status != Machine.Status.RESERVED:
                return Response({'detail': 'Your hold on this machine has expired.'}, 409)

            amount = m.fee_rm
            voucher = None
            if use_voucher:
                # claimable (unclaimed) OR claimed-but-unused vouchers are redeemable
                voucher = Voucher.objects.select_for_update().filter(
                    user=me, used_at__isnull=True).first()
                if not voucher:
                    return Response({'detail': 'No voucher available.'}, 400)
                amount = max(Decimal('0.00'), m.fee_rm - Decimal('1.00'))

            if method == 'wallet':
                me = User.objects.select_for_update().get(pk=me.pk)
                if (me.wallet_balance or Decimal('0.00')) < amount:
                    return Response({'detail': 'Insufficient wallet balance. Top up first.'}, 402)

            payment = Payment.objects.create(
                user=me, method=method, amount_rm=amount,
                status=Payment.Status.FAILED if fail else Payment.Status.SUCCESS,
                purpose='wash_fee',
            )
            if method == 'wallet' and not fail:
                me.wallet_balance = me.wallet_balance - amount
                me.save(update_fields=['wallet_balance'])
                WalletTransaction.objects.create(
                    user=me, kind=WalletTransaction.Kind.PAYMENT, amount_rm=-amount,
                    balance_after=me.wallet_balance, reference=payment.reference,
                    notes='Wash fee %s' % m.code)
            if fail:
                return Response({'detail': 'Payment was declined by the gateway. '
                                           'Your hold is still active — try again.',
                                 'payment': PaymentSerializer(payment).data}, 402)

            usage = UsageRecord.objects.create(
                user=me, machine=m, started_at=timezone.now(),
                fee_rm=amount, voucher_applied=bool(voucher), combo_dryer=combo_dryer,
            )
            # keep the payment amount consistent with the discount
            payment.amount_rm = amount
            payment.save(update_fields=['amount_rm'])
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
    with transaction.atomic():
        locked = Machine.objects.select_for_update().get(pk=pk)
        if locked.current_user != me or locked.status != Machine.Status.FINISHED:
            return Response({'detail': 'This machine is not waiting for your collection.'}, 403)
        m = engine.collect(locked, me)
        usage = UsageRecord.objects.filter(machine=m, user=me).order_by('-started_at').first()
    engine._assign_free_machines()
    data = MachineSerializer(m).data
    if usage:
        data['usage_id'] = usage.id
    return Response(data)


# ---------------------------------------------------------------- queue

@api_view(['POST', 'GET'])
@permission_classes([IsAuthenticated, NotSuspended])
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
        max_pos = QueueEntry.objects.select_for_update().filter(machine_type=machine_type) \
            .aggregate(mx=Max('position'))['mx']
        QueueEntry.objects.create(user=me, machine_type=machine_type, position=(max_pos or 0) + 1)
        # a free machine may immediately be reserved for the head of the queue
        engine._assign_free_machines()
        entry = QueueEntry.objects.filter(user=me, machine_type=machine_type).first()
        if entry is None:
            reserved = Machine.objects.filter(current_user=me, machine_type=machine_type,
                                              status=Machine.Status.RESERVED).first()
            if reserved:
                return Response({'assigned': True, 'machine': MachineSerializer(reserved).data,
                                 'message': 'A machine was free — it is now held for you.'}, 200)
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
    v = Voucher.objects.filter(pk=pk, user=request.user, used_at__isnull=True).first()
    if not v:
        return Response({'detail': 'Voucher not available.'}, 404)
    if not v.claimed_at:
        v.claimed_at = timezone.now()
        v.save(update_fields=['claimed_at'])
    return Response(VoucherSerializer(v).data)


@api_view(['POST'])
@permission_classes([IsAuthenticated, NotSuspended])
def pay_penalty(request, pk):
    method = request.data.get('method', 'fpx')
    if method not in Payment.Method.values:
        return Response({'detail': 'Unsupported payment method.'}, 400)
    with transaction.atomic():
        p = Penalty.objects.select_for_update().filter(pk=pk, user=request.user).first()
        if not p:
            return Response({'detail': 'Penalty not found.'}, 404)
        if p.paid or p.reversed_at:
            return Response({'detail': 'Already paid.'}, 409)
        if request.data.get('fail') is True:
            Payment.objects.create(user=request.user, method=method,
                                   amount_rm=p.amount_rm, status=Payment.Status.FAILED,
                                   purpose='penalty')
            return Response({'detail': 'Payment was declined by the gateway.'}, 402)
        me = User.objects.select_for_update().get(pk=request.user.pk)
        if method == 'wallet':
            if (me.wallet_balance or Decimal('0.00')) < p.amount_rm:
                return Response({'detail': 'Insufficient wallet balance.'}, 402)
            me.wallet_balance = me.wallet_balance - p.amount_rm
            me.save(update_fields=['wallet_balance'])
        p.paid = True
        p.save(update_fields=['paid'])
        payment = Payment.objects.create(user=request.user, method=method,
                                         amount_rm=p.amount_rm,
                                         status=Payment.Status.SUCCESS,
                                         purpose='penalty', usage=p.usage)
        if method == 'wallet':
            WalletTransaction.objects.create(
                user=me, kind=WalletTransaction.Kind.PENALTY, amount_rm=-p.amount_rm,
                balance_after=me.wallet_balance, reference=payment.reference,
                notes='Late-collection penalty #%d' % p.pk)
    return Response(PenaltySerializer(p).data)


@api_view(['GET', 'DELETE'])
@permission_classes([IsAuthenticated])
def alerts(request):
    """In-page alert inbox (web-push backup): events aimed at the current user."""
    me = request.user
    if request.method == 'DELETE':
        Notification.objects.filter(user=me, read_at__isnull=True)             .update(read_at=timezone.now())
        return Response({'detail': 'Alerts cleared.'})
    out = []
    for m in Machine.objects.filter(current_user=me):
        if m.status == Machine.Status.FINISHED:
            out.append({'type': 'cycle_end', 'machine': m.code,
                        'message': f'{m.name} finished. Collect within '
                                   f'{RULES["COLLECT_GRACE_MINUTES"]} minutes to avoid the RM1 penalty.',
                        'at': m.cycle_finished_at})
        elif m.status == Machine.Status.RESERVED and m.hold_expires_at:
            out.append({'type': 'hold_reminder', 'machine': m.code,
                        'message': f'Confirm payment for {m.name} before the {RULES["HOLD_MINUTES"]}-minute hold expires.',
                        'at': m.hold_expires_at})
    for n in Notification.objects.filter(user=me, read_at__isnull=True):
        out.append({'type': n.kind, 'machine': n.machine.code if n.machine else None,
                    'message': n.message, 'at': n.created_at, 'id': n.id})
    return Response(out)


ALLOWED_IMAGE_TYPES = ('image/jpeg', 'image/png', 'image/webp')
MAX_PHOTO_MB = 5


def _sniff_image_type(head):
    """Actual file signature check - never trust the client Content-Type."""
    if head.startswith(bytes([0xFF, 0xD8, 0xFF])):
        return "image/jpeg"
    if head.startswith(bytes([0x89]) + b"PNG" + bytes([0x0D, 0x0A, 0x1A, 0x0A])):
        return "image/png"
    if len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    return None




def save_fault_photo(upload):
    """Validate and store an uploaded fault photo under MEDIA_ROOT/faults/.
    Returns the public URL path (/media/faults/<uuid>.<ext>)."""
    import uuid as _uuid
    from django.core.files.storage import default_storage

    if upload.content_type not in ALLOWED_IMAGE_TYPES:
        raise ValueError('Photo must be a JPEG, PNG or WebP image.')
    if upload.size > MAX_PHOTO_MB * 1024 * 1024:
        raise ValueError('Photo must be %d MB or smaller.' % MAX_PHOTO_MB)
    # verify the real file signature (magic bytes), not just the header value
    head = upload.read(16)
    upload.seek(0)
    actual = _sniff_image_type(head)
    if actual is None:
        raise ValueError('File is not a valid JPEG, PNG or WebP image.')
    # extension follows the REAL type, not the declared one
    ext = {'.jpg': '.jpg', 'image/jpeg': '.jpg',
           'image/png': '.png', 'image/webp': '.webp'}[actual]
    name = 'faults/%s%s' % (_uuid.uuid4().hex, ext)
    default_storage.save(name, upload)
    return settings.MEDIA_URL + name


class ReportFaultView(generics.ListCreateAPIView):
    """GET: the logged-in student's own fault reports.
    POST: create a report (JSON or multipart with a photo_file image)."""
    permission_classes = [IsAuthenticated, NotSuspended]
    serializer_class = FaultSerializer

    def get_queryset(self):
        return FaultReport.objects.filter(reported_by=self.request.user)

    def create(self, request, *args, **kwargs):
        # multipart (photo_file / photo) or plain JSON both work
        data = request.data.dict() if hasattr(request.data, 'dict') else dict(request.data)
        upload = request.FILES.get('photo_file') or request.FILES.get('photo')
        # a real upload under 'photo' must not hit the CharField validation
        data.pop('photo', None)
        # plain-string photo values: only our own media paths are accepted
        raw_photo = request.data.get('photo')
        if upload is None and isinstance(raw_photo, str) and raw_photo:
            if not (raw_photo.startswith('/media/faults/') or raw_photo.startswith('/faults/')):
                return Response({'photo': ['Invalid photo value.']}, 400)
            data['photo'] = raw_photo
        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)
        photo_url = None
        if upload is not None:
            try:
                photo_url = save_fault_photo(upload)
            except ValueError as e:
                return Response({'photo_file': [str(e)]}, 400)
            serializer.validated_data['photo'] = photo_url
        with transaction.atomic():
            # capture the running state BEFORE FaultReport.save() flips the
            # machine to OUT_OF_ORDER, then refund the interrupted cycle
            machine = Machine.objects.select_for_update().get(
                pk=serializer.validated_data['machine'].pk)
            was_in_use = machine.status == Machine.Status.IN_USE
            f = serializer.save(reported_by=self.request.user)
            audit(self.request.user, 'report_fault', f.machine.code, f.description[:120])
            if f.kind in FaultReport.BLOCKING_KINDS and was_in_use:
                engine.refund_faulted_cycle(machine, actor=self.request.user)
        out = FaultSerializer(f).data
        return Response(out, status=201)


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
        still_faulty = FaultReport.objects.exclude(status=FaultReport.Status.RESOLVED)             .filter(machine_id=f.machine_id).exists()
        with transaction.atomic():
            m = Machine.objects.select_for_update().get(pk=f.machine_id)
            if not still_faulty:
                # close a cycle interrupted by the fault instead of abandoning it
                if m.current_user_id and m.cycle_started_at:
                    UsageRecord.objects.filter(
                        machine=m, user_id=m.current_user_id, ended_at__isnull=True
                    ).update(ended_at=timezone.now())
                m.status = Machine.Status.AVAILABLE
                m.current_user = None
                m.cycle_started_at = None
                m.cycle_ends_at = None
                m.cycle_finished_at = None
                m.collect_deadline = None
                m.hold_expires_at = None
                m.save(update_fields=['status', 'current_user', 'cycle_started_at',
                                      'cycle_ends_at', 'cycle_finished_at',
                                      'collect_deadline', 'hold_expires_at', 'updated_at'])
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
            m.demo_offline = False
            if m.status == Machine.Status.UNKNOWN:
                m.status = Machine.Status.AVAILABLE
            m.save(update_fields=['heartbeat_at', 'demo_offline', 'status', 'updated_at'])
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
    # local midnight (dashboard is viewed in Malaysia time)
    today0 = timezone.localtime(now).replace(hour=0, minute=0, second=0, microsecond=0)
    week_ago = today0 - timedelta(days=13)

    uses_today = UsageRecord.objects.filter(started_at__gte=today0).count()
    penalties = Penalty.objects.filter(reversed_at__isnull=True)
    vouchers = Voucher.objects
    open_faults = FaultReport.objects.exclude(status=FaultReport.Status.RESOLVED)

    # utilisation: busy machine-minutes / (machines x 14 h x 14 days)
    machines_total = Machine.objects.count() or 10
    busy_min = sum(
        (u.ended_at - u.started_at).total_seconds() / 60
        for u in UsageRecord.objects.filter(started_at__gte=week_ago) if u.ended_at)
    cap_min = machines_total * 14 * 60 * 14
    util = round(100 * busy_min / cap_min, 1) if cap_min else 0

    # usage per day (14 days)
    days, per_day = [], []
    for i in range(13, -1, -1):
        d0 = today0 - timedelta(days=i)
        d1 = d0 + timedelta(days=1)
        days.append(d0.strftime('%d %b'))
        per_day.append(UsageRecord.objects.filter(started_at__gte=d0, started_at__lt=d1).count())

    # peak hours (by local-time hour of day, last 14 days, 08:00-22:00)
    hour_counts = {}
    for u in UsageRecord.objects.filter(started_at__gte=week_ago):
        lh = timezone.localtime(u.started_at).hour
        hour_counts[lh] = hour_counts.get(lh, 0) + 1
    hours, per_hour = [], []
    for h in range(8, 23):
        hours.append(f'{h:02d}:00')
        per_hour.append(hour_counts.get(h, 0))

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
            from django.utils.dateparse import parse_date
            parsed = parse_date(date)
            if parsed is None:
                from rest_framework.exceptions import ValidationError
                raise ValidationError('date must be YYYY-MM-DD')
            qs = qs.filter(timestamp__date=parsed)
        return qs[:500]

    def list(self, request, *args, **kwargs):
        if request.query_params.get('export') == 'csv':
            rows = self.get_queryset()
            resp = HttpResponse(content_type='text/csv')
            resp['Content-Disposition'] = 'attachment; filename="login_activity.csv"'
            w = csv.writer(resp)
            def safe(v):
                # guard against spreadsheet formula injection
                s = str(v)
                return chr(39) + s if s and s[0] in ('=', '+', '-', '@', chr(9), chr(13)) else s
            w.writerow(['id', 'user', 'role', 'action', 'status', 'timestamp', 'ip_address', 'device'])
            for r in rows:
                w.writerow([r.id, safe(r.username), safe(r.role), r.action, r.status,
                            timezone.localtime(r.timestamp).strftime('%Y-%m-%d %H:%M:%S'),
                            r.ip_address or '', safe(r.device)])
            return resp
        return super().list(request, *args, **kwargs)


class MachinesAdminView(generics.ListCreateAPIView):
    permission_classes = [IsAuthenticated, IsOwner]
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
    permission_classes = [IsAuthenticated, IsOwner]
    serializer_class = MachineSerializer

    def get_queryset(self):
        return Machine.objects.all()

    def update(self, request, *args, **kwargs):
        if request.user.role != User.Role.OWNER:
            return Response({'detail': 'Owner access only.'}, 403)
        obj = self.get_object()
        was_in_use = obj.status == Machine.Status.IN_USE
        with transaction.atomic():
            resp = super().update(request, *args, **kwargs)
            obj.refresh_from_db()
            if was_in_use and obj.status == Machine.Status.OUT_OF_ORDER:
                # the owner pulled the plug on a running cycle: refund it
                engine.refund_faulted_cycle(obj, actor=request.user)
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
    if u.role != User.Role.STUDENT:
        return Response({'detail': 'Only student accounts can be managed here.'}, 400)
    if u.pk == request.user.pk:
        return Response({'detail': 'You cannot suspend or reset your own account.'}, 400)
    act = request.data.get('action')
    if act == 'suspend':
        # kill existing sessions so suspension is immediate
        from django.contrib.sessions.models import Session
        for s in Session.objects.filter(expire_date__gte=timezone.now()):
            if s.get_decoded().get('_auth_user_id') == str(u.pk):
                s.delete()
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
    if p.reversed_at:
        return Response({'detail': 'This penalty was already reversed.'}, 409)
    if p.paid:
        return Response({'detail': 'This penalty was already paid — refund it '
                                   'manually before reversing.'}, 409)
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


# ---------------------------------------------------------------- wallet

class WalletSerializer(serializers.ModelSerializer):
    class Meta:
        model = WalletTransaction
        fields = ['id', 'kind', 'amount_rm', 'balance_after', 'reference', 'notes', 'created_at']


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def wallet_view(request):
    me = request.user
    return Response({
        'balance': me.wallet_balance,
        'transactions': WalletSerializer(
            WalletTransaction.objects.filter(user=me)[:20], many=True).data,
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated, NotSuspended])
def wallet_topup(request):
    amount = request.data.get('amount')
    try:
        amount = Decimal(str(amount))
    except Exception:
        return Response({'detail': 'Invalid amount.'}, 400)
    if amount not in (Decimal('10.00'), Decimal('20.00'), Decimal('50.00')):
        return Response({'detail': 'Top-up must be RM 10, RM 20 or RM 50.'}, 400)
    with transaction.atomic():
        me = User.objects.select_for_update().get(pk=request.user.pk)
        new_balance = (me.wallet_balance or Decimal('0.00')) + amount
        if new_balance > Decimal('500.00'):
            return Response({'detail': 'Wallet balance is capped at RM 500.'}, 400)
        me.wallet_balance = new_balance
        me.save(update_fields=['wallet_balance'])
        WalletTransaction.objects.create(
            user=me, kind=WalletTransaction.Kind.TOPUP, amount_rm=amount,
            balance_after=me.wallet_balance, notes='Campus wallet top-up')
    return Response({'balance': me.wallet_balance})


# ---------------------------------------------------------------- push

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def push_subscribe(request):
    endpoint = request.data.get('endpoint')
    if not endpoint:
        return Response({'detail': 'endpoint required.'}, 400)
    keys = request.data.get('keys') or {}
    PushSubscription.objects.update_or_create(
        endpoint=endpoint,
        defaults={'user': request.user, 'p256dh': keys.get('p256dh', ''),
                  'auth': keys.get('auth', '')})
    return Response({'detail': 'Subscribed.'}, status=201)


@api_view(['POST', 'DELETE'])
@permission_classes([IsAuthenticated])
def push_unsubscribe(request):
    endpoint = request.data.get('endpoint') or request.query_params.get('endpoint')
    if not endpoint:
        return Response({'detail': 'endpoint required.'}, 400)
    PushSubscription.objects.filter(user=request.user, endpoint=endpoint).delete()
    return Response({'detail': 'Unsubscribed.'})


# ---------------------------------------------------------------- holding basket

@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def basket_view(request):
    me = request.user
    if request.method == 'GET':
        if me.role == User.Role.STUDENT:
            items = HoldingBasketItem.objects.filter(user=me, claimed_at__isnull=True)
        else:
            items = HoldingBasketItem.objects.select_related('machine', 'user', 'moved_by')[:100]
        data = []
        for it in items:
            data.append({
                'id': it.id, 'basket_number': it.basket_number,
                'machine': it.machine.code if it.machine else None,
                'user': it.user.username, 'notes': it.notes,
                'moved_at': it.moved_at, 'moved_by': it.moved_by.username if it.moved_by else None,
                'claimed_at': it.claimed_at,
            })
        return Response(data)

    # POST: move an overdue FINISHED machine's laundry to a holding basket
    if me.role not in (User.Role.CREW, User.Role.OWNER):
        return Response({'detail': 'Crew access only.'}, 403)
    machine_id = request.data.get('machine_id')
    basket_number = request.data.get('basket_number')
    notes = request.data.get('notes', '')
    try:
        basket_number = int(basket_number)
    except (TypeError, ValueError):
        return Response({'detail': 'basket_number is required.'}, 400)
    if basket_number < 1:
        return Response({'detail': 'basket_number must be 1 or greater.'}, 400)
    # run overdue transitions first so any RM 1 penalty is charged consistently
    engine.tick()
    # ONE transaction holds the row lock across validation AND mutation, so
    # concurrent requests can never create duplicate basket items
    try:
        with transaction.atomic():
            m = Machine.objects.select_for_update().get(pk=machine_id)
            if m.status != Machine.Status.FINISHED:
                return Response({'detail': 'Only finished machines can be moved.'}, 409)
            if not m.collect_deadline or m.collect_deadline > timezone.now():
                return Response({'detail': 'The 20-minute grace period has not passed yet.'}, 409)
            if not m.current_user_id:
                return Response({'detail': 'No active student on this machine.'}, 409)
            usage = UsageRecord.objects.filter(machine=m, user_id=m.current_user_id,
                                               ended_at__isnull=False).order_by('-ended_at').first()
            item = HoldingBasketItem.objects.create(
                machine=m, usage=usage, user_id=m.current_user_id,
                basket_number=basket_number, moved_by=me, notes=notes)
            if usage:
                usage.collected_at = timezone.now()
                usage.save(update_fields=['collected_at'])
            Notification.objects.create(
                user_id=m.current_user_id, kind='basket_moved', machine=m,
                message='Your laundry from %s was moved to Holding Basket #%d. Collect it from the counter.'
                        % (m.code, basket_number))
            AuditLog.objects.create(actor=me, action='move_to_basket', target=m.code,
                                    details='basket #%d%s' % (basket_number, (' — ' + notes) if notes else ''))
            m.status = Machine.Status.AVAILABLE
            m.current_user = None
            m.cycle_finished_at = None
            m.collect_deadline = None
            m.save(update_fields=['status', 'current_user', 'cycle_finished_at',
                                  'collect_deadline', 'updated_at'])
    except (Machine.DoesNotExist, ValueError, TypeError):
        return Response({'detail': 'Machine not found.'}, 404)
    engine._assign_free_machines()
    return Response({'detail': 'Moved to basket #%d.' % basket_number, 'item_id': item.id}, 201)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def basket_claim(request, pk):
    item = HoldingBasketItem.objects.filter(pk=pk, user=request.user).first()
    if not item:
        return Response({'detail': 'Basket item not found.'}, 404)
    if item.claimed_at:
        return Response({'detail': 'Already claimed.'}, 409)
    item.claimed_at = timezone.now()
    item.save(update_fields=['claimed_at'])
    return Response({'detail': 'Marked as retrieved. Thanks!'})


# ---------------------------------------------------------------- peak hours

@api_view(['GET'])
@permission_classes([AllowAny])
def peak_hours(request):
    """Average machine occupancy by hour of day (weekday vs weekend),
    computed from UsageRecord history. Public: helps before login too."""
    from datetime import timedelta

    days = 14
    since = timezone.localtime() - timedelta(days=days)
    qs = UsageRecord.objects.filter(started_at__gte=since)
    machines_total = Machine.objects.count() or 10

    weekday_hours, weekend_hours = {}, {}
    for u in qs:
        local = timezone.localtime(u.started_at)
        d = weekend_hours if local.weekday() >= 5 else weekday_hours
        d.setdefault(local.hour, 0)
        d[local.hour] += 1

    n_weekdays = max(1, sum(1 for i in range(days)
                            if (timezone.localtime() - timedelta(days=i)).weekday() < 5))
    n_weekends = max(1, days - n_weekdays)

    labels, weekday_pct, weekend_pct = [], [], []
    for h in range(8, 23):
        labels.append('%02d:00' % h)
        # average uses per open hour / machine count -> occupancy approximation
        wd = weekday_hours.get(h, 0) / n_weekdays
        we = weekend_hours.get(h, 0) / n_weekends
        weekday_pct.append(round(min(100, wd / machines_total * 100), 1))
        weekend_pct.append(round(min(100, we / machines_total * 100), 1))

    today_weekend = timezone.localtime().weekday() >= 5
    today = weekend_pct if today_weekend else weekday_pct
    quiet = [labels[i] for i, v in enumerate(today) if v <= 15] or \
            [labels[min(range(len(today)), key=lambda i: today[i])]]
    return Response({
        'labels': labels, 'weekday': weekday_pct, 'weekend': weekend_pct,
        'is_weekend': today_weekend,
        'quietest_hours': quiet[:3],
        'peak_hour': labels[max(range(len(today)), key=lambda i: today[i])] if any(today) else None,
    })


@api_view(['GET'])
@permission_classes([AllowAny])
def push_key(request):
    """Public VAPID key for web-push subscription. Empty in dev -> the client
    falls back to in-app notifications."""
    return Response({'public_key': getattr(settings, 'VAPID_PUBLIC_KEY', '')})


# ---------------------------------------------------------------- feedback

@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated, NotSuspended])
def feedback_view(request):
    """Student star feedback. POST: rate a completed cycle (1-5 stars + comment).
    Feedback is service quality only — it never marks machines out of order
    and never creates crew tasks."""
    me = request.user
    if request.method == 'GET':
        qs = Feedback.objects.filter(user=me)
        return Response(FeedbackSerializer(qs, many=True).data)

    rating = request.data.get('rating')
    try:
        rating = int(rating)
    except (TypeError, ValueError):
        return Response({'rating': ['Rating must be a number 1-5.']}, 400)
    if not 1 <= rating <= 5:
        return Response({'rating': ['Rating must be between 1 and 5.']}, 400)
    comment = (request.data.get('comment') or '').strip()[:1000]

    usage = None
    usage_id = request.data.get('usage')
    if usage_id:
        usage = UsageRecord.objects.filter(pk=usage_id, user=me).first()
        if not usage:
            return Response({'usage': ['Usage record not found.']}, 400)
        if Feedback.objects.filter(usage=usage).exists():
            return Response({'detail': 'You already rated this cycle.'}, 409)

    machine = None
    machine_id = request.data.get('machine')
    if machine_id:
        machine = Machine.objects.filter(pk=machine_id).first()
    if machine is None and usage is not None:
        # a rating tied to a cycle always knows which machine it ran on
        machine = usage.machine

    fb = Feedback.objects.create(user=me, usage=usage, machine=machine,
                                 rating=rating, comment=comment)
    return Response(FeedbackSerializer(fb).data, 201)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def feedback_admin(request):
    if request.user.role != User.Role.OWNER:
        return Response({'detail': 'Owner access only.'}, 403)
    qs = Feedback.objects.select_related('user', 'machine')
    from django.db.models import Avg, Count
    stats = qs.aggregate(avg=Avg('rating'), total=Count('id'))
    return Response({
        'stats': {
            'average': round(stats['avg'] or 0, 2),
            'total': stats['total'],
            'by_rating': {str(i): qs.filter(rating=i).count() for i in range(1, 6)},
        },
        'items': FeedbackSerializer(qs[:200], many=True).data,
    })
