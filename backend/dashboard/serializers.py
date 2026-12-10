from django.contrib.auth import get_user_model
from rest_framework import serializers

from properties.models import Property
from properties.serializers import ImageSourcesMixin
from security.models import SecurityPlan, SecurityOrder

from .models import (
    PropertySecurity,
    Inspection,
    SavedProperty,
    Notification,
    Enquiry,
)

User = get_user_model()


# ============================================================
# PUBLIC ENQUIRY
# ============================================================

class EnquirySerializer(serializers.ModelSerializer):

    class Meta:
        model = Enquiry
        fields = [
            "id", "full_name", "phone", "email", "interest", "message", "created_at",
        ]
        read_only_fields = ["id", "created_at"]

    def validate_full_name(self, value):
        value = value.strip()
        if len(value) < 2:
            raise serializers.ValidationError("Please enter your full name.")
        return value

    def validate_phone(self, value):
        digits = "".join(ch for ch in value if ch.isdigit())
        if not (7 <= len(digits) <= 15):
            raise serializers.ValidationError("Enter a valid phone number.")
        return digits

    def validate_message(self, value):
        # Keep it short; this is a lead form, not a document upload.
        return (value or "").strip()[:2000]


def _resolve_property(serializer, property_id):
    """Return the mini-serialized property for ``property_id``.

    PropertySecurity / SavedProperty keep ``property_id`` as a plain int
    (not a FK), so DRF can't ``select_related`` it. To avoid an N+1 on the
    list endpoints, the view pre-loads all referenced properties into
    ``context["properties_by_id"]``; we read from there when available and
    only fall back to a single query for the detail/create case.
    """
    if property_id is None:
        return None
    cache = serializer.context.get("properties_by_id")
    if cache is not None:
        obj = cache.get(property_id)
    else:
        obj = Property.objects.filter(id=property_id).first()
    if obj is None:
        return None
    return PropertyMiniSerializer(obj, context=serializer.context).data


# ============================================================
# PROPERTY MINI SERIALIZER
# ============================================================

class PropertyMiniSerializer(
    ImageSourcesMixin,
    serializers.ModelSerializer
):

    class Meta:

        model = Property

        fields = [
            "id",
            "title",
            "property_type",
            "purpose",
            "price",
            "location",
            "locality",
            "city",
            "state",
            "pincode",
            "bedrooms",
            "bathrooms",
            "area",
            "image",
            "image_sources",
            "status",
            "is_verified",
            # Homlyo-2: card labels / category flags (public listing fields).
            "is_new_project",
            "in_gated_community",
            "project_name",
            "created_at",
        ]


# ============================================================
# SECURITY PLAN SERIALIZER
# ============================================================

class SecurityPlanSerializer(
    serializers.ModelSerializer
):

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
# PROPERTY SECURITY
# ============================================================

class PropertySecuritySerializer(
    serializers.ModelSerializer
):

    plan_name = serializers.CharField(
        source="plan.name",
        read_only=True
    )

    plan_price = serializers.DecimalField(
        source="plan.price",
        max_digits=10,
        decimal_places=2,
        read_only=True
    )

    property = serializers.SerializerMethodField()

    class Meta:

        model = PropertySecurity

        fields = [
            "id",
            "property_id",
            "property",
            "plan",
            "plan_name",
            "plan_price",
            "status",
            "start_date",
            "end_date",
            "security_code",
            "emergency_contact",
            "notes",
            "created_at",
            "updated_at",
        ]

        # status / dates are staff-controlled (Django admin). A client can
        # never create an "active" protection record without paying - the
        # paid path is security.SecurityOrder via the payments app.
        read_only_fields = [
            "id",
            "status",
            "start_date",
            "end_date",
            "security_code",
            "created_at",
            "updated_at",
        ]

    def get_property(self, obj):
        # Uses the batched context cache when the list view provides it
        # (see _resolve_property) - no per-row query.
        return _resolve_property(self, obj.property_id)

    def validate_property_id(self, value):

        property_obj = Property.objects.filter(id=value).first()

        if property_obj is None:

            raise serializers.ValidationError(
                "Property not found."
            )

        from accounts.permissions import is_admin_user

        request = self.context.get("request")
        user = getattr(request, "user", None)

        if (
            user is not None
            and property_obj.owner_id != user.id
            and not is_admin_user(user)
        ):

            raise serializers.ValidationError(
                "You can only manage security for your own property."
            )

        return value

    def validate_plan(self, value):

        if not value.is_active:

            raise serializers.ValidationError(
                "Selected security plan is inactive."
            )

        return value

    def create(self, validated_data):

        import uuid

        validated_data[
            "security_code"
        ] = (
            "HOM-SEC-"
            + uuid.uuid4().hex[:8].upper()
        )

        return super().create(
            validated_data
        )


# ============================================================
# INSPECTION
# ============================================================

class InspectionSerializer(
    serializers.ModelSerializer
):

    security_code = serializers.CharField(
        source="security.security_code",
        read_only=True
    )

    property_id = serializers.IntegerField(
        source="security.property_id",
        read_only=True
    )

    plan_name = serializers.CharField(
        source="security.plan.name",
        read_only=True
    )

    # inspection_date/time are local times at the property (India).
    time_zone = serializers.SerializerMethodField()

    def get_time_zone(self, obj):
        from properties.india import PROPERTY_TIME_ZONE

        return PROPERTY_TIME_ZONE

    class Meta:

        model = Inspection

        fields = [
            "id",
            "security",
            "security_code",
            "property_id",
            "plan_name",
            "inspection_date",
            "inspection_time",
            "time_zone",
            "security_executive",
            "status",
            "notes",
            "photos",
            "created_at",
            "updated_at",
        ]

        read_only_fields = [
            "id",
            "created_at",
            "updated_at",
        ]


# ============================================================
# SAVED PROPERTY
# ============================================================

class SavedPropertySerializer(
    serializers.ModelSerializer
):

    property = serializers.SerializerMethodField()

    class Meta:

        model = SavedProperty

        fields = [
            "id",
            "property_id",
            "property",
            "created_at",
        ]

        read_only_fields = [
            "id",
            "created_at",
        ]

    def get_property(self, obj):
        # Uses the batched context cache when the list view provides it
        # (see _resolve_property) - no per-row query.
        return _resolve_property(self, obj.property_id)

    def validate_property_id(self, value):

        if not Property.objects.filter(
            id=value
        ).exists():

            raise serializers.ValidationError(
                "Property not found."
            )

        request = self.context.get(
            "request"
        )

        if request and SavedProperty.objects.filter(
            user=request.user,
            property_id=value
        ).exists():

            raise serializers.ValidationError(
                "Property is already saved."
            )

        return value


# ============================================================
# NOTIFICATION
# ============================================================

class NotificationSerializer(
    serializers.ModelSerializer
):

    class Meta:

        model = Notification

        fields = [
            "id",
            "title",
            "message",
            "notification_type",
            "is_read",
            "created_at",
        ]

        read_only_fields = [
            "id",
            "created_at",
        ]


# ============================================================
# SECURITY ORDER
#
# IMPORTANT:
# This uses security.SecurityOrder.
# There is NO dashboard SecurityOrder.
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