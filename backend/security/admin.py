from django.contrib import admin

from .models import (
    SecurityPlan,
    SecurityOrder,
    SecurityVisit,
    SecurityVisitPhoto,
    SecurityAssessment,
)


class SecurityVisitPhotoInline(admin.TabularInline):
    model = SecurityVisitPhoto
    extra = 0
    fields = ("image", "caption", "uploaded_by", "created_at")
    readonly_fields = ("uploaded_by", "created_at")


# ============================================================
# SECURITY PLAN
# ============================================================

@admin.register(SecurityPlan)
class SecurityPlanAdmin(
    admin.ModelAdmin
):

    list_display = (
        "name",
        "plan_type",
        "price",
        "duration_months",
        "is_active",
        "created_at",
    )

    list_filter = (
        "plan_type",
        "is_active",
    )

    search_fields = (
        "name",
        "description",
    )

    ordering = (
        "price",
    )


# ============================================================
# SECURITY ORDER
# ============================================================

@admin.register(SecurityOrder)
class SecurityOrderAdmin(
    admin.ModelAdmin
):

    list_display = (
        "order_id",
        "user",
        "property_id",
        "plan",
        "amount",
        "status",
        "payment_status",
        "paid_at",
        "created_at",
    )

    list_filter = (
        "status",
        "payment_status",
        "plan",
    )

    search_fields = (
        "order_id",
        "user__email",
    )

    readonly_fields = (
        "order_id",
        "user",
        "property_id",
        "plan",
        "amount",
        "payment_id",
        "payment_status",
        "paid_at",
        "start_date",
        "end_date",
        "created_at",
        "updated_at",
    )

    ordering = (
        "-created_at",
    )

    actions = ("refund_selected",)

    @admin.action(description="Refund selected paid orders (full amount, via the gateway)")
    def refund_selected(self, request, queryset):
        from payments.admin import run_refund_action

        run_refund_action(self, request, queryset, label=lambda o: o.order_id)


# ============================================================
# SECURITY VISIT
# ============================================================

@admin.register(SecurityVisit)
class SecurityVisitAdmin(
    admin.ModelAdmin
):

    list_display = (
        "security_order",
        "visit_date",
        "start_time",
        "end_time",
        "executive_name",
        "status",
    )

    list_filter = (
        "status",
        "visit_date",
    )

    search_fields = (
        "executive_name",
        "security_order__order_id",
    )

    ordering = (
        "visit_date",
        "start_time",
    )

    inlines = (SecurityVisitPhotoInline,)


# ============================================================
# SECURITY ASSESSMENT  (Secure Property module)
# ============================================================

@admin.register(SecurityAssessment)
class SecurityAssessmentAdmin(admin.ModelAdmin):

    list_display = (
        "id",
        "user",
        "property_id",
        "status",
        "eligibility",
        "recommended_plan",
        "scheduled_date",
        "created_at",
    )

    list_filter = (
        "status",
        "eligibility",
    )

    search_fields = (
        "user__email",
        "property_id",
    )

    autocomplete_fields = (
        "user",
    )

    readonly_fields = (
        "created_at",
        "updated_at",
    )

    ordering = (
        "-created_at",
    )