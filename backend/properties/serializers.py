import re

from rest_framework import serializers

from .images import srcset
from .india import normalize_pincode, normalize_state
from .models import Property, PropertyDocument

MAX_IMAGE_BYTES = 5 * 1024 * 1024
ALLOWED_IMAGE_EXT = {"jpg", "jpeg", "png", "webp"}
ALLOWED_IMAGE_MIME = {"image/jpeg", "image/png", "image/webp"}

MAX_DOCUMENT_BYTES = 10 * 1024 * 1024
ALLOWED_DOCUMENT_EXT = {"pdf", "jpg", "jpeg", "png", "webp"}
ALLOWED_DOCUMENT_MIME = {
    "application/pdf", "image/jpeg", "image/png", "image/webp",
}


def validate_uploaded_image(image):
    """Extension + size + MIME + real-content checks for uploaded images."""
    if image is None:
        return image

    name = (getattr(image, "name", "") or "").lower()
    ext = name.rsplit(".", 1)[1] if "." in name else ""
    if ext not in ALLOWED_IMAGE_EXT:
        raise serializers.ValidationError(
            "Unsupported image type. Allowed: JPG, PNG, WEBP."
        )

    if image.size and image.size > MAX_IMAGE_BYTES:
        raise serializers.ValidationError("Image must be 5 MB or smaller.")

    content_type = getattr(image, "content_type", "") or ""
    if content_type and content_type not in ALLOWED_IMAGE_MIME:
        raise serializers.ValidationError("Unsupported image content type.")

    # Verify the bytes really are a (non-corrupt) image of the claimed kind.
    try:
        from PIL import Image

        image.seek(0)
        with Image.open(image) as img:
            img.verify()
        detected = (img.format or "").lower()
        image.seek(0)
    except Exception:
        raise serializers.ValidationError("The uploaded file is not a valid image.")

    normalised = {"jpg": "jpeg"}.get(ext, ext)
    if detected and detected not in {normalised, "mpo"}:  # MPO = some JPEGs
        raise serializers.ValidationError("Image contents do not match its extension.")

    return image


class ImageSourcesMixin(serializers.Serializer):
    """``image_sources``: responsive AVIF/WebP srcsets + intrinsic size.

    ``null`` when no variants exist (older uploads before
    ``manage.py build_image_variants`` ran) - clients then use ``image``.
    """

    image_sources = serializers.SerializerMethodField()

    def get_image_sources(self, obj):
        variants = obj.image_variants or {}
        if not obj.image or not variants.get("webp"):
            return None
        storage = obj.image.storage
        request = self.context.get("request")

        def build_url(path):
            url = storage.url(path)
            return request.build_absolute_uri(url) if request else url

        return {
            "width": variants.get("width"),
            "height": variants.get("height"),
            "avif": srcset(variants, "avif", build_url),
            "webp": srcset(variants, "webp", build_url),
        }


class PropertyOwnerMiniSerializer(serializers.Serializer):
    id = serializers.IntegerField(read_only=True)
    name = serializers.CharField(read_only=True)


class PropertyContactSerializer(serializers.Serializer):
    """A login-gated message to a property owner, relayed by HOMLYO -
    neither party's contact details are ever exchanged directly.
    """

    message = serializers.CharField(max_length=2000)

    def validate_message(self, value):
        value = value.strip()
        if len(value) < 5:
            raise serializers.ValidationError(
                "Please enter a short message (at least 5 characters)."
            )
        return value


class PropertyPreviewSerializer(ImageSourcesMixin, serializers.ModelSerializer):
    """Public, unauthenticated Home Page preview card.

    No owner identity, no contact info, no verification/document internals -
    only what a browse card needs. Badges are informational: Property
    Marketplace listing never implies Property Verification or Property
    Protection.
    """

    purpose_display = serializers.CharField(source="get_purpose_display", read_only=True)
    is_legally_verified = serializers.BooleanField(source="is_verified", read_only=True)
    is_protection_active = serializers.SerializerMethodField()

    class Meta:
        model = Property
        fields = [
            "id", "title", "property_type", "purpose", "purpose_display",
            "price", "location", "locality", "city", "state", "pincode",
            "image", "image_sources",
            "is_legally_verified", "is_protection_active", "created_at",
        ]
        read_only_fields = fields

    def get_is_protection_active(self, obj):
        return obj.id in (self.context.get("protected_ids") or set())


class PropertyListSerializer(ImageSourcesMixin, serializers.ModelSerializer):
    """Compact public projection used for list endpoints."""

    purpose_display = serializers.CharField(source="get_purpose_display", read_only=True)
    is_owner = serializers.SerializerMethodField()
    # Owner identity is only meaningful to a reviewer; a public consumer
    # simply ignores it (the field is a tiny {id, name} projection).
    owner = PropertyOwnerMiniSerializer(read_only=True)
    # True only when the caller has active protection for this property
    # (set is pre-loaded by the viewset - no per-row query).
    is_protected = serializers.SerializerMethodField()

    class Meta:
        model = Property
        fields = [
            "id", "title", "property_type", "purpose", "purpose_display", "price",
            "location", "locality", "city", "state", "pincode",
            "bedrooms", "bathrooms", "area",
            "image", "image_sources", "status", "is_verified", "verification_status",
            "owner", "is_owner", "is_protected", "created_at",
        ]
        read_only_fields = fields

    def get_is_owner(self, obj):
        request = self.context.get("request")
        user = getattr(request, "user", None)
        return bool(user and user.is_authenticated and obj.owner_id == user.id)

    def get_is_protected(self, obj):
        return obj.id in (self.context.get("protected_ids") or set())

    def to_representation(self, instance):
        data = super().to_representation(instance)
        # Only present in the reviewers' ?queue=verification listing.
        if hasattr(instance, "priority_review"):
            data["priority_review"] = bool(instance.priority_review)
        return data


class PropertySerializer(ImageSourcesMixin, serializers.ModelSerializer):
    """Full serializer for retrieve / create / update.

    ``owner``, verification and audit fields are strictly read-only here -
    they can only be changed by the server or the admin verify action.
    """

    owner = PropertyOwnerMiniSerializer(read_only=True)
    is_owner = serializers.SerializerMethodField()
    purpose_display = serializers.CharField(source="get_purpose_display", read_only=True)
    # Verification data is only meaningful to the owner / an admin. It is
    # attached for everyone here but the values are server-derived and
    # strictly read-only; a public consumer simply ignores them.
    verification_timeline = serializers.SerializerMethodField()
    document_summary = serializers.SerializerMethodField()
    documents = serializers.SerializerMethodField()
    is_protected = serializers.SerializerMethodField()
    # Owner Identity Proof (privacy-first): only the last 4 Aadhaar digits
    # are ever accepted or stored - never the full number. Only the owner
    # or a privileged reviewer ever sees even that (masked_aadhaar); a
    # public/other-user context gets neither field (stripped in
    # to_representation below - never serialized to a stranger).
    masked_aadhaar = serializers.SerializerMethodField()
    # Accept "560 001" / "560-001"; validate_pincode stores the 6 digits.
    pincode = serializers.CharField(max_length=10, required=False, allow_blank=True)

    class Meta:
        model = Property
        fields = [
            "id", "owner", "is_owner",
            "title", "property_type", "purpose", "purpose_display", "description", "price",
            "location", "locality", "city", "state", "pincode",
            "bedrooms", "bathrooms", "area",
            "image", "image_sources", "status",
            "is_verified", "verification_status", "rejection_reason", "verified_at",
            "verification_timeline", "document_summary", "documents", "is_protected",
            "aadhaar_last4", "masked_aadhaar",
            "created_at", "updated_at",
        ]
        read_only_fields = [
            "id", "owner", "is_owner", "purpose_display", "image_sources",
            "is_verified", "verification_status", "rejection_reason", "verified_at",
            "verification_timeline", "document_summary", "documents", "is_protected",
            "masked_aadhaar",
            "created_at", "updated_at",
        ]
        extra_kwargs = {"aadhaar_last4": {"write_only": True, "required": False, "allow_blank": True}}

    def _may_see_identity(self, obj):
        return self._may_see_documents(obj)

    def get_is_protected(self, obj):
        return obj.id in (self.context.get("protected_ids") or set())

    def get_masked_aadhaar(self, obj):
        if not obj.aadhaar_last4 or not self._may_see_identity(obj):
            return ""
        return f"•••• {obj.aadhaar_last4}"

    def validate_aadhaar_last4(self, value):
        value = (value or "").strip()
        if value and not re.fullmatch(r"\d{4}", value):
            raise serializers.ValidationError(
                "Enter exactly 4 numeric digits - the last 4 digits of your "
                "Aadhaar number only. Do not enter your full Aadhaar number."
            )
        return value

    def get_is_owner(self, obj):
        request = self.context.get("request")
        return bool(request and obj.owner_id and obj.owner_id == request.user.id)

    def get_verification_timeline(self, obj):
        return obj.verification_timeline()

    def get_document_summary(self, obj):
        return obj.document_summary()

    def _may_see_documents(self, obj):
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if not (user and user.is_authenticated):
            return False
        return obj.owner_id == user.id or getattr(user, "can_review_verification", False)

    # Verification internals are for the owner / legal reviewers only. Other
    # callers keep the public "Legally Verified" signal (is_verified +
    # verification_status) but never see review notes or progress detail.
    PRIVATE_VERIFICATION_FIELDS = (
        "rejection_reason", "verification_timeline", "document_summary",
    )

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not self._may_see_documents(instance):
            for field in self.PRIVATE_VERIFICATION_FIELDS:
                data.pop(field, None)
        return data

    def get_documents(self, obj):
        # Private: only the owner or a reviewer gets the document list.
        if not self._may_see_documents(obj):
            return []
        return PropertyDocumentSerializer(
            obj.documents.all(), many=True, context=self.context
        ).data

    def validate_image(self, value):
        return validate_uploaded_image(value)

    def validate_price(self, value):
        if value is None or value <= 0:
            raise serializers.ValidationError("Price must be greater than zero.")
        return value

    def validate_area(self, value):
        if value is None or value <= 0:
            raise serializers.ValidationError("Area must be greater than zero.")
        return value

    def validate_title(self, value):
        value = value.strip()
        if len(value) < 4:
            raise serializers.ValidationError("Title is too short.")
        return value

    # -- Indian marketplace geography (properties/india.py) ---------------
    def validate_state(self, value):
        canonical = normalize_state(value)
        if canonical:
            return canonical
        # An older listing may carry a value from before validation existed;
        # re-saving it unchanged must not fail.
        if self.instance is not None and (value or "").strip() == self.instance.state:
            return self.instance.state
        raise serializers.ValidationError(
            "Select an Indian state or union territory. The marketplace covers "
            "properties in India only."
        )

    def validate_pincode(self, value):
        pin = normalize_pincode(value)
        if pin is None:
            raise serializers.ValidationError("Enter a valid 6-digit Indian PIN code.")
        return pin

    def validate_locality(self, value):
        return (value or "").strip()

    def validate_city(self, value):
        value = (value or "").strip()
        if len(value) < 2:
            raise serializers.ValidationError("Enter the city.")
        return value


class PropertyVerifySerializer(serializers.Serializer):
    # Admin verification decisions. Each maps to a transition handled
    # server-side in PropertyViewSet.verify - the frontend can request a
    # decision but never applies one itself.
    action = serializers.ChoiceField(choices=[
        "start_review", "documents_received", "request_correction",
        "approve", "reject",
    ])
    reason = serializers.CharField(required=False, allow_blank=True, max_length=500)

    def validate(self, attrs):
        if attrs["action"] in ("reject", "request_correction") and not attrs.get("reason"):
            raise serializers.ValidationError(
                {"reason": "A reason is required for this action."}
            )
        return attrs


def validate_uploaded_document(f):
    """Extension + size + MIME + (for images) real-content checks for an
    uploaded verification document. PDFs are checked by header signature.
    """
    if f is None:
        raise serializers.ValidationError("A document file is required.")

    name = (getattr(f, "name", "") or "").lower()
    ext = name.rsplit(".", 1)[1] if "." in name else ""
    if ext not in ALLOWED_DOCUMENT_EXT:
        raise serializers.ValidationError(
            "Unsupported file type. Allowed: PDF, JPG, PNG, WEBP."
        )
    if f.size and f.size > MAX_DOCUMENT_BYTES:
        raise serializers.ValidationError("Document must be 10 MB or smaller.")

    content_type = getattr(f, "content_type", "") or ""
    if content_type and content_type not in ALLOWED_DOCUMENT_MIME:
        raise serializers.ValidationError("Unsupported document content type.")

    head = f.read(5)
    f.seek(0)
    if ext == "pdf":
        if not head.startswith(b"%PDF-"):
            raise serializers.ValidationError("The uploaded file is not a valid PDF.")
    else:
        try:
            from PIL import Image

            f.seek(0)
            with Image.open(f) as img:
                img.verify()
            f.seek(0)
        except Exception:
            raise serializers.ValidationError("The uploaded file is not a valid image.")
    return f


class PropertyDocumentSerializer(serializers.ModelSerializer):
    """Owner/reviewer view of a verification document.

    ``file`` is write-only on create; the readable ``download_url`` points at
    the authenticated streaming endpoint, never at the raw media path, so a
    document URL can't leak a publicly fetchable file.
    """

    file = serializers.FileField(write_only=True)
    download_url = serializers.SerializerMethodField()
    doc_type_display = serializers.CharField(source="get_doc_type_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = PropertyDocument
        fields = [
            "id", "property", "doc_type", "doc_type_display",
            "file", "original_name", "download_url",
            "status", "status_display", "reviewer_note",
            "created_at", "reviewed_at",
        ]
        read_only_fields = [
            "id", "property", "original_name", "status", "status_display",
            "reviewer_note", "created_at", "reviewed_at",
        ]

    def get_download_url(self, obj):
        request = self.context.get("request")
        path = f"/api/properties/documents/{obj.id}/download/"
        return request.build_absolute_uri(path) if request else path

    def validate_file(self, value):
        return validate_uploaded_document(value)
