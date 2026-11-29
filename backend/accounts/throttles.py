"""Scoped throttles for sensitive, mostly-unauthenticated endpoints.

Rates are configured in settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"].
The cache key is bound to the client IP so it also protects endpoints
that are called before authentication.
"""

from rest_framework.throttling import ScopedRateThrottle, SimpleRateThrottle


class IPScopedRateThrottle(ScopedRateThrottle):
    def get_cache_key(self, request, view):
        scope = getattr(view, self.scope_attr, None)
        if not scope:
            return None
        self.scope = scope
        ident = getattr(request, "client_ip", None) or self.get_ident(request)
        return self.cache_format % {"scope": scope, "ident": ident}


class LoginRateThrottle(IPScopedRateThrottle):
    scope_attr = "throttle_scope"


class OTPVerifyRateThrottle(IPScopedRateThrottle):
    pass


class OTPResendRateThrottle(IPScopedRateThrottle):
    pass


class RegisterRateThrottle(IPScopedRateThrottle):
    pass


class PasswordResetRateThrottle(IPScopedRateThrottle):
    pass


class EmailChangeRateThrottle(IPScopedRateThrottle):
    pass


class SMSSendRateThrottle(SimpleRateThrottle):
    """Per-IP cap on requests that can trigger an SMS (rate "sms_send").

    Fixed scope, so it can be stacked with a view's scoped throttle. Combined
    with the per-number / per-user daily caps in accounts.verification.
    """

    scope = "sms_send"

    def get_cache_key(self, request, view):
        ident = getattr(request, "client_ip", None) or self.get_ident(request)
        return self.cache_format % {"scope": self.scope, "ident": ident}
