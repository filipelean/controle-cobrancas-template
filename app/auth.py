import hashlib
import hmac
import os
import time
from fastapi import HTTPException, Request, status

SESSION_COOKIE_NAME = "app_session"
SESSION_TTL_SECONDS = 60 * 60 * 24 * 30  # 30 days


def get_admin_user() -> str:
    return os.environ.get("ADMIN_USER", "admin")


def get_admin_password() -> str:
    return os.environ.get("ADMIN_PASSWORD", "changeme")


def _get_secret() -> bytes:
    secret = os.environ.get("APP_SECRET", "dev-secret-change-in-prod")
    return secret.encode("utf-8")


def create_session_token(username: str) -> str:
    expires_at = int(time.time()) + SESSION_TTL_SECONDS
    payload = f"{username}:{expires_at}"
    sig = hmac.new(_get_secret(), payload.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{payload}:{sig}"


def verify_session_token(token: str | None) -> str | None:
    if not token:
        return None
    parts = token.split(":")
    if len(parts) != 3:
        return None
    username, expires_str, sig = parts
    try:
        expires_at = int(expires_str)
    except ValueError:
        return None
    if expires_at < int(time.time()):
        return None
    payload = f"{username}:{expires_str}"
    expected_sig = hmac.new(_get_secret(), payload.encode("utf-8"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected_sig):
        return None
    return username


def hash_password(password: str) -> str:
    salt = os.urandom(16).hex()
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 600000).hex()
    return f"pbkdf2_sha256$600000${salt}${digest}"


def check_password(password: str, stored: str) -> bool:
    if not stored.startswith("pbkdf2_sha256$"):
        return hmac.compare_digest(password, stored)
    try:
        _, iterations, salt, expected = stored.split("$")
        actual = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), int(iterations)).hex()
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


def verify_credentials(username: str, password: str) -> dict | None:
    from app.database import db_session

    uname = username.strip().lower()
    with db_session() as conn:
        row = conn.execute(
            "SELECT username, display_name, password, active FROM users WHERE lower(username) = ? AND active = 1",
            (uname,),
        ).fetchone()
        if row and check_password(password, row["password"]):
            if not row["password"].startswith("pbkdf2_sha256$"):
                conn.execute("UPDATE users SET password = ? WHERE username = ?", (hash_password(password), row["username"]))
            return {"username": row["username"], "display_name": row["display_name"]}

    user_ok = hmac.compare_digest(uname, get_admin_user().strip().lower())
    pass_ok = hmac.compare_digest(password, get_admin_password())
    if user_ok and pass_ok:
        return {"username": uname, "display_name": uname.capitalize()}
    return None


def require_auth(request: Request) -> str:
    token = request.cookies.get(SESSION_COOKIE_NAME)
    username = verify_session_token(token)
    if not username:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sessão expirada ou não autenticada.",
        )
    return username
