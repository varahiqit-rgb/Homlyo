"""Alerts for saved searches: in-app notifications plus optional e-mail digests.

For every saved search with alerts on, count listings created since the
search was last checked that match its filters (the same discovery filter
code the marketplace list uses), and leave ONE notification if there are
any. Idempotent: the "since" marker moves forward each run.

Searches whose owner chose a daily or weekly e-mail also add the new
matches to ``email_pending_count``. When a search's period has passed, its
pending matches go into one digest e-mail per user (verified addresses
only), and the pending counts are reset.
"""

from collections import defaultdict
from datetime import timedelta

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from dashboard.models import Notification
from emails import events as email_events
from marketplace.models import SavedSearch
from properties.models import Property
from properties.views import PropertyViewSet

BATCH = 500
PERIOD = {SavedSearch.EMAIL_DAILY: timedelta(days=1), SavedSearch.EMAIL_WEEKLY: timedelta(days=7)}


def _email_due(search, now):
    period = PERIOD.get(search.email_frequency)
    if not period or search.email_pending_count <= 0:
        return False
    # A small allowance so an hourly scheduler doesn't slip by a whole run.
    return search.last_emailed_at is None or now - search.last_emailed_at >= period - timedelta(minutes=10)


class Command(BaseCommand):
    help = "Notify members about new listings that match their saved searches."

    def handle(self, *args, **options):
        now = timezone.now()
        sent = 0
        searches = SavedSearch.objects.filter(alerts_enabled=True, last_checked_at__lt=now)
        for search in searches.select_related("user").iterator(chunk_size=BATCH):
            if not search.user.is_active:
                continue
            base = Property.objects.filter(created_at__gt=search.last_checked_at, created_at__lte=now,
                                           moderation_hold=False).exclude(owner=search.user)
            count = PropertyViewSet._apply_discovery_filters(base, dict(search.params)).count()
            emailing = search.email_frequency != SavedSearch.EMAIL_OFF
            with transaction.atomic():
                SavedSearch.objects.filter(pk=search.pk).update(
                    last_checked_at=now,
                    last_alert_count=search.last_alert_count + count,
                    email_pending_count=search.email_pending_count + (count if emailing else 0),
                )
                if count:
                    Notification.objects.create(
                        user=search.user,
                        title=f'New listings for "{search.name}"',
                        message=(f"{count} new listing{'s' if count != 1 else ''} "
                                 "match your saved search. Open Saved searches to view them."),
                        notification_type="property",
                    )
                    sent += 1

        emails = self._send_digests(now)
        self.stdout.write(f"saved-search alerts sent: {sent}; e-mail digests sent: {emails}")

    def _send_digests(self, now):
        due = defaultdict(list)
        pending = (SavedSearch.objects.filter(alerts_enabled=True, email_pending_count__gt=0)
                   .exclude(email_frequency=SavedSearch.EMAIL_OFF).select_related("user"))
        for search in pending.iterator(chunk_size=BATCH):
            user = search.user
            if not (user.is_active and user.email and getattr(user, "email_verified", False)):
                continue
            if _email_due(search, now):
                due[user].append(search)
        sent = 0
        for user, items in due.items():
            ok = email_events.send_saved_search_digest(user, [(s.name, s.email_pending_count) for s in items])
            if ok:
                SavedSearch.objects.filter(pk__in=[s.pk for s in items]).update(
                    email_pending_count=0, last_emailed_at=now)
                sent += 1
        return sent
