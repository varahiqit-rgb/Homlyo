"""Concrete WhatsApp providers.

The Meta provider calls the documented Cloud API with the standard library
(no SDK), like the Twilio and Razorpay integrations. Every network call goes
through :meth:`MetaCloudWhatsAppProvider._request` so tests can stub it - no
test ever contacts Meta.
"""

import json
import logging
import urllib.error
import urllib.request
import uuid

from accounts.phone import mask_phone

from .base import WhatsAppDeliveryError, WhatsAppProvider, WhatsAppResult

logger = logging.getLogger("homlyo.whatsapp")

GRAPH_API = "https://graph.facebook.com"
TIMEOUT_SECONDS = 15


class DisabledWhatsAppProvider(WhatsAppProvider):
    name = "disabled"

    @property
    def available(self):
        return False


class ConsoleWhatsAppProvider(WhatsAppProvider):
    """Development only: logs the code instead of sending it, clearly marked."""

    name = "console"
    simulated = True

    def _send_otp(self, to, code):
        message_id = f"console-{uuid.uuid4().hex[:12]}"
        # Printing the code IS the development workflow (same as console SMS);
        # config/settings.py refuses this provider in production.
        logger.warning(
            "[DEV WHATSAPP - NOT DELIVERED] to=%s id=%s code=%s",
            mask_phone(to), message_id, code,
        )
        return WhatsAppResult(provider=self.name, message_id=message_id, simulated=True)


# Messages "sent" by LocMemWhatsAppProvider, newest last (tests only).
outbox = []


class LocMemWhatsAppProvider(WhatsAppProvider):
    name = "locmem"
    simulated = True

    def _send_otp(self, to, code):
        message_id = f"locmem-wa-{len(outbox) + 1}"
        outbox.append({"to": to, "code": code, "id": message_id})
        return WhatsAppResult(provider=self.name, message_id=message_id, simulated=True)


class MetaCloudWhatsAppProvider(WhatsAppProvider):
    """Meta WhatsApp Cloud API - template message.

    Business-initiated messages must use a pre-approved template. HOMLYO uses
    an AUTHENTICATION-category template: its body carries the code, and its
    "Copy code" button takes the same code as its parameter. Needs
    WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID and
    WHATSAPP_OTP_TEMPLATE_NAME (language: WHATSAPP_OTP_TEMPLATE_LANGUAGE).
    """

    name = "meta"

    @property
    def available(self):
        c = self.config
        return bool(
            c.get("ACCESS_TOKEN") and c.get("PHONE_NUMBER_ID") and c.get("OTP_TEMPLATE_NAME")
        )

    def build_payload(self, to, code):
        c = self.config
        components = [{"type": "body", "parameters": [{"type": "text", "text": code}]}]
        if c.get("OTP_TEMPLATE_HAS_BUTTON", True):
            # Copy-code / one-tap button of an authentication template.
            components.append({
                "type": "button", "sub_type": "url", "index": "0",
                "parameters": [{"type": "text", "text": code}],
            })
        return {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": to.lstrip("+"),
            "type": "template",
            "template": {
                "name": c["OTP_TEMPLATE_NAME"],
                "language": {"code": c.get("OTP_TEMPLATE_LANGUAGE") or "en_US"},
                "components": components,
            },
        }

    def _send_otp(self, to, code):
        c = self.config
        version = (c.get("API_VERSION") or "v21.0").strip()
        url = f"{GRAPH_API}/{version}/{c['PHONE_NUMBER_ID']}/messages"
        data = self._request(url, self.build_payload(to, code)) or {}
        messages = data.get("messages") or []
        message_id = str((messages[0] or {}).get("id", "")) if messages else ""
        if not message_id:
            # A response without a message id is not treated as sent.
            raise WhatsAppDeliveryError("WhatsApp Cloud API returned no message id.")
        return WhatsAppResult(provider=self.name, message_id=message_id)

    def _request(self, url, payload):  # pragma: no cover - network
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode(),
            headers={
                "Authorization": f"Bearer {self.config['ACCESS_TOKEN']}",
                "Content-Type": "application/json",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS) as resp:
                return json.loads(resp.read().decode() or "{}")
        except urllib.error.HTTPError as exc:
            # Keep only Meta's numeric error code/subcode for the log. The
            # token travels in a request header, which is never logged.
            try:
                err = json.loads(exc.read().decode() or "{}").get("error") or {}
            except Exception:
                err = {}
            raise WhatsAppDeliveryError(
                f"WhatsApp Cloud API HTTP {exc.code} "
                f"(error code {err.get('code')}, subcode {err.get('error_subcode')})."
            ) from None
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise WhatsAppDeliveryError(
                f"WhatsApp Cloud API unreachable: {exc.__class__.__name__}"
            ) from None
