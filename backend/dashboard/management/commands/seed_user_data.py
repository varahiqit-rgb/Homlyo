"""
Developer helper: fill an existing user's dashboard with realistic demo data.

    python manage.py seed_user_data kavitha123@gmail.com

Creates (for that user): 3 property listings in different verification
states, an active protection order with a captured mock payment and two
visits, an active membership with its paid checkout, saved properties and
a handful of notifications.

Runs once per user: it refuses if the user already has a seeded order
(order id prefix SEC-DEMO), so it never duplicates data.
"""

import secrets
from datetime import time, timedelta
from decimal import Decimal

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from accounts.models import User
from dashboard.models import Notification, SavedProperty
from memberships.models import MembershipCheckout, MembershipPlan, UserMembership
from payments.models import PaymentTransaction
from properties.models import Property
from security.models import SecurityOrder, SecurityPlan, SecurityVisit

ORDER_PREFIX = "SEC-DEMO"
CHECKOUT_PREFIX = "MEM-DEMO"


class Command(BaseCommand):
    help = "Seed demo dashboard data for an existing user (dev tool)."

    def add_arguments(self, parser):
        parser.add_argument("email", help="Email of an existing user")

    def handle(self, *args, **opts):
        user = User.objects.filter(email__iexact=opts["email"].strip()).first()
        if user is None:
            raise CommandError(f"No user with email {opts['email']!r}.")

        if SecurityOrder.objects.filter(user=user, order_id__startswith=ORDER_PREFIX).exists():
            raise CommandError(f"{user.email} already has seeded demo data.")

        with transaction.atomic():
            summary = self._seed(user)

        self.stdout.write(self.style.SUCCESS(f"Seeded demo data for {user.email}:"))
        for line in summary:
            self.stdout.write(f"  - {line}")

    # ------------------------------------------------------------------

    def _seed(self, user):
        now = timezone.now()
        today = timezone.localdate()
        summary = []

        # --- properties ---------------------------------------------------
        villa = Property.objects.create(
            owner=user,
            title="Lakeview 3BHK Villa",
            property_type="villa", purpose="sale",
            description="Gated-community villa with private garden, covered parking "
                        "and 24x7 water supply. Close to schools and the ORR.",
            price=Decimal("12500000.00"),
            location="Plot 42, Lakeview Enclave, Gachibowli",
            city="Hyderabad", state="Telangana",
            bedrooms=3, bathrooms=3, area=Decimal("2400.00"),
            status="available",
            is_verified=True, verification_status="approved",
            verified_at=now - timedelta(days=12), aadhaar_last4="4821",
        )
        apartment = Property.objects.create(
            owner=user,
            title="2BHK Apartment near Metro",
            property_type="apartment", purpose="rent",
            description="East-facing 2BHK on the 6th floor, semi-furnished, lift and "
                        "power backup, 5 minutes walk to Ameerpet metro.",
            price=Decimal("28000.00"),
            location="Flat 604, Sai Residency, Ameerpet",
            city="Hyderabad", state="Telangana",
            bedrooms=2, bathrooms=2, area=Decimal("1150.00"),
            status="available",
            is_verified=False, verification_status="in_review", aadhaar_last4="4821",
        )
        plot = Property.objects.create(
            owner=user,
            title="Residential Plot, Benz Circle",
            property_type="plot", purpose="sale",
            description="East-facing 200 sq. yd residential plot with clear title, "
                        "40 ft road access.",
            price=Decimal("4800000.00"),
            location="Survey No. 118, Benz Circle",
            city="Vijayawada", state="Andhra Pradesh",
            bedrooms=0, bathrooms=0, area=Decimal("1800.00"),
            status="available",
            is_verified=False, verification_status="pending",
        )
        summary.append("3 properties (approved villa, in-review apartment, pending plot)")

        # --- protection order + payment + visits --------------------------
        plan = SecurityPlan.objects.filter(is_active=True).order_by("price")[1:2].first() \
            or SecurityPlan.objects.first()
        if plan:
            start = today - timedelta(days=20)
            paid_at = now - timedelta(days=20)
            order = SecurityOrder.objects.create(
                user=user, property_id=villa.id, plan=plan,
                order_id=f"{ORDER_PREFIX}-{secrets.token_hex(4).upper()}",
                amount=plan.price, status="active", payment_status="paid",
                payment_id=f"mock_pay_{secrets.token_hex(8)}", paid_at=paid_at,
                start_date=start, end_date=start + timedelta(days=30 * plan.duration_months),
            )
            PaymentTransaction.objects.create(
                order=order, user=user, provider="mock", mode="test",
                provider_order_id=f"mock_order_{secrets.token_hex(10)}",
                provider_payment_id=order.payment_id,
                amount=plan.price, currency="INR", status="captured",
                idempotency_key=f"seed:{order.order_id}", captured_at=paid_at,
            )
            SecurityVisit.objects.create(
                security_order=order, visit_date=today - timedelta(days=7),
                start_time=time(10, 0), end_time=time(11, 0),
                executive_name="Ravi Kumar", executive_phone="9876500011",
                status="completed", notes="First monthly inspection.",
                report="All doors and windows secure. Garden maintained. "
                       "Minor seepage noted on the north wall - owner informed.",
                completed_at=now - timedelta(days=7),
            )
            SecurityVisit.objects.create(
                security_order=order, visit_date=today + timedelta(days=5),
                start_time=time(15, 0), end_time=time(16, 0),
                executive_name="Ravi Kumar", executive_phone="9876500011",
                status="scheduled", notes="Follow-up on north wall seepage.",
            )
            summary.append(f"active {plan.name} protection order on the villa "
                           f"(paid Rs.{plan.price}) with 1 completed + 1 upcoming visit")

        # --- membership ---------------------------------------------------
        mplan = MembershipPlan.objects.filter(is_active=True, covers_verification=True) \
            .order_by("price").first()
        if mplan:
            paid_at = now - timedelta(days=15)
            membership = UserMembership.objects.create(
                user=user, plan=mplan, status="active", started_at=paid_at,
                expires_at=paid_at + timedelta(days=30 * mplan.duration_months),
            )
            checkout = MembershipCheckout.objects.create(
                user=user, plan=mplan,
                checkout_id=f"{CHECKOUT_PREFIX}-{secrets.token_hex(4).upper()}",
                amount=mplan.price, status="paid",
                payment_id=f"mock_pay_{secrets.token_hex(8)}", paid_at=paid_at,
                membership=membership,
            )
            PaymentTransaction.objects.create(
                membership_checkout=checkout, user=user, provider="mock", mode="test",
                provider_order_id=f"mock_order_{secrets.token_hex(10)}",
                provider_payment_id=checkout.payment_id,
                amount=mplan.price, currency="INR", status="captured",
                idempotency_key=f"seed:{checkout.checkout_id}", captured_at=paid_at,
            )
            summary.append(f"active {mplan.name} membership (paid Rs.{mplan.price})")

        # --- saved properties (other people's listings) ------------------
        others = list(
            Property.objects.exclude(owner=user).filter(status="available")
            .order_by("-created_at").values_list("id", flat=True)[:2]
        )
        for pid in others:
            SavedProperty.objects.get_or_create(user=user, property_id=pid)
        summary.append(f"{len(others)} saved properties")

        # --- notifications -----------------------------------------------
        notes = [
            ("property", "Verification approved",
             f"Your property '{villa.title}' passed legal verification.", True),
            ("payment", "Payment successful",
             "We received your protection plan payment. Thank you!", True),
            ("inspection", "Inspection completed",
             "Ravi Kumar completed the inspection of your villa. View the report.", False),
            ("inspection", "Upcoming inspection",
             f"Your next inspection is on {today + timedelta(days=5):%d %b %Y}, 3:00 PM.", False),
            ("membership", "Membership active",
             f"Your {mplan.name if mplan else 'membership'} is now active.", True),
            ("property", "Verification in progress",
             "Our legal team is reviewing your 2BHK apartment documents.", False),
        ]
        for ntype, title, message, is_read in notes:
            Notification.objects.create(
                user=user, notification_type=ntype,
                title=title, message=message, is_read=is_read,
            )
        summary.append(f"{len(notes)} notifications ({sum(not n[3] for n in notes)} unread)")
        return summary
