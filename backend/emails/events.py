"""
High-level, event-specific email helpers.

Each function builds the template context for one business event and
delegates to :func:`emails.service.send_notification`.  All of them are
defensive: any unexpected error is logged and swallowed so the calling
view/transaction is never affected.
"""

import logging

from django.conf import settings

from .service import send_notification

logger = logging.getLogger("homlyo")


def _display_name(user):
    return (getattr(user, "name", "") or getattr(user, "first_name", "") or "there").strip()


def _frontend(path=""):
    base = getattr(settings, "FRONTEND_BASE_URL", "").rstrip("/")
    return f"{base}/{path.lstrip('/')}" if path else base


def _send(event, to, subject, context):
    try:
        return send_notification(event=event, to=to, subject=subject, context=context)
    except Exception:  # pragma: no cover - defensive belt-and-braces
        logger.exception("email event %s crashed", event)
        return False


# ======================================================================
# PUBLIC / MARKETING
# ======================================================================

def send_enquiry_received(enquiry, *, to=None):
    """Notify the support inbox of a new Home Page enquiry.

    Recipient is the configured support address (never the submitter's
    address), so this cannot be used to send mail to arbitrary targets.
    """
    recipient = to or getattr(settings, "EMAIL_SUPPORT_ADDRESS", "")
    if not recipient:
        return False
    return _send(
        "enquiry_received",
        recipient,
        f"New website enquiry: {enquiry.full_name}",
        {
            "title": "New enquiry from the website",
            "intro": "A visitor submitted the contact form on the Home Page.",
            "facts": [
                ("Name", enquiry.full_name),
                ("Phone", enquiry.phone),
                ("Email", enquiry.email or "-"),
                ("Interested in", enquiry.get_interest_display()),
            ],
            "body_lines": [enquiry.message or "(no message)"],
        },
    )


# ======================================================================
# ACCOUNT / AUTHENTICATION
# ======================================================================

def send_email_verification_otp(user, code, *, expiry_minutes=5, event="email_verification_otp"):
    return _send(
        event,
        user.email,
        "Verify your HOMLYO account",
        {
            "title": "Confirm your email address",
            "greeting": f"Hi {_display_name(user)},",
            "intro": "Use the verification code below to finish setting up your HOMLYO account.",
            "code": str(code),
            "code_label": "Verification code",
            "code_expiry": f"{expiry_minutes} minutes",
            "security_note": (
                "If you did not create a HOMLYO account, you can safely ignore this email."
            ),
        },
    )


def send_welcome_email(user):
    return _send(
        "welcome",
        user.email,
        "Welcome to HOMLYO",
        {
            "title": "Your account is verified",
            "greeting": f"Hi {_display_name(user)},",
            "intro": "Thanks for verifying your email. Your HOMLYO account is ready to use.",
            "body_lines": [
                "You can now list properties, request security plans and manage inspections from your dashboard.",
            ],
            "cta_label": "Go to your dashboard",
            "cta_url": _frontend(),
        },
    )


def send_login_alert(user, *, ip="unknown", user_agent="unknown", when=None):
    return _send(
        "login_alert",
        user.email,
        "New sign-in to your HOMLYO account",
        {
            "title": "New sign-in detected",
            "greeting": f"Hi {_display_name(user)},",
            "intro": "Your HOMLYO account was just accessed.",
            "facts": [
                ("Time", when or "just now"),
                ("IP address", ip or "unknown"),
                ("Device", (user_agent or "unknown")[:120]),
            ],
            "security_note": (
                "If this was not you, reset your password immediately and contact support."
            ),
        },
    )


def send_account_locked(user, *, unlock_minutes=15, reason="too many failed sign-in attempts"):
    return _send(
        "account_locked",
        user.email,
        "Your HOMLYO account has been temporarily locked",
        {
            "title": "Account temporarily locked",
            "greeting": f"Hi {_display_name(user)},",
            "intro": f"We locked your account after {reason}.",
            "body_lines": [
                f"For your protection, sign-in is disabled for about {unlock_minutes} minutes.",
                "If this was you, simply wait and try again. If not, please reset your password.",
            ],
            "cta_label": "Reset your password",
            "cta_url": _frontend("forgot-password"),
            "security_note": "This is an automated security measure.",
        },
    )


def send_password_reset(user, *, reset_url, expiry_minutes=15, code="", code_expiry_minutes=5):
    """Forgot password. ``code`` (a one-time code typed on the reset screen)
    is the main way in; the link is a fallback that opens the same screen."""
    context = {
        "title": "Password reset requested",
        "greeting": f"Hi {_display_name(user)},",
        "intro": "We received a request to reset your HOMLYO password.",
        "cta_label": "Or open this link to choose a new password",
        "cta_url": reset_url,
        "body_lines": [
            f"The link expires in {expiry_minutes} minutes and can be used only once.",
        ],
        "security_note": (
            "If you did not request a password reset, ignore this email - your password "
            "will not change. HOMLYO will never ask you for this code."
        ),
    }
    if code:
        context.update({
            "intro": (
                "We received a request to reset your HOMLYO password. Enter this code on "
                "the reset screen to continue."
            ),
            "code": str(code),
            "code_label": "Password reset code",
            "code_expiry": f"{code_expiry_minutes} minutes",
        })
    return _send("password_reset", user.email, "Reset your HOMLYO password", context)


def send_password_changed(user, *, ip="unknown"):
    return _send(
        "password_changed",
        user.email,
        "Your HOMLYO password was changed",
        {
            "title": "Your password was changed",
            "greeting": f"Hi {_display_name(user)},",
            "intro": "This is a confirmation that the password on your HOMLYO account was just changed.",
            "facts": [("IP address", ip or "unknown")],
            "security_note": (
                "If you did not make this change, reset your password and contact support now."
            ),
        },
    )


def send_profile_updated(user, *, changed_fields):
    fields = ", ".join(changed_fields) if changed_fields else "account details"
    return _send(
        "profile_updated",
        user.email,
        "Your HOMLYO profile was updated",
        {
            "title": "Profile updated",
            "greeting": f"Hi {_display_name(user)},",
            "intro": f"The following account information was updated: {fields}.",
            "security_note": "If you did not make this change, contact support immediately.",
        },
    )


def send_email_change_otp(user, code, *, new_email, expiry_minutes=5):
    """Sent to the NEW address - proves the user controls it."""
    return _send(
        "email_change_otp",
        new_email,
        "Confirm your new HOMLYO email address",
        {
            "title": "Confirm your new email address",
            "greeting": f"Hi {_display_name(user)},",
            "intro": "Use the code below to confirm this as the new email address for your HOMLYO account.",
            "code": str(code),
            "code_label": "Confirmation code",
            "code_expiry": f"{expiry_minutes} minutes",
            "security_note": "If you did not request this change, you can ignore this email.",
        },
    )


def send_email_changed_notice(user, *, old_email, new_email):
    """Sent to the OLD address once the change is confirmed."""
    return _send(
        "email_changed",
        old_email,
        "Your HOMLYO sign-in email was changed",
        {
            "title": "Your sign-in email was changed",
            "greeting": f"Hi {_display_name(user)},",
            "intro": "The email address used to sign in to your HOMLYO account was changed.",
            "facts": [("New email", new_email)],
            "security_note": (
                "If you did not make this change, contact support immediately."
            ),
        },
    )


# ======================================================================
# PROPERTY LIFECYCLE
# ======================================================================

def _property_owner_email(property_obj):
    owner = getattr(property_obj, "owner", None)
    return getattr(owner, "email", None)


def send_property_submitted(property_obj):
    to = _property_owner_email(property_obj)
    if not to:
        return False
    return _send(
        "property_submitted",
        to,
        "Your property is now listed in the Property Marketplace",
        {
            "title": "Property listed in the Marketplace",
            "intro": (
                f'"{property_obj.title}" is now live in the Property Marketplace. '
                "Property Verification (legal/document review) is optional and does "
                "not affect your listing's visibility."
            ),
            "facts": [
                ("Property", property_obj.title),
                ("Location", f"{property_obj.city}, {property_obj.state}"),
                ("Marketplace status", "Listed"),
                ("Verification status", "Not requested"),
            ],
            "body_lines": [
                "Marketplace listing does not automatically mean legal "
                "verification or property protection has been completed."
            ],
        },
    )


def send_property_verification_requested(property_obj):
    """The owner opted a listing in to Property Verification (Phase 4)."""
    to = _property_owner_email(property_obj)
    if not to:
        return False
    return _send(
        "property_verification_requested",
        to,
        "Property Verification requested",
        {
            "title": "Verification requested",
            "intro": (
                f'You asked the HOMLYO legal team to verify "{property_obj.title}". '
                "Your listing stays live in the Marketplace while the documents are reviewed."
            ),
            "facts": [
                ("Property", property_obj.title),
                ("Location", f"{property_obj.city}, {property_obj.state}"),
                ("Verification status", "Requested"),
            ],
            "body_lines": [
                "We'll let you know when the review starts and if any document needs a correction."
            ],
        },
    )


def send_property_verification_started(property_obj):
    to = _property_owner_email(property_obj)
    if not to:
        return False
    return _send(
        "property_verification_started",
        to,
        "Property Verification: under review by our legal team",
        {
            "title": "Under review by the legal verification team",
            "intro": (
                f'Our legal verification team has started reviewing "{property_obj.title}".'
            ),
            "facts": [("Property", property_obj.title), ("Status", "Under review by legal team")],
        },
    )


def send_property_approved(property_obj):
    to = _property_owner_email(property_obj)
    if not to:
        return False
    return _send(
        "property_approved",
        to,
        "Property Verification completed",
        {
            "title": "Legal Verification Completed",
            "intro": f'"{property_obj.title}" has completed the legal verification process.',
            "facts": [("Property", property_obj.title), ("Status", "Legally verified")],
            "cta_label": "View your listing",
            "cta_url": _frontend("properties"),
        },
    )


def send_property_rejected(property_obj, *, reason=""):
    to = _property_owner_email(property_obj)
    if not to:
        return False
    lines = ["Verification could not be completed with the submitted information."]
    if reason:
        lines.append(f"Legal team note: {reason}")
    lines.append("You can edit the listing and resubmit for verification.")
    return _send(
        "property_rejected",
        to,
        "Property Verification: update needed",
        {
            "title": "Verification not completed",
            "intro": f'"{property_obj.title}" was reviewed by our legal verification team.',
            "body_lines": lines,
            "facts": [("Property", property_obj.title), ("Status", "Resubmission required")],
        },
    )


def send_property_contact_message(property_obj, *, sender_name, message):
    """Relay a "contact owner" message. The sender's own contact details are
    never included - the owner replies through HOMLYO, not directly.
    """
    to = _property_owner_email(property_obj)
    if not to:
        return False
    return _send(
        "property_contact_message",
        to,
        f'New message about "{property_obj.title}"',
        {
            "title": "You have a new message about your listing",
            "intro": (
                f'{sender_name} sent you a message about "{property_obj.title}" '
                "through the HOMLYO Property Marketplace."
            ),
            "body_lines": [message],
            "cta_label": "View your enquiries",
            "cta_url": _frontend("enquiries"),
        },
    )


# ======================================================================
# SECURITY ORDERS & PAYMENTS
# ======================================================================

def _money(amount, currency="INR"):
    try:
        return f"{currency} {float(amount):,.2f}"
    except (TypeError, ValueError):
        return f"{currency} {amount}"


def send_order_created(order):
    return _send(
        "order_created",
        order.user.email,
        f"Order {order.order_id} created",
        {
            "title": "Security order created",
            "greeting": f"Hi {_display_name(order.user)},",
            "intro": "Your security order has been created and is awaiting payment.",
            "facts": [
                ("Order ID", order.order_id),
                ("Plan", getattr(order.plan, "name", "-")),
                ("Amount", _money(order.amount)),
                ("Status", order.get_status_display()),
            ],
            "cta_label": "Complete payment",
            "cta_url": _frontend("orders"),
        },
    )


def send_payment_initiated(order, *, provider="mock"):
    return _send(
        "payment_initiated",
        order.user.email,
        f"Payment started for order {order.order_id}",
        {
            "title": "Payment initiated",
            "greeting": f"Hi {_display_name(order.user)},",
            "intro": "We have started processing your payment.",
            "facts": [
                ("Order ID", order.order_id),
                ("Amount", _money(order.amount)),
                ("Payment method", provider.title()),
            ],
            "security_note": "You will receive a confirmation once the payment is verified by our servers.",
        },
    )


def send_payment_success(order, *, payment_reference="", paid_at=""):
    return _send(
        "payment_success",
        order.user.email,
        f"Payment successful - order {order.order_id}",
        {
            "title": "Payment received",
            "greeting": f"Hi {_display_name(order.user)},",
            "intro": "Your payment has been verified and your security plan is now active.",
            "facts": [
                ("Order ID", order.order_id),
                ("Payment reference", payment_reference or order.payment_id or "-"),
                ("Amount paid", _money(order.amount)),
                ("Paid at", paid_at or "just now"),
                ("Plan", getattr(order.plan, "name", "-")),
            ],
            "cta_label": "View order",
            "cta_url": _frontend("orders"),
        },
    )


def send_payment_failed(order, *, reason=""):
    lines = ["Your recent payment attempt could not be completed."]
    if reason:
        lines.append(f"Reason: {reason}")
    lines.append("No amount has been charged. You can safely try again.")
    return _send(
        "payment_failed",
        order.user.email,
        f"Payment failed - order {order.order_id}",
        {
            "title": "Payment could not be completed",
            "greeting": f"Hi {_display_name(order.user)},",
            "body_lines": lines,
            "facts": [("Order ID", order.order_id), ("Amount", _money(order.amount))],
            "cta_label": "Retry payment",
            "cta_url": _frontend("orders"),
        },
    )


def send_payment_cancelled(order):
    return _send(
        "payment_cancelled",
        order.user.email,
        f"Order {order.order_id} cancelled",
        {
            "title": "Order cancelled",
            "greeting": f"Hi {_display_name(order.user)},",
            "intro": "Your security order has been cancelled.",
            "facts": [("Order ID", order.order_id), ("Amount", _money(order.amount))],
        },
    )


def send_refund_initiated(order, *, amount=None):
    return _send(
        "refund_initiated",
        order.user.email,
        f"Refund initiated for order {order.order_id}",
        {
            "title": "Refund initiated",
            "greeting": f"Hi {_display_name(order.user)},",
            "intro": "We have started processing a refund for your order.",
            "facts": [
                ("Order ID", order.order_id),
                ("Refund amount", _money(amount if amount is not None else order.amount)),
            ],
            "body_lines": ["Refunds typically take 5-7 business days to reach your account."],
        },
    )


def send_refund_completed(order, *, amount=None):
    return _send(
        "refund_completed",
        order.user.email,
        f"Refund completed for order {order.order_id}",
        {
            "title": "Refund completed",
            "greeting": f"Hi {_display_name(order.user)},",
            "intro": "Your refund has been processed successfully.",
            "facts": [
                ("Order ID", order.order_id),
                ("Refunded amount", _money(amount if amount is not None else order.amount)),
            ],
        },
    )


# ======================================================================
# MEMBERSHIPS
# ======================================================================

def send_membership_refund(checkout, *, amount=None, completed=False):
    title = "Membership refund completed" if completed else "Membership refund initiated"
    return _send(
        "membership_refund_completed" if completed else "membership_refund_initiated",
        checkout.user.email,
        f"{title} - {checkout.plan.name}",
        {
            "title": title,
            "greeting": f"Hi {_display_name(checkout.user)},",
            "intro": (
                "Your membership refund has been processed."
                if completed else
                "We have started refunding your membership payment. The membership "
                "period covered by this payment has been cancelled."
            ),
            "facts": [
                ("Checkout ID", checkout.checkout_id),
                ("Plan", checkout.plan.name),
                ("Refund amount", _money(amount if amount is not None else checkout.amount)),
            ],
            "body_lines": [] if completed else [
                "Refunds typically take 5-7 business days to reach your account."
            ],
        },
    )


def send_membership_reminder(checkout, *, title, message):
    """Abandoned-checkout reminder (sent by the membership reminder sweep)."""
    return _send(
        "membership_reminder",
        checkout.user.email,
        f"HOMLYO: {title}",
        {
            "title": title,
            "greeting": f"Hi {_display_name(checkout.user)},",
            "intro": message,
            "facts": [
                ("Plan", checkout.plan.name),
                ("Amount", _money(checkout.amount)),
            ],
            "cta_label": "Continue to memberships",
            "cta_url": _frontend("memberships"),
        },
    )


def send_membership_activated(checkout):
    return _send(
        "membership_activated",
        checkout.user.email,
        f"Your {checkout.plan.name} membership is active",
        {
            "title": "Membership active",
            "greeting": f"Hi {_display_name(checkout.user)},",
            "intro": f'Your "{checkout.plan.name}" membership is now active.',
            "facts": [
                ("Plan", checkout.plan.name),
                ("Amount paid", _money(checkout.amount)),
                ("Services covered", ", ".join(checkout.plan.services_covered()) or "-"),
            ],
            "cta_label": "View memberships",
            "cta_url": _frontend("memberships"),
        },
    )


def send_membership_payment_failed(checkout, *, reason=""):
    return _send(
        "membership_payment_failed",
        checkout.user.email,
        f"Payment failed for your {checkout.plan.name} membership",
        {
            "title": "Membership payment failed",
            "greeting": f"Hi {_display_name(checkout.user)},",
            "intro": "We could not confirm the payment for your membership. No membership was activated.",
            "facts": [
                ("Checkout ID", checkout.checkout_id),
                ("Plan", checkout.plan.name),
                ("Amount", _money(checkout.amount)),
            ],
            "body_lines": [reason] if reason else [],
            "cta_label": "Try again",
            "cta_url": _frontend("memberships"),
        },
    )


# ======================================================================
# SECURE PROPERTY - ASSESSMENTS
# ======================================================================

def send_assessment_update(assessment, *, title, message):
    user = assessment.user
    facts = [("Assessment", f"#{assessment.pk}"), ("Status", assessment.get_status_display())]
    if assessment.scheduled_date:
        facts.append(("Inspection date", str(assessment.scheduled_date)))
    return _send(
        "assessment_update",
        user.email,
        f"HOMLYO: {title}",
        {
            "title": title,
            "greeting": f"Hi {_display_name(user)},",
            "intro": message,
            "facts": facts,
            "cta_label": "View Property Protection",
            "cta_url": _frontend("security"),
        },
    )


def send_saved_search_digest(user, items):
    """One e-mail listing every saved search with new matches.

    ``items``: [(search_name, count)]. Sent only to verified addresses."""
    total = sum(n for _, n in items)
    return _send(
        "saved_search_digest",
        user.email,
        f"HOMLYO: {total} new listing{'s' if total != 1 else ''} for your saved searches",
        {
            "title": "New listings for your saved searches",
            "greeting": f"Hi {_display_name(user)},",
            "intro": "These saved searches have new matches since our last e-mail. "
                     "You can change or turn off these e-mails in Saved searches.",
            "facts": [(name, f"{n} new") for name, n in items],
            "cta_label": "Open saved searches",
            "cta_url": _frontend("saved-searches"),
        },
    )


def send_visit_update(visit, *, title, message):
    order = visit.security_order
    return _send(
        "security_visit_update",
        order.user.email,
        f"HOMLYO: {title}",
        {
            "title": title,
            "greeting": f"Hi {_display_name(order.user)},",
            "intro": message,
            "facts": [
                ("Order", order.order_id),
                ("Visit date", str(visit.visit_date)),
                ("Time", f"{visit.start_time:%H:%M} - {visit.end_time:%H:%M}"),
                ("Security executive", visit.executive_name or "-"),
            ],
            "cta_label": "View inspections",
            "cta_url": _frontend("inspections"),
        },
    )
