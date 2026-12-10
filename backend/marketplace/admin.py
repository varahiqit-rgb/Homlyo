from django.contrib import admin

from .models import CallbackRequest, ProfessionalProfile, SavedSearch


@admin.register(ProfessionalProfile)
class ProfessionalProfileAdmin(admin.ModelAdmin):
    list_display = ("display_name", "kind", "city", "status", "submitted_at")
    list_filter = ("kind", "status")
    search_fields = ("display_name", "company_name", "rera_number", "user__email")
    readonly_fields = ("user", "submitted_at", "reviewed_by", "reviewed_at")


@admin.register(CallbackRequest)
class CallbackRequestAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "topic", "preferred_date", "preferred_slot", "status")
    list_filter = ("status", "topic")


@admin.register(SavedSearch)
class SavedSearchAdmin(admin.ModelAdmin):
    list_display = ("name", "user", "alerts_enabled", "last_checked_at")
