from django.contrib import admin
from django.contrib.auth.admin import UserAdmin

from .models import LoginAttempt, OTPVerification, PasswordResetToken, User


@admin.register(User)
class CustomUserAdmin(UserAdmin):
    list_display = (
        "username", "email", "mobile", "phone_country", "role", "is_verified",
        "email_verified", "phone_verified", "is_active", "is_staff",
    )
    list_filter = (
        "role", "is_verified", "email_verified", "phone_verified", "phone_country",
        "is_active", "is_staff", "is_superuser",
    )
    search_fields = ("username", "email", "mobile", "name")

    fieldsets = UserAdmin.fieldsets + (
        ("HOMLYO", {"fields": (
            "name", "mobile", "phone_country", "role", "is_verified",
            "email_verified", "email_verified_at", "phone_verified", "phone_verified_at",
            "timezone",
        )}),
    )
    add_fieldsets = UserAdmin.add_fieldsets + (
        ("HOMLYO", {"fields": ("email", "name", "mobile", "role")}),
    )


@admin.register(OTPVerification)
class OTPVerificationAdmin(admin.ModelAdmin):
    """Read-only. The code itself is never stored and never shown."""

    list_display = (
        "user", "purpose", "channel", "attempts", "is_verified", "created_at", "expires_at",
    )
    list_filter = ("purpose", "channel", "is_verified")
    search_fields = ("user__email", "user__mobile")
    readonly_fields = (
        "user", "purpose", "channel", "target_phone", "code_hash", "attempts", "is_verified",
        "consumed_at", "created_at", "expires_at",
    )
    ordering = ("-created_at",)

    def has_add_permission(self, request):
        return False


@admin.register(PasswordResetToken)
class PasswordResetTokenAdmin(admin.ModelAdmin):
    list_display = ("user", "created_at", "expires_at", "used_at")
    list_filter = ("created_at",)
    search_fields = ("user__email",)
    readonly_fields = ("user", "token_hash", "created_at", "expires_at", "used_at", "requested_ip")
    ordering = ("-created_at",)

    def has_add_permission(self, request):
        return False


@admin.register(LoginAttempt)
class LoginAttemptAdmin(admin.ModelAdmin):
    list_display = ("email", "user", "successful", "ip", "created_at")
    list_filter = ("successful", "created_at")
    search_fields = ("email", "ip", "user__email")
    readonly_fields = ("email", "user", "successful", "ip", "user_agent", "created_at")
    ordering = ("-created_at",)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False
