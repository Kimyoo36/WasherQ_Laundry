from django.contrib import admin
from .models import (
    User, Machine, QueueEntry, UsageRecord, Payment,
    Penalty, Voucher, FaultReport, LoginActivity, AuditLog,
)

admin.site.register(User)
admin.site.register(Machine)
admin.site.register(QueueEntry)
admin.site.register(UsageRecord)
admin.site.register(Payment)
admin.site.register(Penalty)
admin.site.register(Voucher)
admin.site.register(FaultReport)
admin.site.register(LoginActivity)
admin.site.register(AuditLog)
