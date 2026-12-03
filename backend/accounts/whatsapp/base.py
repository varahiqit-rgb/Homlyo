"""Provider interface shared by every WhatsApp backend."""

from dataclasses import dataclass


class WhatsAppUnavailableError(Exception):
    """WhatsApp delivery is disabled or not configured."""


class WhatsAppDeliveryError(Exception):
    """The provider was reached but did not accept the message."""


@dataclass(frozen=True)
class WhatsAppResult:
    provider: str
    message_id: str = ""
    # True when nothing was really sent (console / locmem).
    simulated: bool = False


class WhatsAppProvider:
    """Subclasses implement :meth:`_send_otp`. ``to`` is always E.164."""

    name = "base"
    simulated = False

    def __init__(self, config):
        self.config = config or {}

    @property
    def available(self):
        return True

    def send_otp(self, to, code):
        if not self.available:
            raise WhatsAppUnavailableError("WhatsApp delivery is not configured.")
        if not (to or "").startswith("+"):
            raise WhatsAppDeliveryError("Destination must be an E.164 number.")
        return self._send_otp(to, str(code))

    def _send_otp(self, to, code):  # pragma: no cover - abstract
        raise NotImplementedError
