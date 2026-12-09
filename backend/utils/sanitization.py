"""Input sanitization, email/phone normalization, and request metadata helpers."""

import html
import re
from fastapi import Request


def sanitize_text(value: str, max_length: int = 255) -> str:
    """Strip whitespace, remove control chars, and escape HTML-sensitive characters."""
    cleaned = re.sub(r"[\x00-\x1f\x7f]", "", value.strip())
    return html.escape(cleaned[:max_length], quote=False)


def normalize_email(email: str) -> str:
    """Normalize an email address to lowercase trimmed form."""
    return email.strip().lower()


def validate_and_normalize_phone(phone: str) -> tuple[bool, str]:
    """Validate and normalize an international or local mobile number."""
    cleaned = re.sub(r"[\s\-().]", "", phone.strip())
    if not re.fullmatch(r"\+?\d{7,15}", cleaned):
        return False, "Mobile number must contain 7 to 15 digits (optional leading +)."
    return True, cleaned


def mask_email(email: str) -> str:
    """Mask an email address for UI display (e.g., s***u@example.com)."""
    if "@" not in email:
        return "***"
    local, domain = email.split("@", 1)
    if len(local) <= 2:
        masked_local = local[0] + "*"
    else:
        masked_local = local[0] + "*" * min(4, len(local) - 2) + local[-1]
    return f"{masked_local}@{domain}"


def extract_client_ip(request: Request) -> str:
    """Extract client IP safely, checking X-Forwarded-For first."""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()[:64]
    if request.client and request.client.host:
        return request.client.host[:64]
    return "unknown"


def extract_user_agent(request: Request) -> str:
    """Extract sanitized User-Agent header."""
    ua = request.headers.get("user-agent", "unknown")
    return sanitize_text(ua, max_length=500)
