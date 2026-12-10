import re

from rest_framework import serializers

from properties.serializers import validate_uploaded_document

from .models import CallbackRequest, ProfessionalDocument, ProfessionalProfile, SavedSearch

# Discovery parameters a saved search may hold - the same names the
# /api/properties/properties/ list endpoint understands. Anything else is
# dropped, so a saved search can never smuggle e.g. ``mine`` or ``queue``.
SEARCH_PARAM_KEYS = frozenset({
    "purpose", "category", "property_type", "state", "city", "locality", "pincode",
    "location", "q", "project", "min_price", "max_price", "min_area", "max_area",
    "min_bedrooms", "max_bedrooms", "min_bathrooms", "furnishing", "facing",
    "availability", "listed_by", "amenities", "negotiable", "min_parking",
    "possession_by", "verification_status", "status", "ordering",
})
PHONE_RE = re.compile(r"^\+?\d{10,15}$")


def clean_search_params(raw):
    if not isinstance(raw, dict):
        raise serializers.ValidationError("Search filters must be an object.")
    cleaned = {}
    for key, value in raw.items():
        if key not in SEARCH_PARAM_KEYS or value in (None, "", []):
            continue
        if isinstance(value, (list, tuple)):
            value = ",".join(str(v) for v in value)
        value = str(value).strip()[:120]
        if value:
            cleaned[key] = value
    return cleaned


class ProfessionalDocumentSerializer(serializers.ModelSerializer):
    doc_type_display = serializers.CharField(source="get_doc_type_display", read_only=True)

    class Meta:
        model = ProfessionalDocument
        fields = ["id", "doc_type", "doc_type_display", "file", "original_name", "uploaded_at"]
        read_only_fields = ["id", "original_name", "uploaded_at"]
        extra_kwargs = {"file": {"write_only": True}}

    def validate_file(self, value):
        return validate_uploaded_document(value)


class ProfessionalProfileSerializer(serializers.ModelSerializer):
    """The applicant's own view. Review fields are read-only."""

    kind_display = serializers.CharField(source="get_kind_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    documents = ProfessionalDocumentSerializer(many=True, read_only=True)

    class Meta:
        model = ProfessionalProfile
        fields = [
            "id", "kind", "kind_display", "display_name", "company_name", "rera_number",
            "city", "state", "years_experience", "about", "website",
            "status", "status_display", "review_note", "reviewed_at", "submitted_at",
            "documents",
        ]
        read_only_fields = ["id", "status", "review_note", "reviewed_at", "submitted_at"]

    def validate_display_name(self, value):
        value = value.strip()
        if len(value) < 3:
            raise serializers.ValidationError("Enter the name buyers should see.")
        return value

    def validate_rera_number(self, value):
        return (value or "").strip().upper()

    def validate_years_experience(self, value):
        if value is not None and value > 80:
            raise serializers.ValidationError("Enter a number from 0 to 80.")
        return value

    def validate(self, attrs):
        kind = attrs.get("kind", getattr(self.instance, "kind", None))
        company = attrs.get("company_name", getattr(self.instance, "company_name", ""))
        if kind == "builder" and not (company or "").strip():
            raise serializers.ValidationError({"company_name": "Builders must give the company name."})
        return attrs


class PublicProfessionalSerializer(serializers.ModelSerializer):
    kind_display = serializers.CharField(source="get_kind_display", read_only=True)
    listing_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = ProfessionalProfile
        fields = ["id", "kind", "kind_display", "display_name", "company_name", "rera_number",
                  "city", "state", "years_experience", "about", "website", "reviewed_at",
                  "listing_count"]


class AdminProfessionalSerializer(ProfessionalProfileSerializer):
    user_email = serializers.EmailField(source="user.email", read_only=True)
    user_name = serializers.CharField(source="user.name", read_only=True)

    class Meta(ProfessionalProfileSerializer.Meta):
        fields = ProfessionalProfileSerializer.Meta.fields + ["user_email", "user_name"]
        read_only_fields = ProfessionalProfileSerializer.Meta.fields + ["user_email", "user_name"]


class ProfessionalReviewSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["verify", "request_changes", "reject"])
    note = serializers.CharField(max_length=1000, required=False, allow_blank=True)

    def validate(self, attrs):
        if attrs["action"] != "verify" and not (attrs.get("note") or "").strip():
            raise serializers.ValidationError({"note": "Tell the applicant what is missing or wrong."})
        return attrs


class SavedSearchSerializer(serializers.ModelSerializer):
    class Meta:
        model = SavedSearch
        fields = ["id", "name", "params", "alerts_enabled", "email_frequency", "last_checked_at",
                  "last_alert_count", "last_emailed_at", "created_at"]
        read_only_fields = ["id", "last_checked_at", "last_alert_count", "last_emailed_at", "created_at"]

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Give this search a name.")
        return value

    def validate_params(self, value):
        cleaned = clean_search_params(value)
        if not cleaned:
            raise serializers.ValidationError("Choose at least one filter before saving a search.")
        return cleaned


class CallbackRequestSerializer(serializers.ModelSerializer):
    topic_display = serializers.CharField(source="get_topic_display", read_only=True)
    slot_display = serializers.CharField(source="get_preferred_slot_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    property_title = serializers.SerializerMethodField()

    class Meta:
        model = CallbackRequest
        fields = ["id", "topic", "topic_display", "property", "property_title", "phone",
                  "preferred_date", "preferred_slot", "slot_display", "note", "status",
                  "status_display", "staff_note", "created_at"]
        read_only_fields = ["id", "status", "staff_note", "created_at"]

    def get_property_title(self, obj):
        return obj.property.title if obj.property_id and obj.property else ""

    def validate_phone(self, value):
        value = re.sub(r"[\s\-()]", "", value or "")
        if not PHONE_RE.match(value):
            raise serializers.ValidationError("Enter a valid phone number (10-15 digits).")
        return value

    def validate_note(self, value):
        return (value or "").strip()

    def validate_preferred_date(self, value):
        from datetime import timedelta

        from django.utils import timezone

        today = timezone.localdate()
        if value < today or value > today + timedelta(days=30):
            raise serializers.ValidationError("Choose a date within the next 30 days.")
        return value


class AdminCallbackSerializer(CallbackRequestSerializer):
    user_email = serializers.EmailField(source="user.email", read_only=True)
    user_name = serializers.CharField(source="user.name", read_only=True)

    class Meta(CallbackRequestSerializer.Meta):
        fields = CallbackRequestSerializer.Meta.fields + ["user_email", "user_name"]
        read_only_fields = [f for f in CallbackRequestSerializer.Meta.fields
                            if f not in ("status", "staff_note")] + ["user_email", "user_name"]
