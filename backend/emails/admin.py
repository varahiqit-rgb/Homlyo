from django.contrib import admin

from .models import EmailLog, OutboundEmail


@admin.register(EmailLog)
class EmailLogAdmin(admin.ModelAdmin):
    list_display = ("event", "recipient", "status", "created_at")
    list_filter = ("status", "event", "created_at")
    search_fields = ("recipient", "event", "subject")
    readonly_fields = ("event", "recipient", "subject", "status", "error", "created_at")
    ordering = ("-created_at",)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False


@admin.register(OutboundEmail)
class OutboundEmailAdmin(admin.ModelAdmin):
    """Outbox status only - message bodies (which may contain one-time
    codes) are never displayed."""

    list_display = ("event", "recipient", "status", "attempts", "next_attempt_at", "sent_at")
    list_filter = ("status", "event")
    search_fields = ("recipient", "event")
    fields = ("event", "recipient", "subject", "status", "attempts", "next_attempt_at",
              "last_error", "created_at", "sent_at")
    readonly_fields = fields
    ordering = ("-created_at",)
    actions = ("retry_now",)

    def has_add_permission(self, request):
        return False

    @admin.action(description="Retry selected failed/queued e-mails now")
    def retry_now(self, request, queryset):
        from django.utils import timezone

        updated = queryset.filter(status="queued").update(next_attempt_at=timezone.now())
        self.message_user(request, f"{updated} queued e-mail(s) will be sent on the next worker run.")
