from django.apps import AppConfig


class AdminpanelConfig(AppConfig):
    """Admin Dashboard API (/api/admin/).

    Read/aggregate views over the existing models plus a few audited
    management actions. Defines no models, so it never needs migrations.
    """

    name = "adminpanel"
    verbose_name = "HOMLYO Admin Dashboard"
