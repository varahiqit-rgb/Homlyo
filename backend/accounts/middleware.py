"""Lightweight request-context middleware for correlation / audit logging."""

import uuid


def get_client_ip(request):
    """Return the best-guess client IP.

    X-Forwarded-For is only trusted when the app is explicitly deployed
    behind a proxy (USE_X_FORWARDED_PROTO); otherwise it is attacker
    controlled and ignored.

    Proxies APPEND to X-Forwarded-For, so the leftmost entries are whatever
    the client sent. Only the entry added by our own outermost trusted proxy
    is reliable: with TRUSTED_PROXY_COUNT proxies in front of the app that is
    the N-th entry from the right.
    """
    from django.conf import settings

    if getattr(settings, "SECURE_PROXY_SSL_HEADER", None):
        forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
        entries = [part.strip() for part in forwarded.split(",") if part.strip()]
        count = max(1, getattr(settings, "TRUSTED_PROXY_COUNT", 1))
        if len(entries) >= count:
            return entries[-count]
    return request.META.get("REMOTE_ADDR", "")


class RequestLogContextMiddleware:
    """Attach a stable request id + client ip to every request."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        request.id = request.META.get("HTTP_X_REQUEST_ID") or uuid.uuid4().hex[:16]
        request.client_ip = get_client_ip(request)

        response = self.get_response(request)
        response["X-Request-ID"] = request.id
        return response
