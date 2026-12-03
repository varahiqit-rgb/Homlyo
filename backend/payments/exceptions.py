"""Payment errors that are part of the API contract."""

from rest_framework.exceptions import APIException


class PaymentsUnavailable(APIException):
    """Payments are switched off (PAYMENT_PROVIDER=disabled).

    Every payment operation - order/checkout creation, initiate, verify,
    capture, sandbox payment, refunds and webhooks - answers 503 with this
    neutral message; nothing is sent to a gateway or written to the
    payment tables.
    """

    status_code = 503
    default_detail = "Payments are temporarily unavailable."
    default_code = "payments_disabled"
