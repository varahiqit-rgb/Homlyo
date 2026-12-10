"""Keep media storage and loosely-coupled references in step with the DB.

* Deleting a Property / PropertyDocument removes its file from storage
  (after the transaction commits, so a rollback never loses a file).
* Replacing a listing image removes the old image file and its resized
  variants; a new image gets fresh AVIF/WebP variants (properties/images.py).
* Saved-property bookmarks pointing at a deleted listing are removed, and
  still-open security assessments for it are cancelled. Paid security orders
  are financial records and are intentionally kept.
"""

import logging

from django.db import transaction
from django.db.models.signals import post_delete, post_save, pre_save
from django.dispatch import receiver

from .images import delete_variants, generate_variants
from .models import Property, PropertyDocument, PropertyImage

logger = logging.getLogger("homlyo")


def _delete_file_on_commit(field_file):
    if not field_file:
        return
    storage, name = field_file.storage, field_file.name

    def _delete():
        try:
            if name and storage.exists(name):
                storage.delete(name)
        except Exception:  # pragma: no cover - storage hiccup must not break requests
            logger.exception("failed to delete media file %s", name)

    transaction.on_commit(_delete)


@receiver(post_delete, sender=PropertyDocument)
def delete_document_file(sender, instance, **kwargs):
    _delete_file_on_commit(instance.file)


@receiver(post_delete, sender=Property)
def delete_property_image_and_references(sender, instance, **kwargs):
    _delete_file_on_commit(instance.image)
    _delete_variants_on_commit(instance.image.storage, instance.image_variants)

    try:
        from dashboard.models import SavedProperty

        SavedProperty.objects.filter(property_id=instance.pk).delete()
    except Exception:  # pragma: no cover
        logger.exception("failed to clean saved properties for %s", instance.pk)

    try:
        from security.models import SecurityAssessment

        SecurityAssessment.objects.filter(
            property_id=instance.pk, status__in=SecurityAssessment.OPEN_STATUSES
        ).update(status="cancelled", notes="Property was deleted by its owner.")
    except Exception:  # pragma: no cover
        logger.exception("failed to cancel assessments for %s", instance.pk)


def _delete_variants_on_commit(storage, variants):
    if variants:
        transaction.on_commit(lambda: delete_variants(storage, variants))


@receiver(pre_save, sender=Property)
def delete_replaced_property_image(sender, instance, **kwargs):
    new_name = instance.image.name if instance.image else ""
    if not instance.pk:
        instance._image_changed = bool(new_name)
        return
    row = Property.objects.filter(pk=instance.pk).values("image", "image_variants").first()
    old = (row or {}).get("image") or ""
    instance._image_changed = old != new_name
    if old and old != new_name:
        old_file = Property._meta.get_field("image").attr_class(
            instance, Property._meta.get_field("image"), old
        )
        _delete_file_on_commit(old_file)
        _delete_variants_on_commit(instance.image.storage, (row or {}).get("image_variants"))


@receiver(post_save, sender=Property)
def build_image_variants(sender, instance, **kwargs):
    if not getattr(instance, "_image_changed", False):
        return
    instance._image_changed = False
    variants = generate_variants(instance.image) if instance.image else {}
    instance.image_variants = variants
    # .update() so this does not re-enter the save signals.
    Property.objects.filter(pk=instance.pk).update(image_variants=variants)


@receiver(post_save, sender=PropertyImage)
def build_gallery_variants(sender, instance, created, **kwargs):
    """Gallery photos / floor plans get the same AVIF/WebP variants as the
    cover photo. Images are never replaced in place (delete + upload), so
    only a new row needs them."""
    if not created or not instance.image:
        return
    variants = generate_variants(instance.image)
    instance.image_variants = variants
    PropertyImage.objects.filter(pk=instance.pk).update(image_variants=variants)


@receiver(post_delete, sender=PropertyImage)
def delete_gallery_image_files(sender, instance, **kwargs):
    _delete_file_on_commit(instance.image)
    if instance.image:
        _delete_variants_on_commit(instance.image.storage, instance.image_variants)


def _connect_visit_photo_cleanup():
    from security.models import SecurityVisitPhoto

    @receiver(post_delete, sender=SecurityVisitPhoto, weak=False)
    def delete_visit_photo_file(sender, instance, **kwargs):
        _delete_file_on_commit(instance.image)


_connect_visit_photo_cleanup()


@receiver(post_save, sender=Property)
@receiver(post_delete, sender=Property)
def invalidate_public_listing_caches(sender, instance, **kwargs):
    """The anonymous Home Page previews (all / per category), category
    counts and location facets are cached for a couple of minutes; any
    listing change drops them immediately."""
    from django.core.cache import cache

    from .views import public_listing_cache_keys

    try:
        cache.delete_many(public_listing_cache_keys())
    except Exception:  # pragma: no cover - cache outage must not break writes
        logger.exception("failed to invalidate listing caches")
