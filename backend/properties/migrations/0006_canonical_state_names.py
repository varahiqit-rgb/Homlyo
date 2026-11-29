"""Data migration - non-destructive.

Rewrite ``Property.state`` to the canonical Indian state / UT name when the
stored value is a recognised spelling of one ("AP", "andhra pradesh" ->
"Andhra Pradesh"), so the marketplace state filter matches every listing.
Values that are not recognised are left exactly as they are. No row is
deleted; the reverse migration is a no-op (the canonical name is a valid
value for the previous schema too).
"""

from django.db import migrations


def forwards(apps, schema_editor):
    from properties.india import normalize_state

    Property = apps.get_model("properties", "Property")
    for pk, state in Property.objects.values_list("pk", "state"):
        canonical = normalize_state(state)
        if canonical and canonical != state:
            Property.objects.filter(pk=pk).update(state=canonical)


class Migration(migrations.Migration):

    dependencies = [
        ("properties", "0005_india_locality_pincode_image_variants"),
    ]

    operations = [
        migrations.RunPython(forwards, migrations.RunPython.noop),
    ]
