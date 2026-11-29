from django.contrib import admin

from .models import (
    PropertySecurity,
    Inspection,
    SavedProperty,
    Notification,
    Enquiry,
)


@admin.register(Enquiry)
class EnquiryAdmin(admin.ModelAdmin):
    list_display = ("full_name", "interest", "phone", "email", "status", "created_at")
    list_filter = ("status", "interest", "created_at")
    search_fields = ("full_name", "phone", "email", "message")
    list_editable = ("status",)
    readonly_fields = (
        "full_name", "phone", "email", "interest", "message", "source_ip", "created_at",
    )
    ordering = ("-created_at",)

    def has_add_permission(self, request):
        return False


# ============================================================
# PROPERTY SECURITY
# ============================================================

@admin.register(PropertySecurity)
class PropertySecurityAdmin(
    admin.ModelAdmin
):

    list_display = (
        "id",
        "user",
        "property_id",
        "plan",
        "status",
        "start_date",
        "end_date",
        "created_at",
    )

    list_filter = (
        "status",
        "plan",
        "start_date",
        "end_date",
    )

    search_fields = (
        "user__email",
        "user__username",
        "security_code",
        "emergency_contact",
    )

    ordering = (
        "-created_at",
    )


# ============================================================
# INSPECTION
# ============================================================

@admin.register(Inspection)
class InspectionAdmin(
    admin.ModelAdmin
):

    list_display = (
        "id",
        "security",
        "inspection_date",
        "inspection_time",
        "security_executive",
        "status",
    )

    list_filter = (
        "status",
        "inspection_date",
    )

    search_fields = (
        "security__security_code",
        "security_executive",
    )

    ordering = (
        "-inspection_date",
        "-inspection_time",
    )


# ============================================================
# SAVED PROPERTY
# ============================================================

@admin.register(SavedProperty)
class SavedPropertyAdmin(
    admin.ModelAdmin
):

    list_display = (
        "id",
        "user",
        "property_id",
        "created_at",
    )

    search_fields = (
        "user__email",
        "user__username",
    )

    ordering = (
        "-created_at",
    )


# ============================================================
# NOTIFICATION
# ============================================================

@admin.register(Notification)
class NotificationAdmin(
    admin.ModelAdmin
):

    list_display = (
        "id",
        "user",
        "title",
        "notification_type",
        "is_read",
        "created_at",
    )

    list_filter = (
        "notification_type",
        "is_read",
    )

    search_fields = (
        "user__email",
        "title",
        "message",
    )

    ordering = (
        "-created_at",
    )