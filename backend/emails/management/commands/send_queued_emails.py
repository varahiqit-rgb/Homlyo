"""Deliver queued / retrying e-mails from the OutboundEmail outbox.

    python manage.py send_queued_emails             # one pass (cron: every minute)
    python manage.py send_queued_emails --loop      # long-running worker
    python manage.py send_queued_emails --loop --interval 10

Safe to run in several processes: each message is claimed atomically.
"""

import time

from django.core.management.base import BaseCommand
from django.db import close_old_connections

from emails.service import process_outbox


class Command(BaseCommand):
    help = "Send due e-mails from the outbox, retrying failures with back-off."

    def add_arguments(self, parser):
        parser.add_argument("--loop", action="store_true", help="Keep running.")
        parser.add_argument("--interval", type=int, default=15,
                            help="Seconds between passes with --loop (default 15).")
        parser.add_argument("--limit", type=int, default=100, help="Max messages per pass.")

    def handle(self, *args, loop=False, interval=15, limit=100, **options):
        while True:
            stats = process_outbox(limit=limit)
            if not loop or any(stats.values()):
                self.stdout.write(
                    f"sent={stats['sent']} retrying={stats['retrying']} failed={stats['failed']}"
                )
            if not loop:
                return
            close_old_connections()
            time.sleep(max(1, interval))
