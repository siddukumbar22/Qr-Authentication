# AegisQR — E-Authentication System Using QR Code and OTP

A full-stack cybersecurity authentication platform implementing **dual-layer identity verification**:
1. **Password Verification** (Argon2id)
2. **Single-Use Cryptographic QR Code Challenge** (120-second TTL, cross-device scannable)
3. **6-Digit Email One-Time Password (OTP)** (Python `secrets`, salted HMAC verifier, SMTP delivery)

---

## Architecture & Tech Stack

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, Lucide React, `html5-qrcode`
- **Backend:** Python 3.11+, FastAPI, Pydantic v2, SQLAlchemy 2.0, Alembic
- **Database:** PostgreSQL 16 (with Alembic migrations; SQLite supported for isolated test runs)
- **Security Controls:**
  - **Argon2id** password hashing (`argon2-cffi`)
  - Cryptographically random QR challenge tokens (`secrets.token_urlsafe`) stored **only as HMAC-SHA256 digests**
  - Atomic single-use QR consumption to prevent replay attacks
  - Cryptographically secure 6-digit OTPs (`secrets.randbelow`) stored **only as salted HMAC verifiers**
  - Attempt limits (max 5 wrong OTP attempts), 5-minute OTP expiration, and 30-second resend cooldown
  - **HTTP-only session cookies** + **Double-Submit CSRF (`X-CSRF-Token`)** protection
  - Sliding-window rate limiting on auth endpoints and security headers (`X-Frame-Options: DENY`, `nosniff`)
  - Role-based access control (`require_admin`) protecting all administrator routes

---

## Project Folder Structure

```
Qr-authentication/
├── backend/
│   ├── app/main.py                  # FastAPI entry point, CORS, security headers
│   ├── api/                         # Route handlers (auth.py, user.py, admin.py, deps.py)
│   ├── models/entities.py           # SQLAlchemy ORM tables
│   ├── schemas/                     # Pydantic request/response schemas
│   ├── services/                    # Auth, QR, OTP, Email, Audit, Admin business logic
│   ├── security/                    # Config, Argon2id, HMAC tokens, rate limiter
│   ├── database/session.py          # SQLAlchemy engine & session dependency
│   ├── migrations/                  # Alembic migrations for PostgreSQL
│   ├── utils/                       # Sanitization & admin seed utility
│   ├── tests/test_auth_flow.py      # 17 automated pytest security & flow tests
│   ├── requirements.txt
│   └── Dockerfile
├── frontend/
│   ├── src/
│   │   ├── assets/                  # Custom SVG hero cybersecurity illustration
│   │   ├── components/              # Navbar, Footer, OtpInputGroup, ProtectedRoute, StatusBadge
│   │   ├── context/AuthContext.tsx  # Session & pending QR/OTP challenge context
│   │   ├── hooks/useCountdown.ts
│   │   ├── layouts/                 # PublicLayout & DashboardLayout
│   │   ├── pages/                   # Landing, Register, Login, QrScanner, OtpVerify, Dashboards
│   │   ├── services/api.ts          # Typed fetch wrapper with CSRF & cookie credentials
│   │   └── styles/index.css
│   ├── package.json
│   └── Dockerfile
├── .env.example
├── docker-compose.yml
└── README.md
```

---

## Quick Start (Docker Compose with PostgreSQL)

1. Copy the environment template:
   ```bash
   cp .env.example .env
   ```
2. Update `SECRET_KEY` and your SMTP credentials (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`) inside `.env`.
3. Launch PostgreSQL, FastAPI, and the React frontend:
   ```bash
   docker compose up --build
   ```
4. Create an initial administrator account (reads credentials from env vars, never hardcoded):
   ```bash
   docker compose exec backend env ADMIN_SEED_EMAIL=admin@example.edu ADMIN_SEED_PASSWORD="StrongAdmin!2026" python -m utils.seed
   ```
5. Open `http://localhost:5173`.

---

## Manual Local Setup (Windows / Linux / macOS)

### 1. Database Setup (PostgreSQL)
Create a PostgreSQL database (e.g., `qr_auth_db`) and set `DATABASE_URL` in `backend/.env`:
```env
DATABASE_URL=postgresql+psycopg://postgres:postgres@localhost:5432/qr_auth_db
```
*(For quick local evaluation without PostgreSQL installed yet, you may temporarily set `DATABASE_URL=sqlite:///./dev_local.db`.)*

### 2. Backend Setup
```bash
cd backend
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

To create an admin account locally:
```bash
# PowerShell:
$env:ADMIN_SEED_EMAIL="admin@example.edu"
$env:ADMIN_SEED_PASSWORD="StrongAdmin!2026"
python -m utils.seed
```

### 3. Frontend Setup
```bash
cd frontend
npm install
npm run dev
```
The Vite dev server runs at `http://localhost:5173` and proxies `/api` requests to `http://127.0.0.1:8000`.

---

## SMTP Email Configuration & Development Mode

- **Production / Live SMTP:** Set `EMAIL_DEV_MODE=false` and configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`, and `SMTP_USE_TLS=true` in `.env`.
- **Development Testing Mode:** When `EMAIL_DEV_MODE=true` (and `APP_ENV=development`) without an `SMTP_HOST`, OTPs are **never** exposed in API responses or production logs; instead, the rendered HTML email is written locally to `backend/dev_outbox/latest_otp_email.html` so you can inspect the exact email template during local demos.

---

## Cross-Device QR & OTP Demonstration Flow

1. **Browser Session A:** Register at `/register`, then sign in at `/login` (or `/admin/login` for administrators).
2. **Browser Session A** displays the generated QR code with a **120-second** countdown timer.
3. **Browser Session B** (smartphone camera or a second incognito browser window): Open `/scanner`, allow camera access, and scan the QR code from Session A (or download and upload the QR PNG image if testing without a webcam).
4. **Browser Session B** confirms the QR challenge (`POST /api/auth/qr/confirm`), which atomically marks the challenge verified and emails a **6-digit OTP**.
5. **Browser Session A** detects the confirmation automatically and navigates to `/verify-otp`.
6. Enter the 6-digit OTP to receive an **HTTP-only session cookie** and access the User or Administrator Dashboard.

---

## Running Automated Tests

```bash
cd backend
.venv\Scripts\python.exe -m pytest -v tests/test_auth_flow.py
```

The test suite verifies all 17 security and workflow scenarios: registration, duplicate email rejection, QR generation, cross-session QR scanning, invalid/expired/reused QR rejection, OTP verification, wrong/expired/reused OTP rejection, max OTP attempts lockout, resend cooldown, dashboard authorization, admin RBAC, and logout session invalidation.
