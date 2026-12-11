# E-QR & OTP Authentication

A full-stack cybersecurity authentication platform implementing **dual-layer identity verification**:
1. **Password Verification** (Argon2id)
2. **Single-Use Cryptographic QR Code Challenge** (120-second TTL, cross-device scannable)
3. **6-Digit Email One-Time Password (OTP)** (Node.js `crypto.randomInt`, salted HMAC verifier, SMTP delivery)

---

## Architecture & Tech Stack

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, Lucide React, `html5-qrcode`
- **Backend:** Node.js 24+, Express REST API, Zod, `nodemailer`, `qrcode`
- **Database:** PostgreSQL 16 (`pg`) or local SQLite (`node:sqlite` for local evaluation and isolated test runs)
- **Security Controls:**
  - **Argon2id** password hashing (`node:crypto.argon2`, PHC format)
  - Cryptographically random QR challenge tokens (`crypto.randomBytes`) stored **only as HMAC-SHA256 digests**
  - Atomic single-use QR consumption to prevent replay attacks
  - Cryptographically secure 6-digit OTPs (`crypto.randomInt`) stored **only as salted HMAC verifiers**
  - Attempt limits (max 5 wrong OTP attempts), 5-minute OTP expiration, and 30-second resend cooldown
  - **HTTP-only session cookies** + **Double-Submit CSRF (`X-CSRF-Token`)** protection
  - Sliding-window rate limiting on auth endpoints and security headers (`X-Frame-Options: DENY`, `nosniff`)
  - Role-based access control (`requireAdmin`) protecting all administrator routes

---

## Project Folder Structure

```
Qr-authentication/
├── backend/
│   ├── src/
│   │   ├── server.js                # HTTP server entry point & graceful shutdown
│   │   ├── app.js                   # Express app setup, CORS, security headers, REST routes
│   │   ├── config/env.js            # Environment configuration loader
│   │   ├── db/                      # Unified SQLite / PostgreSQL adapter & schema initializer
│   │   ├── middleware/              # Auth, CSRF, pending tx, rate limit, Zod validation
│   │   ├── routes/                  # REST API routers (authRoutes, userRoutes, adminRoutes)
│   │   ├── security/                # Argon2id passwords, HMAC tokens, rate limiter
│   │   ├── services/                # Auth, QR, OTP, Email (Nodemailer), Audit, Admin services
│   │   ├── utils/sanitization.js    # Input sanitization, phone/email normalization, UTC helpers
│   │   └── scripts/                 # Admin seed & SMTP test CLI scripts
│   ├── tests/authFlow.test.js       # 18 automated node:test + supertest security & flow tests
│   ├── package.json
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

## Quick Start (One-Command Local Run)

From the repository root:
```bash
npm run dev
```
This launches both servers concurrently:
- **Frontend (React + Vite):** `http://localhost:5173`
- **Backend (Express REST API):** `http://localhost:8000`

Or run a single-server local production build on `http://localhost:8000`:
```bash
npm run build
npm start
```

---

## Quick Start (Docker Compose with PostgreSQL)

1. Copy the environment template:
   ```bash
   cp .env.example .env
   ```
2. Update `SECRET_KEY` and your SMTP credentials (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`) inside `.env`.
3. Launch PostgreSQL, Node.js REST API, and the React frontend:
   ```bash
   docker compose up --build
   ```
4. Create an initial administrator account (reads credentials from env vars, never hardcoded):
   ```bash
   docker compose exec backend env ADMIN_SEED_EMAIL=admin@example.edu ADMIN_SEED_PASSWORD="StrongAdmin!2026" npm run seed
   ```
5. Open `http://localhost:5173`.

---

## Manual Local Setup (Windows / Linux / macOS)

### 1. Database Setup (PostgreSQL or SQLite)
Create a PostgreSQL database (e.g., `qr_auth_db`) and set `DATABASE_URL` in `backend/.env`:
```env
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/qr_auth_db
```
*(For quick local evaluation without PostgreSQL installed yet, set `DATABASE_URL=sqlite:///./dev_local.db`.)*

### 2. Backend Setup (Node.js 24+)
```bash
cd backend
npm install
npm run dev   # or npm start
```
The Express REST API runs at `http://localhost:8000`.

To create an admin account locally:
```powershell
# PowerShell:
$env:ADMIN_SEED_EMAIL="admin@example.edu"
$env:ADMIN_SEED_PASSWORD="StrongAdmin!2026"
npm run seed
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

- **Production / Live SMTP:** Set `EMAIL_DEV_MODE=false` and configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`, and `SMTP_USE_TLS=true` in `backend/.env`.
- **Development Testing Mode:** When `EMAIL_DEV_MODE=true` (and `APP_ENV=development`) without an `SMTP_HOST`, OTPs are **never** exposed in API responses or production logs; instead, the rendered HTML email is written locally to `backend/dev_outbox/latest_otp_email.html` so you can inspect the exact email template during local demos.

---

## Running Automated Tests

```bash
cd backend
npm test
```

The test suite verifies all 18 security and workflow scenarios: registration, duplicate email rejection, QR generation, cross-session QR scanning, invalid/expired/reused QR rejection, OTP verification, wrong/expired/reused OTP rejection, max OTP attempts lockout, resend cooldown, dashboard authorization, admin RBAC, logout session invalidation, and forgot-password OTP reset.
