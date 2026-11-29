"""Provider interface shared by every SMS backend."""

from dataclasses import dataclass


class SMSUnavailableError(Exception):
    """No SMS provider is configured (or it refuses this destination)."""


class SMSDeliveryError(Exception):
    """The provider was reached but did not accept the message."""


@dataclass(frozen=True)
class SMSResult:
    provider: str
    message_id: str = ""
    # True when nothing was really sent (console / locmem). Callers must not
    # tell users that an SMS was delivered when this is True in production.
    simulated: bool = False


class SMSProvider:
    """Subclasses implement :meth:`_send`. ``to`` is always E.164."""

    name = "base"
    simulated = False

    def __init__(self, config):
        self.config = config or {}

    @property
    def available(self):
        return True

    def send_sms(self, to, body):
        if not self.available:
            raise SMSUnavailableError("SMS delivery is not configured.")
        if not (to or "").startswith("+"):
            raise SMSDeliveryError("Destination must be an E.164 number.")
        return self._send(to, body)

    def _send(self, to, body):  # pragma: no cover - abstract
        raise NotImplementedError
