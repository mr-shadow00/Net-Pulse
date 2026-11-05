// server/auth.js
// Password login for the web UI. No extra dependencies.
// - Password is created on first visit (or fixed via the APP_PASSWORD env var).
// - Stored as a scrypt hash in DATA_DIR/auth.json (kept separate from db.json).
// - Login gives a signed, HttpOnly cookie that lasts 30 days.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { DATA_DIR } = require('./db');

const AUTH_FILE = path.join(DATA_DIR, 'auth.json');
const APP_PASSWORD = process.env.APP_PASSWORD || '';
const SESSION_DAYS = 30;
const COOKIE = 'netpulse_session';

function readAuth() {
  try { return JSON.parse(fs.readFileSync(AUTH_FILE, 'utf-8')); } catch (e) { return {}; }
}
function writeAuth(a) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = AUTH_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(a, null, 2));
  fs.renameSync(tmp, AUTH_FILE);
}
function secret() {
  const a = readAuth();
  if (!a.sessionSecret) {
    a.sessionSecret = crypto.randomBytes(32).toString('hex');
    writeAuth(a);
  }
  return a.sessionSecret;
}
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}
function configured() { return !!APP_PASSWORD || !!readAuth().passwordHash; }
function verify(pw) {
  if (APP_PASSWORD) return safeEqual(pw, APP_PASSWORD);
  const a = readAuth();
  if (!a.passwordHash) return false;
  const [salt, hash] = a.passwordHash.split(':');
  const test = crypto.scryptSync(pw, salt, 64);
  const real = Buffer.from(hash, 'hex');
  return real.length === test.length && crypto.timingSafeEqual(real, test);
}

function signSession() {
  const exp = Date.now() + SESSION_DAYS * 86400000;
  const sig = crypto.createHmac('sha256', secret()).update(String(exp)).digest('hex');
  return `${exp}.${sig}`;
}
function cookies(req) {
  const out = {};
  String(req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > -1) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function hasSession(req) {
  const t = cookies(req)[COOKIE];
  if (!t) return false;
  const [exp, sig] = t.split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const expected = crypto.createHmac('sha256', secret()).update(exp).digest('hex');
  return safeEqual(sig, expected);
}
function setCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=${signSession()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`);
}
function clearCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

// 10 failed logins per 15 minutes per IP
const fails = new Map();
function blocked(ip) {
  const r = fails.get(ip);
  if (!r) return false;
  if (Date.now() - r.first > 15 * 60000) { fails.delete(ip); return false; }
  return r.count >= 10;
}
function noteFail(ip) {
  const r = fails.get(ip);
  if (!r || Date.now() - r.first > 15 * 60000) fails.set(ip, { count: 1, first: Date.now() });
  else r.count++;
}

// Files the login page / installable app need without being logged in
const PUBLIC_PATHS = ['/login.html', '/manifest.json', '/sw.js', '/css/style.css'];

function install(app) {
  const router = express.Router();

  router.get('/status', (req, res) => {
    res.json({ configured: configured(), authed: hasSession(req), passwordFromEnv: !!APP_PASSWORD });
  });

  router.post('/setup', (req, res) => {
    if (configured()) return res.status(400).json({ error: 'Password is already set' });
    const pw = String((req.body && req.body.password) || '');
    if (pw.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
    const a = readAuth();
    a.passwordHash = hashPassword(pw);
    writeAuth(a);
    setCookie(res);
    res.json({ ok: true });
  });

  router.post('/login', (req, res) => {
    if (blocked(req.ip)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
    const pw = String((req.body && req.body.password) || '');
    if (!configured() || !verify(pw)) {
      noteFail(req.ip);
      return res.status(401).json({ error: 'Wrong password' });
    }
    fails.delete(req.ip);
    setCookie(res);
    res.json({ ok: true });
  });

  router.post('/logout', (req, res) => {
    clearCookie(res);
    res.json({ ok: true });
  });

  router.post('/password', (req, res) => {
    if (!hasSession(req)) return res.status(401).json({ error: 'Not logged in' });
    if (APP_PASSWORD) return res.status(400).json({ error: 'Password is set by the APP_PASSWORD environment variable' });
    const { currentPassword, newPassword } = req.body || {};
    if (!verify(String(currentPassword || ''))) return res.status(401).json({ error: 'Current password is wrong' });
    if (String(newPassword || '').length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters' });
    const a = readAuth();
    a.passwordHash = hashPassword(String(newPassword));
    a.sessionSecret = crypto.randomBytes(32).toString('hex'); // logs out other sessions
    writeAuth(a);
    setCookie(res);
    res.json({ ok: true });
  });

  app.use('/api/auth', router);

  // Gate: everything else needs a login. Pages redirect, API returns 401.
  app.use((req, res, next) => {
    if (req.path === '/api/health') return next();
    if (hasSession(req)) return next();
    if (PUBLIC_PATHS.includes(req.path) || req.path.startsWith('/icons/') || req.path.startsWith('/fonts/')) return next();
    if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'not_logged_in', message: 'Not logged in' });
    return res.redirect('/login.html');
  });
}

module.exports = { install, configured };
