"""Mark lapsed protection orders and memberships as expired.

    python manage.py expire_subscriptions [--dry-run]

Schedule daily (cron / Windows Task Scheduler). Safe to re-run: it only
touches rows that are still "active" past their end date, and notifies each
affected user once (the status change is what prevents repeats).
"""

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from security.models import SecurityOrder


class Command(BaseCommand):
    help = "Expire security orders past end_date and memberships past expires_at."

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true", help="Report only; change nothing.")

    def handle(self, *args, dry_run=False, **options):
        from dashboard.models import Notification
        from memberships.models import UserMembership

        today = timezone.localdate()
        now = timezone.now()

        orders = list(
            SecurityOrder.objects.filter(status="active", end_date__lt=today).select_related("plan")
        )
        memberships = list(
            UserMembership.objects.filter(status="active", expires_at__lte=now).select_related("plan")
        )

        expired_orders = expired_memberships = 0
        if not dry_run:
            with transaction.atomic():
                for order in orders:
                    # Conditional update: a concurrent run (or a refund)
                    # that already changed the row wins; no double notice.
                    if not SecurityOrder.objects.filter(pk=order.pk, status="active").update(
                        status="expired", updated_at=now,
                    ):
                        continue
                    expired_orders += 1
                    Notification.objects.create(
                        user_id=order.user_id, notification_type="security",
                        title="Property protection expired",
                        message=(
                            f"Your {order.plan.name} protection (order {order.order_id}) "
                            f"ended on {order.end_date}. Choose a plan to renew it."
                        ),
                    )
                for membership in memberships:
                    if not UserMembership.objects.filter(pk=membership.pk, status="active").update(
                        status="expired", updated_at=now,
                    ):
                        continue
                    expired_memberships += 1
                    Notification.objects.create(
                        user_id=membership.user_id, notification_type="membership",
                        title="Membership expired",
                        message=f'Your "{membership.plan.name}" membership has expired.',
                    )

        if dry_run:
            expired_orders, expired_memberships = len(orders), len(memberships)
        prefix = "[dry-run] would expire" if dry_run else "Expired"
        self.stdout.write(self.style.SUCCESS(
            f"{prefix} {expired_orders} security order(s) and {expired_memberships} membership(s)."
        ))
