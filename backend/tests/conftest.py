"""Pytest fixtures for testing the FastAPI E-Authentication application."""

import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

TEST_DB_PATH = BACKEND_DIR / "test_qr_auth.db"
os.environ["APP_ENV"] = "test"
os.environ["DATABASE_URL"] = "sqlite:///:memory:"
os.environ["SECRET_KEY"] = "test-secret-key-for-automated-pytest-suite-32bytes"
os.environ["EMAIL_DEV_MODE"] = "True"
os.environ["RATE_LIMIT_ENABLED"] = "True"

from security.config import get_settings  # noqa: E402

get_settings.cache_clear()

from app.main import create_app  # noqa: E402
from database.session import Base, SessionLocal, engine  # noqa: E402
from models.entities import User  # noqa: E402
from security.passwords import hash_password  # noqa: E402
from security.rate_limit import rate_limiter  # noqa: E402


@pytest.fixture(autouse=True)
def reset_database_and_rate_limiter():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    rate_limiter.reset()
    yield
    Base.metadata.drop_all(bind=engine)


@pytest.fixture()
def db_session():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@pytest.fixture()
def app_instance():
    return create_app()


@pytest.fixture()
def client(app_instance):
    with TestClient(app_instance) as c:
        yield c


@pytest.fixture()
def second_client(app_instance):
    """Represents a second independent browser session / authorised scanning device."""
    with TestClient(app_instance) as c:
        yield c


@pytest.fixture()
def create_user_and_admin(db_session):
    def _create():
        user = User(
            full_name="Alice Student",
            email="alice@example.edu",
            mobile_number="+15551234567",
            password_hash=hash_password("StrongPass!123"),
            role="user",
            is_active=True,
            email_verified=True,
        )
        admin = User(
            full_name="Security Admin",
            email="admin@example.edu",
            mobile_number="+15559876543",
            password_hash=hash_password("AdminPass!123"),
            role="admin",
            is_active=True,
            email_verified=True,
        )
        db_session.add_all([user, admin])
        db_session.commit()
        db_session.refresh(user)
        db_session.refresh(admin)
        return user, admin

    return _create
