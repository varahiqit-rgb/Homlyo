import logging
import os
import sys
import threading
import time

from django.apps import AppConfig

logger = logging.getLogger("homlyo")

# Matches the cadence documented in the send_membership_reminders management
# command (the manual/cron fallback this scheduler replaces for a running
# server process).
REMINDER_SWEEP_INTERVAL_SECONDS = 15 * 60


class MembershipsConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "memberships"

    def ready(self):
        if _should_start_scheduler():
            _start_reminder_scheduler()


def _should_start_scheduler():
    """Only start the background sweep for an actual running server
    process - never for `migrate`, `test`, `shell`, etc, and never twice
    under the `runserver` autoreloader.
    """
    from django.conf import settings

    if getattr(settings, "RUNNING_TESTS", False):
        return False
    if not getattr(settings, "MEMBERSHIP_REMINDER_SCHEDULER", False):
        return False

    argv = sys.argv
    prog = os.path.basename(argv[0]) if argv else ""
    if prog == "manage.py":
        if len(argv) < 2 or argv[1] != "runserver":
            return False
        # `django.setup()` (and so AppConfig.ready()) runs in BOTH the
        # autoreloader's outer watcher process and the child it re-execs
        # with RUN_MAIN=true - only that child should actually start the
        # thread. When autoreload is disabled (--noreload) there is no
        # watcher/child split and RUN_MAIN is simply never set, so this
        # check must be skipped entirely in that case.
        autoreload_enabled = "--noreload" not in argv
        if autoreload_enabled and os.environ.get("RUN_MAIN") != "true":
            return False
    return True


def _start_reminder_scheduler():
    """Periodically run the abandoned-membership-checkout reminder sweep.

    Development convenience (MEMBERSHIP_REMINDER_SCHEDULER, on by default
    outside production): keeps reminders working under `runserver` without
    a cron job. In production it is OFF by default - with several worker
    processes every worker would run its own sweep - and the
    `send_membership_reminders` management command is scheduled instead.
    """

    def loop():
        from django.db import close_old_connections

        from .services import run_reminder_sweep

        while True:
            try:
                result = run_reminder_sweep()
                if result.get("reminders_sent") or result.get("expired"):
                    logger.info(
                        "membership reminder sweep: %s reminder(s) sent, %s checkout(s) expired",
                        result.get("reminders_sent", 0), result.get("expired", 0),
                    )
            except Exception:  # pragma: no cover - background loop must never die
                logger.exception("membership reminder sweep failed")
            finally:
                close_old_connections()
            time.sleep(REMINDER_SWEEP_INTERVAL_SECONDS)

    thread = threading.Thread(target=loop, name="membership-reminder-sweep", daemon=True)
    thread.start()
    logger.info("membership reminder sweep scheduler started (every %ss)", REMINDER_SWEEP_INTERVAL_SECONDS)
