"""CLI utility to bootstrap an initial administrator account from environment variables."""

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from database.session import Base, SessionLocal, engine
import models.entities  # noqa: F401
from models.entities import User
from security.passwords import hash_password, validate_password_strength
from utils.sanitization import normalize_email, sanitize_text, validate_and_normalize_phone


def seed_admin() -> None:
    email = os.getenv("ADMIN_SEED_EMAIL", "").strip()
    password = os.getenv("ADMIN_SEED_PASSWORD", "").strip()
    full_name = os.getenv("ADMIN_SEED_NAME", "System Administrator").strip()
    mobile = os.getenv("ADMIN_SEED_MOBILE", "+10000000000").strip()

    if not email or not password:
        print("Error: Set ADMIN_SEED_EMAIL and ADMIN_SEED_PASSWORD environment variables before running seed.")
        sys.exit(1)

    ok_pw, msg_pw = validate_password_strength(password)
    if not ok_pw:
        print(f"Error: ADMIN_SEED_PASSWORD does not meet strength policy: {msg_pw}")
        sys.exit(1)

    ok_phone, clean_phone = validate_and_normalize_phone(mobile)
    if not ok_phone:
        print(f"Error: {clean_phone}")
        sys.exit(1)

    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        clean_email = normalize_email(email)
        existing = db.query(User).filter(User.email == clean_email).first()
        if existing:
            existing.role = "admin"
            existing.is_active = True
            existing.email_verified = True
            db.commit()
            print(f"Promoted existing user {clean_email} to admin.")
            return

        admin = User(
            full_name=sanitize_text(full_name, max_length=120),
            email=clean_email,
            mobile_number=clean_phone,
            password_hash=hash_password(password),
            role="admin",
            is_active=True,
            email_verified=True,
        )
        db.add(admin)
        db.commit()
        print(f"Created administrator account for {clean_email}.")
    finally:
        db.close()


if __name__ == "__main__":
    seed_admin()
