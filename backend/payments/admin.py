from django.contrib import admin

from .models import PaymentRefund, PaymentTransaction, WebhookEvent


def run_refund_action(model_admin, request, queryset, *, label):
    """Shared Django-admin action: full refund of each selected payable."""
    from django.contrib import messages
    from rest_framework.exceptions import ValidationError

    from .services import refund_payment

    done = 0
    for obj in queryset:
        try:
            refund_payment(obj, request=request, reason="Refunded from Django admin")
            done += 1
        except ValidationError as exc:
            detail = exc.detail
            if isinstance(detail, dict):
                detail = next(iter(detail.values()))
            if isinstance(detail, list):
                detail = detail[0]
            model_admin.message_user(request, f"{label(obj)}: {detail}", level=messages.WARNING)
    if done:
        model_admin.message_user(request, f"{done} refund(s) initiated.")


@admin.register(PaymentRefund)
class PaymentRefundAdmin(admin.ModelAdmin):
    list_display = ("id", "transaction", "user", "amount", "currency", "status",
                    "provider", "provider_refund_id", "requested_by", "created_at")
    list_filter = ("status", "provider", "created_at")
    search_fields = ("provider_refund_id", "user__email", "transaction__provider_payment_id")
    readonly_fields = [f.name for f in PaymentRefund._meta.fields]
    ordering = ("-created_at",)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False


@admin.register(PaymentTransaction)
class PaymentTransactionAdmin(admin.ModelAdmin):
    list_display = (
        "order", "user", "provider", "mode", "status", "amount", "currency", "created_at",
    )
    list_filter = ("provider", "mode", "status", "currency", "created_at")
    search_fields = ("order__order_id", "provider_order_id", "provider_payment_id", "user__email")
    readonly_fields = [f.name for f in PaymentTransaction._meta.fields]
    ordering = ("-created_at",)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False


@admin.register(WebhookEvent)
class WebhookEventAdmin(admin.ModelAdmin):
    list_display = ("provider", "event_type", "event_id", "processed", "received_at")
    list_filter = ("provider", "event_type", "processed")
    search_fields = ("event_id", "event_type")
    readonly_fields = [f.name for f in WebhookEvent._meta.fields]
    ordering = ("-received_at",)

    def has_add_permission(self, request):
        return False
