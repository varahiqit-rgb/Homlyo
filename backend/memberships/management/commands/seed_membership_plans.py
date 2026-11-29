"""Seed the three baseline membership plans (idempotent - safe to re-run).

    python manage.py seed_membership_plans
"""

from django.core.management.base import BaseCommand

from memberships.models import MembershipPlan

PLANS = [
    dict(
        name="Marketplace Plus",
        description="Post unlimited additional properties beyond your 5 free listings.",
        price=499, duration_months=1,
        covers_marketplace=True,
    ),
    dict(
        name="Verification Pro",
        description="Priority legal verification review for your properties.",
        price=999, duration_months=3,
        covers_verification=True,
        verification_benefit_note="Priority queue with the legal verification team.",
    ),
    dict(
        name="Protection Plus",
        description="Priority scheduling for property protection assessments and inspections.",
        price=1499, duration_months=3,
        covers_protection=True,
        protection_benefit_note="Priority inspection scheduling.",
    ),
    dict(
        name="HOMLYO All-Access",
        description="Unlimited listings, priority legal verification, and priority protection scheduling.",
        price=2499, duration_months=3,
        covers_marketplace=True,
        covers_verification=True, verification_benefit_note="Priority queue with the legal verification team.",
        covers_protection=True, protection_benefit_note="Priority inspection scheduling.",
    ),
]


class Command(BaseCommand):
    help = "Seed the baseline membership plans (idempotent)."

    def handle(self, *args, **options):
        for data in PLANS:
            plan, created = MembershipPlan.objects.update_or_create(
                name=data["name"], defaults={**data, "is_active": True},
            )
            self.stdout.write(
                self.style.SUCCESS(f"{'Created' if created else 'Updated'}: {plan.name}")
            )
