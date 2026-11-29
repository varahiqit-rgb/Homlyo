"""Indian marketplace geography.

The Property Marketplace covers India only in this phase: every listing's
``state`` is one of the 28 states / 8 union territories below (stored by its
full name) and the PIN code is a 6-digit India Post code.
"""

import re

MARKETPLACE_COUNTRY = "IN"

# Appointment dates/times (security visits, inspections) are wall-clock
# times at the property, i.e. Indian Standard Time.
PROPERTY_TIME_ZONE = "Asia/Kolkata"

# (code, name) - ISO 3166-2:IN subdivision codes.
STATES_AND_UTS = (
    ("AP", "Andhra Pradesh"),
    ("AR", "Arunachal Pradesh"),
    ("AS", "Assam"),
    ("BR", "Bihar"),
    ("CT", "Chhattisgarh"),
    ("GA", "Goa"),
    ("GJ", "Gujarat"),
    ("HR", "Haryana"),
    ("HP", "Himachal Pradesh"),
    ("JH", "Jharkhand"),
    ("KA", "Karnataka"),
    ("KL", "Kerala"),
    ("MP", "Madhya Pradesh"),
    ("MH", "Maharashtra"),
    ("MN", "Manipur"),
    ("ML", "Meghalaya"),
    ("MZ", "Mizoram"),
    ("NL", "Nagaland"),
    ("OR", "Odisha"),
    ("PB", "Punjab"),
    ("RJ", "Rajasthan"),
    ("SK", "Sikkim"),
    ("TN", "Tamil Nadu"),
    ("TG", "Telangana"),
    ("TR", "Tripura"),
    ("UP", "Uttar Pradesh"),
    ("UT", "Uttarakhand"),
    ("WB", "West Bengal"),
    # Union territories
    ("AN", "Andaman and Nicobar Islands"),
    ("CH", "Chandigarh"),
    ("DH", "Dadra and Nagar Haveli and Daman and Diu"),
    ("DL", "Delhi"),
    ("JK", "Jammu and Kashmir"),
    ("LA", "Ladakh"),
    ("LD", "Lakshadweep"),
    ("PY", "Puducherry"),
)

STATE_NAMES = tuple(name for _, name in STATES_AND_UTS)

_ALIASES = {
    # common alternative spellings / older names / vehicle-plate codes
    "orissa": "Odisha",
    "pondicherry": "Puducherry",
    "uttaranchal": "Uttarakhand",
    "new delhi": "Delhi",
    "nct of delhi": "Delhi",
    "national capital territory of delhi": "Delhi",
    "andaman & nicobar islands": "Andaman and Nicobar Islands",
    "jammu & kashmir": "Jammu and Kashmir",
    "j&k": "Jammu and Kashmir",
    "ts": "Telangana",
    "tl": "Telangana",
    "uk": "Uttarakhand",
    "ua": "Uttarakhand",
    "od": "Odisha",
    "cg": "Chhattisgarh",
    "dd": "Dadra and Nagar Haveli and Daman and Diu",
    "dn": "Dadra and Nagar Haveli and Daman and Diu",
    "dadra and nagar haveli": "Dadra and Nagar Haveli and Daman and Diu",
    "daman and diu": "Dadra and Nagar Haveli and Daman and Diu",
}

_LOOKUP = {}
for _code, _name in STATES_AND_UTS:
    _LOOKUP[_code.lower()] = _name
    _LOOKUP[_name.lower()] = _name
_LOOKUP.update(_ALIASES)

PINCODE_RE = re.compile(r"^[1-9][0-9]{5}$")


def normalize_state(value):
    """Return the canonical state / UT name, or ``None`` if unknown.

    Accepts the full name in any case, the ISO code ("MH") and a few common
    alternative spellings ("Orissa", "New Delhi").
    """
    key = re.sub(r"\s+", " ", (value or "").strip().lower())
    return _LOOKUP.get(key)


def normalize_pincode(value):
    """'560 001' -> '560001'; returns '' for blank, ``None`` when invalid."""
    digits = re.sub(r"[\s-]", "", value or "")
    if not digits:
        return ""
    return digits if PINCODE_RE.match(digits) else None
