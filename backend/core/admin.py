from django.contrib import admin
from .models import (
    User, Machine, QueueEntry, UsageRecord, Payment,
    Penalty, Voucher, FaultReport, LoginActivity, AuditLog,
    Notification, WalletTransaction, PushSubscription, HoldingBasketItem, Feedback,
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
admin.site.register(Notification)
admin.site.register(WalletTransaction)
admin.site.register(PushSubscription)
admin.site.register(HoldingBasketItem)
admin.site.register(Feedback)
