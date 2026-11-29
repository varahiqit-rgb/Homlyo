"""Concrete SMS providers.

No vendor SDK is needed: the Twilio provider calls the documented REST API
with the standard library (same approach as payments/providers/razorpay.py).
Every network call goes through :meth:`TwilioSMSProvider._request` so tests
can stub it - no test ever contacts Twilio.
"""

import base64
import json
import logging
import urllib.error
import urllib.parse
import urllib.request
import uuid

from accounts.phone import mask_phone

from .base import SMSDeliveryError, SMSProvider, SMSResult

logger = logging.getLogger("homlyo.sms")

TWILIO_API = "https://api.twilio.com/2010-04-01"
TIMEOUT_SECONDS = 15


class DisabledSMSProvider(SMSProvider):
    name = "disabled"

    @property
    def available(self):
        return False


class ConsoleSMSProvider(SMSProvider):
    """Development only: writes the message to the server log. Nothing is
    delivered to a phone, and the log line says so explicitly."""

    name = "console"
    simulated = True

    def _send(self, to, body):
        message_id = f"console-{uuid.uuid4().hex[:12]}"
        # The full number is deliberately masked; the body (with the code) is
        # printed because reading it from the terminal IS the dev workflow.
        logger.warning(
            "[DEV SMS - NOT DELIVERED] to=%s id=%s body=%r", mask_phone(to), message_id, body,
        )
        return SMSResult(provider=self.name, message_id=message_id, simulated=True)


# Messages "sent" by LocMemSMSProvider, newest last (tests only).
outbox = []


class LocMemSMSProvider(SMSProvider):
    name = "locmem"
    simulated = True

    def _send(self, to, body):
        message_id = f"locmem-{len(outbox) + 1}"
        outbox.append({"to": to, "body": body, "id": message_id})
        return SMSResult(provider=self.name, message_id=message_id, simulated=True)


class TwilioSMSProvider(SMSProvider):
    """Twilio Programmable Messaging.

    Needs TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and either
    TWILIO_MESSAGING_SERVICE_SID (recommended: handles sender selection per
    country) or TWILIO_FROM_NUMBER.
    """

    name = "twilio"

    @property
    def available(self):
        c = self.config
        return bool(
            c.get("TWILIO_ACCOUNT_SID") and c.get("TWILIO_AUTH_TOKEN")
            and (c.get("TWILIO_MESSAGING_SERVICE_SID") or c.get("TWILIO_FROM_NUMBER"))
        )

    def _send(self, to, body):
        c = self.config
        payload = {"To": to, "Body": body}
        if c.get("TWILIO_MESSAGING_SERVICE_SID"):
            payload["MessagingServiceSid"] = c["TWILIO_MESSAGING_SERVICE_SID"]
        else:
            payload["From"] = c["TWILIO_FROM_NUMBER"]
        sid = c["TWILIO_ACCOUNT_SID"]
        data = self._request(f"{TWILIO_API}/Accounts/{sid}/Messages.json", payload)
        status = (data or {}).get("status", "")
        if status in ("failed", "undelivered"):
            raise SMSDeliveryError(f"Twilio rejected the message (status={status}).")
        return SMSResult(provider=self.name, message_id=str((data or {}).get("sid", "")))

    def _request(self, url, payload):  # pragma: no cover - network
        c = self.config
        token = base64.b64encode(
            f"{c['TWILIO_ACCOUNT_SID']}:{c['TWILIO_AUTH_TOKEN']}".encode()
        ).decode()
        req = urllib.request.Request(
            url,
            data=urllib.parse.urlencode(payload).encode(),
            headers={
                "Authorization": f"Basic {token}",
                "Content-Type": "application/x-www-form-urlencoded",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS) as resp:
                return json.loads(resp.read().decode() or "{}")
        except urllib.error.HTTPError as exc:
            # Twilio error bodies never contain our credentials; keep only the
            # numeric error code for the log.
            try:
                code = json.loads(exc.read().decode() or "{}").get("code")
            except Exception:
                code = None
            raise SMSDeliveryError(f"Twilio HTTP {exc.code} (error code {code}).") from None
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise SMSDeliveryError(f"Twilio unreachable: {exc.__class__.__name__}") from None
