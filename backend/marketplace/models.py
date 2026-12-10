"""Platform services around the Property Marketplace.

* ProfessionalProfile / ProfessionalDocument - agents and builders apply for
  a verified professional profile; HOMLYO admins review the documents.
* SavedSearch - a member's saved discovery filters, with optional in-app
  alerts for new matching listings (``send_saved_search_alerts``).
* CallbackRequest - a member asks the HOMLYO team to call them back.

Nothing here changes an existing table; every model is new.
"""

import secrets

from django.conf import settings
from django.db import models
from django.utils import timezone


def professional_document_upload_to(instance, filename):
    """Private, randomised path - served ONLY through the authenticated
    download endpoint (see config.urls.PRIVATE_MEDIA_PREFIXES)."""
    ext = (filename.rsplit(".", 1)[-1] if "." in filename else "").lower()
    if ext not in {"pdf", "jpg", "jpeg", "png", "webp"}:
        ext = "pdf"
    now = timezone.now()
    return f"professional_documents/{now:%Y/%m}/{secrets.token_hex(20)}.{ext}"


class ProfessionalProfile(models.Model):
    KIND_CHOICES = [("agent", "Real-estate agent"), ("builder", "Builder / developer")]
    STATUS_CHOICES = [
        ("pending", "Under review"),
        ("verified", "Verified"),
        ("changes_requested", "Changes requested"),
        ("rejected", "Not approved"),
    ]

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="professional_profile"
    )
    kind = models.CharField(max_length=10, choices=KIND_CHOICES)
    display_name = models.CharField(max_length=120)
    company_name = models.CharField(max_length=160, blank=True)
    # RERA registration number as issued by the state authority. Stored as
    # given; HOMLYO staff check it against the state RERA portal manually.
    rera_number = models.CharField(max_length=60, blank=True)
    city = models.CharField(max_length=100)
    state = models.CharField(max_length=100, blank=True)
    years_experience = models.PositiveSmallIntegerField(null=True, blank=True)
    about = models.TextField(max_length=1500, blank=True)
    website = models.URLField(max_length=200, blank=True)

    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="pending")
    review_note = models.CharField(max_length=1000, blank=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="reviewed_professional_profiles",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    submitted_at = models.DateTimeField(default=timezone.now)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-submitted_at"]
        indexes = [models.Index(fields=["status", "-submitted_at"])]

    def __str__(self):
        return f"{self.display_name} ({self.get_kind_display()})"


class ProfessionalDocument(models.Model):
    DOC_TYPES = [
        ("rera_certificate", "RERA registration certificate"),
        ("company_registration", "Company / firm registration"),
        ("gst_certificate", "GST certificate"),
        ("identity", "Identity proof of the applicant"),
        ("other", "Other supporting document"),
    ]

    profile = models.ForeignKey(ProfessionalProfile, on_delete=models.CASCADE, related_name="documents")
    doc_type = models.CharField(max_length=30, choices=DOC_TYPES)
    file = models.FileField(upload_to=professional_document_upload_to)
    original_name = models.CharField(max_length=200, blank=True)
    uploaded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["uploaded_at"]

    def __str__(self):
        return f"{self.get_doc_type_display()} for {self.profile_id}"


class SavedSearch(models.Model):
    MAX_PER_USER = 20

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
                             related_name="saved_searches")
    name = models.CharField(max_length=80)
    # Whitelisted discovery parameters only (see marketplace.serializers).
    params = models.JSONField(default=dict)
    alerts_enabled = models.BooleanField(default=True)
    # Listings created after this moment count as "new" for the next alert.
    last_checked_at = models.DateTimeField(default=timezone.now)
    last_alert_count = models.PositiveIntegerField(default=0)
    # Optional e-mail digest (opt-in). New matches accumulate in
    # email_pending_count and go out in one digest per user per period.
    EMAIL_OFF, EMAIL_DAILY, EMAIL_WEEKLY = "off", "daily", "weekly"
    EMAIL_CHOICES = [(EMAIL_OFF, "No e-mail"), (EMAIL_DAILY, "Daily digest"), (EMAIL_WEEKLY, "Weekly digest")]
    email_frequency = models.CharField(max_length=6, choices=EMAIL_CHOICES, default=EMAIL_OFF)
    email_pending_count = models.PositiveIntegerField(default=0)
    last_emailed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["alerts_enabled", "last_checked_at"])]

    def __str__(self):
        return self.name


class CallbackRequest(models.Model):
    TOPIC_CHOICES = [
        ("buying", "Buying a property"),
        ("selling", "Selling or listing a property"),
        ("renting", "Renting or leasing"),
        ("verification", "Property Verification"),
        ("protection", "Property Protection Plans"),
        ("account", "My account"),
        ("other", "Something else"),
    ]
    SLOT_CHOICES = [
        ("morning", "Morning (9 am - 12 pm)"),
        ("afternoon", "Afternoon (12 - 4 pm)"),
        ("evening", "Evening (4 - 7 pm)"),
    ]
    STATUS_CHOICES = [
        ("requested", "Requested"),
        ("scheduled", "Scheduled"),
        ("completed", "Completed"),
        ("cancelled", "Cancelled"),
    ]
    ACTIVE = ("requested", "scheduled")

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
                             related_name="callback_requests")
    topic = models.CharField(max_length=20, choices=TOPIC_CHOICES)
    property = models.ForeignKey("properties.Property", on_delete=models.SET_NULL,
                                 null=True, blank=True, related_name="callback_requests")
    phone = models.CharField(max_length=20)
    preferred_date = models.DateField()
    preferred_slot = models.CharField(max_length=10, choices=SLOT_CHOICES)
    note = models.CharField(max_length=500, blank=True)
    status = models.CharField(max_length=12, choices=STATUS_CHOICES, default="requested")
    staff_note = models.CharField(max_length=500, blank=True)
    handled_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
                                   null=True, blank=True, related_name="handled_callbacks")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["status", "preferred_date"])]

    def __str__(self):
        return f"Callback for {self.user_id} ({self.topic})"
