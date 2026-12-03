"""WhatsApp one-time-code delivery behind a small provider abstraction.

Mirrors ``accounts/sms/``. A provider only *delivers* a code; generating,
storing (hashed), expiring and checking codes stays in ``accounts/otp.py``.

Selected from settings.WHATSAPP (see config/settings.py):

* ``disabled`` - WHATSAPP_ENABLED is off (the default). WhatsApp codes are
                 refused with a clear "not available" error.
* ``meta``     - Meta WhatsApp Cloud API with an approved AUTHENTICATION
                 template. Needs WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID
                 and WHATSAPP_OTP_TEMPLATE_NAME; without them it reports itself
                 unavailable instead of pretending to send.
* ``console``  - development only: the code is written to the server log,
                 marked NOT DELIVERED. Refused in production.
* ``locmem``   - automated tests: messages go to :data:`outbox`.

Twilio SMS credentials never enable WhatsApp: the two are configured
independently.
"""

from .base import (  # noqa: F401
    WhatsAppDeliveryError,
    WhatsAppProvider,
    WhatsAppResult,
    WhatsAppUnavailableError,
)
from .factory import get_whatsapp_provider, outbox  # noqa: F401
