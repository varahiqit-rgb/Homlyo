import uuid

from django.utils import timezone
from rest_framework import serializers

from accounts.permissions import is_admin_user
from properties.models import Property

from .models import (
    SecurityPlan,
    SecurityOrder,
    SecurityAssessment,
)


# ============================================================
# SECURITY PLAN SERIALIZER
# ============================================================

class SecurityPlanSerializer(
    serializers.ModelSerializer
):

    # --------------------------------------------------------
    # Compatibility field
    #
    # Database field = price
    # Frontend existing field = monthly_price
    # --------------------------------------------------------

    monthly_price = serializers.DecimalField(
        source="price",
        read_only=True,
        max_digits=10,
        decimal_places=2
    )

    features = serializers.SerializerMethodField()

    class Meta:

        model = SecurityPlan

        fields = [
            "id",
            "name",
            "plan_type",
            "description",
            "price",
            "monthly_price",
            "duration_months",
            "monitoring",
            "inspection",
            "security_photos",
            "emergency_support",
            "instant_alerts",
            "features",
            "is_active",
            "created_at",
            "updated_at",
        ]

    # --------------------------------------------------------
    # FEATURES
    # --------------------------------------------------------

    def get_features(self, obj):

        features = []

        if obj.monitoring:

            features.append(
                "24/7 Security Monitoring"
            )

        if obj.inspection:

            features.append(
                "Regular Property Inspection"
            )

        if obj.security_photos:

            features.append(
                "Security Photos"
            )

        if obj.emergency_support:

            features.append(
                "Emergency Support"
            )

        if obj.instant_alerts:

            features.append(
                "Instant Security Alerts"
            )

        return features


# ============================================================
# SECURITY ORDER SERIALIZER
#
# Used for:
# GET /api/security/orders/
# GET /api/security/orders/<order_id>/
# POST RESPONSE
# ============================================================

class SecurityOrderSerializer(
    serializers.ModelSerializer
):

    plan_name = serializers.CharField(
        source="plan.name",
        read_only=True
    )

    class Meta:

        model = SecurityOrder

        fields = [
            "id",
            "order_id",
            "property_id",
            "plan",
            "plan_name",
            "amount",
            "status",
            "payment_status",
            "payment_id",
            "start_date",
            "end_date",
            "created_at",
            "updated_at",
        ]

        read_only_fields = [
            "id",
            "order_id",
            "amount",
            "status",
            "payment_status",
            "payment_id",
            "start_date",
            "end_date",
            "created_at",
            "updated_at",
        ]


# ============================================================
# SECURITY ORDER CREATE SERIALIZER
#
# Frontend sends:
#
# {
#     "property_id": 1,
#     "plan_id": 1
# }
#
# ============================================================

class SecurityOrderCreateSerializer(
    serializers.Serializer
):

    property_id = serializers.IntegerField(
        min_value=1
    )

    plan_id = serializers.PrimaryKeyRelatedField(
        source="plan",
        queryset=SecurityPlan.objects.filter(
            is_active=True
        )
    )

    # --------------------------------------------------------
    # Validate Property
    #
    # A user may only order security for a property they own (admins may
    # act on any). This prevents creating orders that reference someone
    # else's property (IDOR / BOLA).
    # --------------------------------------------------------

    def validate_property_id(
        self,
        value
    ):

        request = self.context["request"]

        property_obj = Property.objects.filter(id=value).first()

        if property_obj is None:

            raise serializers.ValidationError(
                "Property not found."
            )

        user = request.user

        if property_obj.owner_id != user.id and not is_admin_user(user):

            raise serializers.ValidationError(
                "You can only order security for your own property."
            )

        return value

    # --------------------------------------------------------
    # Prevent duplicate in-flight / active orders
    # --------------------------------------------------------

    def validate(self, attrs):

        request = self.context["request"]

        duplicate = SecurityOrder.objects.filter(
            user=request.user,
            property_id=attrs["property_id"],
            plan=attrs["plan"],
            status__in=["pending", "payment_pending", "active"],
        ).exists()

        if duplicate:

            raise serializers.ValidationError(
                "You already have an active or pending order for this property and plan."
            )

        return attrs

    # --------------------------------------------------------
    # CREATE ORDER
    # --------------------------------------------------------

    def create(
        self,
        validated_data
    ):

        request = self.context["request"]

        plan = validated_data["plan"]

        order = SecurityOrder.objects.create(

            user=request.user,

            property_id=validated_data[
                "property_id"
            ],

            plan=plan,

            order_id=(
                "SEC-"
                + uuid.uuid4().hex[:10].upper()
            ),

            amount=plan.price,

            status="payment_pending",

            payment_status="pending",
        )

        return order


# Security visit serializers live in security/visits.py.


# ============================================================
# SECURITY ASSESSMENT  (Secure Property module)
# ============================================================

class SecurityAssessmentSerializer(serializers.ModelSerializer):

    status_display = serializers.CharField(
        source="get_status_display", read_only=True
    )
    recommended_plan_name = serializers.CharField(
        source="recommended_plan.name", read_only=True, default=None
    )
    property = serializers.SerializerMethodField()

    class Meta:
        model = SecurityAssessment
        fields = [
            "id",
            "property_id",
            "property",
            "status",
            "status_display",
            "eligibility",
            "scheduled_date",
            "recommended_plan",
            "recommended_plan_name",
            "notes",
            "completed_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields

    def to_representation(self, instance):
        data = super().to_representation(instance)
        # Only present in the security team's queue listing.
        if hasattr(instance, "priority"):
            data["priority"] = bool(instance.priority)
        return data

    def get_property(self, obj):
        p = Property.objects.filter(id=obj.property_id).first()
        if p is None:
            return None
        return {
            "id": p.id,
            "title": p.title,
            "city": p.city,
            "state": p.state,
            "is_verified": p.is_verified,
        }


class SecurityAssessmentCreateSerializer(serializers.Serializer):
    """Start a security assessment for a property the caller owns.

    Ownership is enforced here (same IDOR guard as SecurityOrder) so a user
    can never open an assessment against someone else's property.
    """

    property_id = serializers.IntegerField(min_value=1)

    def validate_property_id(self, value):
        request = self.context["request"]
        property_obj = Property.objects.filter(id=value).first()
        if property_obj is None:
            raise serializers.ValidationError("Property not found.")

        user = request.user
        if property_obj.owner_id != user.id and not is_admin_user(user):
            raise serializers.ValidationError(
                "You can only assess a property you own."
            )
        return value

    def validate(self, attrs):
        request = self.context["request"]
        open_exists = SecurityAssessment.objects.filter(
            user=request.user,
            property_id=attrs["property_id"],
            status__in=SecurityAssessment.OPEN_STATUSES,
        ).exists()
        if open_exists:
            raise serializers.ValidationError(
                "An assessment for this property is already in progress."
            )
        return attrs

    def create(self, validated_data):
        request = self.context["request"]
        return SecurityAssessment.objects.create(
            user=request.user,
            property_id=validated_data["property_id"],
            status="requested",
            eligibility="pending",
        )


class SecurityAssessmentDecisionSerializer(serializers.Serializer):
    """Security-team progression through the assessment lifecycle:

    requested -> scheduled -> in_progress -> completed
                                           \\-> cancelled

    The frontend can only *request* a decision; this is the sole place a
    transition is actually applied, and every decision is audited by the
    caller (mirrors PropertyVerifySerializer's pattern for verification).
    """

    DECISIONS = ("schedule", "start", "complete", "cancel")

    decision = serializers.ChoiceField(choices=DECISIONS)
    scheduled_date = serializers.DateField(required=False, allow_null=True)
    recommended_plan = serializers.PrimaryKeyRelatedField(
        queryset=SecurityPlan.objects.filter(is_active=True),
        required=False,
        allow_null=True,
    )
    eligibility = serializers.ChoiceField(
        choices=SecurityAssessment.ELIGIBILITY_CHOICES, required=False
    )
    notes = serializers.CharField(required=False, allow_blank=True, max_length=2000)

    def validate(self, attrs):
        assessment = self.context["assessment"]
        decision = attrs["decision"]

        if decision == "schedule":
            if assessment.status not in ("requested", "scheduled"):
                raise serializers.ValidationError(
                    "Assessment cannot be scheduled from its current status."
                )
            if not attrs.get("scheduled_date"):
                raise serializers.ValidationError(
                    {"scheduled_date": "Required to schedule an inspection."}
                )
        elif decision == "start":
            if assessment.status not in ("requested", "scheduled"):
                raise serializers.ValidationError(
                    "Assessment cannot be started from its current status."
                )
        elif decision == "complete":
            if assessment.status not in ("scheduled", "in_progress"):
                raise serializers.ValidationError(
                    "Assessment cannot be completed from its current status."
                )
            if not attrs.get("eligibility") or attrs["eligibility"] == "pending":
                raise serializers.ValidationError(
                    {"eligibility": "Set eligible/not_eligible to complete an assessment."}
                )
        elif decision == "cancel":
            if assessment.status in ("completed", "cancelled"):
                raise serializers.ValidationError("Assessment is already finished.")

        return attrs

    def save(self):
        assessment = self.context["assessment"]
        decision = self.validated_data["decision"]

        if decision == "schedule":
            assessment.status = "scheduled"
            assessment.scheduled_date = self.validated_data["scheduled_date"]
        elif decision == "start":
            assessment.status = "in_progress"
        elif decision == "complete":
            assessment.status = "completed"
            assessment.eligibility = self.validated_data["eligibility"]
            if "recommended_plan" in self.validated_data:
                assessment.recommended_plan = self.validated_data["recommended_plan"]
            assessment.completed_at = timezone.now()
        elif decision == "cancel":
            assessment.status = "cancelled"

        notes = self.validated_data.get("notes")
        if notes:
            assessment.notes = notes

        assessment.save()
        return assessment