"""Create AVIF/WebP variants for listing photos that do not have them yet.

    python manage.py build_image_variants          # only missing ones
    python manage.py build_image_variants --force  # rebuild every listing

Only writes new files and the ``image_variants`` column; original uploads
are never modified or deleted.
"""

from django.core.management.base import BaseCommand

from properties.images import generate_variants
from properties.models import Property


class Command(BaseCommand):
    help = "Generate responsive AVIF/WebP variants for property images."

    def add_arguments(self, parser):
        parser.add_argument("--force", action="store_true", help="Rebuild existing variants too.")

    def handle(self, *args, force=False, **options):
        qs = Property.objects.exclude(image="").exclude(image=None).only("pk", "image", "image_variants")
        done = failed = skipped = 0
        for prop in qs.iterator():
            if prop.image_variants and not force:
                skipped += 1
                continue
            variants = generate_variants(prop.image)
            Property.objects.filter(pk=prop.pk).update(image_variants=variants)
            if variants:
                done += 1
            else:
                failed += 1
        self.stdout.write(f"variants built={done} failed={failed} skipped={skipped}")
