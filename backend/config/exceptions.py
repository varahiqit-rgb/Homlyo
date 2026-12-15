"""
Secure DRF exception handling.

Goals:

* Never leak stack traces, SQL, file paths or other internals to clients.
* Return a consistent JSON error shape.
* Log unexpected (5xx) failures server-side with full detail.
"""

import logging
import uuid

from django.conf import settings
from django.core.exceptions import PermissionDenied as DjangoPermissionDenied
from django.http import Http404

from rest_framework import exceptions
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler


logger = logging.getLogger("homlyo")


def secure_exception_handler(exc, context):
    """Wrap DRF's default handler, sanitising anything it does not handle."""

    # Normalise the two common Django exceptions DRF understands.
    if isinstance(exc, Http404):
        exc = exceptions.NotFound()
    elif isinstance(exc, DjangoPermissionDenied):
        exc = exceptions.PermissionDenied()

    response = drf_exception_handler(exc, context)

    # DRF's default throttle text ("Request was throttled. Expected available
    # in 55 seconds.") is jargon; say it plainly. Custom throttle messages
    # are kept. The Retry-After header DRF sets is unchanged.
    if response is not None and isinstance(exc, exceptions.Throttled):
        if str(exc.detail).startswith("Request was throttled"):
            response.data = {"detail": _throttle_message(exc.wait), "code": "throttled"}
        if exc.wait is not None:
            response.data["retry_after"] = max(1, int(round(exc.wait)))
        return response

    if response is not None:
        # Known/handled API error - keep DRF's structured detail but make
        # sure a top-level "detail" string is always present, whatever
        # shape DRF produced (dict of field errors, bare list, string...).
        data = response.data
        if isinstance(data, dict):
            if "detail" not in data:
                response.data = {"detail": _first_message(data), "errors": data}
        elif isinstance(data, list):
            response.data = {"detail": _first_message(data), "errors": data}
        else:
            response.data = {"detail": _first_message(data)}
        return response

    # Anything reaching here is an *unexpected* server error.
    error_id = uuid.uuid4().hex[:12]
    request = context.get("request")
    view = context.get("view")
    logger.exception(
        "Unhandled API exception [%s] view=%s path=%s",
        error_id,
        getattr(view, "__class__", type(view)).__name__ if view else "?",
        getattr(request, "path", "?"),
    )

    payload = {
        "detail": "A server error occurred. Please try again later.",
        "error_id": error_id,
    }
    if settings.DEBUG:
        payload["debug"] = f"{exc.__class__.__name__}: {exc}"

    return Response(payload, status=500)


def _first_message(data):
    """Best-effort extraction of a human-readable message from DRF errors."""
    if isinstance(data, dict):
        for value in data.values():
            message = _first_message(value)
            if message:
                return message
    elif isinstance(data, (list, tuple)):
        for item in data:
            message = _first_message(item)
            if message:
                return message
    elif isinstance(data, str):
        return data
    return "Request could not be processed."


def _throttle_message(wait):
    if wait is None:
        return "Too many attempts. Please wait a moment and try again."
    seconds = max(1, int(round(wait)))
    if seconds < 60:
        return f"Too many attempts. Please wait {seconds} seconds and try again."
    minutes = -(-seconds // 60)
    unit = "minute" if minutes == 1 else "minutes"
    return f"Too many attempts. Please wait about {minutes} {unit} and try again."
