from django.conf import settings
from django.contrib import admin
from django.urls import path, re_path
from django.views.static import serve
from core import views

urlpatterns = [
    path('admin/', admin.site.urls),

    # auth
    path('api/auth/me/', views.MeView.as_view()),
    path('api/auth/login/', views.LoginView.as_view()),
    path('api/auth/logout/', views.LogoutView.as_view()),
    path('api/auth/register/', views.RegisterView.as_view()),
    path('api/public/board/', views.public_board),

    # student
    path('api/board/', views.board),
    path('api/machines/<int:pk>/book/', views.book),
    path('api/machines/<int:pk>/cancel/', views.cancel_booking),
    path('api/machines/<int:pk>/pay/', views.pay),
    path('api/machines/<int:pk>/collect/', views.collect),
    path('api/queue/', views.queue),
    path('api/queue/leave/', views.leave_queue),
    path('api/me/usage/', views.MyUsageView.as_view()),
    path('api/me/payments/', views.MyPaymentsView.as_view()),
    path('api/me/vouchers/', views.MyVouchersView.as_view()),
    path('api/vouchers/<int:pk>/claim/', views.claim_voucher),
    path('api/penalties/<int:pk>/pay/', views.pay_penalty),
    path('api/alerts/', views.alerts),
    path('api/faults/report/', views.ReportFaultView.as_view()),

    # feedback
    path('api/me/feedback/', views.feedback_view),
    path('api/admin/feedback/', views.feedback_admin),

    # wallet + push + basket + peak hours
    path('api/me/wallet/', views.wallet_view),
    path('api/me/wallet/topup/', views.wallet_topup),
    path('api/push/subscribe/', views.push_subscribe),
    path('api/push/key/', views.push_key),
    path('api/push/unsubscribe/', views.push_unsubscribe),
    path('api/basket/', views.basket_view),
    path('api/basket/<int:pk>/claim/', views.basket_claim),
    path('api/board/peak-hours/', views.peak_hours),

    # crew
    path('api/crew/tasks/', views.crew_tasks),
    path('api/faults/<int:pk>/update/', views.update_fault),
    path('api/machines/<int:pk>/restore/', views.restore_machine),

    # admin / owner
    path('api/admin/dashboard/', views.dashboard),
    path('api/admin/login-activity/', views.LoginActivityView.as_view()),
    path('api/admin/machines/', views.MachinesAdminView.as_view()),
    path('api/admin/machines/<int:pk>/', views.MachineDetailView.as_view()),
    path('api/admin/students/', views.StudentsAdminView.as_view()),
    path('api/admin/users/<int:pk>/action/', views.admin_user_action),
    path('api/admin/penalties/', views.PenaltiesAdminView.as_view()),
    path('api/admin/penalties/<int:pk>/reverse/', views.reverse_penalty),
    path('api/admin/vouchers/', views.VouchersAdminView.as_view()),
    path('api/admin/faults/', views.FaultsAdminView.as_view()),
    path('api/admin/faults/<int:pk>/assign/', views.assign_fault),
    path('api/admin/audit/', views.AuditLogView.as_view()),
    path('api/admin/crew/', views.crew_list),
]

if settings.DEBUG or getattr(settings, 'SERVE_MEDIA', False):
    urlpatterns += [
        re_path(r'^media/(?P<path>.*)$', serve, {'document_root': settings.MEDIA_ROOT}),
    ]
