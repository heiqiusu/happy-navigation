const HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "Pragma": "no-cache"
};
const SESSION_SECONDS = 8 * 60 * 60;
const COOKIE_NAME = "__Host-318_admin";

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...HEADERS, ...extra } });
}
function b64ToBytes(value) {
  const raw = atob(value);
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}
function bytesToB64(bytes) {
  let raw = "";
  for (const b of bytes) raw += String.fromCharCode(b);
  return btoa(raw);
}
function randomBytes(length) {
  const out = new Uint8Array(length);
  crypto.getRandomValues(out);
  return out;
}
async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
function constantTimeEqual(a, b) {
  const x = new TextEncoder().encode(String(a));
  const y = new TextEncoder().encode(String(b));
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}
function getCookie(request, name) {
  for (const part of (request.headers.get("Cookie") || "").split(";")) {
    const item = part.trim(), index = item.indexOf("=");
    if (index > 0 && item.slice(0, index) === name) return item.slice(index + 1);
  }
  return "";
}

async function validSession(request, env) {
  const session = getCookie(request, COOKIE_NAME);
  if (!session || !env.DB) return false;
  const hash = await sha256(session);
  const row = await env.DB.prepare(`SELECT s.expires_at FROM admin_sessions s
    JOIN admin_mfa m ON m.id=1 AND m.enabled=1
    WHERE s.token_hash=?`).bind(hash).first();
  return !!row && row.expires_at > Math.floor(Date.now() / 1000);
}
function cookie(value, maxAge) {
  return `${COOKIE_NAME}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;
}
function originAllowed(request) {
  const origin = request.headers.get("Origin");
  return !!origin && origin === new URL(request.url).origin;
}
async function adminTokenValid(value, env) {
  return !!env.ADMIN_TOKEN && constantTimeEqual(value || "", env.ADMIN_TOKEN);
}
function base32Encode(bytes) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0, output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { output += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits) output += alphabet[(value << (5 - bits)) & 31];
  return output;
}
function base32Decode(text) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0; const out = [];
  for (const char of text.toUpperCase().replace(/=+$/g, "")) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error("Invalid TOTP secret");
    value = (value << 5) | index; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}
async function totp(secret, step) {
  const key = await crypto.subtle.importKey("raw", base32Decode(secret),
    { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const counter = new Uint8Array(8); let n = BigInt(step);
  for (let i = 7; i >= 0; i--) { counter[i] = Number(n & 255n); n >>= 8n; }
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter));
  const offset = mac[mac.length - 1] & 15;
  const binary = ((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) |
    (mac[offset + 2] << 8) | mac[offset + 3];
  return String(binary % 1000000).padStart(6, "0");
}
async function matchingTotp(secret, code, now = Date.now()) {
  if (!/^\d{6}$/.test(String(code || ""))) return null;
  const current = Math.floor(now / 30000);
  for (const step of [current - 1, current, current + 1]) {
    if (constantTimeEqual(await totp(secret, step), code)) return step;
  }
  return null;
}
async function encryptionKey(env) {
  if (!env.MFA_ENCRYPTION_KEY) throw new Error("MFA_ENCRYPTION_KEY is not configured");
  const raw = b64ToBytes(env.MFA_ENCRYPTION_KEY);
  if (raw.length !== 32) throw new Error("MFA_ENCRYPTION_KEY must be a base64-encoded 32-byte key");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function encryptSecret(secret, env) {
  const iv = randomBytes(12), key = await encryptionKey(env);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(secret));
  return bytesToB64(iv) + "." + bytesToB64(new Uint8Array(encrypted));
}
async function decryptSecret(value, env) {
  const [ivText, dataText] = String(value).split(".");
  if (!ivText || !dataText) throw new Error("Invalid encrypted MFA secret");
  const key = await encryptionKey(env);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64ToBytes(ivText) }, key, b64ToBytes(dataText));
  return new TextDecoder().decode(plain);
}
async function rateLimit(request, env, action) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const key = await sha256(ip + "|" + (env.ADMIN_TOKEN || "missing") + "|" + action);
  const now = Math.floor(Date.now() / 1000);
  // One atomic upsert avoids concurrent requests racing past the attempt limit.
  const row = await env.DB.prepare(`
    INSERT INTO admin_auth_attempts (attempt_key,window_started_at,attempts)
    VALUES (?, ?, 1)
    ON CONFLICT(attempt_key) DO UPDATE SET
      window_started_at = CASE
        WHEN excluded.window_started_at - admin_auth_attempts.window_started_at >= 900
        THEN excluded.window_started_at
        ELSE admin_auth_attempts.window_started_at
      END,
      attempts = CASE
        WHEN excluded.window_started_at - admin_auth_attempts.window_started_at >= 900 THEN 1
        WHEN admin_auth_attempts.attempts < 8 THEN admin_auth_attempts.attempts + 1
        ELSE admin_auth_attempts.attempts
      END
    RETURNING attempts
  `).bind(key, now).first();
  return !!row && row.attempts <= 8;
}
async function issueSession(env, encryptedSecret, totpStep = null) {
  const token = bytesToB64(randomBytes(32)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const hash = await sha256(token), now = Math.floor(Date.now() / 1000);
  const statement = totpStep === null
    ? env.DB.prepare(`INSERT INTO admin_sessions (token_hash,expires_at,created_at,last_seen_at)
        SELECT ?,?,?,? WHERE EXISTS (
          SELECT 1 FROM admin_mfa WHERE id=1 AND enabled=1 AND encrypted_secret=?
        )`).bind(hash, now + SESSION_SECONDS, now, now, encryptedSecret)
    : env.DB.prepare(`INSERT INTO admin_sessions (token_hash,expires_at,created_at,last_seen_at)
        SELECT ?,?,?,? WHERE EXISTS (
          SELECT 1 FROM admin_mfa WHERE id=1 AND enabled=1 AND encrypted_secret=? AND last_totp_step=?
        )`).bind(hash, now + SESSION_SECONDS, now, now, encryptedSecret, totpStep);
  const result = await statement.run();
  if (result.meta.changes !== 1) return null;
  return token;
}
async function consumeRecoveryCode(env, code, encryptedSecret) {
  const normalized = String(code || "").replace(/[^a-f0-9]/gi, "").toLowerCase();
  if (!/^[a-f0-9]{24}$/.test(normalized)) return false;
  const hash = await sha256(normalized);
  const result = await env.DB.prepare(`UPDATE admin_recovery_codes SET used_at=?
    WHERE code_hash=? AND used_at IS NULL AND EXISTS (
      SELECT 1 FROM admin_mfa WHERE id=1 AND enabled=1 AND encrypted_secret=?
    )`).bind(Math.floor(Date.now() / 1000), hash, encryptedSecret).run();
  return result.meta.changes === 1;
}
async function handlePost({ request, env }) {
  if (!originAllowed(request)) return json({ error: "Invalid request origin" }, 403);
  if (!env.DB) return json({ error: "D1 database is not configured" }, 503);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const action = String(body.action || "");
  if (!["setup", "enable", "login", "logout", "status", "rotate_recovery", "rebind_setup"].includes(action)) return json({ error: "Unknown action" }, 400);
  if (action === "status") {
    const session = getCookie(request, COOKIE_NAME);
    if (!session) return json({ authenticated: false });
    const row = await env.DB.prepare(`SELECT s.expires_at FROM admin_sessions s
      JOIN admin_mfa m ON m.id=1 AND m.enabled=1
      WHERE s.token_hash=?`).bind(await sha256(session)).first();
    return json({ authenticated: !!row && row.expires_at > Math.floor(Date.now() / 1000) });
  }
  if (action === "logout") {
    const session = getCookie(request, COOKIE_NAME);
    if (session) await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash=?").bind(await sha256(session)).run();
    return json({ ok: true }, 200, { "Set-Cookie": cookie("", 0) });
  }
  if (action === "rebind_setup") {
    if (!await validSession(request, env)) return json({ error: "登录会话已失效" }, 401);
    if (!await rateLimit(request, env, "rebind")) return json({ error: "操作次数过多，请 15 分钟后再试" }, 429);
    if (!await adminTokenValid(body.adminToken, env)) return json({ error: "管理员密钥验证失败" }, 401);
    const row = await env.DB.prepare("SELECT enabled FROM admin_mfa WHERE id=1").first();
    if (!row) return json({ error: "尚未初始化 MFA，请使用首次绑定流程" }, 409);
    const secret = base32Encode(randomBytes(20));
    const encrypted = await encryptSecret(secret, env);
    const now = Math.floor(Date.now() / 1000);
    const currentSession = getCookie(request, COOKIE_NAME);
    const currentHash = await sha256(currentSession);
    await env.DB.batch([
      env.DB.prepare("UPDATE admin_mfa SET encrypted_secret=?,enabled=0,last_totp_step=NULL,updated_at=? WHERE id=1").bind(encrypted, now),
      env.DB.prepare("DELETE FROM admin_recovery_codes"),
      env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash<>?").bind(currentHash)
    ]);
    const issuer = "318km.com", label = encodeURIComponent(issuer + ":Administrator");
    const uri = "otpauth://totp/" + label + "?secret=" + secret + "&issuer=" + encodeURIComponent(issuer) + "&algorithm=SHA1&digits=6&period=30";
    return json({ setup: true, secret, otpauthUri: uri });
  }
  if (action === "rotate_recovery") {
    if (!await validSession(request, env)) return json({ error: "登录会话已失效" }, 401);
    if (!await rateLimit(request, env, "recovery")) return json({ error: "操作次数过多，请 15 分钟后再试" }, 429);
    if (!await adminTokenValid(body.adminToken, env)) return json({ error: "管理员密钥验证失败" }, 401);
    const now = Math.floor(Date.now() / 1000);
    const recovery = Array.from({ length: 10 }, () => Array.from(randomBytes(12), b => b.toString(16).padStart(2, "0")).join(""));
    const statements = [env.DB.prepare("DELETE FROM admin_recovery_codes")];
    for (const code of recovery) statements.push(env.DB.prepare("INSERT INTO admin_recovery_codes (code_hash,created_at) VALUES (?,?)").bind(await sha256(code), now));
    await env.DB.batch(statements);
    return json({ recoveryCodes: recovery });
  }
  if (action === "setup" || action === "enable") {
    if (!await adminTokenValid(body.adminToken, env)) return json({ error: "管理员密钥验证失败" }, 401);
    if (!await rateLimit(request, env, "setup")) return json({ error: "尝试次数过多，请 15 分钟后再试" }, 429);
    let row = await env.DB.prepare("SELECT encrypted_secret,enabled FROM admin_mfa WHERE id=1").first();
    if (row?.enabled) return json({ error: "MFA 已启用，请使用动态验证码登录" }, 409);
    if (action === "setup") {
      const secret = base32Encode(randomBytes(20)), encrypted = await encryptSecret(secret, env);
      const now = Math.floor(Date.now() / 1000);
      await env.DB.prepare("INSERT OR REPLACE INTO admin_mfa (id,encrypted_secret,enabled,created_at,updated_at) VALUES (1,?,0,COALESCE((SELECT created_at FROM admin_mfa WHERE id=1),?),?)")
        .bind(encrypted, now, now).run();
      const issuer = "318km.com", label = encodeURIComponent(issuer + ":Administrator");
      const uri = "otpauth://totp/" + label + "?secret=" + secret + "&issuer=" + encodeURIComponent(issuer) + "&algorithm=SHA1&digits=6&period=30";
      return json({ setup: true, secret, otpauthUri: uri, note: "可在 Google Authenticator 或 Microsoft Authenticator 中手动输入密钥。" });
    }
    row = await env.DB.prepare("SELECT encrypted_secret FROM admin_mfa WHERE id=1 AND enabled=0").first();
    if (!row) return json({ error: "请先生成绑定密钥" }, 400);
    const secret = await decryptSecret(row.encrypted_secret, env), step = await matchingTotp(secret, body.code);
    if (step === null) return json({ error: "动态验证码不正确" }, 401);
    const now = Math.floor(Date.now() / 1000);
    const recovery = Array.from({ length: 10 }, () => Array.from(randomBytes(12), b => b.toString(16).padStart(2, "0")).join(""));
    const enabledUpdate = await env.DB.prepare("UPDATE admin_mfa SET enabled=1,last_totp_step=?,updated_at=? WHERE id=1 AND enabled=0 AND encrypted_secret=?")
      .bind(step, now, row.encrypted_secret).run();
    if (enabledUpdate.meta.changes !== 1) return json({ error: "绑定状态已变化，请重新开始绑定" }, 409);
    const statements = [env.DB.prepare("DELETE FROM admin_recovery_codes")];
    for (const code of recovery) statements.push(env.DB.prepare("INSERT INTO admin_recovery_codes (code_hash,created_at) VALUES (?,?)").bind(await sha256(code), now));
    await env.DB.batch(statements);
    return json({ enabled: true, recoveryCodes: recovery });
  }
  if (!await rateLimit(request, env, "login")) return json({ error: "登录尝试过多，请 15 分钟后再试" }, 429);
  if (!await adminTokenValid(body.adminToken, env)) return json({ error: "管理员密钥验证失败" }, 401);
  const row = await env.DB.prepare("SELECT encrypted_secret,enabled,last_totp_step FROM admin_mfa WHERE id=1").first();
  if (!row?.enabled) return json({ error: "尚未启用 MFA，请先完成首次绑定" }, 403);
  const secret = await decryptSecret(row.encrypted_secret, env), step = await matchingTotp(secret, body.code);
  let accepted = false;
  if (step !== null) {
    const update = await env.DB.prepare("UPDATE admin_mfa SET last_totp_step=? WHERE id=1 AND enabled=1 AND encrypted_secret=? AND (last_totp_step IS NULL OR last_totp_step < ?)")
      .bind(step, row.encrypted_secret, step).run();
    accepted = update.meta.changes === 1;
  } else accepted = await consumeRecoveryCode(env, body.code, row.encrypted_secret);
  if (!accepted) return json({ error: "动态验证码或恢复码不正确，或验证码已使用" }, 401);
  const sessionToken = await issueSession(env, row.encrypted_secret, step);
  if (!sessionToken) return json({ error: "验证器状态已变化，请重新登录" }, 409);
  return json({ authenticated: true, expiresIn: SESSION_SECONDS }, 200, { "Set-Cookie": cookie(sessionToken, SESSION_SECONDS) });
}
export async function onRequest({ request, env }) {
  if (request.method === "POST") {
    try { return await handlePost({ request, env }); }
    catch (error) { return json({ error: error?.message || "认证服务暂时不可用" }, 503); }
  }
  if (request.method === "GET") {
    const session = getCookie(request, COOKIE_NAME);
    if (!session || !env.DB) return json({ authenticated: false }, 401);
    const now = Math.floor(Date.now() / 1000);
    const row = await env.DB.prepare(`SELECT s.expires_at FROM admin_sessions s
      JOIN admin_mfa m ON m.id=1 AND m.enabled=1
      WHERE s.token_hash=?`).bind(await sha256(session)).first();
    return row && row.expires_at > now ? json({ authenticated: true }) : json({ authenticated: false }, 401);
  }
  return json({ error: "Method not allowed" }, 405, { Allow: "GET, POST" });
}
