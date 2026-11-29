from django.contrib import admin

from .models import MembershipCheckout, MembershipPlan, UserMembership


@admin.register(MembershipPlan)
class MembershipPlanAdmin(admin.ModelAdmin):
    list_display = ("name", "price", "duration_months", "covers_marketplace",
                     "covers_verification", "covers_protection", "is_active")
    list_filter = ("is_active", "covers_marketplace", "covers_verification", "covers_protection")
    search_fields = ("name",)


@admin.register(UserMembership)
class UserMembershipAdmin(admin.ModelAdmin):
    list_display = ("user", "plan", "status", "started_at", "expires_at")
    list_filter = ("status", "plan")
    search_fields = ("user__email",)


@admin.register(MembershipCheckout)
class MembershipCheckoutAdmin(admin.ModelAdmin):
    list_display = ("checkout_id", "user", "plan", "amount", "status", "reminder_stage", "created_at")
    list_filter = ("status", "reminder_stage")
    search_fields = ("checkout_id", "user__email")
    actions = ("refund_selected",)

    @admin.action(description="Refund selected paid checkouts (full amount, via the gateway)")
    def refund_selected(self, request, queryset):
        from payments.admin import run_refund_action

        run_refund_action(self, request, queryset, label=lambda c: c.checkout_id)
