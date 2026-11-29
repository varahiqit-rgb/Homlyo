"""Send abandoned-membership-checkout reminders and expire stale checkouts.

No Celery/cron is installed in this project. A background thread started
from ``memberships.apps.MembershipsConfig.ready()`` already runs this same
sweep automatically every 15 minutes for any running server process
(``runserver`` or a production WSGI process) - this command is only needed
if you prefer an external cron/Task Scheduler instead. Running it manually
is always safe: every action here is idempotent (see
memberships.services.run_reminder_sweep).

Usage:
    python manage.py send_membership_reminders

Suggested schedule: every 15 minutes.

  * cron (Linux/macOS):
      */15 * * * * cd /path/to/backend && venv/bin/python manage.py send_membership_reminders

  * Windows Task Scheduler:
      Program:   C:\\path\\to\\backend\\venv\\Scripts\\python.exe
      Arguments: manage.py send_membership_reminders
      Start in:  C:\\path\\to\\backend
      Trigger:   Repeat every 15 minutes, indefinitely
"""

from django.core.management.base import BaseCommand

from memberships.services import run_reminder_sweep


class Command(BaseCommand):
    help = "Send abandoned membership checkout reminders and expire stale checkouts."

    def handle(self, *args, **options):
        result = run_reminder_sweep()
        self.stdout.write(self.style.SUCCESS(
            f"Reminders sent: {result['reminders_sent']}, checkouts expired: {result['expired']}"
        ))
