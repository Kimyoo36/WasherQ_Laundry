from decimal import Decimal

from django.db import models
from django.contrib.auth.models import AbstractUser
import secrets


def new_reference():
    return secrets.token_hex(8)


def new_voucher_code():
    return secrets.token_hex(4).upper()


def timezone_now():
    from django.utils import timezone
    return timezone.now()


class User(AbstractUser):
    class Role(models.TextChoices):
        STUDENT = "student", "Student"
        OWNER = "owner", "Owner"
        CREW = "crew", "Maintenance Crew"

    role = models.CharField(max_length=20, choices=Role.choices, default=Role.STUDENT)
    matric_number = models.CharField(max_length=20, blank=True, db_index=True)
    phone = models.CharField(max_length=20, blank=True)
    is_suspended = models.BooleanField(default=False)
    failed_attempts = models.PositiveIntegerField(default=0)
    locked_until = models.DateTimeField(null=True, blank=True)
    uses_count = models.PositiveIntegerField(default=0)  # completed cycles
    wallet_balance = models.DecimalField(max_digits=6, decimal_places=2, default=Decimal("0.00"))

    def is_locked(self):
        return bool(self.locked_until and self.locked_until > timezone_now())

    @property
    def uses_to_next_voucher(self):
        return 10 - (self.uses_count % 10)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["matric_number"],
                condition=~models.Q(matric_number=""),
                name="unique_matric_when_set",
            )
        ]


class LoginActivity(models.Model):
    class Action(models.TextChoices):
        LOGIN = "login", "Login"
        FAILED_LOGIN = "failed_login", "Failed Login"
        SIGNUP = "signup", "Sign Up"
        LOGOUT = "logout", "Logout"
        AUTO_LOGOUT = "auto_logout", "Auto Logout"
        LOCKOUT = "lockout", "Account Locked"

    user = models.ForeignKey("User", null=True, blank=True, on_delete=models.SET_NULL)
    username = models.CharField(max_length=150)
    role = models.CharField(max_length=20, blank=True)
    action = models.CharField(max_length=20, choices=Action.choices)
    status = models.CharField(max_length=20, default="success")  # success | failed | locked
    timestamp = models.DateTimeField(auto_now_add=True, db_index=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    device = models.CharField(max_length=250, blank=True)

    class Meta:
        ordering = ["-timestamp"]
        indexes = [models.Index(fields=["action", "role"])]

    def __str__(self):
        return f"{self.username} {self.action} {self.status} @{self.timestamp:%Y-%m-%d %H:%M}"


class Machine(models.Model):
    class Type(models.TextChoices):
        WASHER = "washer", "Washer"
        DRYER = "dryer", "Dryer"

    class Status(models.TextChoices):
        AVAILABLE = "available", "Available"
        RESERVED = "reserved", "Reserved"
        IN_USE = "in_use", "In Use"
        FINISHED = "finished", "Finished"
        OUT_OF_ORDER = "out_of_order", "Out of Order"
        UNKNOWN = "unknown", "Status Unknown"

    code = models.CharField(max_length=10, unique=True)  # W1..W5, D1..D5
    machine_type = models.CharField(max_length=10, choices=Type.choices)
    status = models.CharField(max_length=15, choices=Status.choices, default=Status.AVAILABLE)
    cycle_minutes = models.PositiveIntegerField(default=45)
    fee_rm = models.DecimalField(
        max_digits=5, decimal_places=2, default=Decimal("5.00"),
        help_text="Washers RM 5, dryers RM 6 (seed/migration keeps these in sync)")
    current_user = models.ForeignKey("User", null=True, blank=True, on_delete=models.SET_NULL, related_name="active_machines")
    hold_expires_at = models.DateTimeField(null=True, blank=True)
    cycle_started_at = models.DateTimeField(null=True, blank=True)
    cycle_ends_at = models.DateTimeField(null=True, blank=True)
    cycle_finished_at = models.DateTimeField(null=True, blank=True)
    collect_deadline = models.DateTimeField(null=True, blank=True)
    heartbeat_at = models.DateTimeField(null=True, blank=True)
    demo_offline = models.BooleanField(default=False)  # dev only: force status-unknown demo
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    @property
    def name(self):
        return f"{'Washer' if self.machine_type == 'washer' else 'Dryer'} {self.code[1:]}"

    def __str__(self):
        return f"{self.code} ({self.status})"


class QueueEntry(models.Model):
    machine_type = models.CharField(max_length=10, choices=Machine.Type.choices)
    user = models.ForeignKey("User", on_delete=models.CASCADE)
    joined_at = models.DateTimeField(auto_now_add=True)
    position = models.PositiveIntegerField()
    notified = models.BooleanField(default=False)

    class Meta:
        ordering = ["position"]
        constraints = [
            models.UniqueConstraint(fields=["machine_type", "user"], name="one_queue_per_type"),
        ]


class UsageRecord(models.Model):
    user = models.ForeignKey("User", on_delete=models.CASCADE, related_name="usage_records")
    machine = models.ForeignKey("Machine", on_delete=models.SET_NULL, null=True)
    started_at = models.DateTimeField()
    ended_at = models.DateTimeField(null=True, blank=True)
    collected_at = models.DateTimeField(null=True, blank=True)
    fee_rm = models.DecimalField(max_digits=5, decimal_places=2)
    voucher_applied = models.BooleanField(default=False)
    combo_dryer = models.BooleanField(default=False)  # auto-queue for a dryer when the wash ends
    combo_handed_off = models.BooleanField(default=False)  # engine: hand-off already done

    class Meta:
        ordering = ["-started_at"]


class Payment(models.Model):
    class Method(models.TextChoices):
        FPX = "fpx", "FPX Online Banking"
        EWALLET = "ewallet", "e-Wallet"
        WALLET = "wallet", "Campus Wallet"
        CARD = "card", "Card"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        SUCCESS = "success", "Success"
        FAILED = "failed", "Failed"

    usage = models.ForeignKey("UsageRecord", null=True, blank=True, on_delete=models.SET_NULL)
    user = models.ForeignKey("User", on_delete=models.CASCADE)
    reference = models.CharField(max_length=40, unique=True, default=new_reference)
    method = models.CharField(max_length=10, choices=Method.choices)
    amount_rm = models.DecimalField(max_digits=5, decimal_places=2)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    purpose = models.CharField(max_length=20, default="wash_fee")  # wash_fee | penalty
    created_at = models.DateTimeField(auto_now_add=True)


class Penalty(models.Model):
    usage = models.ForeignKey("UsageRecord", on_delete=models.CASCADE)
    user = models.ForeignKey("User", on_delete=models.CASCADE)
    amount_rm = models.DecimalField(max_digits=5, decimal_places=2, default=1.00)
    charged_at = models.DateTimeField(auto_now_add=True)
    paid = models.BooleanField(default=False)
    reversed_at = models.DateTimeField(null=True, blank=True)
    reversed_by = models.ForeignKey("User", null=True, blank=True, on_delete=models.SET_NULL, related_name="reversed_penalties")
    reverse_reason = models.CharField(max_length=250, blank=True)
    heartbeat_lost = models.BooleanField(default=False)  # penalty paused due to lost IoT signal

    class Meta:
        ordering = ["-charged_at"]


class Voucher(models.Model):
    code = models.CharField(max_length=12, unique=True, default=new_voucher_code)
    user = models.ForeignKey("User", on_delete=models.CASCADE, related_name="vouchers")
    issued_for_use = models.PositiveIntegerField()  # uses_count value when issued
    issued_at = models.DateTimeField(auto_now_add=True)
    claimed_at = models.DateTimeField(null=True, blank=True)
    used_at = models.DateTimeField(null=True, blank=True)
    used_on_usage = models.ForeignKey("UsageRecord", null=True, blank=True, on_delete=models.SET_NULL)

    class Meta:
        ordering = ["-issued_at"]


class FaultReport(models.Model):
    class Status(models.TextChoices):
        OPEN = "open", "Open"
        IN_REPAIR = "in_repair", "In Repair"
        RESOLVED = "resolved", "Resolved"

    class Kind(models.TextChoices):
        FAULTY = "faulty", "Faulty"
        DIRTY = "dirty", "Dirty"
        MECHANICAL = "mechanical", "Mechanical / Won't start"
        LEAK = "leak", "Water leak / Soap overflow"
        NOT_HEATING = "not_heating", "Not heating / Not drying properly"
        PAYMENT_ERROR = "payment_error", "Payment / Start error"
        UNATTENDED = "unattended", "Unattended clothes / Leftover items"

    # kinds that take the machine out of service; the rest (payment_error,
    # unattended, dirty) notify staff without blocking booking
    BLOCKING_KINDS = {Kind.FAULTY, Kind.MECHANICAL, Kind.LEAK, Kind.NOT_HEATING}

    machine = models.ForeignKey("Machine", on_delete=models.CASCADE, related_name="faults")
    reported_by = models.ForeignKey("User", null=True, blank=True, on_delete=models.SET_NULL)
    kind = models.CharField(max_length=20, choices=Kind.choices, default=Kind.MECHANICAL)
    description = models.TextField()
    photo = models.CharField(max_length=500, blank=True)  # URL / filename
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.OPEN)
    assigned_to = models.ForeignKey("User", null=True, blank=True, on_delete=models.SET_NULL, related_name="assigned_faults")
    created_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolution_notes = models.TextField(blank=True)

    class Meta:
        ordering = ["-created_at"]

    def save(self, *args, **kwargs):
        # A student fault report should not destroy a running cycle: the machine
        # goes Out of Order (blocked from booking) but the interrupted cycle is
        # closed honestly when the fault is resolved (see update_fault).
        creating = self.pk is None
        super().save(*args, **kwargs)
        if creating and self.kind in FaultReport.BLOCKING_KINDS:
            if self.machine.status != Machine.Status.OUT_OF_ORDER:
                self.machine.status = Machine.Status.OUT_OF_ORDER
                self.machine.save(update_fields=["status", "updated_at"])


class Notification(models.Model):
    """Persistent in-app alerts (web-push backup): your_turn, cycle_end, penalty."""
    user = models.ForeignKey("User", on_delete=models.CASCADE, related_name="notifications")
    kind = models.CharField(max_length=20)  # your_turn | cycle_end | penalty | voucher
    machine = models.ForeignKey("Machine", null=True, blank=True, on_delete=models.SET_NULL)
    message = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]


class WalletTransaction(models.Model):
    class Kind(models.TextChoices):
        TOPUP = "topup", "Top-up"
        PAYMENT = "payment", "Payment"
        PENALTY = "penalty", "Penalty"
        REFUND = "refund", "Refund"

    user = models.ForeignKey("User", on_delete=models.CASCADE, related_name="wallet_transactions")
    kind = models.CharField(max_length=10, choices=Kind.choices)
    amount_rm = models.DecimalField(max_digits=6, decimal_places=2)
    balance_after = models.DecimalField(max_digits=6, decimal_places=2)
    reference = models.CharField(max_length=40, blank=True)  # payment/usage link
    notes = models.CharField(max_length=200, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class PushSubscription(models.Model):
    user = models.ForeignKey("User", on_delete=models.CASCADE, related_name="push_subscriptions")
    endpoint = models.URLField(max_length=500, unique=True)
    p256dh = models.CharField(max_length=200, blank=True)
    auth = models.CharField(max_length=200, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


class HoldingBasketItem(models.Model):
    """Laundry moved out of an overdue FINISHED machine by the crew so the
    machine can return to service instead of blocking the room forever."""
    machine = models.ForeignKey("Machine", on_delete=models.SET_NULL, null=True)
    usage = models.ForeignKey("UsageRecord", on_delete=models.SET_NULL, null=True)
    user = models.ForeignKey("User", on_delete=models.CASCADE, related_name="basket_items")
    basket_number = models.PositiveIntegerField()
    moved_by = models.ForeignKey("User", null=True, blank=True, on_delete=models.SET_NULL,
                                 related_name="basket_moves")
    moved_at = models.DateTimeField(auto_now_add=True)
    notes = models.CharField(max_length=250, blank=True)
    photo = models.CharField(max_length=500, blank=True)
    claimed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-moved_at"]


class Feedback(models.Model):
    """1-5 star service feedback after collecting laundry. Completely separate
    from FaultReport: feedback NEVER takes a machine out of order and never
    creates a maintenance task."""
    user = models.ForeignKey("User", null=True, blank=True, on_delete=models.SET_NULL,
                             related_name="feedbacks")
    usage = models.ForeignKey("UsageRecord", null=True, blank=True, on_delete=models.SET_NULL)
    machine = models.ForeignKey("Machine", null=True, blank=True, on_delete=models.SET_NULL)
    rating = models.PositiveSmallIntegerField(choices=[(i, str(i)) for i in range(1, 6)])
    comment = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            # one feedback per usage cycle
            models.UniqueConstraint(fields=["usage"], condition=~models.Q(usage=None),
                                    name="one_feedback_per_usage"),
        ]


class AuditLog(models.Model):
    actor = models.ForeignKey("User", null=True, blank=True, on_delete=models.SET_NULL)
    action = models.CharField(max_length=100)
    target = models.CharField(max_length=100, blank=True)
    details = models.TextField(blank=True)
    timestamp = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-timestamp"]
