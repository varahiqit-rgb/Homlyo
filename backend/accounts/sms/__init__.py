"""SMS delivery behind a small provider abstraction.

Select the provider with the ``SMS_PROVIDER`` environment variable:

* ``console``  - development only. Nothing is sent: the message is written to
                 the server log, clearly marked as NOT DELIVERED. Refused in
                 production unless explicitly allowed for a staging server.
* ``locmem``   - automated tests. Messages are appended to :data:`outbox`.
* ``twilio``   - Twilio Programmable Messaging (international). Needs the
                 TWILIO_* variables; see EXTERNAL_SERVICES.md.
* ``disabled`` - no SMS can be sent. Phone verification answers with a clear
                 "SMS verification is not available" error instead of
                 pretending a code was delivered. Production default until
                 a real provider is configured.

Use :func:`get_sms_provider` - never instantiate providers directly - so the
choice stays an environment change, not a code change.
"""

from .base import (  # noqa: F401
    SMSDeliveryError,
    SMSProvider,
    SMSResult,
    SMSUnavailableError,
)
from .factory import get_sms_provider, outbox, sms_is_simulated  # noqa: F401
