import secrets

from django.conf import settings
from django.core.validators import RegexValidator
from django.db import models
from django.db.models.functions import Upper
from django.utils import timezone


def _safe_ext(filename, allowed, fallback):
    ext = filename.rsplit(".", 1)[1].lower() if "." in (filename or "") else ""
    return ext if ext in allowed else fallback


def property_image_upload_to(instance, filename):
    """Never trust the client filename.

    Store as  properties/<yyyy>/<mm>/<random>.<safe-ext>  so uploads can
    neither traverse paths nor collide, and the extension is limited to a
    known-safe image set.
    """
    from django.utils import timezone

    ext = ""
    if "." in filename:
        ext = filename.rsplit(".", 1)[1].lower()
    if ext not in ("jpg", "jpeg", "png", "webp"):
        ext = "jpg"
    now = timezone.now()
    return f"properties/{now:%Y/%m}/{secrets.token_hex(16)}.{ext}"


class Property(models.Model):

    # The first five values are the originals; existing rows keep them.
    # The groups below drive the marketplace categories
    # (properties/categories.py). Labels can change freely (display only);
    # stored keys never change: "plot" is shown as "Open Plot".
    PROPERTY_TYPES = [
        ("apartment", "Apartment"),
        ("villa", "Villa"),
        ("house", "Independent House"),
        ("plot", "Open Plot"),
        ("commercial", "Commercial"),
        ("builder_floor", "Builder Floor"),
        ("agricultural_land", "Agricultural Land"),
        ("office", "Office Space"),
        ("shop", "Shop / Showroom"),
        ("warehouse", "Warehouse / Godown"),
        ("open_land", "Open Land"),
    ]
    RESIDENTIAL_TYPES = ("apartment", "villa", "house", "builder_floor")
    COMMERCIAL_TYPES = ("commercial", "office", "shop", "warehouse")
    LAND_TYPES = ("plot", "open_land", "agricultural_land")

    # A listing's purpose: offered for Sale (shown as "Buy"), Rent or Lease
    # (Rent and Lease share the "Rent / Lease" category).
    # "use" (owner-occupied / personal use, not offered) is LEGACY: existing
    # rows keep it unchanged, but it can no longer be chosen for a new
    # listing or switched to (PropertySerializer.validate_purpose).
    PURPOSE_CHOICES = [
        ("sale", "Sale"),
        ("rent", "Rent"),
        ("lease", "Lease"),
        # Label kept as before (API purpose_display "Use") for backward
        # compatibility; the frontend shows it as "Personal use".
        ("use", "Use"),
    ]
    # Lease is offered again under "Rent / Lease" (it was briefly legacy-only;
    # listings stored as lease in that time were never changed).
    OFFERED_PURPOSES = ("sale", "rent", "lease")
    LEGACY_PURPOSES = ("use",)

    STATUS_CHOICES = [
        ("available", "Available"),
        ("sold", "Sold"),
        ("rented", "Rented"),
    ]

    # "not_requested" (Homlyo-2 Phase 4): verification is opt-in. New
    # listings start here; the owner moves them to "pending" through
    # POST /properties/{id}/request-verification/. Listings created before
    # Phase 4 keep whatever state they already had.
    VERIFICATION_CHOICES = [
        ("not_requested", "Not requested"),
        ("pending", "Pending"),
        ("in_review", "In review"),
        ("approved", "Approved"),
        ("rejected", "Rejected"),
    ]

    # Owner of the listing. Nullable so the migration is safe on existing
    # rows; the API always sets it on create.
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="properties",
        null=True,
        blank=True,
    )

    title = models.CharField(max_length=200)
    property_type = models.CharField(max_length=20, choices=PROPERTY_TYPES)
    purpose = models.CharField(max_length=10, choices=PURPOSE_CHOICES)
    description = models.TextField()
    price = models.DecimalField(max_digits=15, decimal_places=2)
    # India only in this phase (properties/india.py). Price is always INR.
    location = models.CharField(max_length=255)   # street / project / landmark
    locality = models.CharField(max_length=120, blank=True)  # area / neighbourhood
    city = models.CharField(max_length=100)
    # Canonical state / union-territory name (properties.india.STATE_NAMES)
    # for new and edited listings; older rows keep whatever they had.
    state = models.CharField(max_length=100)
    pincode = models.CharField(max_length=6, blank=True)  # India Post PIN
    bedrooms = models.PositiveIntegerField(default=0)
    bathrooms = models.PositiveIntegerField(default=0)
    area = models.DecimalField(max_digits=10, decimal_places=2)

    # Marketplace categories "New Projects" and "Gated Communities".
    # Declared by the owner; informational only (HOMLYO does not verify them).
    # Independent of purpose/type, so e.g. a gated-community villa for sale
    # appears under both "Buy" and "Gated Communities".
    is_new_project = models.BooleanField(default=False)
    in_gated_community = models.BooleanField(default=False)
    project_name = models.CharField(max_length=120, blank=True)

    # -- Homlyo-2 Phase 4: optional listing details --------------------
    # All optional (blank / null), so existing rows stay valid unchanged.
    # ``area`` stays the primary area: built-up area for buildings, land
    # area for plots. ``price`` stays the single primary amount (expected
    # price for sale, monthly rent, or the lease amount).
    FURNISHING_CHOICES = [
        ("unfurnished", "Unfurnished"),
        ("semi", "Semi-furnished"),
        ("fully", "Fully furnished"),
    ]
    FACING_CHOICES = [
        ("north", "North"), ("south", "South"), ("east", "East"), ("west", "West"),
        ("north_east", "North-East"), ("north_west", "North-West"),
        ("south_east", "South-East"), ("south_west", "South-West"),
    ]
    AVAILABILITY_CHOICES = [
        ("ready", "Ready to move"),
        ("under_construction", "Under construction"),
    ]
    LISTED_BY_CHOICES = [
        ("owner", "Owner"),
        ("agent", "Agent"),
        ("builder", "Builder"),
    ]
    # Amenity keys accepted in ``amenities`` (labels live in the frontend).
    AMENITY_KEYS = (
        "lift", "power_backup", "security", "cctv", "gym", "swimming_pool",
        "clubhouse", "play_area", "garden", "parking", "visitor_parking",
        "water_supply", "rainwater_harvesting", "gas_pipeline", "fire_safety",
        "intercom", "wifi", "air_conditioning", "cafeteria", "conference_room",
        "loading_bay", "boundary_wall", "gated_entry", "road_access",
        "electricity_connection", "borewell",
    )

    carpet_area = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    plot_area = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    balconies = models.PositiveSmallIntegerField(null=True, blank=True)
    floor_number = models.SmallIntegerField(null=True, blank=True)  # 0 = ground, -1 = basement
    total_floors = models.PositiveSmallIntegerField(null=True, blank=True)
    furnishing = models.CharField(max_length=20, choices=FURNISHING_CHOICES, blank=True)
    parking = models.PositiveSmallIntegerField(null=True, blank=True)
    facing = models.CharField(max_length=20, choices=FACING_CHOICES, blank=True)
    property_age_years = models.PositiveSmallIntegerField(null=True, blank=True)
    availability = models.CharField(max_length=20, choices=AVAILABILITY_CHOICES, blank=True)
    available_from = models.DateField(null=True, blank=True)  # possession / move-in date
    maintenance_monthly = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    price_negotiable = models.BooleanField(default=False)
    # Rent / lease terms.
    security_deposit = models.DecimalField(max_digits=15, decimal_places=2, null=True, blank=True)
    lease_duration_months = models.PositiveSmallIntegerField(null=True, blank=True)
    # New projects.
    developer_name = models.CharField(max_length=120, blank=True)
    amenities = models.JSONField(default=list, blank=True)
    nearby_facilities = models.TextField(max_length=1000, blank=True)
    listed_by = models.CharField(max_length=10, choices=LISTED_BY_CHOICES, default="owner")
    agent_name = models.CharField(max_length=120, blank=True)

    # Platform: optional map position (owner-entered; India only, validated
    # in the serializer) and a video-tour link (YouTube / Vimeo, opened in a
    # new tab - never embedded, so no third-party frames are loaded).
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    video_url = models.URLField(max_length=300, blank=True)
    # Moderation hold (admin, usually after a listing report): the listing
    # is hidden from everyone except its owner and admins until released.
    # Reversible; nothing is deleted. The note is shown to the owner.
    moderation_hold = models.BooleanField(default=False, db_index=True)
    moderation_note = models.CharField(max_length=500, blank=True)

    image = models.ImageField(upload_to=property_image_upload_to, blank=True, null=True)
    # Resized AVIF/WebP renditions + original dimensions (properties/images.py).
    # Server-generated; never writable through the API.
    image_variants = models.JSONField(default=dict, blank=True)

    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="available")

    # Server / staff controlled - never writable through the public serializer.
    is_verified = models.BooleanField(default=False)
    # Default "not_requested": a listing created any other way than the API
    # (Django admin, management commands, imports) must not land in the
    # legal queue on its own. Only request-verification moves it on.
    verification_status = models.CharField(
        max_length=20, choices=VERIFICATION_CHOICES, default="not_requested"
    )
    rejection_reason = models.CharField(max_length=500, blank=True)
    verified_at = models.DateTimeField(null=True, blank=True)

    # Owner Identity Proof, privacy-first: ONLY the last 4 Aadhaar digits
    # are ever accepted or persisted here. The full Aadhaar number is never
    # collected, stored, logged, or emailed anywhere in this application.
    aadhaar_last4 = models.CharField(
        max_length=4, blank=True, validators=[RegexValidator(r"^\d{4}$")]
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["is_verified", "-created_at"]),
            models.Index(fields=["owner", "-created_at"]),
            models.Index(fields=["verification_status"]),
            # Marketplace discovery filters (exact-match columns).
            models.Index(fields=["state", "-created_at"]),
            models.Index(fields=["pincode"]),
            models.Index(fields=["purpose", "-created_at"]),
            # Marketplace categories (properties/categories.py).
            models.Index(fields=["property_type", "-created_at"]),
            models.Index(fields=["is_new_project", "-created_at"]),
            models.Index(fields=["in_gated_community", "-created_at"]),
            # City filter / area pages compare case-insensitively.
            models.Index(Upper("city"), name="prop_city_upper_idx"),
        ]

    def __str__(self):
        return self.title

    # -- verification timeline -------------------------------------------
    #
    # The Verification module renders a 5-step tracker. Rather than store a
    # separate event row per step, the canonical state lives in
    # ``verification_status`` + the related documents, and the timeline is
    # *derived* from them here so the frontend never has to reinterpret the
    # workflow. The frontend can only display this - it can never advance it.
    VERIFICATION_STEPS = (
        ("submitted", "Verification requested"),
        ("documents_received", "Documents received"),
        ("in_review", "Under review by the legal team"),
        ("admin_review", "Additional information required"),
        ("decision", "Legal verification completed"),
    )

    def verification_timeline(self):
        """Return the 5 tracker steps, each tagged completed / current /
        pending / rejected. Derived purely from server state.
        """
        docs = list(self.documents.all())
        docs_received = bool(docs) and all(d.status != "uploaded" for d in docs)
        vs = self.verification_status

        if vs == "not_requested":
            # Opt-in: nothing has started, so no step is completed.
            steps = [{"key": key, "label": label, "state": "pending"}
                     for key, label in self.VERIFICATION_STEPS]
            steps[0]["label"] = "Verification not requested"
            return steps

        # How many steps (0-based index into VERIFICATION_STEPS) are complete.
        if vs == "approved" or vs == "rejected":
            completed_upto = 4  # decision made
        elif vs == "in_review":
            completed_upto = 2  # docs received + verification in progress
        elif docs_received:
            completed_upto = 1  # documents received
        else:
            completed_upto = 0  # only "submitted" so far

        needs_correction = any(d.status == "needs_correction" for d in docs)

        steps = []
        for idx, (key, label) in enumerate(self.VERIFICATION_STEPS):
            if key == "decision" and vs == "approved":
                label = "Legal verification completed"
            elif key == "decision" and vs == "rejected":
                label = "Verification declined"
            elif key == "admin_review" and not needs_correction:
                # No correction has actually been requested - the generic
                # "Additional information required" wording only applies
                # once the legal team has asked for something.
                label = "Finalising legal review"

            if key == "decision" and vs == "rejected":
                state = "rejected"
            elif idx <= completed_upto and not (
                key == "decision" and vs not in ("approved", "rejected")
            ):
                state = "completed"
            elif idx == completed_upto + 1 and vs != "rejected":
                state = "current"
            else:
                state = "pending"
            steps.append({"key": key, "label": label, "state": state})
        return steps

    def document_summary(self):
        docs = list(self.documents.all())
        return {
            "total": len(docs),
            "verified": sum(1 for d in docs if d.status == "verified"),
            "needs_correction": sum(
                1 for d in docs if d.status == "needs_correction"
            ),
            "pending": sum(
                1 for d in docs if d.status in ("uploaded", "received", "in_review")
            ),
        }


class PropertyImage(models.Model):
    """Extra listing photos and floor plans (Homlyo-2 Phase 4).

    ``Property.image`` stays the cover photo, so older listings keep
    working. Gallery images are public like the cover and use the same
    upload path, validation (serializers.validate_uploaded_image) and
    AVIF/WebP variant pipeline (properties/images.py, via signals).
    """

    KIND_CHOICES = [
        ("photo", "Photo"),
        ("floor_plan", "Floor plan"),
    ]
    MAX_PHOTOS = 12
    MAX_FLOOR_PLANS = 3

    property = models.ForeignKey(
        Property, on_delete=models.CASCADE, related_name="gallery"
    )
    kind = models.CharField(max_length=20, choices=KIND_CHOICES, default="photo")
    image = models.ImageField(upload_to=property_image_upload_to)
    image_variants = models.JSONField(default=dict, blank=True)
    caption = models.CharField(max_length=120, blank=True)
    position = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["kind", "position", "id"]
        indexes = [models.Index(fields=["property", "kind", "position"])]

    def __str__(self):
        return f"{self.get_kind_display()} for {self.property_id}"


def property_document_upload_to(instance, filename):
    """Verification documents are private.

    They are stored under ``property_documents/`` and are ONLY ever returned
    through the authenticated download endpoint (owner or reviewer). The path
    is randomised so it can't be guessed even if media were mis-served.
    """
    ext = _safe_ext(filename, {"pdf", "jpg", "jpeg", "png", "webp"}, "pdf")
    now = timezone.now()
    return f"property_documents/{now:%Y/%m}/{secrets.token_hex(20)}.{ext}"


class PropertyDocument(models.Model):
    """An ownership / address / identity document attached to a property for
    verification. Distinct from ``Property.image`` (a public listing photo).
    """

    DOC_TYPES = [
        ("ownership", "Property Ownership Document"),
        ("address_proof", "Property Address Proof"),
        ("identity", "Owner Identity Proof"),
        ("tax_receipt", "Property Tax Receipt"),
        ("other", "Additional Document"),
    ]

    # Per-document review state, shown in the Document Management UI.
    STATUS_CHOICES = [
        ("uploaded", "Uploaded"),
        ("received", "Received"),
        ("in_review", "Verification in progress"),
        ("verified", "Verified"),
        ("needs_correction", "Needs correction"),
    ]

    property = models.ForeignKey(
        Property, on_delete=models.CASCADE, related_name="documents"
    )
    doc_type = models.CharField(max_length=30, choices=DOC_TYPES)
    file = models.FileField(upload_to=property_document_upload_to)
    original_name = models.CharField(max_length=255, blank=True)

    # Server / reviewer controlled - never writable through the owner serializer.
    status = models.CharField(
        max_length=20, choices=STATUS_CHOICES, default="uploaded"
    )
    reviewer_note = models.CharField(max_length=500, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["created_at"]
        indexes = [models.Index(fields=["property", "created_at"])]

    def __str__(self):
        return f"{self.get_doc_type_display()} for {self.property_id}"


class PropertyEnquiry(models.Model):
    """A stored "contact owner" message about a listing (Homlyo-2 Phase 3).

    Written by ``PropertyViewSet.contact`` alongside the existing in-app
    notification and e-mail, so both parties can see it later in their
    dashboard Enquiries tab. Privacy: neither party's e-mail or phone is
    stored here or exposed through the API - only display names.

    Visibility: the sender and the recipient (the listing owner at the time
    of the enquiry) only; admins can list everything. Only the recipient
    (or an admin) may change ``status``.
    """

    STATUS_CHOICES = [
        ("new", "New"),
        ("read", "Read"),
        ("closed", "Closed"),
    ]

    # SET_NULL + a title snapshot: deleting a listing must not erase the
    # conversation history of either party.
    property = models.ForeignKey(
        Property, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="enquiries",
    )
    property_title = models.CharField(max_length=200)
    sender = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
        related_name="sent_property_enquiries",
    )
    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
        related_name="received_property_enquiries",
    )
    message = models.TextField(max_length=2000)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="new")
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        verbose_name_plural = "Property enquiries"
        indexes = [
            models.Index(fields=["recipient", "-created_at"]),
            models.Index(fields=["sender", "-created_at"]),
            models.Index(fields=["recipient", "status"]),
        ]

    def __str__(self):
        return f"Enquiry #{self.pk} about {self.property_title}"


class ListingReport(models.Model):
    """A signed-in user reports a listing they believe is misleading,
    fraudulent or inappropriate. Reviewed by platform admins; the reporter's
    identity is never shown to the listing owner."""

    REASON_CHOICES = [
        ("fraud", "Suspected fraud or scam"),
        ("not_available", "Property no longer available"),
        ("wrong_details", "Wrong price, photos or details"),
        ("duplicate", "Duplicate listing"),
        ("not_owner", "Lister does not own or represent this property"),
        ("inappropriate", "Inappropriate content"),
        ("other", "Other"),
    ]
    STATUS_CHOICES = [
        ("open", "Open"),
        ("reviewing", "Under review"),
        ("resolved", "Resolved - action taken"),
        ("dismissed", "Dismissed - no issue found"),
    ]

    property = models.ForeignKey(
        Property, on_delete=models.SET_NULL, null=True, blank=True, related_name="reports"
    )
    property_title = models.CharField(max_length=200)
    reporter = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="listing_reports"
    )
    reason = models.CharField(max_length=20, choices=REASON_CHOICES)
    details = models.TextField(max_length=2000, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="open")
    resolution_note = models.CharField(max_length=1000, blank=True)
    handled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="handled_listing_reports",
    )
    handled_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["status", "-created_at"])]
        constraints = [
            # One open report per user per listing (re-reporting is pointless spam).
            models.UniqueConstraint(
                fields=["property", "reporter"],
                condition=models.Q(status__in=["open", "reviewing"]),
                name="one_active_report_per_user_listing",
            ),
        ]

    def __str__(self):
        return f"Report #{self.pk} on {self.property_title}"


class SiteVisit(models.Model):
    """A request to visit a property in person. The visitor proposes a day
    and time of day; the owner confirms (optionally with an exact time),
    declines, or the visitor cancels. Nothing is "booked" until the owner
    confirms. Contact details are never exchanged by the platform."""

    SLOT_CHOICES = [
        ("morning", "Morning (9 am - 12 pm)"),
        ("afternoon", "Afternoon (12 - 4 pm)"),
        ("evening", "Evening (4 - 7 pm)"),
    ]
    STATUS_CHOICES = [
        ("requested", "Requested"),
        ("confirmed", "Confirmed"),
        ("declined", "Declined"),
        ("cancelled", "Cancelled"),
        ("completed", "Completed"),
    ]
    ACTIVE = ("requested", "confirmed")

    property = models.ForeignKey(
        Property, on_delete=models.SET_NULL, null=True, blank=True, related_name="site_visits"
    )
    property_title = models.CharField(max_length=200)
    visitor = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="site_visits_requested"
    )
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="site_visits_received"
    )
    preferred_date = models.DateField()
    preferred_slot = models.CharField(max_length=10, choices=SLOT_CHOICES)
    note = models.CharField(max_length=500, blank=True)
    status = models.CharField(max_length=12, choices=STATUS_CHOICES, default="requested")
    confirmed_time = models.TimeField(null=True, blank=True)
    owner_note = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["owner", "status", "preferred_date"]),
            models.Index(fields=["visitor", "-created_at"]),
        ]

    def __str__(self):
        return f"Visit to {self.property_title} on {self.preferred_date}"



class PropertyDailyViews(models.Model):
    """How many people opened a listing's page on a given day.

    Shown only to the lister (and admins) as listing insights. A viewer is
    counted at most once per listing per day; the de-duplication key lives
    briefly in the cache and is never stored here, so no viewer identity or
    IP address is kept. The lister's own views are not counted."""

    property = models.ForeignKey(Property, on_delete=models.CASCADE, related_name="daily_views")
    date = models.DateField()
    views = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["-date"]
        constraints = [
            models.UniqueConstraint(fields=["property", "date"], name="one_view_row_per_property_day"),
        ]

    def __str__(self):
        return f"{self.property_id} {self.date}: {self.views}"
