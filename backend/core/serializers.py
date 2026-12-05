import re

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers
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
        ]


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, style={'input_type': 'password'})
    confirm_password = serializers.CharField(write_only=True, style={'input_type': 'password'})
    pdpa_consent = serializers.BooleanField(write_only=True)

    class Meta:
        model = User
        fields = ['first_name', 'matric_number', 'email', 'phone', 'password', 'confirm_password', 'pdpa_consent']

    def validate_email(self, value):
        value = value.strip().lower()
        allowed = ('@ukm.edu.my', '@student.ukm.edu.my', '@siswa.ukm.edu.my')
        if not value.endswith(allowed):
            raise serializers.ValidationError(
                'Use your UKM email address (@ukm.edu.my, @student.ukm.edu.my or @siswa.ukm.edu.my).')
        if User.objects.filter(username=value).exists():
            raise serializers.ValidationError('An account with this email already exists.')
        return value

    def validate_matric_number(self, value):
        value = value.strip().upper()
        if not value:
            raise serializers.ValidationError('Matric number is required.')
        if not re.fullmatch(r'A[0-9]{6}', value):
            raise serializers.ValidationError('Matric number looks like A187001 (letter A followed by 6 digits).')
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
        fields = ['id', 'machine', 'machine_code', 'started_at', 'ended_at', 'collected_at', 'fee_rm', 'voucher_applied']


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
