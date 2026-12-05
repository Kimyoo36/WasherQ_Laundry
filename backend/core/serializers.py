import re

from django.conf import settings
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import validate_email as django_validate_email
from rest_framework import serializers

# Any standard university/academic email domain: *.edu, *.edu.<cc>, *.ac.<cc>,
# plus Malaysian public universities that don't use .edu.my (usm/utm/unimas/upnm).
UNIVERSITY_EMAIL_RE = re.compile(
    r'^[^@\s]+@(([a-z0-9-]+\.)+(edu(\.[a-z]{2})?|ac\.[a-z]{2})|([a-z0-9-]+\.)*(usm|utm|unimas|upnm)\.my)$',
    re.IGNORECASE,
)

# University-agnostic student/matric ID: UKM A187001, UiTM 2023123456,
# UTM A21EC0012, UM U2101234, USM 154321, etc.
STUDENT_ID_RE = re.compile(r'^[A-Z0-9][A-Z0-9/-]{3,19}$')


def _extra_domains():
    return [d.lstrip('.').lower() for d in
            getattr(settings, 'EXTRA_STUDENT_EMAIL_DOMAINS', [])]


def is_university_email(email):
    value = email.strip().lower()
    domain = value.rsplit('@', 1)[-1]
    if any(domain == d or domain.endswith('.' + d) for d in _extra_domains()):
        return True
    return bool(UNIVERSITY_EMAIL_RE.match(value))
from django.contrib.auth import password_validation
from .models import (
    User, Machine, QueueEntry, UsageRecord, Payment,
    Penalty, Voucher, FaultReport, LoginActivity, AuditLog, Feedback,
)


class UserSerializer(serializers.ModelSerializer):
    uses_to_next_voucher = serializers.IntegerField(read_only=True)

    class Meta:
        model = User
        fields = [
            'id', 'username', 'first_name', 'last_name', 'email', 'role', 'matric_number',
            'phone', 'is_suspended', 'uses_count', 'uses_to_next_voucher', 'date_joined',
            'wallet_balance',
        ]


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, style={'input_type': 'password'})
    confirm_password = serializers.CharField(write_only=True, style={'input_type': 'password'})
    pdpa_consent = serializers.BooleanField(write_only=True)

    class Meta:
        model = User
        fields = ['first_name', 'matric_number', 'email', 'password', 'confirm_password', 'pdpa_consent']

    def validate_email(self, value):
        value = value.strip().lower()
        try:
            django_validate_email(value)
        except DjangoValidationError:
            raise serializers.ValidationError('Enter a valid email address.')
        if not is_university_email(value):
            raise serializers.ValidationError(
                'Use a valid university student email '
                '(e.g. @siswa.ukm.edu.my, @student.usm.my, @university.edu, or @university.ac.uk).')
        if User.objects.filter(username=value).exists():
            raise serializers.ValidationError('An account with this email already exists.')
        return value

    def validate_matric_number(self, value):
        value = value.strip().upper()
        if not value:
            raise serializers.ValidationError('Student / Matric ID is required.')
        if not STUDENT_ID_RE.match(value):
            raise serializers.ValidationError(
                'Student / Matric ID must be 4 to 20 letters or numbers '
                '(e.g. A187001, 2023123456, or A21EC0012).')
        if User.objects.filter(matric_number=value).exists():
            raise serializers.ValidationError('This matric number is already registered.')
        return value

    def validate(self, data):
        if data['password'] != data['confirm_password']:
            raise serializers.ValidationError({'confirm_password': 'Passwords do not match.'})
        try:
            password_validation.validate_password(
                data['password'],
                User(username=data.get('email', ''), first_name=data.get('first_name', '')))
        except DjangoValidationError as e:
            raise serializers.ValidationError({'password': list(e.messages)})
        if not data.get('pdpa_consent'):
            raise serializers.ValidationError({'pdpa_consent': 'You must consent to the PDPA notice to register.'})
        return data

    def create(self, validated):
        validated.pop('confirm_password', None)
        validated.pop('pdpa_consent', None)
        email = validated.pop('email')
        password = validated.pop('password')
        user = User.objects.create_user(
            username=email, email=email, password=password,
            role=User.Role.STUDENT, **validated,
        )
        return user


class MachineSerializer(serializers.ModelSerializer):
    name = serializers.CharField(read_only=True)

    class Meta:
        model = Machine
        fields = [
            'id', 'code', 'name', 'machine_type', 'status', 'cycle_minutes', 'fee_rm',
            'current_user', 'hold_expires_at', 'cycle_ends_at',
            'cycle_finished_at', 'collect_deadline', 'heartbeat_at', 'updated_at',
        ]


class QueueSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source='user.username', read_only=True)

    class Meta:
        model = QueueEntry
        fields = ['id', 'machine_type', 'user', 'username', 'joined_at', 'position', 'notified']


class UsageSerializer(serializers.ModelSerializer):
    machine_code = serializers.CharField(source='machine.code', read_only=True, default=None)

    class Meta:
        model = UsageRecord
        fields = ['id', 'machine', 'machine_code', 'started_at', 'ended_at', 'collected_at',
                  'fee_rm', 'voucher_applied', 'combo_dryer']


class PaymentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Payment
        fields = ['id', 'reference', 'method', 'amount_rm', 'status', 'purpose', 'created_at']


class PenaltySerializer(serializers.ModelSerializer):
    machine_code = serializers.CharField(source='usage.machine.code', read_only=True, default=None)
    student = serializers.CharField(source='user.username', read_only=True, default=None)

    class Meta:
        model = Penalty
        fields = ['id', 'student', 'machine_code', 'amount_rm', 'charged_at', 'paid',
                  'reversed_at', 'reverse_reason', 'heartbeat_lost']


class VoucherSerializer(serializers.ModelSerializer):
    student = serializers.CharField(source='user.username', read_only=True, default=None)

    class Meta:
        model = Voucher
        fields = ['id', 'student', 'code', 'issued_at', 'claimed_at', 'used_at']


class FaultSerializer(serializers.ModelSerializer):
    machine_code = serializers.CharField(source='machine.code', read_only=True)
    reporter = serializers.CharField(source='reported_by.username', read_only=True, default=None)
    assignee = serializers.CharField(source='assigned_to.username', read_only=True, default=None)
    kind_label = serializers.CharField(source='get_kind_display', read_only=True)

    class Meta:
        model = FaultReport
        fields = [
            'id', 'machine', 'machine_code', 'reported_by', 'reporter', 'kind',
            'kind_label', 'description',
            'photo', 'status', 'assigned_to', 'assignee', 'created_at', 'resolved_at', 'resolution_notes',
        ]
        read_only_fields = ['reported_by', 'status', 'resolved_at',
                            'assigned_to', 'resolution_notes']


class LoginActivitySerializer(serializers.ModelSerializer):
    class Meta:
        model = LoginActivity
        fields = ['id', 'user', 'username', 'role', 'action', 'status', 'timestamp', 'ip_address', 'device']


class FeedbackSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source='user.username', read_only=True, default=None)
    machine_code = serializers.CharField(source='machine.code', read_only=True, default=None)

    class Meta:
        model = Feedback
        fields = ['id', 'user', 'username', 'usage', 'machine', 'machine_code',
                  'rating', 'comment', 'created_at']
        read_only_fields = ['user', 'created_at']


class AuditLogSerializer(serializers.ModelSerializer):
    actor = serializers.CharField(source='actor.username', read_only=True, default=None)

    class Meta:
        model = AuditLog
        fields = ['id', 'actor', 'action', 'target', 'details', 'timestamp']
