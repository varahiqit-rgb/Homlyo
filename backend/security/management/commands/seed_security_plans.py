"""Create the three Property Protection plans if they do not exist yet.

    python manage.py seed_security_plans

Only MISSING plans (by plan_type) are created; existing plans - including
prices edited in the Django admin - are never changed. The default prices
are placeholders for local development; set real prices in /admin/.
"""

from django.core.management.base import BaseCommand

from security.models import SecurityPlan

PLANS = [
    dict(
        plan_type="basic", name="Basic", price=999, duration_months=1,
        description="Monthly monitoring and a periodic property inspection.",
        monitoring=True, inspection=True, security_photos=False,
        emergency_support=False, instant_alerts=True,
    ),
    dict(
        plan_type="standard", name="Standard", price=1999, duration_months=3,
        description="Regular inspections with photo reports and instant alerts.",
        monitoring=True, inspection=True, security_photos=True,
        emergency_support=False, instant_alerts=True,
    ),
    dict(
        plan_type="premium", name="Premium", price=4999, duration_months=6,
        description="Full protection: inspections, photo reports, alerts and emergency support.",
        monitoring=True, inspection=True, security_photos=True,
        emergency_support=True, instant_alerts=True,
    ),
]


class Command(BaseCommand):
    help = "Create the Basic / Standard / Premium security plans if missing (never overwrites)."

    def handle(self, *args, **options):
        for data in PLANS:
            plan, created = SecurityPlan.objects.get_or_create(
                plan_type=data["plan_type"], defaults=data,
            )
            label = "Created" if created else "Exists (unchanged)"
            self.stdout.write(self.style.SUCCESS(f"{label}: {plan.name} - {plan.price}"))
