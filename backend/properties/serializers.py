import re

from rest_framework import serializers

from .images import srcset
from .india import normalize_pincode, normalize_state
from .models import (
    ListingReport, Property, PropertyDocument, PropertyEnquiry, PropertyImage, SiteVisit,
)

MAX_IMAGE_BYTES = 5 * 1024 * 1024
ALLOWED_IMAGE_EXT = {"jpg", "jpeg", "png", "webp"}
ALLOWED_IMAGE_MIME = {"image/jpeg", "image/png", "image/webp"}
# Photos: other names phones, cameras and Windows give the same JPEG / PNG /
# WebP files. The file's real content (checked with Pillow) decides; these
# only stop an obviously different kind of file early.
PHOTO_EXT_ALIASES = {"jfif", "jpe", "pjpeg"}
PHOTO_MIME_ALIASES = {"image/jpg", "image/pjpeg", "image/x-png", "application/octet-stream"}
# Pillow format -> the extension the stored file gets ("mpo": some camera JPEGs).
PHOTO_FORMATS = {"jpeg": "jpg", "mpo": "jpg", "png": "png", "webp": "webp"}
# Decoding is checked in full (catches cut-off uploads); refuse absurd
# dimensions first so a small file can't make the server decode a huge image.
MAX_PHOTO_PIXELS = 50_000_000

MAX_DOCUMENT_BYTES = 10 * 1024 * 1024
ALLOWED_DOCUMENT_EXT = {"pdf", "jpg", "jpeg", "png", "webp"}
ALLOWED_DOCUMENT_MIME = {
    "application/pdf", "image/jpeg", "image/png", "image/webp",
}


# Buyers reach listers through HOMLYO's relayed enquiries, so a listing's
# text may not carry a phone number or e-mail address.
CONTACT_DETAILS_MESSAGE = (
    "Remove phone numbers and e-mail addresses. Buyers contact you through HOMLYO, "
    "which keeps your number private."
)
_PHONE_RE = re.compile(r"(?<![\d])(?:\+?91[\s-]*|0)?[6-9](?:[\s-]?\d){9}(?![\d])")
_EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")


def contains_contact_details(text):
    """True when text holds an Indian mobile number or an e-mail address."""
    return bool(_PHONE_RE.search(text) or _EMAIL_RE.search(text))


def find_duplicate_listing(request, attrs):
    """The caller's live listing with the same title, city, type and price."""
    user = getattr(request, "user", None)
    if not (user and user.is_authenticated) or not attrs.get("title"):
        return None
    return (
        Property.objects.filter(
            owner=user,
            title__iexact=attrs.get("title", ""),
            city__iexact=attrs.get("city", ""),
            property_type=attrs.get("property_type"),
            price=attrs.get("price"),
        )
        .only("id")
        .first()
    )


def validate_uploaded_image(image):
    """Extension + size + MIME + real-content checks for uploaded images.

    The real content decides: the bytes must decode (Pillow ``verify``) as a
    JPEG, PNG or WebP. A valid photo whose name or browser-reported type
    doesn't match (a PNG saved as ".jpg", a ".jfif" JPEG, "image/pjpeg") is
    accepted and stored with the extension of its real format, so it is
    served with the right content type. Anything else is rejected with a
    message that says what to do.
    """
    if image is None:
        return image

    name = (getattr(image, "name", "") or "").lower()
    ext = name.rsplit(".", 1)[1] if "." in name else ""
    if ext not in ALLOWED_IMAGE_EXT | PHOTO_EXT_ALIASES:
        raise serializers.ValidationError(
            "Unsupported image type. Allowed: JPG, PNG, WEBP."
        )

    if image.size and image.size > MAX_IMAGE_BYTES:
        raise serializers.ValidationError("Image must be 5 MB or smaller.")

    content_type = (getattr(image, "content_type", "") or "").lower()
    if content_type and content_type not in ALLOWED_IMAGE_MIME | PHOTO_MIME_ALIASES:
        raise serializers.ValidationError(
            "Unsupported image type. Allowed: JPG, PNG, WEBP."
        )

    # Verify the bytes really are a complete, non-corrupt image.
    try:
        from PIL import Image

        image.seek(0)
        with Image.open(image) as img:
            img.verify()
        detected = (img.format or "").lower()
        too_big = img.width * img.height > MAX_PHOTO_PIXELS
        image.seek(0)
    except Exception:
        too_big = None
    if too_big:
        raise serializers.ValidationError(
            "This photo's dimensions are too large (over 50 megapixels). Please resize it and try again."
        )
    try:
        if too_big is None:
            raise ValueError("not an image")
        # verify() doesn't decode pixel data: a cut-off upload passes it.
        # Decoding catches truncated and corrupted files.
        with Image.open(image) as img:
            img.load()
        image.seek(0)
    except Exception:
        raise serializers.ValidationError(
            "This file is damaged or isn't a real image. Please choose another JPG, PNG or WEBP photo."
        )

    real_ext = PHOTO_FORMATS.get(detected)
    if not real_ext:
        raise serializers.ValidationError(
            "Unsupported image type. Allowed: JPG, PNG, WEBP."
        )
    if {"jpeg": "jpg"}.get(ext, ext) != real_ext:
        base = (getattr(image, "name", "") or "photo").rsplit(".", 1)[0] or "photo"
        image.name = f"{base}.{real_ext}"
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


def _may_see_owner(context, obj):
    """Owner identity ({id, name}) is for the listing owner and the legal
    review team only. Marketplace visitors never receive it: buyers reach
    an owner through the relayed, stored enquiry instead."""
    request = context.get("request")
    user = getattr(request, "user", None)
    if not (user and user.is_authenticated):
        return False
    return obj.owner_id == user.id or bool(getattr(user, "can_review_verification", False))


class PropertyImageSerializer(ImageSourcesMixin, serializers.ModelSerializer):
    """A gallery photo or floor plan. Upload validation is the same as the
    cover photo's (extension, size, MIME and real image content)."""

    class Meta:
        model = PropertyImage
        fields = ["id", "kind", "image", "image_sources", "caption", "position", "created_at"]
        read_only_fields = ["id", "image_sources", "created_at"]

    def validate_image(self, value):
        return validate_uploaded_image(value)

    def validate_caption(self, value):
        return (value or "").strip()


class PropertyOwnerMiniSerializer(serializers.Serializer):
    id = serializers.IntegerField(read_only=True)
    name = serializers.CharField(read_only=True)


def verified_professional(owner):
    """The lister's *verified* agent / builder profile as public business
    information ({id, kind, display_name}), or None. Pending, rejected or
    absent profiles are never advertised. The owner's personal identity
    stays hidden (see _may_see_owner)."""
    if owner is None:
        return None
    try:
        prof = owner.professional_profile
    except Exception:
        return None
    if prof.status != "verified":
        return None
    return {"id": prof.id, "kind": prof.kind, "display_name": prof.display_name}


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
    property_type_display = serializers.CharField(
        source="get_property_type_display", read_only=True
    )
    is_legally_verified = serializers.BooleanField(source="is_verified", read_only=True)
    is_protection_active = serializers.SerializerMethodField()

    class Meta:
        model = Property
        fields = [
            "id", "title", "property_type", "property_type_display",
            "purpose", "purpose_display",
            "price", "location", "locality", "city", "state", "pincode",
            "bedrooms", "bathrooms", "area",
            "is_new_project", "in_gated_community", "project_name",
            "image", "image_sources",
            "is_legally_verified", "is_protection_active", "created_at",
        ]
        read_only_fields = fields

    def get_is_protection_active(self, obj):
        return obj.id in (self.context.get("protected_ids") or set())


class PropertyListSerializer(ImageSourcesMixin, serializers.ModelSerializer):
    """Compact public projection used for list endpoints."""

    purpose_display = serializers.CharField(source="get_purpose_display", read_only=True)
    property_type_display = serializers.CharField(
        source="get_property_type_display", read_only=True
    )
    is_owner = serializers.SerializerMethodField()
    verified_professional = serializers.SerializerMethodField()
    # Owner identity is only meaningful to a reviewer; a public consumer
    # simply ignores it (the field is a tiny {id, name} projection).
    owner = PropertyOwnerMiniSerializer(read_only=True)
    # True only when the caller has active protection for this property
    # (set is pre-loaded by the viewset - no per-row query).
    is_protected = serializers.SerializerMethodField()

    class Meta:
        model = Property
        fields = [
            "id", "title", "property_type", "property_type_display",
            "purpose", "purpose_display", "price",
            "location", "locality", "city", "state", "pincode",
            "bedrooms", "bathrooms", "area",
            "is_new_project", "in_gated_community", "project_name",
            "furnishing", "availability", "available_from", "listed_by",
            "latitude", "longitude", "price_negotiable", "carpet_area", "plot_area",
            "image", "image_sources", "status", "is_verified", "verification_status",
            "owner", "is_owner", "verified_professional", "is_protected", "moderation_hold", "created_at",
        ]
        read_only_fields = fields

    def get_verified_professional(self, obj):
        return verified_professional(obj.owner)

    def get_is_owner(self, obj):
        request = self.context.get("request")
        user = getattr(request, "user", None)
        return bool(user and user.is_authenticated and obj.owner_id == user.id)

    def get_is_protected(self, obj):
        return obj.id in (self.context.get("protected_ids") or set())

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not _may_see_owner(self.context, instance):
            data.pop("owner", None)
        # Only present in the reviewers' ?queue=verification listing.
        if hasattr(instance, "priority_review"):
            data["priority_review"] = bool(instance.priority_review)
        # Only annotated for the owner's ?mine=1 list and the reviewers' queue.
        if hasattr(instance, "docs_need_correction"):
            data["verification_needs_info"] = bool(
                instance.docs_need_correction and instance.verification_status == "rejected"
            )
        return data


# Optional listing details added in Homlyo-2 Phase 4 (all writable).
PHASE4_FIELDS = (
    "carpet_area", "plot_area", "balconies", "floor_number", "total_floors",
    "furnishing", "parking", "facing", "property_age_years", "availability",
    "available_from", "maintenance_monthly", "price_negotiable",
    "security_deposit", "lease_duration_months", "developer_name",
    "amenities", "nearby_facilities", "listed_by", "agent_name",
    "latitude", "longitude", "video_url",
)

# Rough bounding box of India incl. islands; coordinates outside it are a typo.
INDIA_LAT = (6.0, 37.6)
INDIA_LNG = (68.0, 97.5)
VIDEO_HOSTS = ("youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "vimeo.com",
               "www.vimeo.com", "player.vimeo.com")

# (min, max) for the optional whole-number details.
INT_LIMITS = {
    "balconies": (0, 20),
    "floor_number": (-3, 200),
    "total_floors": (1, 200),
    "parking": (0, 50),
    "property_age_years": (0, 200),
    "lease_duration_months": (1, 600),
}


class PropertySerializer(ImageSourcesMixin, serializers.ModelSerializer):
    """Full serializer for retrieve / create / update.

    ``owner``, verification and audit fields are strictly read-only here -
    they can only be changed by the server or the admin verify action.
    """

    owner = PropertyOwnerMiniSerializer(read_only=True)
    is_owner = serializers.SerializerMethodField()
    verified_professional = serializers.SerializerMethodField()
    purpose_display = serializers.CharField(source="get_purpose_display", read_only=True)
    property_type_display = serializers.CharField(
        source="get_property_type_display", read_only=True
    )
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
    # Phase 4 optional details.
    amenities = serializers.ListField(
        child=serializers.CharField(max_length=40), required=False, max_length=40,
    )
    gallery = PropertyImageSerializer(many=True, read_only=True)
    furnishing_display = serializers.CharField(source="get_furnishing_display", read_only=True)
    facing_display = serializers.CharField(source="get_facing_display", read_only=True)
    availability_display = serializers.CharField(source="get_availability_display", read_only=True)

    class Meta:
        model = Property
        fields = [
            "id", "owner", "is_owner", "verified_professional",
            "title", "property_type", "property_type_display",
            "purpose", "purpose_display", "description", "price",
            "location", "locality", "city", "state", "pincode",
            "bedrooms", "bathrooms", "area",
            "is_new_project", "in_gated_community", "project_name",
            *PHASE4_FIELDS,
            "furnishing_display", "facing_display", "availability_display", "gallery",
            "image", "image_sources", "status",
            "is_verified", "verification_status", "rejection_reason", "verified_at",
            "verification_timeline", "document_summary", "documents", "is_protected",
            "aadhaar_last4", "masked_aadhaar", "moderation_hold", "moderation_note",
            "created_at", "updated_at",
        ]
        read_only_fields = [
            "moderation_hold", "moderation_note",
            "id", "owner", "is_owner", "verified_professional", "purpose_display", "property_type_display",
            "furnishing_display", "facing_display", "availability_display", "gallery",
            "image_sources",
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

    def get_verified_professional(self, obj):
        return verified_professional(obj.owner)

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
            # Identity proof: not even the masked digits leave the server for
            # anyone else ("documents" stays as an empty list for callers
            # that expect the key).
            data.pop("masked_aadhaar", None)
        if not _may_see_owner(self.context, instance):
            data.pop("owner", None)
        if not self._may_see_moderation(instance):
            # A moderator's note is for the owner and the admin team only.
            data.pop("moderation_note", None)
        return data

    def _may_see_moderation(self, obj):
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if not (user and user.is_authenticated):
            return False
        return obj.owner_id == user.id or bool(getattr(user, "can_access_admin_panel", False))

    def get_documents(self, obj):
        # Private: only the owner or a reviewer gets the document list.
        if not self._may_see_documents(obj):
            return []
        return PropertyDocumentSerializer(
            obj.documents.all(), many=True, context=self.context
        ).data

    def validate_image(self, value):
        return validate_uploaded_image(value)

    # -- Phase 4 optional details ------------------------------------------
    def validate_amenities(self, value):
        unknown = [v for v in value if v not in Property.AMENITY_KEYS]
        if unknown:
            raise serializers.ValidationError(
                f"Unknown amenity: {unknown[0]}. Choose from the listed amenities."
            )
        seen = []
        for v in value:
            if v not in seen:
                seen.append(v)
        return seen

    def _positive_amount(self, value, label):
        if value is not None and value <= 0:
            raise serializers.ValidationError(f"{label} must be greater than zero.")
        return value

    def validate_carpet_area(self, value):
        return self._positive_amount(value, "Carpet area")

    def validate_plot_area(self, value):
        return self._positive_amount(value, "Plot area")

    def validate_maintenance_monthly(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError("Maintenance cannot be negative.")
        return value

    def validate_security_deposit(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError("Security deposit cannot be negative.")
        return value

    def validate_developer_name(self, value):
        return (value or "").strip()

    def validate_agent_name(self, value):
        return (value or "").strip()

    def validate_video_url(self, value):
        value = (value or "").strip()
        if not value:
            return ""
        from urllib.parse import urlparse

        parsed = urlparse(value)
        if parsed.scheme != "https" or (parsed.hostname or "").lower() not in VIDEO_HOSTS:
            raise serializers.ValidationError("Enter an https YouTube or Vimeo link.")
        return value

    def validate_nearby_facilities(self, value):
        value = (value or "").strip()
        if len(value) > 1000:
            raise serializers.ValidationError("Keep nearby facilities under 1000 characters.")
        return value

    def validate(self, attrs):
        attrs = super().validate(attrs)
        errors = {}
        merged = {}
        if self.instance is not None:
            for name in ("area", "carpet_area", "floor_number", "total_floors",
                         "listed_by", "agent_name"):
                merged[name] = getattr(self.instance, name)
        merged.update(attrs)

        for name, (lo, hi) in INT_LIMITS.items():
            value = attrs.get(name)
            if value is not None and not (lo <= value <= hi):
                errors[name] = f"Enter a number from {lo} to {hi}."

        area, carpet = merged.get("area"), merged.get("carpet_area")
        if carpet is not None and area is not None and carpet > area and "carpet_area" not in errors:
            errors["carpet_area"] = "Carpet area can't be larger than the built-up area."

        floor, total = merged.get("floor_number"), merged.get("total_floors")
        if (floor is not None and total is not None and floor > total
                and "floor_number" not in errors and "total_floors" not in errors):
            errors["floor_number"] = "The floor can't be above the building's total floors."

        if "latitude" in attrs or "longitude" in attrs:
            lat = attrs["latitude"] if "latitude" in attrs else getattr(self.instance, "latitude", None)
            lng = attrs["longitude"] if "longitude" in attrs else getattr(self.instance, "longitude", None)
            if (lat is None) != (lng is None):
                errors["latitude"] = "Enter both latitude and longitude, or neither."
            elif lat is not None:
                if not (INDIA_LAT[0] <= float(lat) <= INDIA_LAT[1]):
                    errors["latitude"] = "Latitude must be within India."
                if not (INDIA_LNG[0] <= float(lng) <= INDIA_LNG[1]):
                    errors["longitude"] = "Longitude must be within India."

        if merged.get("listed_by") in ("agent", "builder") and not (merged.get("agent_name") or "").strip():
            errors["agent_name"] = "Enter the agent's name, or choose Owner."
        if merged.get("listed_by") == "owner" and "listed_by" in attrs:
            attrs["agent_name"] = ""

        if errors:
            raise serializers.ValidationError(errors)

        if self.instance is None:
            dup = find_duplicate_listing(self.context.get("request"), attrs)
            if dup is not None:
                raise serializers.ValidationError({
                    "title": "You already have this listing (same title, city, type and price). "
                             "Edit the existing one instead of listing it twice.",
                })
        return attrs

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
        if contains_contact_details(value):
            raise serializers.ValidationError(CONTACT_DETAILS_MESSAGE)
        return value

    def validate_description(self, value):
        if contains_contact_details(value or ""):
            raise serializers.ValidationError(CONTACT_DETAILS_MESSAGE)
        return value

    # -- Homlyo-2 marketplace categories -----------------------------------
    def validate_purpose(self, value):
        """Sale / Rent / Lease only. Legacy "use" (personal use) is kept on
        existing listings - re-saving one unchanged still works - but it can
        no longer be chosen for a new listing or switched to."""
        if value in Property.OFFERED_PURPOSES:
            return value
        if (
            value in Property.LEGACY_PURPOSES
            and self.instance is not None
            and self.instance.purpose == value
        ):
            return value
        raise serializers.ValidationError(
            "Choose Sale, Rent or Lease. Personal-use listings are no longer offered."
        )

    def validate_project_name(self, value):
        return (value or "").strip()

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


class EnquiryPropertySerializer(ImageSourcesMixin, serializers.ModelSerializer):
    """The listing an enquiry is about - the public card fields only."""

    purpose_display = serializers.CharField(source="get_purpose_display", read_only=True)

    class Meta:
        model = Property
        fields = [
            "id", "title", "property_type", "purpose", "purpose_display", "price",
            "locality", "city", "state", "image", "image_sources", "status",
        ]
        read_only_fields = fields


class PropertyEnquirySerializer(serializers.ModelSerializer):
    """A stored enquiry as seen by its sender or recipient (or an admin).

    Only display names are exposed - never e-mail addresses or phone
    numbers. ``direction`` tells the caller whether they sent or received
    it; ``status`` is the only writable field (recipient / admin only,
    enforced in the view).
    """

    property = EnquiryPropertySerializer(read_only=True)
    sender_name = serializers.SerializerMethodField()
    recipient_name = serializers.SerializerMethodField()
    direction = serializers.SerializerMethodField()
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    status = serializers.ChoiceField(choices=PropertyEnquiry.STATUS_CHOICES)

    class Meta:
        model = PropertyEnquiry
        fields = [
            "id", "property", "property_title", "message",
            "sender_name", "recipient_name", "direction",
            "status", "status_display", "read_at", "created_at", "updated_at",
        ]
        read_only_fields = [
            "id", "property", "property_title", "message",
            "sender_name", "recipient_name", "direction",
            "status_display", "read_at", "created_at", "updated_at",
        ]

    @staticmethod
    def _display_name(user):
        name = (getattr(user, "name", "") or "").strip()
        return name or "HOMLYO member"

    def get_sender_name(self, obj):
        return self._display_name(obj.sender)

    def get_recipient_name(self, obj):
        return self._display_name(obj.recipient)

    def get_direction(self, obj):
        request = self.context.get("request")
        uid = getattr(getattr(request, "user", None), "id", None)
        if uid == obj.recipient_id:
            return "received"
        if uid == obj.sender_id:
            return "sent"
        return "other"  # admin overview


class ListingReportSerializer(serializers.ModelSerializer):
    class Meta:
        model = ListingReport
        fields = ["id", "property", "property_title", "reason", "details", "status", "created_at"]
        read_only_fields = ["id", "property", "property_title", "status", "created_at"]

    def validate_details(self, value):
        return (value or "").strip()

    def validate(self, attrs):
        if attrs.get("reason") == "other" and not attrs.get("details"):
            raise serializers.ValidationError({"details": "Tell us what is wrong with this listing."})
        return attrs


class SiteVisitSerializer(serializers.ModelSerializer):
    """Site-visit request. The visitor writes property / date / slot / note;
    the owner's response goes through the dedicated actions."""

    property_id = serializers.IntegerField(write_only=True)
    role = serializers.SerializerMethodField()
    other_party = serializers.SerializerMethodField()
    preferred_slot_display = serializers.CharField(source="get_preferred_slot_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    property_city = serializers.SerializerMethodField()

    class Meta:
        model = SiteVisit
        fields = [
            "id", "property", "property_id", "property_title", "property_city",
            "preferred_date", "preferred_slot", "preferred_slot_display", "note",
            "status", "status_display", "confirmed_time", "owner_note",
            "role", "other_party", "created_at", "updated_at",
        ]
        read_only_fields = [
            "id", "property", "property_title", "status", "confirmed_time", "owner_note",
            "created_at", "updated_at",
        ]

    def _user(self):
        return getattr(self.context.get("request"), "user", None)

    def get_role(self, obj):
        user = self._user()
        return "owner" if user and obj.owner_id == user.id else "visitor"

    def get_other_party(self, obj):
        # Display name only - contact details are never shared by the platform.
        other = obj.visitor if self.get_role(obj) == "owner" else obj.owner
        return {"name": (getattr(other, "name", "") or "HOMLYO member")}

    def get_property_city(self, obj):
        return obj.property.city if obj.property_id and obj.property else ""

    def validate_note(self, value):
        return (value or "").strip()

    def validate_preferred_date(self, value):
        from datetime import timedelta

        from django.utils import timezone

        today = timezone.localdate()
        if value < today:
            raise serializers.ValidationError("Choose today or a later date.")
        if value > today + timedelta(days=60):
            raise serializers.ValidationError("Choose a date within the next 60 days.")
        return value


class SiteVisitResponseSerializer(serializers.Serializer):
    confirmed_time = serializers.TimeField(required=False, allow_null=True)
    owner_note = serializers.CharField(max_length=500, required=False, allow_blank=True)
