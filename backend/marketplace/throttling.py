from rest_framework.settings import api_settings
from rest_framework.throttling import ScopedRateThrottle


def scoped_throttles(view, scope, default):
    """A scoped throttle for one action, honouring the test-suite relaxation
    (settings empties DEFAULT_THROTTLE_CLASSES while RUNNING_TESTS)."""
    if ScopedRateThrottle in api_settings.DEFAULT_THROTTLE_CLASSES:
        view.throttle_scope = scope
        return [ScopedRateThrottle()]
    return default
