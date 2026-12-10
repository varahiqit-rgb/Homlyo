from django.apps import AppConfig


class ChatConfig(AppConfig):
    """HOMLYO-3 Live Chat: member <-> HOMLYO support conversations.

    Transport is REST + short polling (approved MVP). No WebSockets, no
    third-party service.
    """

    default_auto_field = "django.db.models.BigAutoField"
    name = "chat"
    verbose_name = "Live Chat"
