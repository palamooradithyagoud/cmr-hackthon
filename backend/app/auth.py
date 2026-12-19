from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import re
import secrets
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt

from app.config import settings

bearer_scheme = HTTPBearer(auto_error=False)
JWT_ALGORITHM = "HS256"
_PBKDF2_ITERATIONS = 120_000


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        _PBKDF2_ITERATIONS,
    ).hex()
    return f"pbkdf2_sha256${salt}${digest}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, salt, expected_hex = stored_hash.split("$", 2)
    except ValueError:
        return False
    if scheme != "pbkdf2_sha256":
        return False
    actual_hex = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        _PBKDF2_ITERATIONS,
    ).hex()
    return hmac.compare_digest(actual_hex, expected_hex)


def normalize_phone(raw: str) -> tuple[str, str]:
    """Return (digits_with_cc, e164) e.g. ('917330602101', '+917330602101')."""
    digits = re.sub(r"\D", "", raw or "")
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) == 10:
        digits = f"91{digits}"
    if len(digits) < 10 or len(digits) > 15:
        raise ValueError("Please enter a valid 10 to 15 digit mobile number.")
    return digits, f"+{digits}"


def phone_lookup_candidates(raw: str) -> list[str]:
    """Generate username lookup variants so existing phone formats continue matching."""
    trimmed = (raw or "").strip()
    candidates: list[str] = []
    if trimmed:
        candidates.append(trimmed)
    digits_only = re.sub(r"\D", "", trimmed)
    if digits_only:
        if len(digits_only) == 11 and digits_only.startswith("0"):
            digits_only = digits_only[1:]
        if len(digits_only) == 10:
            full_digits = f"91{digits_only}"
            candidates.extend([f"+{full_digits}", full_digits, digits_only, f"+91 {digits_only}"])
        else:
            candidates.extend([f"+{digits_only}", digits_only])
            if digits_only.startswith("91") and len(digits_only) == 12:
                candidates.append(digits_only[2:])
    # Preserve insertion order without duplicates
    return list(dict.fromkeys(candidates))


@dataclass
class CurrentUser:
    id: str
    username: str
    role: str


def create_access_token(user_id: str, username: str, role: str) -> str:
    payload = {
        "sub": user_id,
        "username": username,
        "role": role,
        "exp": datetime.now(timezone.utc) + timedelta(days=7),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=JWT_ALGORITHM)


def decode_token_user(token: str) -> CurrentUser:
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=[JWT_ALGORITHM],
        )
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid or expired session: {exc}",
        ) from exc

    return CurrentUser(
        id=str(payload["sub"]),
        username=str(payload["username"]),
        role=str(payload["role"]),
    )


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> CurrentUser:
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing authentication token",
        )
    return decode_token_user(credentials.credentials)


def get_optional_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> CurrentUser | None:
    if credentials is None or not credentials.credentials:
        return None
    try:
        return decode_token_user(credentials.credentials)
    except HTTPException:
        return None
