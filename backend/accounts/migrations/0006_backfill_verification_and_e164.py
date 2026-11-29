"""Data migration - non-destructive.

1. ``email_verified`` := ``is_verified`` for every existing account. Before
   this release ``is_verified`` meant exactly "the e-mail OTP was confirmed"
   (or the account was created by an operator with ``createsuperuser``).
   ``is_verified`` itself is NOT changed, so every existing user can still
   sign in. ``phone_verified`` stays False: no phone was ever verified by
   SMS, and claiming otherwise would be false.

2. ``mobile`` is rewritten to E.164 where the stored value is a valid number:
   "9876543210" -> "+919876543210" (bare national numbers are read as
   Indian - the only country the original form accepted). ``phone_country``
   is filled in. A value is left exactly as it is when
     * it is not a valid phone number (it is never guessed at or blanked), or
     * its E.164 form already belongs to another account (the duplicate is
       logged for an operator to resolve; nothing is merged or deleted).

Only the representation changes; no row or value is deleted. The reverse
migration is a no-op: the E.164 form is equivalent to the original input
and remains a valid value for the previous schema.
"""

import logging

from django.db import migrations

logger = logging.getLogger("homlyo")


def forwards(apps, schema_editor):
    from accounts.phone import try_normalize_legacy

    User = apps.get_model("accounts", "User")

    User.objects.filter(is_verified=True, email_verified=False).update(email_verified=True)

    taken = set(User.objects.exclude(mobile=None).values_list("mobile", flat=True))
    for user in User.objects.exclude(mobile=None).order_by("pk").only("pk", "mobile"):
        normalized = try_normalize_legacy(user.mobile)
        if normalized is None:
            logger.warning(
                "migration accounts.0006: user_id=%s mobile is not a valid number; left unchanged",
                user.pk,
            )
            continue
        updates = {"phone_country": normalized.region}
        if normalized.e164 != user.mobile:
            if normalized.e164 in taken:
                logger.warning(
                    "migration accounts.0006: user_id=%s mobile duplicates another account "
                    "once normalised; left unchanged",
                    user.pk,
                )
                continue
            taken.discard(user.mobile)
            taken.add(normalized.e164)
            updates["mobile"] = normalized.e164
        User.objects.filter(pk=user.pk).update(**updates)


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0005_international_phone_verification"),
    ]

    operations = [
        migrations.RunPython(forwards, migrations.RunPython.noop),
    ]
