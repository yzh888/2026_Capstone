"""Best-effort contact-detail minimisation before hosted-model calls.

This deliberately does not claim to anonymise free text. Names, unusual address
formats and contextual identifiers may still remain, so deployment still needs
the team's privacy and retention decision.
"""

from __future__ import annotations

import re


_EMAIL = re.compile(r"(?i)\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b")
_URL = re.compile(r"(?i)\b(?:https?://|www\.)\S+")
_PHONE = re.compile(r"(?<!\w)(?:\+?\d[\d().\s-]{6,}\d)(?!\w)")


def redact_contact_details(text: str) -> str:
    """Mask obvious email addresses, URLs and phone-like numbers.

    The function is intentionally small and auditable. It reduces unnecessary
    third-party disclosure but is not a general PII detector.
    """

    redacted = _EMAIL.sub("[EMAIL]", text)
    redacted = _URL.sub("[URL]", redacted)
    return _PHONE.sub("[PHONE]", redacted)
