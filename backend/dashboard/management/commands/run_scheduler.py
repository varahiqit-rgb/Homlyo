"""Single-process job runner for hosts without cron / Task Scheduler.

    python manage.py run_scheduler          # runs forever
    python manage.py run_scheduler --once   # run every job once and exit

Jobs and intervals:
    send_queued_emails          every 1 minute
    send_membership_reminders   every 15 minutes
    expire_subscriptions        every 24 hours (and at start-up)
    send_saved_search_alerts    every 1 hour

Run exactly ONE scheduler process (or use cron instead - see DEPLOYMENT.md).
Every job is individually safe if two runs overlap (conditional updates /
claimed rows), so an accidental second scheduler causes no duplicates, only
wasted work. A failing job is logged and retried at its next interval; it
never stops the others.
"""

import logging
import time

from django.core.management import call_command
from django.core.management.base import BaseCommand
from django.db import close_old_connections
from django.utils import timezone

logger = logging.getLogger("homlyo")

# (job, interval in seconds). Admin > System shows a job as late when it
# hasn't finished within twice its interval.
JOBS = (
    ("send_queued_emails", 60),
    ("send_membership_reminders", 15 * 60),
    ("expire_subscriptions", 24 * 60 * 60),
    ("send_saved_search_alerts", 60 * 60),
)


class Command(BaseCommand):
    help = "Run HOMLYO's periodic jobs in one long-running process."

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true", help="Run each job once, then exit.")
        parser.add_argument("--tick", type=int, default=15, help="Seconds between schedule checks.")

    def handle(self, *args, once=False, tick=15, **options):
        next_run = {name: 0.0 for name, _ in JOBS}
        while True:
            now = time.monotonic()
            for name, interval in JOBS:
                if once or now >= next_run[name]:
                    self._run(name)
                    next_run[name] = now + interval
            if once:
                return
            close_old_connections()
            time.sleep(max(1, tick))

    def _run(self, name):
        started = timezone.now()
        error = ""
        try:
            call_command(name, stdout=self.stdout)
        except Exception as exc:  # logged, retried next interval
            logger.exception("scheduled job %s failed", name)
            self.stderr.write(f"job {name} failed (see logs)")
            error = f"{type(exc).__name__}: {exc}"[:300]
        self._record(name, started, error)

    @staticmethod
    def _record(name, started, error):
        """Heartbeat for Admin > System. Never stops the scheduler."""
        try:
            from django.db.models import F

            from dashboard.models import SchedulerRun

            row, _ = SchedulerRun.objects.get_or_create(job=name)
            SchedulerRun.objects.filter(pk=row.pk).update(
                last_started=started,
                last_finished=timezone.now(),
                last_ok=not error,
                last_error=error,
                runs=F("runs") + 1,
                failures=F("failures") + (1 if error else 0),
            )
        except Exception:  # pragma: no cover
            logger.exception("could not record scheduler heartbeat for %s", name)
