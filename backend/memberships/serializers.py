from rest_framework import serializers

from .models import MembershipCheckout, MembershipPlan, UserMembership


class MembershipPlanSerializer(serializers.ModelSerializer):
    services_covered = serializers.SerializerMethodField()

    class Meta:
        model = MembershipPlan
        fields = [
            "id", "name", "description", "price", "duration_months",
            "covers_marketplace", "marketplace_listing_allowance",
            "covers_verification", "verification_benefit_note",
            "covers_protection", "protection_benefit_note",
            "services_covered", "is_active",
        ]
        read_only_fields = fields

    def get_services_covered(self, obj):
        return obj.services_covered()


class UserMembershipSerializer(serializers.ModelSerializer):
    plan = MembershipPlanSerializer(read_only=True)
    is_active_now = serializers.SerializerMethodField()

    class Meta:
        model = UserMembership
        fields = ["id", "plan", "status", "started_at", "expires_at", "is_active_now"]
        read_only_fields = fields

    def get_is_active_now(self, obj):
        return obj.is_currently_active()


class MembershipCheckoutCreateSerializer(serializers.Serializer):
    plan_id = serializers.IntegerField()

    def validate_plan_id(self, value):
        try:
            plan = MembershipPlan.objects.get(pk=value, is_active=True)
        except MembershipPlan.DoesNotExist:
            raise serializers.ValidationError("This membership plan is not available.")
        self.context["plan"] = plan
        return value


class MembershipCheckoutSerializer(serializers.ModelSerializer):
    plan = MembershipPlanSerializer(read_only=True)

    class Meta:
        model = MembershipCheckout
        fields = [
            "id", "checkout_id", "plan", "amount", "status",
            "payment_id", "paid_at", "created_at", "updated_at",
        ]
        read_only_fields = fields
