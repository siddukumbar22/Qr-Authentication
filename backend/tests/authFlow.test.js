import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import request from 'supertest';

// Configure isolated in-memory test environment before importing app modules
process.env.APP_ENV = 'test';
process.env.DATABASE_URL = 'sqlite:///:memory:';
process.env.SECRET_KEY = 'test-secret-key-for-automated-node-suite-32bytes';
process.env.EMAIL_DEV_MODE = 'true';
process.env.RATE_LIMIT_ENABLED = 'true';

const { getSettings, resetSettingsCache } = await import('../src/config/env.js');
resetSettingsCache();

const { closeDb, getDb, sqlBool } = await import('../src/db/index.js');
const { dropAllTables, ensureSchema } = await import('../src/db/schema.js');
const { createApp } = await import('../src/app.js');
const { hashPassword } = await import('../src/security/passwords.js');
const { rateLimiter } = await import('../src/security/rateLimit.js');
const { newUuid } = await import('../src/security/tokens.js');
const { emailService } = await import('../src/services/emailService.js');
const { qrService } = await import('../src/services/qrService.js');

const origRenderQr = qrService.renderQrPngBase64;
const origSendOtp = emailService.sendOtpEmail;
const origSendReset = emailService.sendPasswordResetEmail;

function extractCookieValue(setCookieHeaders, name) {
  if (!Array.isArray(setCookieHeaders)) return null;
  for (const header of setCookieHeaders) {
    if (header.startsWith(`${name}=`)) {
      return header.slice(name.length + 1).split(';')[0];
    }
  }
  return null;
}

function captureQrAndOtp() {
  const captured = { qrTokens: [], otps: [], resetOtps: [] };
  qrService.renderQrPngBase64 = async (payload) => {
    captured.qrTokens.push(payload);
    return origRenderQr(payload);
  };
  emailService.sendOtpEmail = async ({ toEmail, otpCode }) => {
    captured.otps.push({ to_email: toEmail, otp_code: otpCode });
  };
  emailService.sendPasswordResetEmail = async ({ toEmail, otpCode }) => {
    captured.resetOtps.push({ to_email: toEmail, otp_code: otpCode });
  };
  return captured;
}

async function createUserAndAdmin() {
  const db = getDb();
  const userId = newUuid();
  const adminId = newUuid();
  const now = new Date().toISOString();

  await db.execute(
    `INSERT INTO users
      (id, full_name, email, mobile_number, password_hash, role, is_active, email_verified, created_at)
     VALUES ($1, $2, $3, $4, $5, 'user', $6, $7, $8)`,
    [
      userId,
      'Alice Student',
      'alice@example.edu',
      '+15551234567',
      await hashPassword('StrongPass!123'),
      sqlBool(true),
      sqlBool(true),
      now,
    ],
  );

  await db.execute(
    `INSERT INTO users
      (id, full_name, email, mobile_number, password_hash, role, is_active, email_verified, created_at)
     VALUES ($1, $2, $3, $4, $5, 'admin', $6, $7, $8)`,
    [
      adminId,
      'Security Admin',
      'admin@example.edu',
      '+15559876543',
      await hashPassword('AdminPass!123'),
      sqlBool(true),
      sqlBool(true),
      now,
    ],
  );

  const user = await db.queryOne('SELECT * FROM users WHERE id = $1', [userId]);
  const admin = await db.queryOne('SELECT * FROM users WHERE id = $1', [adminId]);
  return { user, admin };
}

async function completeFullLogin(agent, scannerAgent, email, password, captured, portal = 'user') {
  const resLogin = await agent.post('/api/auth/login').send({ email, password, portal });
  assert.equal(resLogin.status, 200);

  const resQr = await agent.post('/api/auth/qr/generate');
  assert.equal(resQr.status, 200);
  const challengeId = resQr.body.challenge_id;
  const rawQrToken = captured.qrTokens[captured.qrTokens.length - 1];

  const resConfirm = await scannerAgent
    .post('/api/auth/qr/confirm')
    .send({ challenge_token: rawQrToken });
  assert.equal(resConfirm.status, 200);

  const resStatus = await agent.get(`/api/auth/qr/status/${challengeId}`);
  assert.equal(resStatus.status, 200);
  assert.equal(resStatus.body.status, 'verified');
  assert.equal(resStatus.body.otp_required, true);

  const otpCode = captured.otps[captured.otps.length - 1].otp_code;
  const resOtp = await agent.post('/api/auth/otp/verify').send({
    challenge_id: challengeId,
    otp_code: otpCode,
  });
  assert.equal(resOtp.status, 200);
  const csrfToken = extractCookieValue(resOtp.headers['set-cookie'], 'csrf_token');
  const sessionId = extractCookieValue(resOtp.headers['set-cookie'], 'session_id');
  return { challengeId, otpCode, resOtp, csrfToken, sessionId };
}

describe('E-QR & OTP Authentication Node.js REST API Auth & Security Suite', () => {
  let app;

  before(async () => {
    await ensureSchema();
    app = createApp();
  });

  beforeEach(async () => {
    await dropAllTables();
    await ensureSchema();
    rateLimiter.reset();
    qrService.renderQrPngBase64 = origRenderQr;
    emailService.sendOtpEmail = origSendOtp;
    emailService.sendPasswordResetEmail = origSendReset;
  });

  after(async () => {
    await closeDb();
  });

  it('01. Successful user registration with Argon2id hash', async () => {
    const resp = await request(app).post('/api/auth/register').send({
      full_name: 'John Doe',
      email: 'John.Doe@Example.com',
      mobile_number: '+1-555-234-5678',
      password: 'SecurePass!2026',
      confirm_password: 'SecurePass!2026',
    });
    assert.equal(resp.status, 201);
    assert.equal(resp.body.email, 'john.doe@example.com');

    const db = getDb();
    const user = await db.queryOne('SELECT * FROM users WHERE email = $1', ['john.doe@example.com']);
    assert.ok(user);
    assert.ok(user.password_hash.startsWith('$argon2id$'));
    assert.notEqual(user.password_hash, 'SecurePass!2026');
  });

  it('02. Duplicate email registration returns 409', async () => {
    const payload = {
      full_name: 'Jane Doe',
      email: 'jane@example.com',
      mobile_number: '+15551112222',
      password: 'SecurePass!2026',
      confirm_password: 'SecurePass!2026',
    };
    const first = await request(app).post('/api/auth/register').send(payload);
    assert.equal(first.status, 201);

    const dup = await request(app).post('/api/auth/register').send(payload);
    assert.equal(dup.status, 409);
    assert.match(dup.body.detail.toLowerCase(), /already exists/);
  });

  it('03. Successful QR generation (hashed in DB, opaque token, no session yet)', async () => {
    const { user } = await createUserAndAdmin();
    const captured = captureQrAndOtp();
    const agent = request.agent(app);

    const loginRes = await agent.post('/api/auth/login').send({
      email: user.email,
      password: 'StrongPass!123',
      portal: 'user',
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.body.requires_qr, true);

    const meUnauth = await agent.get('/api/auth/me');
    assert.equal(meUnauth.status, 401);

    const qrRes = await agent.post('/api/auth/qr/generate');
    assert.equal(qrRes.status, 200);
    assert.ok(qrRes.body.qr_image_base64.startsWith('data:image/png;base64,'));
    assert.equal(qrRes.body.expires_in_seconds, getSettings().QR_EXPIRE_SECONDS);
    assert.equal(qrRes.body.status, 'pending');

    const rawToken = captured.qrTokens[captured.qrTokens.length - 1];
    assert.ok(rawToken.startsWith('qra_'));
    const db = getDb();
    const dbChallenge = await db.queryOne('SELECT * FROM qr_challenges WHERE id = $1', [
      qrRes.body.challenge_id,
    ]);
    assert.ok(dbChallenge);
    assert.notEqual(dbChallenge.challenge_hash, rawToken);
  });

  it('04. Successful QR scanning across two independent browser sessions', async () => {
    const { user } = await createUserAndAdmin();
    const captured = captureQrAndOtp();
    const agent = request.agent(app);
    const scannerAgent = request.agent(app);

    await agent.post('/api/auth/login').send({ email: user.email, password: 'StrongPass!123' });
    const qrRes = await agent.post('/api/auth/qr/generate');
    const challengeId = qrRes.body.challenge_id;
    const rawToken = captured.qrTokens[captured.qrTokens.length - 1];

    const scanRes = await scannerAgent.post('/api/auth/qr/confirm').send({ challenge_token: rawToken });
    assert.equal(scanRes.status, 200);
    assert.equal(scanRes.body.status, 'verified');
    assert.equal(captured.otps.length, 1);

    const statusRes = await agent.get(`/api/auth/qr/status/${challengeId}`);
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.otp_required, true);
    assert.equal((await agent.get('/api/auth/me')).status, 401);
  });

  it('05. Invalid QR challenge returns 400 and 404', async () => {
    const res1 = await request(app)
      .post('/api/auth/qr/confirm')
      .send({ challenge_token: 'not-a-valid-qr-payload' });
    assert.equal(res1.status, 400);

    const res2 = await request(app)
      .post('/api/auth/qr/confirm')
      .send({ challenge_token: 'qra_nonexistent_token_value_1234567890' });
    assert.equal(res2.status, 404);
  });

  it('06. Expired QR challenge returns 410', async () => {
    const { user } = await createUserAndAdmin();
    const captured = captureQrAndOtp();
    const agent = request.agent(app);

    await agent.post('/api/auth/login').send({ email: user.email, password: 'StrongPass!123' });
    const qrRes = await agent.post('/api/auth/qr/generate');
    const challengeId = qrRes.body.challenge_id;
    const rawToken = captured.qrTokens[captured.qrTokens.length - 1];

    const db = getDb();
    const pastIso = new Date(Date.now() - 5000).toISOString();
    await db.execute('UPDATE qr_challenges SET expires_at = $1 WHERE id = $2', [pastIso, challengeId]);

    const scanRes = await request(app).post('/api/auth/qr/confirm').send({ challenge_token: rawToken });
    assert.equal(scanRes.status, 410);
    assert.match(scanRes.body.detail.toLowerCase(), /expired/);
  });

  it('07. Reused QR challenge blocks replay attacks with 409', async () => {
    const { user } = await createUserAndAdmin();
    const captured = captureQrAndOtp();
    const agent = request.agent(app);

    await agent.post('/api/auth/login').send({ email: user.email, password: 'StrongPass!123' });
    await agent.post('/api/auth/qr/generate');
    const rawToken = captured.qrTokens[captured.qrTokens.length - 1];

    const first = await request(app).post('/api/auth/qr/confirm').send({ challenge_token: rawToken });
    assert.equal(first.status, 200);

    const replay = await request(app).post('/api/auth/qr/confirm').send({ challenge_token: rawToken });
    assert.equal(replay.status, 409);
    assert.match(replay.body.detail.toLowerCase(), /already been used/);
  });

  it('08. Successful OTP verification sets HTTP-only session and CSRF cookies', async () => {
    const { user } = await createUserAndAdmin();
    const captured = captureQrAndOtp();
    const agent = request.agent(app);
    const scannerAgent = request.agent(app);

    const { challengeId, otpCode, resOtp, csrfToken, sessionId } = await completeFullLogin(
      agent,
      scannerAgent,
      user.email,
      'StrongPass!123',
      captured,
    );
    assert.equal(resOtp.body.authenticated, true);
    assert.ok(sessionId);
    assert.ok(csrfToken);

    const db = getDb();
    const otpRec = await db.queryOne('SELECT * FROM otp_verifications WHERE challenge_id = $1', [
      challengeId,
    ]);
    assert.ok(otpRec);
    assert.notEqual(otpRec.otp_verifier, otpCode);
    assert.ok(!otpRec.otp_verifier.includes(otpCode));
    assert.equal(Boolean(otpRec.is_verified), true);
  });

  it('09. Incorrect OTP decrements remaining attempts', async () => {
    const { user } = await createUserAndAdmin();
    const captured = captureQrAndOtp();
    const agent = request.agent(app);

    await agent.post('/api/auth/login').send({ email: user.email, password: 'StrongPass!123' });
    const qrRes = await agent.post('/api/auth/qr/generate');
    const challengeId = qrRes.body.challenge_id;
    await request(app)
      .post('/api/auth/qr/confirm')
      .send({ challenge_token: captured.qrTokens[captured.qrTokens.length - 1] });

    const realOtp = captured.otps[captured.otps.length - 1].otp_code;
    const wrongOtp = realOtp !== '000000' ? '000000' : '999999';

    const badRes = await agent
      .post('/api/auth/otp/verify')
      .send({ challenge_id: challengeId, otp_code: wrongOtp });
    assert.equal(badRes.status, 400);
    assert.match(badRes.body.detail.toLowerCase(), /attempt\(s\) remaining/);
  });

  it('10. Expired OTP returns 410', async () => {
    const { user } = await createUserAndAdmin();
    const captured = captureQrAndOtp();
    const agent = request.agent(app);

    await agent.post('/api/auth/login').send({ email: user.email, password: 'StrongPass!123' });
    const qrRes = await agent.post('/api/auth/qr/generate');
    const challengeId = qrRes.body.challenge_id;
    await request(app)
      .post('/api/auth/qr/confirm')
      .send({ challenge_token: captured.qrTokens[captured.qrTokens.length - 1] });
    const realOtp = captured.otps[captured.otps.length - 1].otp_code;

    const db = getDb();
    await db.execute('UPDATE otp_verifications SET expires_at = $1 WHERE challenge_id = $2', [
      new Date(Date.now() - 5000).toISOString(),
      challengeId,
    ]);

    const res = await agent
      .post('/api/auth/otp/verify')
      .send({ challenge_id: challengeId, otp_code: realOtp });
    assert.equal(res.status, 410);
    assert.match(res.body.detail.toLowerCase(), /expired/);
  });

  it('11. Reused OTP is blocked after completion', async () => {
    const { user } = await createUserAndAdmin();
    const captured = captureQrAndOtp();
    const agent = request.agent(app);
    const scannerAgent = request.agent(app);

    const { challengeId, otpCode } = await completeFullLogin(
      agent,
      scannerAgent,
      user.email,
      'StrongPass!123',
      captured,
    );

    const res = await agent
      .post('/api/auth/otp/verify')
      .send({ challenge_id: challengeId, otp_code: otpCode });
    assert.ok([401, 409].includes(res.status));
  });

  it('12. Maximum incorrect OTP attempts locks further verification until resend', async () => {
    const { user } = await createUserAndAdmin();
    const captured = captureQrAndOtp();
    const agent = request.agent(app);

    await agent.post('/api/auth/login').send({ email: user.email, password: 'StrongPass!123' });
    const qrRes = await agent.post('/api/auth/qr/generate');
    const challengeId = qrRes.body.challenge_id;
    await request(app)
      .post('/api/auth/qr/confirm')
      .send({ challenge_token: captured.qrTokens[captured.qrTokens.length - 1] });

    const realOtp = captured.otps[captured.otps.length - 1].otp_code;
    const wrongOtp = realOtp !== '111111' ? '111111' : '222222';
    const maxAttempts = getSettings().OTP_MAX_ATTEMPTS;

    for (let i = 0; i < maxAttempts; i += 1) {
      const r = await agent
        .post('/api/auth/otp/verify')
        .send({ challenge_id: challengeId, otp_code: wrongOtp });
      assert.equal(r.status, i < maxAttempts - 1 ? 400 : 429);
    }

    const lockedRes = await agent
      .post('/api/auth/otp/verify')
      .send({ challenge_id: challengeId, otp_code: realOtp });
    assert.equal(lockedRes.status, 429);
  });

  it('13. OTP resend enforces cooldown and succeeds after cooldown elapses', async () => {
    const { user } = await createUserAndAdmin();
    const captured = captureQrAndOtp();
    const agent = request.agent(app);

    await agent.post('/api/auth/login').send({ email: user.email, password: 'StrongPass!123' });
    const qrRes = await agent.post('/api/auth/qr/generate');
    const challengeId = qrRes.body.challenge_id;
    await request(app)
      .post('/api/auth/qr/confirm')
      .send({ challenge_token: captured.qrTokens[captured.qrTokens.length - 1] });

    const early = await agent.post('/api/auth/otp/resend').send({ challenge_id: challengeId });
    assert.equal(early.status, 429);
    assert.match(early.body.detail.toLowerCase(), /wait/);

    const db = getDb();
    const cooldownMs = (getSettings().OTP_RESEND_COOLDOWN_SECONDS + 2) * 1000;
    await db.execute('UPDATE otp_verifications SET last_sent_at = $1 WHERE challenge_id = $2', [
      new Date(Date.now() - cooldownMs).toISOString(),
      challengeId,
    ]);

    const okResend = await agent.post('/api/auth/otp/resend').send({ challenge_id: challengeId });
    assert.equal(okResend.status, 200);
    assert.equal(captured.otps.length, 2);
  });

  it('14. Successful user dashboard access and CSRF-protected profile update', async () => {
    const { user } = await createUserAndAdmin();
    const captured = captureQrAndOtp();
    const agent = request.agent(app);
    const scannerAgent = request.agent(app);

    const { csrfToken } = await completeFullLogin(
      agent,
      scannerAgent,
      user.email,
      'StrongPass!123',
      captured,
    );

    const me = await agent.get('/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.email, user.email);

    const profile = await agent.get('/api/user/profile');
    assert.equal(profile.status, 200);
    assert.equal(profile.body.successful_logins, 1);

    const history = await agent.get('/api/user/login-history');
    assert.equal(history.status, 200);
    assert.ok(history.body.total >= 1);

    const upd = await agent
      .put('/api/user/profile')
      .set('X-CSRF-Token', csrfToken)
      .send({ full_name: 'Alice Updated', mobile_number: '+15550001111' });
    assert.equal(upd.status, 200);
    assert.equal(upd.body.full_name, 'Alice Updated');
  });

  it('15. Unauthorized user and admin dashboard access rejected', async () => {
    assert.equal((await request(app).get('/api/user/profile')).status, 401);
    assert.equal((await request(app).get('/api/user/login-history')).status, 401);
    assert.equal((await request(app).get('/api/admin/dashboard')).status, 401);

    const { user } = await createUserAndAdmin();
    const captured = captureQrAndOtp();
    const agent = request.agent(app);
    const scannerAgent = request.agent(app);
    await completeFullLogin(agent, scannerAgent, user.email, 'StrongPass!123', captured);

    assert.equal((await agent.get('/api/admin/dashboard')).status, 403);
    assert.equal((await agent.get('/api/admin/users')).status, 403);
  });

  it('16. Administrator RBAC, audit views, and user status management', async () => {
    const { user, admin } = await createUserAndAdmin();
    const captured = captureQrAndOtp();
    const agent = request.agent(app);
    const scannerAgent = request.agent(app);

    const denied = await agent
      .post('/api/auth/login')
      .send({ email: user.email, password: 'StrongPass!123', portal: 'admin' });
    assert.equal(denied.status, 403);

    const { csrfToken } = await completeFullLogin(
      agent,
      scannerAgent,
      admin.email,
      'AdminPass!123',
      captured,
      'admin',
    );

    const dash = await agent.get('/api/admin/dashboard');
    assert.equal(dash.status, 200);
    assert.equal(dash.body.total_registered_users, 2);

    const usersRes = await agent.get('/api/admin/users');
    assert.equal(usersRes.status, 200);
    assert.equal(usersRes.body.total, 2);

    const qrRecords = await agent.get('/api/admin/qr-challenges');
    assert.equal(qrRecords.status, 200);
    assert.ok(qrRecords.body.total >= 1);
    assert.ok(qrRecords.body.items[0].challenge_ref_prefix.startsWith('sha256:'));

    const otpRecords = await agent.get('/api/admin/otp-records');
    assert.equal(otpRecords.status, 200);
    assert.ok(!JSON.stringify(otpRecords.body).includes('otp_verifier'));

    const toggle = await agent
      .put(`/api/admin/users/${user.id}/status`)
      .set('X-CSRF-Token', csrfToken)
      .send({ is_active: false });
    assert.equal(toggle.status, 200);
    assert.equal(toggle.body.is_active, false);
  });

  it('17. User logout invalidates session and blocks replayed cookie', async () => {
    const { user } = await createUserAndAdmin();
    const captured = captureQrAndOtp();
    const agent = request.agent(app);
    const scannerAgent = request.agent(app);

    const { csrfToken, sessionId } = await completeFullLogin(
      agent,
      scannerAgent,
      user.email,
      'StrongPass!123',
      captured,
    );

    const logoutRes = await agent.post('/api/auth/logout').set('X-CSRF-Token', csrfToken);
    assert.equal(logoutRes.status, 200);

    assert.equal((await agent.get('/api/auth/me')).status, 401);

    const replayProfile = await request(app)
      .get('/api/user/profile')
      .set('Cookie', `session_id=${sessionId}`);
    assert.equal(replayProfile.status, 401);

    const db = getDb();
    const logoutLog = await db.queryOne(
      "SELECT * FROM authentication_logs WHERE user_id = $1 AND event_type = 'LOGOUT'",
      [user.id],
    );
    assert.ok(logoutLog);
  });

  it('18. Forgot password email OTP verification and reset flow', async () => {
    const { user } = await createUserAndAdmin();
    const captured = captureQrAndOtp();

    const missing = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'nobody@example.edu', portal: 'user' });
    assert.equal(missing.status, 404);

    const req = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: user.email, portal: 'user' });
    assert.equal(req.status, 200);
    const resetId = req.body.reset_id;
    assert.equal(captured.resetOtps.length, 1);
    const otpCode = captured.resetOtps[0].otp_code;

    const wrongOtp = otpCode !== '000000' ? '000000' : '111111';
    const badVerify = await request(app)
      .post('/api/auth/forgot-password/verify-otp')
      .send({ reset_id: resetId, otp_code: wrongOtp });
    assert.equal(badVerify.status, 400);

    const goodVerify = await request(app)
      .post('/api/auth/forgot-password/verify-otp')
      .send({ reset_id: resetId, otp_code: otpCode });
    assert.equal(goodVerify.status, 200);
    assert.equal(goodVerify.body.verified, true);
    const resetToken = goodVerify.body.reset_token;

    const resetRes = await request(app).post('/api/auth/forgot-password/reset').send({
      reset_id: resetId,
      reset_token: resetToken,
      new_password: 'NewStrongPass!456',
      confirm_password: 'NewStrongPass!456',
    });
    assert.equal(resetRes.status, 200);

    const reuseRes = await request(app).post('/api/auth/forgot-password/reset').send({
      reset_id: resetId,
      reset_token: resetToken,
      new_password: 'AnotherPass!789',
      confirm_password: 'AnotherPass!789',
    });
    assert.equal(reuseRes.status, 409);

    const oldLogin = await request(app).post('/api/auth/login').send({
      email: user.email,
      password: 'StrongPass!123',
      portal: 'user',
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await request(app).post('/api/auth/login').send({
      email: user.email,
      password: 'NewStrongPass!456',
      portal: 'user',
    });
    assert.equal(newLogin.status, 200);
  });
});
