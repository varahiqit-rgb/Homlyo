from django.conf import settings
from django.db import models


# ============================================================
# SECURITY PLAN
# ============================================================

class SecurityPlan(models.Model):

    PLAN_TYPES = (
        ("basic", "Basic"),
        ("standard", "Standard"),
        ("premium", "Premium"),
    )

    name = models.CharField(
        max_length=100
    )

    plan_type = models.CharField(
        max_length=20,
        choices=PLAN_TYPES,
        unique=True
    )

    description = models.TextField(
        blank=True
    )

    price = models.DecimalField(
        max_digits=10,
        decimal_places=2
    )

    duration_months = models.PositiveIntegerField(
        default=1
    )

    monitoring = models.BooleanField(
        default=True
    )

    inspection = models.BooleanField(
        default=True
    )

    security_photos = models.BooleanField(
        default=True
    )

    emergency_support = models.BooleanField(
        default=True
    )

    instant_alerts = models.BooleanField(
        default=True
    )

    is_active = models.BooleanField(
        default=True
    )

    created_at = models.DateTimeField(
        auto_now_add=True
    )

    updated_at = models.DateTimeField(
        auto_now=True
    )

    class Meta:
        ordering = ["price"]

    def __str__(self):
        return self.name


# ============================================================
# SECURITY ORDER
# ============================================================

class SecurityOrder(models.Model):

    STATUS_CHOICES = (
        ("pending", "Pending"),
        ("payment_pending", "Payment Pending"),
        ("active", "Active"),
        ("expired", "Expired"),
        ("cancelled", "Cancelled"),
    )

    PAYMENT_STATUS_CHOICES = (
        ("pending", "Pending"),
        ("paid", "Paid"),
        ("failed", "Failed"),
        ("refunded", "Refunded"),
        # The gateway rejected a refund after the plan was cancelled; an admin
        # can retry it (see payments.refunds).
        ("refund_failed", "Refund failed"),
    )

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="security_orders"
    )

    # Property ID from properties app
    property_id = models.PositiveIntegerField()

    plan = models.ForeignKey(
        SecurityPlan,
        on_delete=models.PROTECT,
        related_name="orders"
    )

    order_id = models.CharField(
        max_length=50,
        unique=True
    )

    amount = models.DecimalField(
        max_digits=10,
        decimal_places=2
    )

    status = models.CharField(
        max_length=30,
        choices=STATUS_CHOICES,
        default="pending"
    )

    payment_status = models.CharField(
        max_length=20,
        choices=PAYMENT_STATUS_CHOICES,
        default="pending"
    )

    payment_id = models.CharField(
        max_length=150,
        blank=True
    )

    paid_at = models.DateTimeField(
        null=True,
        blank=True
    )

    start_date = models.DateField(
        null=True,
        blank=True
    )

    end_date = models.DateField(
        null=True,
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
        indexes = [
            models.Index(fields=["user", "-created_at"]),
            models.Index(fields=["property_id"]),
        ]

    # Order states from which a payment may still be started.
    PAYABLE_STATUSES = ("pending", "payment_pending", "failed")

    def __str__(self):
        return self.order_id


# ============================================================
# SECURITY VISIT
# ============================================================

class SecurityVisit(models.Model):

    VISIT_STATUS = (
        ("scheduled", "Scheduled"),
        ("completed", "Completed"),
        ("cancelled", "Cancelled"),
    )

    security_order = models.ForeignKey(
        SecurityOrder,
        on_delete=models.CASCADE,
        related_name="visits"
    )

    visit_date = models.DateField()

    start_time = models.TimeField()

    end_time = models.TimeField()

    executive_name = models.CharField(
        max_length=150
    )

    executive_phone = models.CharField(
        max_length=20,
        blank=True
    )

    status = models.CharField(
        max_length=20,
        choices=VISIT_STATUS,
        default="scheduled"
    )

    notes = models.TextField(
        blank=True
    )

    # Security team member who owns the visit (executive_name/phone are
    # the display values shown to the owner).
    executive = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assigned_visits",
    )

    # Inspection report written when the visit is completed.
    report = models.TextField(blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(
        auto_now_add=True
    )

    class Meta:
        ordering = ["visit_date", "start_time"]

    def __str__(self):
        return (
            f"{self.security_order.order_id} - "
            f"{self.visit_date}"
        )


def visit_photo_upload_to(instance, filename):
    """Private: inspection photos show the inside of someone's property, so
    they live under a non-public folder with random names and are streamed
    only to the owner and the security team."""
    import secrets

    from django.utils import timezone

    ext = filename.rsplit(".", 1)[1].lower() if "." in (filename or "") else ""
    if ext not in ("jpg", "jpeg", "png", "webp"):
        ext = "jpg"
    return f"visit_photos/{timezone.now():%Y/%m}/{secrets.token_hex(20)}.{ext}"


class SecurityVisitPhoto(models.Model):
    visit = models.ForeignKey(SecurityVisit, on_delete=models.CASCADE, related_name="photos")
    image = models.ImageField(upload_to=visit_photo_upload_to)
    caption = models.CharField(max_length=200, blank=True)
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="+",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self):
        return f"Photo {self.pk} for visit {self.visit_id}"


# ============================================================
# SECURITY ASSESSMENT
#
# The Secure Property module's entry point. This is deliberately NOT the
# same thing as property verification: it evaluates whether HOMLYO can
# protect a property (site survey / inspection) and recommends a plan.
# A property can be fully approved & public and still have no assessment;
# an assessment never affects public listing visibility.
# ============================================================

class SecurityAssessment(models.Model):

    STATUS_CHOICES = (
        ("requested", "Assessment Requested"),
        ("scheduled", "Inspection Scheduled"),
        ("in_progress", "Inspection In Progress"),
        ("completed", "Assessment Completed"),
        ("cancelled", "Cancelled"),
    )

    ELIGIBILITY_CHOICES = (
        ("pending", "Pending"),
        ("eligible", "Eligible"),
        ("not_eligible", "Not Eligible"),
    )

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="security_assessments",
    )

    # Property ID from the properties app (kept loosely coupled, like
    # SecurityOrder, so the two apps don't hard-depend on each other).
    property_id = models.PositiveIntegerField()

    status = models.CharField(
        max_length=20, choices=STATUS_CHOICES, default="requested"
    )
    eligibility = models.CharField(
        max_length=20, choices=ELIGIBILITY_CHOICES, default="pending"
    )

    scheduled_date = models.DateField(null=True, blank=True)

    recommended_plan = models.ForeignKey(
        SecurityPlan,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="recommended_for",
    )

    notes = models.TextField(blank=True)

    completed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "-created_at"]),
            models.Index(fields=["property_id"]),
        ]

    # States in which a new assessment for the same property is blocked.
    OPEN_STATUSES = ("requested", "scheduled", "in_progress")

    def __str__(self):
        return f"Assessment {self.pk} - property {self.property_id}"