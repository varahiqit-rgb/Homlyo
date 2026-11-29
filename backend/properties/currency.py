"""Indicative currency conversion for displaying INR prices abroad.

INR is the canonical currency: every price is stored, compared and charged
in INR. Rates from here are only used to *display* an approximate converted
amount next to the INR price ("≈ US$ 60,120"). Nothing in this module ever
writes to a model.

Providers (settings.EXCHANGE_RATES["PROVIDER"]):

* ``disabled``          - no conversion; the API answers ``enabled: false``.
* ``static``            - fixed rates from EXCHANGE_RATES_STATIC.
* ``openexchangerates`` - https://openexchangerates.org (needs an App ID).

Results are cached (EXCHANGE_RATE_CACHE_SECONDS, default 6 h) so at most a
few upstream calls are made per day; on an upstream failure the last good
rates are served and marked ``stale``.
"""

import json
import logging
import urllib.error
import urllib.request
from decimal import Decimal, InvalidOperation

from django.conf import settings
from django.core.cache import cache
from django.utils import timezone

logger = logging.getLogger("homlyo")

BASE_CURRENCY = "INR"
CACHE_KEY = "fx:rates:v1"
LAST_GOOD_KEY = "fx:rates:last-good:v1"
OXR_URL = "https://openexchangerates.org/api/latest.json?app_id={app_id}"
TIMEOUT_SECONDS = 8


class ExchangeRateError(Exception):
    pass


def _config():
    return getattr(settings, "EXCHANGE_RATES", {}) or {}


def _parse_static(raw):
    rates = {}
    for part in (raw or "").split(","):
        if "=" not in part:
            continue
        code, _, value = part.partition("=")
        code = code.strip().upper()
        try:
            rate = Decimal(value.strip())
        except InvalidOperation:
            continue
        if len(code) == 3 and rate > 0:
            rates[code] = rate
    return rates


def _fetch_openexchangerates(app_id):  # pragma: no cover - network
    req = urllib.request.Request(OXR_URL.format(app_id=app_id), headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS) as resp:
            data = json.loads(resp.read().decode())
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        raise ExchangeRateError(f"openexchangerates unreachable: {exc.__class__.__name__}")
    usd_rates = data.get("rates") or {}
    inr_per_usd = usd_rates.get("INR")
    if not inr_per_usd:
        raise ExchangeRateError("openexchangerates response has no INR rate")
    inr_per_usd = Decimal(str(inr_per_usd))
    # Re-base from USD to INR: units of X per 1 INR.
    return {
        code: (Decimal(str(value)) / inr_per_usd)
        for code, value in usd_rates.items()
        if value
    }


def _load_rates(config):
    provider = (config.get("PROVIDER") or "disabled").lower()
    if provider == "static":
        return _parse_static(config.get("STATIC"))
    if provider == "openexchangerates":
        app_id = config.get("OPENEXCHANGERATES_APP_ID")
        if not app_id:
            raise ExchangeRateError("OPENEXCHANGERATES_APP_ID is not set")
        return _fetch_openexchangerates(app_id)
    return {}


def get_rates():
    """Return the public payload served by ``/api/properties/exchange-rates/``."""
    config = _config()
    provider = (config.get("PROVIDER") or "disabled").lower()
    disabled = {"base": BASE_CURRENCY, "enabled": False, "provider": provider, "rates": {}}
    if provider == "disabled":
        return disabled

    cached = cache.get(CACHE_KEY)
    if cached:
        return cached

    wanted = set(config.get("CURRENCIES") or [])
    try:
        rates = _load_rates(config)
    except ExchangeRateError as exc:
        logger.warning("exchange rates unavailable: %s", exc)
        last = cache.get(LAST_GOOD_KEY)
        if last:
            return {**last, "stale": True}
        return {**disabled, "provider": provider}

    payload = {
        "base": BASE_CURRENCY,
        "enabled": bool(rates),
        "provider": provider,
        "indicative": True,
        "as_of": timezone.now().isoformat(),
        # Strings keep full precision through JSON.
        "rates": {
            code: format(rate.normalize(), "f")
            for code, rate in sorted(rates.items())
            if not wanted or code in wanted
        },
    }
    ttl = int(config.get("CACHE_SECONDS") or 21600)
    cache.set(CACHE_KEY, payload, ttl)
    cache.set(LAST_GOOD_KEY, payload, ttl * 8)
    return payload
