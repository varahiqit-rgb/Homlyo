"""
Centralised e-mail service.

Everything that sends mail in HOMLYO goes through ``send_notification``.
It renders a branded HTML + plain-text message, sends it via the
configured backend, records an :class:`~emails.models.EmailLog` row and
*never raises* - a mail failure must not roll back the business
transaction that triggered it.

Delivery mode (settings.EMAIL_DELIVERY):

* ``immediate``        send now; a failure is logged and dropped.
* ``immediate_retry``  (default) send now; a failure is queued in the
                       OutboundEmail outbox and retried by
                       ``manage.py send_queued_emails`` with back-off.
* ``queue``            never send inside the request; every message goes
                       to the outbox (needs the worker to run frequently).
"""

import datetime
import logging
import textwrap

from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.core.validators import validate_email
from django.core.exceptions import ValidationError
from django.template.loader import render_to_string

logger = logging.getLogger("homlyo")

# Keep every plain-text line at or below this width. Django 6.x / Python's
# modern email API base64-encodes any MIME part that has a line longer than
# the 78-column RFC policy limit; that is exactly what turned the OTP email
# into an unreadable blob in the dev console. Hard-wrapping keeps the part
# as 7bit so the 6-digit code is plainly visible in the runserver terminal
# (console backend) and in every mail client.
_PLAINTEXT_WIDTH = 72


def _wrap_plain_text(text, width=_PLAINTEXT_WIDTH):
    """Word-wrap long lines while preserving blank lines and short lines."""
    wrapped_lines = []
    for line in text.splitlines():
        if len(line) <= width:
            wrapped_lines.append(line)
            continue
        pieces = textwrap.wrap(
            line,
            width=width,
            break_long_words=False,   # don't split URLs / codes
            break_on_hyphens=False,
        )
        wrapped_lines.extend(pieces or [""])
    result = "\n".join(wrapped_lines)
    if text.endswith("\n"):
        result += "\n"
    return result


class EmailDeliveryError(Exception):
    """Raised internally; callers of send_notification never see it."""


def _brand_context(extra):
    ctx = {
        "brand_name": getattr(settings, "EMAIL_BRAND_NAME", "HOMLYO"),
        "support_address": getattr(settings, "EMAIL_SUPPORT_ADDRESS", ""),
        "frontend_url": getattr(settings, "FRONTEND_BASE_URL", ""),
        "year": datetime.date.today().year,
        "greeting": "",
        "intro": "",
        "body_lines": [],
        "outro": "",
        "security_note": "",
        "facts": [],
        "code": "",
        "cta_url": "",
        "cta_label": "",
        "show_raw_link": True,
    }
    ctx.update(extra or {})
    return ctx


def send_notification(*, event, to, subject, context=None, headers=None):
    """Render and send one notification email to exactly one recipient.

    Parameters
    ----------
    event:    short slug used for logging / auditing (e.g. "login_alert").
    to:       a single recipient email address (string).
    subject:  the message subject line.
    context:  template context for ``emails/message.{html,txt}``.

    Returns ``True`` on success, ``False`` on any failure.
    """
    from .models import EmailLog

    recipient = (to or "").strip()

    # --- recipient safety ------------------------------------------------
    if not recipient or not isinstance(to, str):
        logger.error("email[%s] refused: invalid/empty recipient", event)
        _safe_log(EmailLog, event, recipient or "", subject, "failed", "invalid recipient")
        return False
    try:
        validate_email(recipient)
    except ValidationError:
        logger.error("email[%s] refused: recipient failed validation", event)
        _safe_log(EmailLog, event, recipient, subject, "failed", "invalid recipient")
        return False

    ctx = _brand_context(context)
    ctx["subject"] = subject
    ctx.setdefault("title", subject)

    try:
        text_body = render_to_string("emails/message.txt", ctx)
        html_body = render_to_string("emails/message.html", ctx)
    except Exception:  # template bug - log full detail, do not crash caller
        logger.exception("email[%s] template rendering failed", event)
        _safe_log(EmailLog, event, recipient, subject, "failed", "template error")
        return False

    # 7bit-safe plain text (see _wrap_plain_text): keeps the OTP readable
    # in the console backend and avoids base64 in every client.
    text_body = _wrap_plain_text(text_body)

    subject = subject.replace("\n", " ").strip()
    headers = {"X-HOMLYO-Event": event, **(headers or {})}
    mode = getattr(settings, "EMAIL_DELIVERY", "immediate_retry")

    if mode == "queue":
        return _enqueue(event, recipient, subject, text_body, html_body, headers, attempts=0)

    ok, error = deliver(event, recipient, subject, text_body, html_body, headers)
    if ok:
        _print_dev_code_banner(event, recipient, ctx.get("code"))
        return True
    if mode == "immediate_retry":
        _enqueue(event, recipient, subject, text_body, html_body, headers,
                 attempts=1, error=error)
    return False


def _print_dev_code_banner(event, recipient, code):
    """DEBUG + console backend only: echo the code *after* the email so it is
    the last thing in the runserver terminal instead of being scrolled away
    above ~100 lines of HTML."""
    if not (code and settings.DEBUG and settings.EMAIL_BACKEND.endswith("console.EmailBackend")):
        return
    bar = "*" * 60
    print(f"\n{bar}\n  DEV ONLY  [{event}]  {recipient}\n  CODE: {code}\n{bar}\n", flush=True)


def deliver(event, recipient, subject, text_body, html_body, headers):
    """One delivery attempt. Returns ``(ok, error_label)``; never raises."""
    from .models import EmailLog

    message = EmailMultiAlternatives(
        subject=subject,
        body=text_body,
        from_email=settings.DEFAULT_FROM_EMAIL,
        to=[recipient],
        headers=headers or {},
    )
    message.attach_alternative(html_body, "text/html")

    try:
        sent = message.send(fail_silently=False)
    except Exception as exc:  # SMTP / network / auth failure
        # Log the *type* of failure (plus the numeric SMTP code, if any) only:
        # never the exception text, credentials, message body or OTP.
        label = describe_smtp_error(exc)
        logger.error(
            "email[%s] delivery failed to %s: %s",
            event,
            _mask(recipient),
            label,
        )
        _safe_log(EmailLog, event, recipient, subject, "failed", label)
        return False, label

    if not sent:
        logger.error("email[%s] backend reported 0 messages sent", event)
        _safe_log(EmailLog, event, recipient, subject, "failed", "not sent")
        return False, "not sent"

    logger.info("email[%s] sent to %s", event, _mask(recipient))
    _safe_log(EmailLog, event, recipient, subject, "sent", "")
    return True, ""


def retry_delay(attempts):
    """Back-off before the next attempt: 1, 2, 4, 8 ... minutes, max 1 hour."""
    return datetime.timedelta(minutes=min(60, 2 ** max(0, attempts - 1)))


def _enqueue(event, recipient, subject, text_body, html_body, headers, *, attempts, error=""):
    from django.utils import timezone

    from .models import OutboundEmail

    try:
        OutboundEmail.objects.create(
            event=(event or "")[:80], recipient=recipient, subject=subject[:255],
            text_body=text_body, html_body=html_body, headers=headers or {},
            attempts=attempts, last_error=(error or "")[:255],
            next_attempt_at=timezone.now() + (retry_delay(attempts) if attempts else datetime.timedelta()),
        )
        return True
    except Exception:  # the outbox must never break the caller either
        logger.exception("email[%s] could not be queued", event)
        return False


def process_outbox(*, limit=100, now=None):
    """Deliver due outbox rows. Safe to run from several processes at once:
    each row is claimed with a conditional UPDATE before it is sent.

    Returns ``{"sent": n, "retrying": n, "failed": n}``.
    """
    from django.utils import timezone

    from .models import OutboundEmail

    now = now or timezone.now()
    max_attempts = getattr(settings, "EMAIL_MAX_ATTEMPTS", 5)
    stats = {"sent": 0, "retrying": 0, "failed": 0}

    # Rows stuck in "sending" (worker crashed mid-send) become due again.
    OutboundEmail.objects.filter(
        status="sending", next_attempt_at__lte=now - datetime.timedelta(minutes=10),
    ).update(status="queued")

    due = list(
        OutboundEmail.objects.filter(status="queued", next_attempt_at__lte=now)
        .order_by("next_attempt_at").values_list("pk", flat=True)[:limit]
    )
    for pk in due:
        if not OutboundEmail.objects.filter(pk=pk, status="queued").update(
            status="sending", next_attempt_at=now,
        ):
            continue  # claimed by another worker
        row = OutboundEmail.objects.get(pk=pk)
        ok, error = deliver(row.event, row.recipient, row.subject,
                            row.text_body, row.html_body, row.headers)
        row.attempts += 1
        if ok:
            row.status, row.sent_at = "sent", timezone.now()
            row.text_body = row.html_body = ""
            stats["sent"] += 1
        elif row.attempts >= max_attempts:
            row.status, row.last_error = "failed", error[:255]
            row.text_body = row.html_body = ""
            stats["failed"] += 1
            logger.error("email[%s] gave up after %s attempts", row.event, row.attempts)
        else:
            row.status, row.last_error = "queued", error[:255]
            row.next_attempt_at = timezone.now() + retry_delay(row.attempts)
            stats["retrying"] += 1
        row.save()
    return stats


def _safe_log(EmailLog, event, recipient, subject, status, error):
    try:
        EmailLog.objects.create(
            event=(event or "")[:80],
            recipient=recipient[:254] if recipient else "unknown@invalid",
            subject=(subject or "")[:255],
            status=status,
            error=(error or "")[:500],
        )
    except Exception:  # logging must never break the caller
        logger.exception("failed to persist EmailLog row for event=%s", event)


_SMTP_HINTS = {
    "SMTPAuthenticationError": (
        "login rejected - check EMAIL_HOST_USER and use a Google App Password "
        "(2-Step Verification required), not your normal Gmail password"
    ),
    "SMTPSenderRefused": "sender refused - DEFAULT_FROM_EMAIL must be the SMTP account",
    "SMTPRecipientsRefused": "recipient address refused by the server",
    "SMTPServerDisconnected": "server closed the connection - check EMAIL_PORT / TLS / SSL",
    "SMTPConnectError": "could not connect - check EMAIL_HOST / EMAIL_PORT",
    "TimeoutError": "timed out - check network/firewall and EMAIL_PORT",
    "socket.timeout": "timed out - check network/firewall and EMAIL_PORT",
    "gaierror": "EMAIL_HOST could not be resolved",
    "ConnectionRefusedError": "connection refused - check EMAIL_HOST / EMAIL_PORT",
    "SSLError": "TLS/SSL handshake failed - port 587 needs TLS=True, 465 needs SSL=True",
}


def describe_smtp_error(exc):
    """Safe one-line label for a delivery exception.

    Contains the exception class and numeric SMTP status code only - never
    ``str(exc)``, which for some servers echoes back user names or message
    content.
    """
    name = exc.__class__.__name__
    code = getattr(exc, "smtp_code", None)
    label = f"{name} ({code})" if isinstance(code, int) else name
    return label[:255]


def smtp_error_hint(exc):
    return _SMTP_HINTS.get(exc.__class__.__name__, "")


def _mask(email):
    local, _, domain = (email or "").partition("@")
    if not domain:
        return "<redacted>"
    return (local[:1] + "***") + "@" + domain
