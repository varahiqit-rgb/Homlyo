from django.db import models


class EmailLog(models.Model):
    """Audit trail of outgoing notification emails.

    Stores metadata only - never the rendered body, tokens or OTP values.
    """

    STATUS_CHOICES = (
        ("sent", "Sent"),
        ("failed", "Failed"),
    )

    event = models.CharField(max_length=80)
    recipient = models.EmailField()
    subject = models.CharField(max_length=255)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES)
    error = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["event", "-created_at"]),
            models.Index(fields=["recipient", "-created_at"]),
        ]

    def __str__(self):
        return f"{self.event} -> {self.recipient} ({self.status})"


class OutboundEmail(models.Model):
    """Outbox row for an e-mail that is waiting to be (re)sent.

    Used when EMAIL_DELIVERY is "queue" (every message) or
    "immediate_retry" (only messages whose first attempt failed). The
    `send_queued_emails` management command delivers due rows with
    exponential back-off.

    The rendered body may contain a one-time code, so it is kept only while
    the message is pending and is wiped as soon as it is sent or gives up.
    """

    STATUS_CHOICES = (
        ("queued", "Queued"),
        ("sending", "Sending"),
        ("sent", "Sent"),
        ("failed", "Failed permanently"),
    )

    event = models.CharField(max_length=80)
    recipient = models.EmailField()
    subject = models.CharField(max_length=255)
    text_body = models.TextField(blank=True)
    html_body = models.TextField(blank=True)
    headers = models.JSONField(default=dict, blank=True)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="queued")
    attempts = models.PositiveSmallIntegerField(default=0)
    next_attempt_at = models.DateTimeField(db_index=True)
    last_error = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    sent_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["next_attempt_at"]
        indexes = [models.Index(fields=["status", "next_attempt_at"])]

    def __str__(self):
        return f"{self.event} -> {self.recipient} ({self.status}, {self.attempts} attempts)"
