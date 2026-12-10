from django.contrib import admin

from .models import Conversation, Message


class MessageInline(admin.TabularInline):
    model = Message
    extra = 0
    can_delete = False
    fields = ("created_at", "from_staff", "sender", "body")
    readonly_fields = fields

    def has_add_permission(self, request, obj=None):
        return False


@admin.register(Conversation)
class ConversationAdmin(admin.ModelAdmin):
    """Read-only: replies happen in the React admin Support inbox."""

    list_display = ("id", "subject", "user", "status", "assigned_to", "last_message_at")
    list_filter = ("status",)
    search_fields = ("subject", "property_title", "user__email", "user__name")
    readonly_fields = (
        "user", "property", "property_title", "subject", "status", "assigned_to",
        "user_last_read_id", "staff_last_read_id", "last_message_at", "closed_at",
        "created_at", "updated_at",
    )
    inlines = [MessageInline]

    def has_add_permission(self, request):
        return False
