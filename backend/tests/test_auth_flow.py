"""Comprehensive backend automated tests covering all 17 authentication & security scenarios."""

from datetime import datetime, timedelta, timezone

from models.entities import AuthenticationLog, OTPVerification, QRChallenge, User
from security.config import get_settings
from services import email_service as email_module
from services import qr_service as qr_module


def _capture_qr_and_otp(monkeypatch):
    """Intercept generated raw QR challenge token and dispatched OTP in test harness."""
    captured = {"qr_tokens": [], "otps": []}
    orig_render = qr_module.render_qr_png_base64

    def _spy_render(payload: str) -> str:
        captured["qr_tokens"].append(payload)
        return orig_render(payload)

    def _spy_send_otp(*, to_email: str, user_name: str, otp_code: str, expire_seconds: int) -> None:
        captured["otps"].append({"to_email": to_email, "otp_code": otp_code})

    monkeypatch.setattr(qr_module, "render_qr_png_base64", _spy_render)
    monkeypatch.setattr(email_module.email_service, "send_otp_email", _spy_send_otp)
    return captured


def _complete_full_login(client, scanner_client, email: str, password: str, captured: dict, portal: str = "user"):
    """Helper to execute credentials -> QR generation -> cross-device QR scan -> OTP verify."""
    res_login = client.post("/api/auth/login", json={"email": email, "password": password, "portal": portal})
    assert res_login.status_code == 200, res_login.text

    res_qr = client.post("/api/auth/qr/generate")
    assert res_qr.status_code == 200, res_qr.text
    challenge_id = res_qr.json()["challenge_id"]
    raw_qr_token = captured["qr_tokens"][-1]

    res_confirm = scanner_client.post("/api/auth/qr/confirm", json={"challenge_token": raw_qr_token})
    assert res_confirm.status_code == 200, res_confirm.text

    res_status = client.get(f"/api/auth/qr/status/{challenge_id}")
    assert res_status.status_code == 200
    assert res_status.json()["status"] == "verified"
    assert res_status.json()["otp_required"] is True

    otp_code = captured["otps"][-1]["otp_code"]
    res_otp = client.post("/api/auth/otp/verify", json={"challenge_id": challenge_id, "otp_code": otp_code})
    assert res_otp.status_code == 200, res_otp.text
    return challenge_id, otp_code, res_otp


# 1. Successful user registration
def test_01_successful_user_registration(client, db_session):
    resp = client.post(
        "/api/auth/register",
        json={
            "full_name": "John Doe",
            "email": "John.Doe@Example.com",
            "mobile_number": "+1-555-234-5678",
            "password": "SecurePass!2026",
            "confirm_password": "SecurePass!2026",
        },
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["email"] == "john.doe@example.com"

    user = db_session.query(User).filter(User.email == "john.doe@example.com").first()
    assert user is not None
    assert user.password_hash.startswith("$argon2id$")
    assert user.password_hash != "SecurePass!2026"


# 2. Duplicate email registration
def test_02_duplicate_email_registration(client):
    payload = {
        "full_name": "Jane Doe",
        "email": "jane@example.com",
        "mobile_number": "+15551112222",
        "password": "SecurePass!2026",
        "confirm_password": "SecurePass!2026",
    }
    assert client.post("/api/auth/register", json=payload).status_code == 201
    dup = client.post("/api/auth/register", json=payload)
    assert dup.status_code == 409
    assert "already exists" in dup.json()["detail"].lower()


# 3. Successful QR generation (hashed in DB, opaque token, short-lived, does NOT grant session)
def test_03_successful_qr_generation(client, create_user_and_admin, db_session, monkeypatch):
    user, _ = create_user_and_admin()
    captured = _capture_qr_and_otp(monkeypatch)

    login_res = client.post(
        "/api/auth/login",
        json={"email": user.email, "password": "StrongPass!123", "portal": "user"},
    )
    assert login_res.status_code == 200
    assert login_res.json()["requires_qr"] is True

    # Must not be authenticated yet
    assert client.get("/api/auth/me").status_code == 401

    qr_res = client.post("/api/auth/qr/generate")
    assert qr_res.status_code == 200
    qr_data = qr_res.json()
    assert qr_data["qr_image_base64"].startswith("data:image/png;base64,")
    assert qr_data["expires_in_seconds"] == get_settings().QR_EXPIRE_SECONDS
    assert qr_data["status"] == "pending"

    raw_token = captured["qr_tokens"][-1]
    assert raw_token.startswith("qra_")
    db_challenge = db_session.query(QRChallenge).filter(QRChallenge.id == qr_data["challenge_id"]).first()
    assert db_challenge is not None
    assert db_challenge.challenge_hash != raw_token


# 4. Successful QR scanning (across two browser sessions)
def test_04_successful_qr_scanning_across_sessions(client, second_client, create_user_and_admin, monkeypatch):
    user, _ = create_user_and_admin()
    captured = _capture_qr_and_otp(monkeypatch)

    client.post("/api/auth/login", json={"email": user.email, "password": "StrongPass!123"})
    qr_res = client.post("/api/auth/qr/generate")
    challenge_id = qr_res.json()["challenge_id"]
    raw_token = captured["qr_tokens"][-1]

    # Browser 2 (no cookies from Browser 1) confirms QR
    scan_res = second_client.post("/api/auth/qr/confirm", json={"challenge_token": raw_token})
    assert scan_res.status_code == 200
    assert scan_res.json()["status"] == "verified"
    assert len(captured["otps"]) == 1

    # Browser 1 polls status and sees OTP step ready, still NOT authenticated yet
    status_res = client.get(f"/api/auth/qr/status/{challenge_id}")
    assert status_res.status_code == 200
    assert status_res.json()["otp_required"] is True
    assert client.get("/api/auth/me").status_code == 401


# 5. Invalid QR challenge
def test_05_invalid_qr_challenge(second_client):
    res1 = second_client.post("/api/auth/qr/confirm", json={"challenge_token": "not-a-valid-qr-payload"})
    assert res1.status_code == 400

    res2 = second_client.post(
        "/api/auth/qr/confirm",
        json={"challenge_token": "qra_nonexistent_token_value_1234567890"},
    )
    assert res2.status_code == 404


# 6. Expired QR challenge
def test_06_expired_qr_challenge(client, second_client, create_user_and_admin, db_session, monkeypatch):
    user, _ = create_user_and_admin()
    captured = _capture_qr_and_otp(monkeypatch)

    client.post("/api/auth/login", json={"email": user.email, "password": "StrongPass!123"})
    qr_res = client.post("/api/auth/qr/generate")
    challenge_id = qr_res.json()["challenge_id"]
    raw_token = captured["qr_tokens"][-1]

    ch = db_session.query(QRChallenge).filter(QRChallenge.id == challenge_id).first()
    ch.expires_at = datetime.now(timezone.utc) - timedelta(seconds=5)
    db_session.commit()

    scan_res = second_client.post("/api/auth/qr/confirm", json={"challenge_token": raw_token})
    assert scan_res.status_code == 410
    assert "expired" in scan_res.json()["detail"].lower()


# 7. Reused QR challenge (replay attack prevention)
def test_07_reused_qr_challenge(client, second_client, create_user_and_admin, monkeypatch):
    user, _ = create_user_and_admin()
    captured = _capture_qr_and_otp(monkeypatch)

    client.post("/api/auth/login", json={"email": user.email, "password": "StrongPass!123"})
    client.post("/api/auth/qr/generate")
    raw_token = captured["qr_tokens"][-1]

    first = second_client.post("/api/auth/qr/confirm", json={"challenge_token": raw_token})
    assert first.status_code == 200

    replay = second_client.post("/api/auth/qr/confirm", json={"challenge_token": raw_token})
    assert replay.status_code == 409
    assert "already been used" in replay.json()["detail"].lower()


# 8. Successful OTP verification
def test_08_successful_otp_verification(client, second_client, create_user_and_admin, db_session, monkeypatch):
    user, _ = create_user_and_admin()
    captured = _capture_qr_and_otp(monkeypatch)

    challenge_id, otp_code, verify_res = _complete_full_login(
        client, second_client, user.email, "StrongPass!123", captured
    )
    assert verify_res.json()["authenticated"] is True
    assert "session_id" in client.cookies
    assert "csrf_token" in client.cookies

    # Ensure raw OTP is NOT stored in DB
    otp_rec = db_session.query(OTPVerification).filter(OTPVerification.challenge_id == challenge_id).first()
    assert otp_rec is not None
    assert otp_rec.otp_verifier != otp_code
    assert otp_code not in otp_rec.otp_verifier
    assert otp_rec.is_verified is True


# 9. Incorrect OTP
def test_09_incorrect_otp(client, second_client, create_user_and_admin, monkeypatch):
    user, _ = create_user_and_admin()
    captured = _capture_qr_and_otp(monkeypatch)

    client.post("/api/auth/login", json={"email": user.email, "password": "StrongPass!123"})
    challenge_id = client.post("/api/auth/qr/generate").json()["challenge_id"]
    second_client.post("/api/auth/qr/confirm", json={"challenge_token": captured["qr_tokens"][-1]})
    real_otp = captured["otps"][-1]["otp_code"]
    wrong_otp = "000000" if real_otp != "000000" else "999999"

    bad_res = client.post("/api/auth/otp/verify", json={"challenge_id": challenge_id, "otp_code": wrong_otp})
    assert bad_res.status_code == 400
    assert "attempt(s) remaining" in bad_res.json()["detail"].lower()


# 10. Expired OTP
def test_10_expired_otp(client, second_client, create_user_and_admin, db_session, monkeypatch):
    user, _ = create_user_and_admin()
    captured = _capture_qr_and_otp(monkeypatch)

    client.post("/api/auth/login", json={"email": user.email, "password": "StrongPass!123"})
    challenge_id = client.post("/api/auth/qr/generate").json()["challenge_id"]
    second_client.post("/api/auth/qr/confirm", json={"challenge_token": captured["qr_tokens"][-1]})
    real_otp = captured["otps"][-1]["otp_code"]

    otp_rec = db_session.query(OTPVerification).filter(OTPVerification.challenge_id == challenge_id).first()
    otp_rec.expires_at = datetime.now(timezone.utc) - timedelta(seconds=5)
    db_session.commit()

    res = client.post("/api/auth/otp/verify", json={"challenge_id": challenge_id, "otp_code": real_otp})
    assert res.status_code == 410
    assert "expired" in res.json()["detail"].lower()


# 11. Reused OTP
def test_11_reused_otp(client, second_client, create_user_and_admin, monkeypatch):
    user, _ = create_user_and_admin()
    captured = _capture_qr_and_otp(monkeypatch)

    challenge_id, otp_code, _ = _complete_full_login(client, second_client, user.email, "StrongPass!123", captured)

    # Even if pending cookie were replayed or re-submitted, reused OTP/challenge is blocked
    # Test with explicit pending tx cookie preserved on a fresh login attempt or direct call:
    # Here pending cookie was cleared on login success; verify unauthenticated reuse returns 401,
    # and verify DB state blocks reuse if pending tx is re-presented:
    res = client.post("/api/auth/otp/verify", json={"challenge_id": challenge_id, "otp_code": otp_code})
    assert res.status_code in (401, 409)


# 12. Maximum incorrect OTP attempts
def test_12_max_incorrect_otp_attempts(client, second_client, create_user_and_admin, monkeypatch):
    user, _ = create_user_and_admin()
    captured = _capture_qr_and_otp(monkeypatch)

    client.post("/api/auth/login", json={"email": user.email, "password": "StrongPass!123"})
    challenge_id = client.post("/api/auth/qr/generate").json()["challenge_id"]
    second_client.post("/api/auth/qr/confirm", json={"challenge_token": captured["qr_tokens"][-1]})
    real_otp = captured["otps"][-1]["otp_code"]
    wrong_otp = "111111" if real_otp != "111111" else "222222"

    max_attempts = get_settings().OTP_MAX_ATTEMPTS
    for i in range(max_attempts):
        r = client.post("/api/auth/otp/verify", json={"challenge_id": challenge_id, "otp_code": wrong_otp})
        if i < max_attempts - 1:
            assert r.status_code == 400
        else:
            assert r.status_code == 429

    # Even entering the real OTP afterwards must fail until a new OTP is requested
    locked_res = client.post("/api/auth/otp/verify", json={"challenge_id": challenge_id, "otp_code": real_otp})
    assert locked_res.status_code == 429


# 13. OTP resend cooldown
def test_13_otp_resend_cooldown(client, second_client, create_user_and_admin, db_session, monkeypatch):
    user, _ = create_user_and_admin()
    captured = _capture_qr_and_otp(monkeypatch)

    client.post("/api/auth/login", json={"email": user.email, "password": "StrongPass!123"})
    challenge_id = client.post("/api/auth/qr/generate").json()["challenge_id"]
    second_client.post("/api/auth/qr/confirm", json={"challenge_token": captured["qr_tokens"][-1]})

    # Immediate resend must hit cooldown
    early = client.post("/api/auth/otp/resend", json={"challenge_id": challenge_id})
    assert early.status_code == 429
    assert "wait" in early.json()["detail"].lower()

    # Simulate cooldown elapsed
    otp_rec = db_session.query(OTPVerification).filter(OTPVerification.challenge_id == challenge_id).first()
    otp_rec.last_sent_at = datetime.now(timezone.utc) - timedelta(seconds=get_settings().OTP_RESEND_COOLDOWN_SECONDS + 2)
    db_session.commit()

    ok_resend = client.post("/api/auth/otp/resend", json={"challenge_id": challenge_id})
    assert ok_resend.status_code == 200
    assert len(captured["otps"]) == 2


# 14. Successful dashboard access
def test_14_successful_user_dashboard_access(client, second_client, create_user_and_admin, monkeypatch):
    user, _ = create_user_and_admin()
    captured = _capture_qr_and_otp(monkeypatch)
    _complete_full_login(client, second_client, user.email, "StrongPass!123", captured)

    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["email"] == user.email

    profile = client.get("/api/user/profile")
    assert profile.status_code == 200
    assert profile.json()["successful_logins"] == 1

    history = client.get("/api/user/login-history")
    assert history.status_code == 200
    assert history.json()["total"] >= 1

    # Update profile with CSRF token header
    csrf = client.cookies.get("csrf_token")
    upd = client.put(
        "/api/user/profile",
        json={"full_name": "Alice Updated", "mobile_number": "+15550001111"},
        headers={"X-CSRF-Token": csrf},
    )
    assert upd.status_code == 200
    assert upd.json()["full_name"] == "Alice Updated"


# 15. Unauthorized user dashboard access
def test_15_unauthorized_dashboard_access(client, second_client, create_user_and_admin, monkeypatch):
    # Unauthenticated access rejected
    assert client.get("/api/user/profile").status_code == 401
    assert client.get("/api/user/login-history").status_code == 401
    assert client.get("/api/admin/dashboard").status_code == 401

    # Regular user cannot access admin dashboard
    user, _ = create_user_and_admin()
    captured = _capture_qr_and_otp(monkeypatch)
    _complete_full_login(client, second_client, user.email, "StrongPass!123", captured)

    assert client.get("/api/admin/dashboard").status_code == 403
    assert client.get("/api/admin/users").status_code == 403


# 16. Administrator access
def test_16_administrator_access_and_user_management(client, second_client, create_user_and_admin, monkeypatch):
    user, admin = create_user_and_admin()
    captured = _capture_qr_and_otp(monkeypatch)

    # Normal user blocked from admin login portal
    denied = client.post(
        "/api/auth/login",
        json={"email": user.email, "password": "StrongPass!123", "portal": "admin"},
    )
    assert denied.status_code == 403

    # Admin completes full QR + OTP authentication
    _complete_full_login(client, second_client, admin.email, "AdminPass!123", captured, portal="admin")

    dash = client.get("/api/admin/dashboard")
    assert dash.status_code == 200
    assert dash.json()["total_registered_users"] == 2

    users_res = client.get("/api/admin/users")
    assert users_res.status_code == 200
    assert users_res.json()["total"] == 2

    # Ensure sensitive hashes/OTPs are never exposed in admin APIs
    qr_records = client.get("/api/admin/qr-challenges")
    assert qr_records.status_code == 200
    assert qr_records.json()["total"] >= 1
    assert qr_records.json()["items"][0]["challenge_ref_prefix"].startswith("sha256:")

    otp_records = client.get("/api/admin/otp-records")
    assert otp_records.status_code == 200
    assert "otp_verifier" not in otp_records.text

    # Admin can deactivate a user account
    csrf = client.cookies.get("csrf_token")
    toggle = client.put(
        f"/api/admin/users/{user.id}/status",
        json={"is_active": False},
        headers={"X-CSRF-Token": csrf},
    )
    assert toggle.status_code == 200
    assert toggle.json()["is_active"] is False


# 17. User logout and session invalidation
def test_17_user_logout_and_session_invalidation(client, second_client, create_user_and_admin, db_session, monkeypatch):
    user, _ = create_user_and_admin()
    captured = _capture_qr_and_otp(monkeypatch)
    _complete_full_login(client, second_client, user.email, "StrongPass!123", captured)

    session_cookie_val = client.cookies.get("session_id")
    csrf = client.cookies.get("csrf_token")

    logout_res = client.post("/api/auth/logout", headers={"X-CSRF-Token": csrf})
    assert logout_res.status_code == 200

    # Session is gone & invalidated even if someone replays the old cookie
    assert client.get("/api/auth/me").status_code == 401
    second_client.cookies.set("session_id", session_cookie_val)
    assert second_client.get("/api/user/profile").status_code == 401

    logout_log = (
        db_session.query(AuthenticationLog)
        .filter(AuthenticationLog.user_id == user.id, AuthenticationLog.event_type == "LOGOUT")
        .first()
    )
    assert logout_log is not None


# 18. Forgot password via email OTP verification and password reset
def test_18_forgot_password_otp_and_reset_flow(client, create_user_and_admin, monkeypatch):
    user, _ = create_user_and_admin()
    reset_otps = []

    def _spy_send_reset(*, to_email: str, user_name: str, otp_code: str, expire_seconds: int) -> None:
        reset_otps.append({"to_email": to_email, "otp_code": otp_code})

    monkeypatch.setattr(email_module.email_service, "send_password_reset_email", _spy_send_reset)

    # Unknown email returns 404
    missing = client.post("/api/auth/forgot-password", json={"email": "nobody@example.edu", "portal": "user"})
    assert missing.status_code == 404

    # Request reset OTP for registered user
    req = client.post("/api/auth/forgot-password", json={"email": user.email, "portal": "user"})
    assert req.status_code == 200, req.text
    reset_id = req.json()["reset_id"]
    assert len(reset_otps) == 1
    otp_code = reset_otps[0]["otp_code"]

    # Wrong OTP fails
    wrong_otp = "000000" if otp_code != "000000" else "111111"
    bad_verify = client.post("/api/auth/forgot-password/verify-otp", json={"reset_id": reset_id, "otp_code": wrong_otp})
    assert bad_verify.status_code == 400

    # Valid OTP returns a single-use reset token
    good_verify = client.post("/api/auth/forgot-password/verify-otp", json={"reset_id": reset_id, "otp_code": otp_code})
    assert good_verify.status_code == 200, good_verify.text
    reset_token = good_verify.json()["reset_token"]
    assert good_verify.json()["verified"] is True

    # Reset password with new strong password
    reset_res = client.post(
        "/api/auth/forgot-password/reset",
        json={
            "reset_id": reset_id,
            "reset_token": reset_token,
            "new_password": "NewStrongPass!456",
            "confirm_password": "NewStrongPass!456",
        },
    )
    assert reset_res.status_code == 200, reset_res.text

    # Reusing the same reset token is blocked
    reuse_res = client.post(
        "/api/auth/forgot-password/reset",
        json={
            "reset_id": reset_id,
            "reset_token": reset_token,
            "new_password": "AnotherPass!789",
            "confirm_password": "AnotherPass!789",
        },
    )
    assert reuse_res.status_code == 409

    # Old password fails, new password succeeds
    old_login = client.post("/api/auth/login", json={"email": user.email, "password": "StrongPass!123", "portal": "user"})
    assert old_login.status_code == 401
    new_login = client.post("/api/auth/login", json={"email": user.email, "password": "NewStrongPass!456", "portal": "user"})
    assert new_login.status_code == 200
