from django.conf import settings
from django.db import models


# ============================================================
# PROPERTY SECURITY
# ============================================================

class PropertySecurity(models.Model):

    STATUS_CHOICES = [
        ("pending", "Pending"),
        ("active", "Active"),
        ("paused", "Paused"),
        ("expired", "Expired"),
        ("cancelled", "Cancelled"),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="dashboard_property_security"
    )

    property_id = models.PositiveIntegerField()

    # IMPORTANT:
    # SecurityPlan is maintained by the security app.
    plan = models.ForeignKey(
        "security.SecurityPlan",
        on_delete=models.PROTECT,
        related_name="property_security"
    )

    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default="pending"
    )

    start_date = models.DateField(
        null=True,
        blank=True
    )

    end_date = models.DateField(
        null=True,
        blank=True
    )

    security_code = models.CharField(
        max_length=50,
        unique=True,
        blank=True
    )

    emergency_contact = models.CharField(
        max_length=20,
        blank=True
    )

    notes = models.TextField(
        blank=True
    )

    created_at = models.DateTimeField(
        auto_now_add=True
    )

    updated_at = models.DateTimeField(
        auto_now=True
    )

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return (
            f"{self.user} - "
            f"Property {self.property_id}"
        )


# ============================================================
# INSPECTION
# ============================================================

class Inspection(models.Model):

    STATUS_CHOICES = [
        ("scheduled", "Scheduled"),
        ("completed", "Completed"),
        ("cancelled", "Cancelled"),
    ]

    security = models.ForeignKey(
        PropertySecurity,
        on_delete=models.CASCADE,
        related_name="inspections"
    )

    inspection_date = models.DateField()

    inspection_time = models.TimeField()

    security_executive = models.CharField(
        max_length=150,
        blank=True
    )

    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default="scheduled"
    )

    notes = models.TextField(
        blank=True
    )

    photos = models.JSONField(
        default=list,
        blank=True
    )

    created_at = models.DateTimeField(
        auto_now_add=True
    )

    updated_at = models.DateTimeField(
        auto_now=True
    )

    class Meta:
        ordering = [
            "-inspection_date",
            "-inspection_time"
        ]

    def __str__(self):
        return (
            f"Inspection - "
            f"{self.inspection_date}"
        )


# ============================================================
# SAVED PROPERTY
# ============================================================

class SavedProperty(models.Model):

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="saved_properties"
    )

    property_id = models.PositiveIntegerField()

    created_at = models.DateTimeField(
        auto_now_add=True
    )

    class Meta:
        ordering = ["-created_at"]

        constraints = [
            models.UniqueConstraint(
                fields=[
                    "user",
                    "property_id"
                ],
                name="unique_saved_property_per_user"
            )
        ]

    def __str__(self):
        return (
            f"{self.user} - "
            f"Saved Property {self.property_id}"
        )


# ============================================================
# NOTIFICATION
# ============================================================

class Notification(models.Model):

    TYPE_CHOICES = [
        ("security", "Security"),
        ("order", "Order"),
        ("payment", "Payment"),
        ("property", "Property"),
        ("inspection", "Inspection"),
        ("membership", "Membership"),
        ("system", "System"),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="dashboard_notifications"
    )

    title = models.CharField(
        max_length=200
    )

    message = models.TextField()

    notification_type = models.CharField(
        max_length=30,
        choices=TYPE_CHOICES,
        default="system"
    )

    is_read = models.BooleanField(
        default=False
    )

    created_at = models.DateTimeField(
        auto_now_add=True
    )

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.title


# ============================================================
# PUBLIC ENQUIRY  (Home Page contact form)
# ============================================================

class Enquiry(models.Model):

    INTEREST_CHOICES = [
        ("property_security", "Property Protection Plan"),
        ("legal_verification", "Property Verification"),
        ("residential", "Residential House / Apartment"),
        ("commercial", "Commercial Space"),
        ("land", "Land / Plot"),
        ("other", "Other"),
    ]

    STATUS_CHOICES = [
        ("new", "New"),
        ("contacted", "Contacted"),
        ("closed", "Closed"),
    ]

    full_name = models.CharField(max_length=150)
    phone = models.CharField(max_length=20)
    email = models.EmailField(blank=True)
    interest = models.CharField(max_length=40, choices=INTEREST_CHOICES)
    message = models.TextField(blank=True)

    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="new")
    source_ip = models.CharField(max_length=64, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        verbose_name_plural = "Enquiries"

    def __str__(self):
        return f"{self.full_name} ({self.get_interest_display()})"


class SchedulerRun(models.Model):
    """Last run of each periodic job (manage.py run_scheduler), so admins can
    see whether alerts, digests and reminders are actually going out."""

    job = models.CharField(max_length=80, unique=True)
    last_started = models.DateTimeField(null=True, blank=True)
    last_finished = models.DateTimeField(null=True, blank=True)
    last_ok = models.BooleanField(default=False)
    last_error = models.CharField(max_length=300, blank=True)
    runs = models.PositiveIntegerField(default=0)
    failures = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["job"]

    def __str__(self):
        return f"{self.job} ({'ok' if self.last_ok else 'failed'})"
