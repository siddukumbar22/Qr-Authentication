"""FastAPI application entry point with security headers, CORS, and API routers."""

from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from api.admin import router as admin_router
from api.auth import router as auth_router
from api.user import router as user_router
from database.session import Base, engine
import models.entities  # noqa: F401  Ensure all SQLAlchemy models are registered
from security.config import get_settings


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    if settings.APP_ENV.lower() in ("development", "test"):
        Base.metadata.create_all(bind=engine)
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.APP_NAME,
        description="Dual-Layer E-Authentication System using Cryptographic QR Challenges and Email OTP",
        version="1.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "X-CSRF-Token", "X-Pending-Transaction"],
    )

    @app.middleware("http")
    async def add_security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(self), microphone=(), geolocation=()"
        return response

    @app.get("/api/health", tags=["Health"])
    def health_check():
        return {"status": "ok", "service": settings.APP_NAME}

    app.include_router(auth_router)
    app.include_router(user_router)
    app.include_router(admin_router)
    return app


app = create_app()
