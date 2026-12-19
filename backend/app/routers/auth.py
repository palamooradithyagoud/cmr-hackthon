from datetime import datetime, timedelta, timezone
import hmac
import secrets
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import (
    CurrentUser,
    create_access_token,
    get_current_user,
    hash_password,
    normalize_phone,
    phone_lookup_candidates,
    verify_password,
)
from app.config import settings
from app.db import AppOtpChallenge, AppUser, get_db
from app.schemas import (
    LoginRequest,
    LoginResponse,
    ProfileUpdateIn,
    SignupRequestOtpIn,
    SignupRequestOtpOut,
    SignupStatusOut,
    SignupVerifyOtpIn,
    UserOut,
    WhatsAppWebhookIn,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])

OTP_TTL_MINUTES = 5
RESEND_COOLDOWN_SECONDS = 45
MAX_OTP_ATTEMPTS = 5
_REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _format_bot_display(bot_digits: str) -> str:
    if bot_digits.startswith("91") and len(bot_digits) == 12:
        return f"+91 {bot_digits[2:7]} {bot_digits[7:]}"
    return f"+{bot_digits}"


def _build_user_out(user: AppUser) -> UserOut:
    role = "business" if user.role == "business" else "user"
    return UserOut(
        id=user.id,
        username=user.username,
        role=role,
        full_name=user.full_name,
        phone_verified=bool(user.phone_verified),
    )


def _issue_login_response(user: AppUser) -> LoginResponse:
    token = create_access_token(user_id=user.id, username=user.username, role=user.role)
    return LoginResponse(access_token=token, user=_build_user_out(user))


def _find_user_by_phone_candidates(db: Session, raw_username: str, role: str) -> AppUser | None:
    candidates = phone_lookup_candidates(raw_username)
    if not candidates:
        return None
    users = db.scalars(
        select(AppUser).where(AppUser.username.in_(candidates), AppUser.role == role)
    ).all()
    if not users:
        return None
    by_username = {u.username: u for u in users}
    for cand in candidates:
        if cand in by_username:
            return by_username[cand]
    return users[0]


def _upsert_verified_user(db: Session, challenge: AppOtpChallenge) -> AppUser:
    user = _find_user_by_phone_candidates(db, challenge.phone_e164, challenge.role)
    if user is None:
        user = AppUser(
            username=challenge.phone_e164,
            role=challenge.role,
            full_name=challenge.full_name,
            business_code=challenge.business_code,
            password_hash=challenge.password_hash,
            phone_verified=True,
        )
        db.add(user)
    else:
        user.full_name = challenge.full_name or user.full_name
        user.business_code = challenge.business_code or user.business_code
        user.password_hash = challenge.password_hash
        user.phone_verified = True
    db.commit()
    db.refresh(user)
    return user


@router.post("/login", response_model=LoginResponse)
def login_with_username(body: LoginRequest, db: Session = Depends(get_db)):
    username = body.username.strip()
    role = body.role

    user = _find_user_by_phone_candidates(db, username, role)
    if user is None:
        if body.password is not None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="No account found for this mobile number. Please create an account with WhatsApp OTP.",
            )
        user = AppUser(username=username, role=role)
        db.add(user)
        db.commit()
        db.refresh(user)
        return _issue_login_response(user)

    if user.password_hash:
        if not body.password or not verify_password(body.password, user.password_hash):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid mobile number or password.",
            )

    return _issue_login_response(user)


@router.get("/me", response_model=UserOut)
def get_me(current_user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    user = db.get(AppUser, current_user.id)
    if user is not None:
        return _build_user_out(user)
    return UserOut(
        id=current_user.id,
        username=current_user.username,
        role="business" if current_user.role == "business" else "user",
    )


@router.patch("/profile", response_model=UserOut)
def update_profile(
    body: ProfileUpdateIn,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user = db.get(AppUser, current_user.id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    user.full_name = body.full_name.strip()
    db.commit()
    db.refresh(user)
    return _build_user_out(user)


@router.post("/signup/request-otp", response_model=SignupRequestOtpOut)
async def request_signup_otp(body: SignupRequestOtpIn, db: Session = Depends(get_db)):
    try:
        phone_digits, phone_e164 = normalize_phone(body.mobile_number)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    existing = _find_user_by_phone_candidates(db, phone_e164, body.role)
    if existing is not None and existing.phone_verified and existing.password_hash:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account already exists for this mobile number. Please sign in.",
        )

    now = datetime.now(timezone.utc)
    recent_pending = db.scalar(
        select(AppOtpChallenge)
        .where(
            AppOtpChallenge.phone_digits == phone_digits,
            AppOtpChallenge.role == body.role,
            AppOtpChallenge.status == "pending",
        )
        .order_by(AppOtpChallenge.created_at.desc())
    )
    if recent_pending is not None:
        elapsed = (now - _as_utc(recent_pending.last_sent_at)).total_seconds()
        if elapsed < RESEND_COOLDOWN_SECONDS and _as_utc(recent_pending.expires_at) > now:
            wait_secs = max(1, int(RESEND_COOLDOWN_SECONDS - elapsed))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Please wait {wait_secs}s before requesting another WhatsApp OTP.",
            )

    otp_code = f"{secrets.randbelow(900000) + 100000}"
    verify_ref = "".join(secrets.choice(_REF_ALPHABET) for _ in range(6))
    bot_digits, _ = normalize_phone(settings.whatsapp_bot_number or "917330602101")
    bot_display = _format_bot_display(bot_digits)
    wa_text = quote(f"VERIFY ANGADI {verify_ref}")
    wa_me_link = f"https://wa.me/{bot_digits}?text={wa_text}"

    outbound_sent = False
    delivery_method = "wa_me_fallback"
    detail_msg = (
        f"Tap 'Verify directly on WhatsApp' to send code {verify_ref} to {bot_display}, "
        "or enter the 6-digit OTP if delivered."
    )

    service_url = (settings.whatsapp_service_url or "").strip().rstrip("/")
    if service_url:
        headers = {"Content-Type": "application/json"}
        if settings.whatsapp_webhook_secret:
            headers["x-whatsapp-secret"] = settings.whatsapp_webhook_secret
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.post(
                    f"{service_url}/send-otp",
                    headers=headers,
                    json={
                        "phone": phone_digits,
                        "otp": otp_code,
                        "role": body.role,
                    },
                )
            if resp.status_code == 200:
                outbound_sent = True
                delivery_method = "outbound"
                detail_msg = f"6-digit OTP sent on WhatsApp from {bot_display} to {phone_e164}."
            elif resp.status_code == 503:
                detail_msg = (
                    f"WhatsApp sender ({bot_display}) is not linked yet. "
                    "Open http://127.0.0.1:3001/qr and scan the QR code with 7330602101 first."
                )
            elif resp.status_code == 400:
                err_detail = resp.json().get("detail", "Invalid WhatsApp number.")
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err_detail)
        except HTTPException:
            raise
        except Exception:
            # WhatsApp bridge unavailable or QR not linked yet -> graceful Option B wa.me fallback
            outbound_sent = False

    challenge = AppOtpChallenge(
        phone_e164=phone_e164,
        phone_digits=phone_digits,
        role=body.role,
        full_name=body.full_name.strip(),
        business_code=body.business_code.strip() if body.business_code else None,
        password_hash=hash_password(body.password),
        otp_code=otp_code,
        verify_ref=verify_ref,
        delivery_method=delivery_method,
        status="pending",
        expires_at=now + timedelta(minutes=OTP_TTL_MINUTES),
        last_sent_at=now,
    )
    db.add(challenge)
    db.commit()
    db.refresh(challenge)

    return SignupRequestOtpOut(
        challenge_id=challenge.id,
        phone_e164=phone_e164,
        bot_number=bot_digits,
        bot_display=bot_display,
        delivery_method=delivery_method,
        outbound_sent=outbound_sent,
        wa_me_link=wa_me_link,
        verify_ref=verify_ref,
        expires_at=challenge.expires_at,
        resend_cooldown_seconds=RESEND_COOLDOWN_SECONDS,
        detail=detail_msg,
    )


@router.post("/signup/verify-otp", response_model=LoginResponse)
def verify_signup_otp(body: SignupVerifyOtpIn, db: Session = Depends(get_db)):
    challenge = db.get(AppOtpChallenge, body.challenge_id)
    if challenge is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="OTP session not found.")

    if challenge.status == "consumed":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="OTP session already used.")

    now = datetime.now(timezone.utc)
    if _as_utc(challenge.expires_at) <= now:
        challenge.status = "expired"
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="OTP expired. Please request a new code.",
        )

    if challenge.attempts >= MAX_OTP_ATTEMPTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many wrong OTP attempts. Please request a new code.",
        )

    submitted = body.otp_code.strip()
    if challenge.status != "verified" and not hmac.compare_digest(submitted, challenge.otp_code):
        challenge.attempts += 1
        db.commit()
        remaining = max(0, MAX_OTP_ATTEMPTS - challenge.attempts)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Incorrect OTP. {remaining} attempt(s) left.",
        )

    challenge.status = "consumed"
    user = _upsert_verified_user(db, challenge)
    return _issue_login_response(user)


@router.get("/signup/status/{challenge_id}", response_model=SignupStatusOut)
def get_signup_otp_status(challenge_id: str, db: Session = Depends(get_db)):
    challenge = db.get(AppOtpChallenge, challenge_id)
    if challenge is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="OTP session not found.")

    now = datetime.now(timezone.utc)
    if challenge.status == "pending" and _as_utc(challenge.expires_at) <= now:
        challenge.status = "expired"
        db.commit()

    if challenge.status == "verified":
        challenge.status = "consumed"
        user = _upsert_verified_user(db, challenge)
        login_res = _issue_login_response(user)
        return SignupStatusOut(
            status="verified",
            access_token=login_res.access_token,
            user=login_res.user,
            expires_at=challenge.expires_at,
        )

    status_val = challenge.status if challenge.status in ("pending", "verified", "consumed", "expired") else "pending"
    return SignupStatusOut(status=status_val, expires_at=challenge.expires_at)


@router.post("/whatsapp/webhook")
def whatsapp_inbound_webhook(
    body: WhatsAppWebhookIn,
    x_whatsapp_secret: str | None = Header(default=None),
    db: Session = Depends(get_db),
):
    expected_secret = (settings.whatsapp_webhook_secret or "").strip()
    if expected_secret and not hmac.compare_digest((x_whatsapp_secret or "").strip(), expected_secret):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid webhook secret")

    try:
        sender_digits, _ = normalize_phone(body.sender_digits)
    except ValueError:
        return {"verified": False}

    upper_msg = body.message.upper()
    now = datetime.now(timezone.utc)

    pending_list = db.scalars(
        select(AppOtpChallenge)
        .where(
            AppOtpChallenge.phone_digits == sender_digits,
            AppOtpChallenge.status == "pending",
        )
        .order_by(AppOtpChallenge.created_at.desc())
    ).all()

    for challenge in pending_list:
        if _as_utc(challenge.expires_at) <= now:
            continue
        if challenge.verify_ref.upper() in upper_msg:
            challenge.status = "verified"
            db.commit()
            return {"verified": True, "challenge_id": challenge.id}

    return {"verified": False}
