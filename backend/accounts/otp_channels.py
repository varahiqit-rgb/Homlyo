"""Delivery channels for phone one-time codes: SMS and WhatsApp.

OTP generation, hashed storage, expiry, attempt limits and single use live in
``accounts/otp.py`` and do not know how a code travels. This module only
answers "can this channel deliver right now?" and "deliver this code",
on top of the existing provider abstractions:

    sms       -> accounts/sms/      (Twilio / console / locmem / disabled)
    whatsapp  -> accounts/whatsapp/ (Meta Cloud API / console / locmem / disabled)

Each channel is configured independently; one being unavailable never
affects the other.
"""

from django.conf import settings

from .sms import SMSDeliveryError, SMSUnavailableError, get_sms_provider
from .whatsapp import WhatsAppDeliveryError, WhatsAppUnavailableError, get_whatsapp_provider

CHANNEL_SMS = "sms"
CHANNEL_WHATSAPP = "whatsapp"
PHONE_CHANNELS = (CHANNEL_SMS, CHANNEL_WHATSAPP)


class ChannelUnavailable(Exception):
    """No provider is configured for this channel."""


class ChannelDeliveryFailed(Exception):
    """The provider was reached but did not accept the message."""


class _SMSChannel:
    name = CHANNEL_SMS
    label = "SMS"

    def __init__(self):
        self.provider = get_sms_provider()

    @property
    def available(self):
        return self.provider.available

    @property
    def simulated(self):
        return self.provider.simulated

    def deliver(self, to, code, *, expiry_minutes):
        brand = (getattr(settings, "SMS", {}) or {}).get("SENDER_NAME") or "HOMLYO"
        body = (
            f"{code} is your {brand} verification code. It expires in "
            f"{expiry_minutes} minutes. Do not share it with anyone."
        )
        try:
            return self.provider.send_sms(to, body)
        except SMSUnavailableError as exc:
            raise ChannelUnavailable(str(exc)) from None
        except SMSDeliveryError as exc:
            raise ChannelDeliveryFailed(str(exc)) from None


class _WhatsAppChannel:
    name = CHANNEL_WHATSAPP
    label = "WhatsApp"

    def __init__(self):
        self.provider = get_whatsapp_provider()

    @property
    def available(self):
        return self.provider.available

    @property
    def simulated(self):
        return self.provider.simulated

    def deliver(self, to, code, *, expiry_minutes):
        # The approved template holds the wording; only the code is sent.
        try:
            return self.provider.send_otp(to, code)
        except WhatsAppUnavailableError as exc:
            raise ChannelUnavailable(str(exc)) from None
        except WhatsAppDeliveryError as exc:
            raise ChannelDeliveryFailed(str(exc)) from None


_CHANNELS = {CHANNEL_SMS: _SMSChannel, CHANNEL_WHATSAPP: _WhatsAppChannel}


def get_channel(name):
    """Return the delivery channel ``name`` ("sms" | "whatsapp")."""
    try:
        return _CHANNELS[(name or CHANNEL_SMS).lower()]()
    except KeyError:
        raise ValueError(f"Unknown phone OTP channel: {name!r}") from None


def channel_availability():
    """{"sms": bool, "whatsapp": bool} - safe to show to anyone (no config)."""
    return {name: get_channel(name).available for name in PHONE_CHANNELS}
