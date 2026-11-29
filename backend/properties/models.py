import secrets

from django.conf import settings
from django.core.validators import RegexValidator
from django.db import models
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

    PROPERTY_TYPES = [
        ("apartment", "Apartment"),
        ("villa", "Villa"),
        ("house", "House"),
        ("plot", "Plot"),
        ("commercial", "Commercial"),
    ]

    # A listing's intended use. "use" = owner-occupied / personal use, listed
    # for discovery/records but not offered for sale or rent. The Properties
    # module lets the public filter on exactly these three values.
    PURPOSE_CHOICES = [
        ("sale", "Sale"),
        ("rent", "Rent"),
        ("use", "Use"),
    ]

    STATUS_CHOICES = [
        ("available", "Available"),
        ("sold", "Sold"),
        ("rented", "Rented"),
    ]

    VERIFICATION_CHOICES = [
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
    image = models.ImageField(upload_to=property_image_upload_to, blank=True, null=True)
    # Resized AVIF/WebP renditions + original dimensions (properties/images.py).
    # Server-generated; never writable through the API.
    image_variants = models.JSONField(default=dict, blank=True)

    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="available")

    # Server / staff controlled - never writable through the public serializer.
    is_verified = models.BooleanField(default=False)
    verification_status = models.CharField(
        max_length=20, choices=VERIFICATION_CHOICES, default="pending"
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
        ("submitted", "Verification Requested"),
        ("documents_received", "Documents Received"),
        ("in_review", "Under Review by Legal Team"),
        ("admin_review", "Additional Information Required"),
        ("decision", "Legal Verification Completed"),
    )

    def verification_timeline(self):
        """Return the 5 tracker steps, each tagged completed / current /
        pending / rejected. Derived purely from server state.
        """
        docs = list(self.documents.all())
        docs_received = bool(docs) and all(d.status != "uploaded" for d in docs)
        vs = self.verification_status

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
                label = "Legal Verification Completed"
            elif key == "decision" and vs == "rejected":
                label = "Verification Declined"
            elif key == "admin_review" and not needs_correction:
                # No correction has actually been requested - the generic
                # "Additional Information Required" wording only applies
                # once the legal team has asked for something.
                label = "Finalizing Legal Review"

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
