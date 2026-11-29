from django.db import migrations, models
import django.db.models.deletion


def move_security_plans(apps, schema_editor):

    DashboardSecurityPlan = apps.get_model(
        "dashboard",
        "SecurityPlan"
    )

    SecurityPlan = apps.get_model(
        "security",
        "SecurityPlan"
    )

    PropertySecurity = apps.get_model(
        "dashboard",
        "PropertySecurity"
    )

    old_plans = DashboardSecurityPlan.objects.all()

    for old_plan in old_plans:

        features = (
            old_plan.features or ""
        ).lower()

        monitoring = (
            "monitoring" in features
        )

        inspection = (
            "inspection" in features
        )

        security_photos = (
            "security photo" in features
            or "security photos" in features
        )

        emergency_support = (
            "emergency" in features
        )

        instant_alerts = (
            "instant alert" in features
            or "instant alerts" in features
        )

        new_plan = SecurityPlan.objects.filter(
            plan_type=old_plan.plan_type
        ).first()

        if new_plan:

            new_plan.name = old_plan.name
            new_plan.description = (
                old_plan.description
                or old_plan.name
            )
            new_plan.price = old_plan.monthly_price
            new_plan.monitoring = monitoring
            new_plan.inspection = inspection
            new_plan.security_photos = security_photos
            new_plan.emergency_support = emergency_support
            new_plan.instant_alerts = instant_alerts
            new_plan.is_active = old_plan.is_active

            new_plan.save()

        else:

            new_plan = SecurityPlan.objects.create(
                id=old_plan.id,
                name=old_plan.name,
                plan_type=old_plan.plan_type,
                description=(
                    old_plan.description
                    or old_plan.name
                ),
                price=old_plan.monthly_price,
                duration_months=1,
                monitoring=monitoring,
                inspection=inspection,
                security_photos=security_photos,
                emergency_support=emergency_support,
                instant_alerts=instant_alerts,
                is_active=old_plan.is_active,
                created_at=old_plan.created_at,
                updated_at=old_plan.updated_at,
            )

        PropertySecurity.objects.filter(
            plan_id=old_plan.id
        ).update(
            plan_id=new_plan.id
        )


class Migration(migrations.Migration):

    dependencies = [
        ("dashboard", "0002_notification_securityorder_savedproperty"),
        ("security", "0002_securityorder_payment_id_and_more"),
    ]

    operations = [

        migrations.RunPython(
            move_security_plans,
            migrations.RunPython.noop
        ),

        migrations.AlterField(
            model_name="propertysecurity",
            name="plan",
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.PROTECT,
                related_name="property_security",
                to="security.securityplan",
            ),
        ),

        migrations.SeparateDatabaseAndState(
            database_operations=[],
            state_operations=[
                migrations.DeleteModel(
                    name="SecurityOrder"
                ),
            ],
        ),

        migrations.DeleteModel(
            name="SecurityPlan"
        ),
    ]