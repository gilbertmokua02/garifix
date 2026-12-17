// Automek backend logic: one Durable Object ("Hub") that stores all data in SQLite,
// checks every change on the server, and pushes live updates to phones over WebSockets.
// This file has no Cloudflare-only imports so it can also be tested in Node.
import { makeVapid, sendPush } from "./push.js";

/*AREAS-START*/export const AREA_GROUPS=[["Kiambu","Thika",[["Thika Town CBD",-1.0388,37.0834],["Section 9",-1.0298,37.0744],["Blue Post / Chania",-1.0162,37.0924],["Makongeni",-1.0524,37.1014],["Kiandutu",-1.0569,37.0699],["Landless",-1.0659,37.0969],["Ngoingwa",-1.0162,37.0609],["Kiganjo",-1.0207,37.1104],["Thika Superhighway",-1.084,37.0564],["Witeithie",-1.1021,37.0475],["Gatuanyaga",-1.093,37.1463],["Gatundu",-1.0167,36.9056]]],["Kiambu","Juja and Ruiru",[["Juja",-1.1022,37.0144],["Ruiru",-1.1466,36.96],["Membley",-1.16,36.935],["Tatu City",-1.153,36.912],["Kamakis",-1.175,36.97],["Kahawa Sukari",-1.19,36.935],["Kahawa Wendani",-1.195,36.925],["Githurai 45",-1.205,36.915]]],["Kiambu","Kiambu Town and Ruaka",[["Kiambu Town",-1.1714,36.8356],["Ndenderu",-1.17,36.815],["Ruaka",-1.205,36.778],["Banana Hill",-1.178,36.776],["Karuri",-1.1735,36.765],["Githunguri",-1.058,36.776]]],["Kiambu","Kikuyu and Limuru",[["Kikuyu",-1.246,36.663],["Kinoo",-1.256,36.693],["Uthiru",-1.263,36.714],["Wangige",-1.218,36.712],["Limuru",-1.11,36.642]]],["Nairobi","CBD and Westlands",[["Nairobi CBD",-1.2864,36.8172],["Ngara",-1.273,36.824],["Parklands",-1.261,36.818],["Westlands",-1.2676,36.8108],["Kangemi",-1.265,36.747],["Muthaiga",-1.247,36.835],["Gigiri",-1.234,36.805],["Runda",-1.218,36.81]]],["Nairobi","Kilimani to Karen",[["Kileleshwa",-1.281,36.785],["Kilimani",-1.29,36.783],["Lavington",-1.278,36.77],["Hurlingham",-1.296,36.798],["Upper Hill",-1.299,36.815],["Kawangware",-1.285,36.75],["Dagoretti",-1.294,36.738],["Kibera",-1.313,36.787],["Langata",-1.34,36.757],["Karen",-1.319,36.707]]],["Nairobi","South and Industrial Area",[["South B",-1.308,36.835],["South C",-1.318,36.825],["Industrial Area",-1.306,36.85],["Mombasa Road",-1.318,36.865],["Embakasi",-1.32,36.9],["Pipeline",-1.313,36.899],["JKIA",-1.319,36.927]]],["Nairobi","Eastlands",[["Eastleigh",-1.274,36.847],["Pangani",-1.268,36.838],["Mathare",-1.26,36.858],["Kariobangi",-1.255,36.88],["Dandora",-1.248,36.9],["Buruburu",-1.286,36.875],["Donholm",-1.296,36.887],["Umoja",-1.284,36.898],["Kayole",-1.275,36.915],["Utawala",-1.285,36.96],["Ruai",-1.27,37.0],["Kamulu",-1.295,37.04]]],["Nairobi","Thika Road",[["Garden Estate",-1.235,36.85],["Thome",-1.217,36.873],["Roysambu",-1.218,36.887],["Kasarani",-1.222,36.898],["Zimmerman",-1.212,36.893],["Githurai 44",-1.203,36.908],["Kahawa West",-1.185,36.9]]],["Machakos","Syokimau to Athi River",[["Syokimau",-1.37,36.93],["Mlolongo",-1.39,36.94],["Athi River",-1.455,36.98],["Lukenya",-1.48,37.07],["Joska",-1.3,37.08],["Malaa",-1.31,37.13]]],["Machakos","Machakos Town",[["Machakos Town",-1.5177,37.2634],["Kathiani",-1.43,37.32],["Masii",-1.45,37.44],["Mwala",-1.35,37.45],["Konza",-1.73,37.14]]],["Machakos","Kangundo and Matuu",[["Kangundo",-1.3,37.35],["Tala",-1.265,37.32],["Matuu",-1.15,37.53]]]];/*AREAS-END*/
export const AREAS = AREA_GROUPS.flatMap(g => g[2].map(a => a[0]));
const AREA_LL = Object.fromEntries(AREA_GROUPS.flatMap(g => g[2].map(([n, lat, lng]) => [n, { lat, lng }])));
// same rule as the app: an expert's area counts if it is within the request's radius (straight line x 1.3 for roads)
const areaNear = (areas, area, radius) => { const q = AREA_LL[area]; return (areas || []).some(a => a === area || (q && AREA_LL[a] && Math.round(hav(AREA_LL[a], q) * 1.3) <= radius)); };
export const SERVICES = ["mechanic","towing","tyres","battery","electrical","mobile","body","wrap","tuning"];
export const SHOP_TYPES = ["parts","used","tyres","battery","oils","tuning","audio","paint","care","cars"];
export const QUOTE_SVC = ["wrap","tuning"];
const BUDGETS = ["u10","10-30","30-80","80+"], WHENS = ["week","month","asking"], WHERES = ["shop","me"];
const QUOTE_DAYS = 7;
const RADII = [5, 10, 20, 40];
const ETAS = [10, 20, 30, 45];
const ACTIVE = ["open","accepted","enroute","arrived","quoted","approved","completed","cashpending","disputed"];
const MIN = 60000;
const hav = (a, b) => { const R = 6371, t = x => x * Math.PI / 180, dLa = t(b.lat - a.lat), dLo = t(b.lng - a.lng); const h = Math.sin(dLa / 2) ** 2 + Math.cos(t(a.lat)) * Math.cos(t(b.lat)) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
const OTP_TTL = 10 * MIN, SESSION_TTL = 90 * 24 * 60 * MIN;

class ApiError extends Error {
  constructor(status, code, message, extra) { super(message); this.status = status; this.code = code; this.extra = extra || {}; }
}
const bad = (code, message, extra) => new ApiError(400, code, message, extra);

const str = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const longStr = (v, max) => String(v ?? "").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim().slice(0, max);
const intIn = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
const firstName = n => str(n, 60).split(" ")[0] || "Client";

export function normPhone(p) {
  let d = String(p ?? "").replace(/\D/g, "");
  if (d.startsWith("254")) d = d.slice(3); else if (d.startsWith("0")) d = d.slice(1);
  return /^[17]\d{8}$/.test(d) ? "254" + d : null;
}
const localFmt = p => { const d = String(p).slice(3); return d.replace(/(\d{3})(\d{3})(\d{3})/, "$1 $2 $3"); };

function cleanLoc(l, now) {
  if (!l || typeof l !== "object") return null;
  const lat = Number(l.lat), lng = Number(l.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -5 || lat > 5.5 || lng < 33.5 || lng > 42) return null;
  const out = { lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5, at: now };
  const acc = intIn(l.acc, 0, 100000); if (acc != null) out.acc = acc;
  return out;
}

const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
export function rand(bytes) { const a = new Uint8Array(bytes); crypto.getRandomValues(a); return hex(a); }
function digits(n) { const a = new Uint32Array(n); crypto.getRandomValues(a); return [...a].map(x => x % 10).join(""); }
function normAns(s) { return String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim().slice(0, 60); }
async function sha(s) { return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }

function b64(buf) { const a = new Uint8Array(buf); let s = ""; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); }
function unb64(s) { const bin = atob(s); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a; }

const JSONH = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: JSONH });

// jump-start requests also go to mechs, auto electricians and tow trucks (they carry jumper cables)
const JUMP_ALSO = ["mechanic", "mobile", "electrical", "towing"];
const canDo = (p, r) => (p.services || []).includes(r.service) || ((p.extra || []).length && r.custom) || (r.service === "battery" && /jump/i.test(String(r.problem || "")) && (p.services || []).some(s => JUMP_ALSO.includes(s)));

export class HubCore {
  // sql: { exec(query, ...binds) -> cursor with toArray() }
  // sockets: { list() -> [ws], accept(ws, attachment) }
  constructor(sql, env, sockets, fetchImpl, waitUntil) {
    this.sql = sql; this.env = env || {}; this.sockets = sockets; this.fetch_ = fetchImpl || ((...a) => fetch(...a));
    this.defer = waitUntil || (p => { this.pending = (this.pending || []).concat(p); });
    this.limits = new Map();
    this.migrate();
  }

  migrate() {
    this.sql.exec(`CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, phone TEXT UNIQUE NOT NULL, created INTEGER NOT NULL)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS profiles(uid TEXT PRIMARY KEY, data TEXT NOT NULL, role TEXT, updated INTEGER NOT NULL)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS sessions(th TEXT PRIMARY KEY, uid TEXT NOT NULL, exp INTEGER NOT NULL)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS otps(phone TEXT PRIMARY KEY, ch TEXT NOT NULL, exp INTEGER NOT NULL, tries INTEGER NOT NULL, sent_at INTEGER NOT NULL, hour_start INTEGER NOT NULL, sends INTEGER NOT NULL)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY, cid TEXT NOT NULL, pid TEXT, status TEXT NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL)`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS req_created ON requests(created)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS photos(id TEXT PRIMARY KEY, uid TEXT NOT NULL, type TEXT NOT NULL, b64 TEXT NOT NULL, created INTEGER NOT NULL)`);
    try { this.sql.exec(`ALTER TABLE photos ADD COLUMN private INTEGER NOT NULL DEFAULT 0`); } catch (e) { /* column exists */ }
    for (const c of ["pin TEXT", "pin_tries INTEGER NOT NULL DEFAULT 0", "pin_lock INTEGER NOT NULL DEFAULT 0", "sq TEXT", "sa TEXT", "sa_tries INTEGER NOT NULL DEFAULT 0", "sa_lock INTEGER NOT NULL DEFAULT 0", "pin_open INTEGER NOT NULL DEFAULT 0"]) { try { this.sql.exec(`ALTER TABLE users ADD COLUMN ${c}`); } catch (e) { /* exists */ } }
    this.sql.exec(`CREATE TABLE IF NOT EXISTS visits(day TEXT NOT NULL, kind TEXT NOT NULL, vid TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(day, kind, vid))`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS idem(k TEXT PRIMARY KEY, st INTEGER NOT NULL, body TEXT NOT NULL, at INTEGER NOT NULL)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS go_hits(day TEXT NOT NULL, src TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(day, src))`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS installs(vid TEXT PRIMARY KEY, uid TEXT, plat TEXT NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL, opens INTEGER NOT NULL DEFAULT 1)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS pin_reqs(phone TEXT PRIMARY KEY, created INTEGER NOT NULL)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS shop_reviews(sid TEXT NOT NULL, cid TEXT NOT NULL, stars INTEGER NOT NULL, text TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY(sid,cid))`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS shop_hits(sid TEXT NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(sid,day,kind))`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS push_subs(endpoint TEXT PRIMARY KEY, uid TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created INTEGER NOT NULL)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY, by TEXT NOT NULL, pid TEXT NOT NULL, job TEXT, reason TEXT NOT NULL, note TEXT, created INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0)`);
  }

  // ---------- small DB helpers
  q(query, ...b) { return this.sql.exec(query, ...b).toArray(); }
  one(query, ...b) { return this.q(query, ...b)[0] || null; }
  user(uid) { return this.one(`SELECT * FROM users WHERE id=?`, uid); }
  profile(uid) { const r = this.one(`SELECT data FROM profiles WHERE uid=?`, uid); return r ? JSON.parse(r.data) : null; }
  saveProfile(uid, p) { this.sql.exec(`INSERT INTO profiles(uid,data,role,updated) VALUES(?,?,?,?) ON CONFLICT(uid) DO UPDATE SET data=excluded.data, role=excluded.role, updated=excluded.updated`, uid, JSON.stringify(p), p.role || null, Date.now()); }
  getReq(id) { const r = this.one(`SELECT data FROM requests WHERE id=?`, id); return r ? JSON.parse(r.data) : null; }
  saveReq(r) { this.sql.exec(`INSERT INTO requests(id,cid,pid,status,data,created,updated) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET pid=excluded.pid, status=excluded.status, data=excluded.data, updated=excluded.updated`, r.id, r.cid, r.pid || null, r.status, JSON.stringify(r), r.createdAt, r.updatedAt); }
  isAdmin(uid) { const u = uid && this.user(uid); if (!u) return false; return String(this.env.ADMIN_PHONES || "").split(/[\s,]+/).map(normPhone).filter(Boolean).includes(u.phone); }

  limit(key, max, windowMs) {
    const now = Date.now(); const e = this.limits.get(key);
    if (!e || now - e.start > windowMs) { this.limits.set(key, { start: now, n: 1 }); return true; }
    if (e.n >= max) return false; e.n++; return true;
  }

  async auth(req, url) {
    const h = req.headers.get("authorization") || "";
    const tok = h.startsWith("Bearer ") ? h.slice(7).trim() : (url.searchParams.get("t") || "");
    if (!/^[a-f0-9]{48}$/.test(tok)) return null;
    const s = this.one(`SELECT uid, exp FROM sessions WHERE th=?`, await sha(tok));
    if (!s || s.exp < Date.now()) return null;
    return s.uid;
  }

  // ---------- HTTP entry
  async handle(req) {
    const idem = req.method === "POST" && req.headers.get("x-idem");
    if (!idem || !/^[A-Za-z0-9_-]{8,40}$/.test(idem)) return this.handle0(req);
    const k = await sha((req.headers.get("authorization") || "") + "|" + new URL(req.url).pathname + "|" + idem);
    const hit = this.one(`SELECT st, body FROM idem WHERE k=?`, k);
    if (hit) return new Response(hit.body, { status: hit.st, headers: JSONH });
    const res = await this.handle0(req);
    if (res.status < 500 && res.status !== 429 && res.status !== 401 && (res.headers.get("content-type") || "").includes("json")) {
      const now = Date.now(); this.sql.exec(`INSERT OR REPLACE INTO idem(k,st,body,at) VALUES(?,?,?,?)`, k, res.status, await res.clone().text(), now);
      if (Math.random() < 0.05) this.sql.exec(`DELETE FROM idem WHERE at<?`, now - 6 * 3600e3);
    }
    return res;
  }
  async handle0(req) {
    const url = new URL(req.url); const path = url.pathname; const m = req.method; if (url.hostname && url.hostname !== "localhost") this.otpHost = url.hostname;
    const ip = req.headers.get("cf-connecting-ip") || "local";
    try {
      if (path === "/api/health") return json({ ok: true, sms: this.smsMode() !== "none" });
      if (path === "/api/push/key" && m === "GET") return json({ key: (await this.vapid()).pub });
      if (path === "/api/go" && m === "GET") { const src = String(url.searchParams.get("from") || "link").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 24) || "link"; if (this.limit("go:" + ip + ":" + src, 20, 60 * MIN)) { const day = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10); this.sql.exec(`INSERT INTO go_hits(day,src,n) VALUES(?,?,1) ON CONFLICT(day,src) DO UPDATE SET n=n+1`, day, src); } return new Response(null, { status: 302, headers: { location: (url.searchParams.get("to") === "site" ? "/site/" : "/") + "?ref=" + src, "cache-control": "no-store" } }); }
      if (path === "/api/visit" && m === "POST") { if (this.limit("visit:" + ip, 60, 60 * MIN)) { const b = await this.body(req); this.visit(b); } return json({ ok: true }); }
      if (path === "/api/install" && m === "POST") { if (this.limit("inst:" + ip, 30, 60 * MIN)) { const b = await this.body(req); let u = null; try { u = await this.auth(req, url); } catch (e) {} this.install(b, u); } return json({ ok: true }); }
      if (path === "/api/otp/send" && m === "POST") return json(await this.otpSend(await this.body(req), ip));
      if (path === "/api/pin/check" && m === "POST") return json(this.pinCheck(await this.body(req), ip));
      if (path === "/api/pin/forgot" && m === "POST") return json(await this.pinForgot(await this.body(req), ip));
      if (path === "/api/pin/sms-reset" && m === "POST") return json(await this.pinSmsReset(await this.body(req), ip));
      if (path === "/api/pin/request" && m === "POST") return json(this.pinRequest(await this.body(req), ip));
      if (path === "/api/pin/login" && m === "POST") return json(await this.pinLogin(await this.body(req), ip));
      if (path === "/api/otp/verify" && m === "POST") return json(await this.otpVerify(await this.body(req), ip));
      const pm = path.match(/^\/api\/photo\/(p_[a-f0-9]{16})$/);
      if (pm && m === "GET") return this.photoGet(pm[1]);

      const uid = await this.auth(req, url);
      if (path === "/api/ws") {
        if (!uid) return json({ error: "signed_out", message: "Please sign in again." }, 401);
        if ((req.headers.get("upgrade") || "").toLowerCase() !== "websocket") return json({ error: "expected_websocket" }, 426);
        return this.sockets.accept(uid, () => this.payload(uid));
      }
      if (!uid) return json({ error: "signed_out", message: "Please sign in again." }, 401);
      if (!this.limit("u:" + uid, 240, MIN)) throw new ApiError(429, "slow_down", "Too many actions. Please wait a moment.");

      if (path === "/api/sync" && m === "GET") return json({ sync: this.payload(uid) });
      if (path === "/api/account/delete" && m === "POST") { this.accountDelete(uid); return json({ ok: true }); }
      if (path === "/api/logout" && m === "POST") { const h = req.headers.get("authorization") || ""; const tok = h.slice(7).trim(); this.sql.exec(`DELETE FROM sessions WHERE th=?`, await sha(tok)); return json({ ok: true }); }
      if (path === "/api/profile" && m === "POST") { const b = await this.body(req); const was = (this.profile(uid) || {}).role; this.profileSave(uid, b.data, b.mode === "set"); const p = this.profile(uid) || {}; if (p.role === "shop" && was !== "shop") this.notify(this.adminUids(), { title: "New shop joined", body: `${p.name || "A shop"} signed up. Check and verify them in Owner tools.`, tag: "newshop" });
      if (p.role === "provider" && was !== "provider") this.notify(this.adminUids(), { title: "New expert joined", body: `${p.name || "An expert"} signed up as an expert. They still need to send their ID.`, tag: "newfundi" }); return this.done(uid); }
      if (path === "/api/admin/add-shop" && m === "POST") { const b = await this.body(req); if (!this.isAdmin(uid)) throw new ApiError(403, "not_admin", "Only Automek admins can do that."); this.addShop(b); return this.done(uid); }
      if (path === "/api/shop/review" && m === "POST") { const b = await this.body(req); this.shopReview(uid, b); return this.done(uid); }
      if (path === "/api/shop/hit" && m === "POST") { const b = await this.body(req); this.shopHit(uid, b); return json({ ok: true }); }
      if (path === "/api/admin/add-fundi" && m === "POST") { const b = await this.body(req); if (!this.isAdmin(uid)) throw new ApiError(403, "not_admin", "Only Automek admins can do that."); this.addFundi(b); return this.done(uid); }
      if (path === "/api/admin/fee" && m === "POST") { const b = await this.body(req); this.adminFee(uid, b); return this.done(uid); }
      if (path === "/api/admin/paid" && m === "POST") { const b = await this.body(req); this.adminPaid(uid, b); return this.done(uid); }
      if (path === "/api/admin/verify" && m === "POST") { const b = await this.body(req); this.adminVerify(uid, b); return this.done(uid); }
      if (path === "/api/quote" && m === "POST") { const b = await this.body(req); this.quoteSend(uid, b); return this.done(uid); }
      if (path === "/api/quote/accept" && m === "POST") { const b = await this.body(req); this.quoteAccept(uid, b); return this.done(uid); }
      if (path === "/api/requests" && m === "POST") { const b = await this.body(req); const id = this.reqCreate(uid, b.data); return this.done(uid, { id }); }
      const rm = path.match(/^\/api\/requests\/(r_[a-f0-9]{16})$/);
      if (rm && m === "POST") { const b = await this.body(req); this.reqUpdate(uid, rm[1], b.data || {}); return this.done(uid); }
      if (path === "/api/photo" && m === "POST") return json(await this.photoPut(uid, req, url.searchParams.get("private") === "1"));
      const pp = path.match(/^\/api\/private-photo\/(p_[a-f0-9]{16})$/);
      if (pp && m === "GET") return this.privatePhotoGet(uid, pp[1]);
      if (path === "/api/idv" && m === "POST") { const b = await this.body(req); this.idvSubmit(uid, b); return this.done(uid); }
      if (path === "/api/push/sub" && m === "POST") { this.pushSub(uid, await this.body(req)); return json({ ok: true }); }
      if (path === "/api/push/unsub" && m === "POST") { const b = await this.body(req); this.sql.exec(`DELETE FROM push_subs WHERE endpoint=? AND uid=?`, String(b.endpoint || ""), uid); return json({ ok: true }); }
      if (path === "/api/push/test" && m === "POST") { this.notify([uid], { title: "Automek alerts are on", body: "You'll get job updates here, even when the app is closed.", tag: "test" }); return json({ ok: true }); }
      if (path === "/api/report" && m === "POST") { const b = await this.body(req); this.reportCreate(uid, b); return this.done(uid); }
      if (path === "/api/pin/secret" && m === "POST") { const b = await this.body(req); const u = this.user(uid); const [q, a] = this.sqCheck(b); this.sql.exec(`UPDATE users SET sq=?, sa=? WHERE id=?`, q, await this.saHash(u.phone, a), uid); return this.done(uid); }
      if (path === "/api/admin/pin-dismiss" && m === "POST") { const b = await this.body(req); if (!this.isAdmin(uid)) throw new ApiError(403, "not_admin", "Only Automek admins can do that."); this.sql.exec(`DELETE FROM pin_reqs WHERE phone=?`, normPhone(b.phone) || ""); return this.done(uid); }
      if (path === "/api/admin/pin-reset" && m === "POST") { const b = await this.body(req); if (!this.isAdmin(uid)) throw new ApiError(403, "not_admin", "Only Automek admins can do that."); const ph = normPhone(b.phone); const u = ph && this.one(`SELECT id FROM users WHERE phone=?`, ph); if (!u) throw bad("no_user", "No account uses that number."); this.sql.exec(`UPDATE users SET pin=NULL, pin_tries=0, pin_lock=0, pin_open=1 WHERE id=?`, u.id); this.sql.exec(`DELETE FROM pin_reqs WHERE phone=?`, ph); this.sql.exec(`DELETE FROM sessions WHERE uid=?`, u.id); return json({ ok: true }); }
      if (path === "/api/admin/report-done" && m === "POST") { const b = await this.body(req); if (!this.isAdmin(uid)) throw new ApiError(403, "not_admin", "Only Automek admins can do that."); this.sql.exec(`UPDATE reports SET done=1 WHERE id=?`, String(b.id || "")); return this.done(uid); }
      return json({ error: "not_found", message: "Not found." }, 404);
    } catch (e) {
      if (e instanceof ApiError) return json({ error: e.code, message: e.message, ...e.extra }, e.status);
      console.error(e);
      return json({ error: "server_error", message: "Something went wrong on our side. Please try again." }, 500);
    }
  }

  async body(req) {
    const len = Number(req.headers.get("content-length") || 0);
    if (len > 64 * 1024) throw bad("too_large", "That request is too large.");
    try { const t = await req.text(); if (t.length > 64 * 1024) throw 0; return JSON.parse(t || "{}") || {}; } catch (e) { throw bad("bad_json", "Could not read that request."); }
  }
  done(uid, extra) { this.broadcast(); return json({ ok: true, ...(extra || {}), sync: this.payload(uid) }); }

  // ---------- SMS codes
  smsMode() { const m = String(this.env.SMS_PROVIDER || "none").toLowerCase(); return ["africastalking", "sandbox"].includes(m) ? m : "none"; }
  testCode(phone) {
    for (const part of String(this.env.TEST_NUMBERS || "").split(/[\s,]+/)) {
      const [p, c] = part.split(":"); if (normPhone(p) === phone && /^\d{4}$/.test(c || "")) return c;
    }
    return null;
  }
  async sendSms(phone, text) {
    const mode = this.smsMode();
    const base = mode === "sandbox" ? "https://api.sandbox.africastalking.com" : "https://api.africastalking.com";
    const form = new URLSearchParams({ username: this.env.AT_USERNAME || "", to: "+" + phone, message: text });
    if (this.env.AT_SENDER_ID && mode !== "sandbox") form.set("from", this.env.AT_SENDER_ID);
    let ok = false; this.smsWhy = "";
    try {
      const r = await this.fetch_(base + "/version1/messaging", { method: "POST", headers: { apiKey: this.env.AT_API_KEY || "", Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body: form.toString() });
      const j = await r.json().catch(() => null);
      const rec = j && j.SMSMessageData && j.SMSMessageData.Recipients && j.SMSMessageData.Recipients[0];
      ok = r.ok && rec && (rec.status === "Success" || [100, 101, 102].includes(Number(rec.statusCode)));
      if (!ok) { console.error("SMS failed", r.status, JSON.stringify(j));
        const st = String((rec && rec.status) || (j && j.SMSMessageData && j.SMSMessageData.Message) || (typeof j === "string" ? j : "") || ""), sc = Number(rec && rec.statusCode);
        this.smsWhy = r.status === 401 || /authenticat|api ?key|username/i.test(st) ? "auth"
          : sc === 405 || /insufficient|balance/i.test(st) ? "balance"
          : /senderid|sender id/i.test(st) || sc === 404 ? "sender"
          : sc === 406 || /blacklist/i.test(st) ? "blocked"
          : sc === 403 || /invalidphone|invalid phone/i.test(st) ? "number"
          : (st ? "other:" + st.slice(0, 60) : "other:HTTP " + r.status); }
    } catch (e) { console.error("SMS error", e); this.smsWhy = "network"; }
    return ok;
  }
  async otpSend(b, ip) {
    const phone = normPhone(b.phone);
    if (!phone) throw bad("bad_phone", "Enter a Kenyan mobile number, e.g. 712 345 678.");
    if (!this.limit("ip-otp:" + ip, 20, 60 * MIN)) throw new ApiError(429, "too_many", "Too many codes requested. Try again later.");
    const now = Date.now(); const row = this.one(`SELECT * FROM otps WHERE phone=?`, phone);
    if (row && now - row.sent_at < 55000) throw new ApiError(429, "wait", "Please wait before asking for another code.", { retryIn: Math.ceil((55000 - (now - row.sent_at)) / 1000) });
    let hourStart = now, sends = 1;
    if (row && now - row.hour_start < 60 * MIN) { hourStart = row.hour_start; sends = row.sends + 1; if (row.sends >= 5) throw new ApiError(429, "too_many", "Too many codes for this number. Try again in an hour."); }
    const fixed = this.testCode(phone);
    const code = fixed || digits(4);
    if (!fixed) {
      if (this.smsMode() === "none") throw new ApiError(503, "sms_off", "SMS sign-in is not switched on yet. Please try again later.");
      const ok = await this.sendSms(phone, `Automek code: ${code}. It expires in 10 minutes. Never share this code with anyone.\n\n@${this.otpHost || "automek.pages.dev"} #${code}`);
      if (!ok) {
        const w = this.smsWhy || "";
        const msg = w === "balance" ? "We couldn't send the SMS: the Automek SMS account has no credit. (Owner: top up Africa's Talking.)"
          : w === "auth" ? "We couldn't send the SMS: the SMS settings are wrong. (Owner: check AT_USERNAME and AT_API_KEY in Cloudflare.)"
          : w === "sender" ? "We couldn't send the SMS: the sender name isn't approved. (Owner: remove AT_SENDER_ID in Cloudflare for now.)"
          : w === "blocked" ? "This number has blocked bulk SMS, so the code can't reach it. Try another number."
          : w === "number" ? "That number can't receive SMS. Check it and try again."
          : w === "network" ? "We couldn't reach the SMS service. Please try again in a minute."
          : "We couldn't send the SMS. Please try again. (" + w.replace(/^other:/, "") + ")";
        throw new ApiError(502, "sms_failed", msg);
      }
    }
    this.sql.exec(`INSERT INTO otps(phone,ch,exp,tries,sent_at,hour_start,sends) VALUES(?,?,?,?,?,?,?) ON CONFLICT(phone) DO UPDATE SET ch=excluded.ch, exp=excluded.exp, tries=0, sent_at=excluded.sent_at, hour_start=excluded.hour_start, sends=excluded.sends`,
      phone, await sha(phone + ":" + code + ":" + (this.env.CODE_PEPPER || "gf")), now + OTP_TTL, 0, now, hourStart, sends);
    return { ok: true, to: "+" + phone, resendIn: 60 };
  }
  // ---------- Phone + PIN sign-in
  pinCheck(b, ip) {
    const phone = normPhone(b.phone);
    if (!phone) throw bad("bad_phone", "Enter a Kenyan mobile number, e.g. 712 345 678.");
    if (!this.limit("ip-pinck:" + ip, 60, 60 * MIN)) throw new ApiError(429, "too_many", "Too many tries. Try again later.");
    const u = this.one(`SELECT id, pin, sq, pin_open FROM users WHERE phone=?`, phone);
    return { ok: true, has: !!(u && u.pin), q: (u && u.pin && u.sq) || "", locked: !!(u && this.pinLocked(u, phone)) };
  }
  async pinLogin(b, ip) {
    const phone = normPhone(b.phone); const pin = String(b.pin || "");
    if (!phone) throw bad("bad_phone", "Enter a Kenyan mobile number, e.g. 712 345 678.");
    if (!/^\d{4}$/.test(pin)) throw bad("bad_pin", "Enter your 4-digit PIN.");
    if (!this.limit("ip-pin:" + ip, 40, 60 * MIN)) throw new ApiError(429, "too_many", "Too many tries. Try again later.");
    const now = Date.now(); const pep = this.env.CODE_PEPPER || "gf";
    let u = this.one(`SELECT * FROM users WHERE phone=?`, phone);
    if (u && u.pin) {
      if (u.pin_lock > now) throw new ApiError(429, "locked", `Too many wrong PINs. Try again in ${Math.ceil((u.pin_lock - now) / MIN)} min, or ask customer care to reset it.`);
      const [salt] = u.pin.split(":");
      if (u.pin !== salt + ":" + await sha(salt + ":" + phone + ":" + pin + ":" + pep)) {
        const t = (u.pin_tries || 0) + 1;
        this.sql.exec(`UPDATE users SET pin_tries=?, pin_lock=? WHERE id=?`, t >= 5 ? 0 : t, t >= 5 ? now + 15 * MIN : 0, u.id);
        throw bad("wrong_pin", t >= 5 ? "Too many wrong PINs. Try again in 15 min, or ask customer care to reset it." : "That PIN is not right.", { triesLeft: Math.max(0, 5 - t) });
      }
      this.sql.exec(`UPDATE users SET pin_tries=0, pin_lock=0 WHERE id=?`, u.id);
    } else {
      if (u && this.pinLocked(u, phone)) throw new ApiError(403, "pin_setup_needed", "This number already has a Automek account from before PINs. Ask Automek customer care to set up your PIN.");
      if (/^(\d)\1{3}$/.test(pin) || pin === "1234") throw bad("weak_pin", "Choose a PIN that is harder to guess than " + pin + ".");
      if (!u) { u = { id: "u_" + rand(8), phone, created: now }; this.sql.exec(`INSERT INTO users(id,phone,created) VALUES(?,?,?)`, u.id, phone, now); }
      if (b.q || b.a) { const [q, a] = this.sqCheck(b); this.sql.exec(`UPDATE users SET sq=?, sa=? WHERE id=?`, q, await this.saHash(phone, a), u.id); }
      await this.setPin(u.id, phone, pin);
    }
    const token = rand(24);
    this.sql.exec(`INSERT INTO sessions(th,uid,exp) VALUES(?,?,?)`, await sha(token), u.id, now + SESSION_TTL);
    this.sql.exec(`DELETE FROM sessions WHERE exp<?`, now);
    return { ok: true, token, uid: u.id };
  }
  sqCheck(b) {
    const q = String(b.q || "").trim().slice(0, 80), a = normAns(b.a);
    if (!q) throw bad("no_question", "Choose a secret question.");
    if (a.length < 2) throw bad("short_answer", "Type an answer of at least 2 letters.");
    return [q, a];
  }
  async saHash(phone, a) { const salt = rand(8); return salt + ":" + await sha(salt + ":" + phone + ":" + a + ":" + (this.env.CODE_PEPPER || "gf")); }
  pinLocked(u, phone) { if (u.pin || u.pin_open) return false; if (String(this.env.ADMIN_PHONES || "").split(/[\s,]+/).map(normPhone).includes(phone)) return false; return !!this.profile(u.id); }
  async setPin(id, phone, pin) { const salt = rand(8); this.sql.exec(`UPDATE users SET pin=?, pin_tries=0, pin_lock=0, pin_open=0 WHERE id=?`, salt + ":" + await sha(salt + ":" + phone + ":" + pin + ":" + (this.env.CODE_PEPPER || "gf")), id); }
  async pinForgot(b, ip) {
    const phone = normPhone(b.phone); const pin = String(b.pin || ""); const a = normAns(b.a);
    if (!phone) throw bad("bad_phone", "Enter a Kenyan mobile number, e.g. 712 345 678.");
    if (!this.limit("ip-forgot:" + ip, 20, 60 * MIN)) throw new ApiError(429, "too_many", "Too many tries. Try again later.");
    const u = this.one(`SELECT * FROM users WHERE phone=?`, phone); const now = Date.now();
    if (!u || !u.sq || !u.sa) throw bad("no_question", "This account has no secret question. Ask Automek to reset your PIN.");
    if (u.sa_lock > now) throw new ApiError(429, "locked", `Too many wrong answers. Try again in ${Math.ceil((u.sa_lock - now) / MIN)} min, or ask Automek to reset your PIN.`);
    const [salt] = u.sa.split(":");
    if (u.sa !== salt + ":" + await sha(salt + ":" + phone + ":" + a + ":" + (this.env.CODE_PEPPER || "gf"))) {
      const t = (u.sa_tries || 0) + 1;
      this.sql.exec(`UPDATE users SET sa_tries=?, sa_lock=? WHERE id=?`, t >= 5 ? 0 : t, t >= 5 ? now + 60 * MIN : 0, u.id);
      throw bad("wrong_answer", t >= 5 ? "Too many wrong answers. Try again in 1 hour, or ask Automek to reset your PIN." : "That answer is not right.", { triesLeft: Math.max(0, 5 - t) });
    }
    if (!/^\d{4}$/.test(pin)) throw bad("bad_pin", "Enter a 4-digit PIN.");
    if (/^(\d)\1{3}$/.test(pin) || pin === "1234") throw bad("weak_pin", "Choose a PIN that is harder to guess than " + pin + ".");
    this.sql.exec(`UPDATE users SET sa_tries=0, sa_lock=0 WHERE id=?`, u.id);
    await this.setPin(u.id, phone, pin);
    this.sql.exec(`DELETE FROM pin_reqs WHERE phone=?`, phone);
    this.sql.exec(`DELETE FROM sessions WHERE uid=?`, u.id);
    const token = rand(24);
    this.sql.exec(`INSERT INTO sessions(th,uid,exp) VALUES(?,?,?)`, await sha(token), u.id, now + SESSION_TTL);
    return { ok: true, token, uid: u.id };
  }
  async pinSmsReset(b, ip) {
    const phone = normPhone(b.phone); const code = String(b.code || ""); const pin = String(b.pin || "");
    if (!phone || !/^\d{4}$/.test(code)) throw bad("bad_code", "Enter the 4-digit code from the SMS.");
    if (!this.limit("ip-verify:" + ip, 40, 60 * MIN)) throw new ApiError(429, "too_many", "Too many tries. Try again later.");
    const row = this.one(`SELECT * FROM otps WHERE phone=?`, phone); const now = Date.now();
    if (!row || row.exp < now) throw bad("expired", "That code has expired. Ask for a new one.");
    if (row.tries >= 5) throw bad("locked", "Too many wrong tries. Ask for a new code.");
    if (row.ch !== await sha(phone + ":" + code + ":" + (this.env.CODE_PEPPER || "gf"))) { this.sql.exec(`UPDATE otps SET tries=tries+1 WHERE phone=?`, phone); throw bad("wrong_code", "That code is not right.", { triesLeft: Math.max(0, 4 - row.tries) }); }
    if (!/^\d{4}$/.test(pin)) throw bad("bad_pin", "Enter a new 4-digit PIN.");
    if (/^(\d)\1{3}$/.test(pin) || pin === "1234") throw bad("weak_pin", "Choose a PIN that is harder to guess than " + pin + ".");
    this.sql.exec(`DELETE FROM otps WHERE phone=?`, phone);
    let u = this.one(`SELECT * FROM users WHERE phone=?`, phone);
    if (!u) { u = { id: "u_" + rand(8), phone, created: now }; this.sql.exec(`INSERT INTO users(id,phone,created) VALUES(?,?,?)`, u.id, phone, now); }
    await this.setPin(u.id, phone, pin);
    this.sql.exec(`DELETE FROM pin_reqs WHERE phone=?`, phone); this.sql.exec(`DELETE FROM sessions WHERE uid=?`, u.id);
    const token = rand(24);
    this.sql.exec(`INSERT INTO sessions(th,uid,exp) VALUES(?,?,?)`, await sha(token), u.id, now + SESSION_TTL);
    return { ok: true, token, uid: u.id };
  }
  adminUids() { const ph = String(this.env.ADMIN_PHONES || "").split(/[\s,]+/).map(normPhone).filter(Boolean); return ph.length ? this.q(`SELECT id FROM users WHERE phone IN (${ph.map(() => "?").join(",")})`, ...ph).map(r => r.id) : []; }
  addFundi(b) {
    const phone = normPhone(b.phone); if (!phone) throw bad("bad_phone", "Enter their Kenyan mobile number.");
    let u = this.one(`SELECT * FROM users WHERE phone=?`, phone); const now = Date.now();
    if (u) { const p = this.profile(u.id); if (p && p.role === "provider") throw bad("exists", "That number already has an expert account."); }
    else { u = { id: "u_" + rand(8), phone, created: now }; this.sql.exec(`INSERT INTO users(id,phone,created,pin_open) VALUES(?,?,?,1)`, u.id, phone, now); }
    this.profileSave(u.id, { role: "provider", name: b.name, services: b.services, areas: b.areas, workshop: b.workshop || "", extra: b.extra || [], callout: b.callout || 0, online: false }, true);
    const p = this.profile(u.id);
    if (!(p.services || []).length && !(p.extra || []).length) throw bad("incomplete", "Choose at least one service.");
    if (b.verified) { p.verified = true; p.idv = { status: "verified", at: now, note: "Checked in person by Automek" }; }
    p.addedBy = "admin"; this.saveProfile(u.id, p);
    return u.id;
  }
  addShop(b) {
    const phone = normPhone(b.phone); if (!phone) throw bad("bad_phone", "Enter the shop's Kenyan mobile number.");
    let u = this.one(`SELECT * FROM users WHERE phone=?`, phone); const now = Date.now();
    if (u) { const p = this.profile(u.id); if (p && p.role) throw bad("exists", "That number already has a Automek account."); }
    else { u = { id: "u_" + rand(8), phone, created: now }; this.sql.exec(`INSERT INTO users(id,phone,created,pin_open) VALUES(?,?,?,1)`, u.id, phone, now); }
    this.profileSave(u.id, { role: "shop", name: b.name, shopTypes: b.shopTypes, areas: b.areas, workshop: b.workshop || "", bio: b.bio || "" }, true);
    const p = this.profile(u.id); if (b.verified) p.verified = true; p.addedBy = "admin"; this.saveProfile(u.id, p);
    return u.id;
  }
  shopReview(uid, b) {
    const sp = this.profile(String(b.sid || "")); if (!sp || sp.role !== "shop") throw bad("not_found", "Shop not found.");
    if (b.sid === uid) throw bad("own", "You can't review your own shop.");
    const me = this.profile(uid); if (!me) throw bad("no_profile", "Set up your account first.");
    if (b.remove) { this.sql.exec(`DELETE FROM shop_reviews WHERE sid=? AND cid=?`, b.sid, uid); return; }
    const st = intIn(b.stars, 1, 5); if (!st) throw bad("bad_stars", "Choose 1 to 5 stars.");
    if (!this.limit("rev:" + uid, 20, 60 * MIN)) throw new ApiError(429, "too_many", "Too many reviews. Try again later.");
    this.sql.exec(`INSERT INTO shop_reviews(sid,cid,stars,text,at) VALUES(?,?,?,?,?) ON CONFLICT(sid,cid) DO UPDATE SET stars=excluded.stars, text=excluded.text, at=excluded.at`, b.sid, uid, st, longStr(b.text, 300), Date.now());
  }
  shopHit(uid, b) {
    const kind = ["view", "call", "wa", "map"].includes(b.kind) ? b.kind : null; const sid = String(b.sid || "");
    if (!kind || sid === uid) return; const sp = this.profile(sid); if (!sp || sp.role !== "shop") return;
    const day = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
    if (!this.limit(`hit:${uid}:${sid}:${kind}:${day}`, 1, 24 * 60 * MIN)) return;
    this.sql.exec(`INSERT INTO shop_hits(sid,day,kind,n) VALUES(?,?,?,1) ON CONFLICT(sid,day,kind) DO UPDATE SET n=n+1`, sid, day, kind);
  }
  viewShop(p, uid, admin) {
    const o = { id: p.uid, uid: p.uid, role: "shop", name: p.name || "", owner: p.owner || "", shopTypes: p.shopTypes || [], brands: p.brands || [], bio: p.bio || "", workshop: p.workshop || "", areas: p.areas || [], hours: p.hours || null, spot: p.spot || null, photos: p.photos || [], avatar: p.avatar || "", verified: !!p.verified, phone: p.phone, createdAt: p.createdAt || 0 };
    const rv = this.q(`SELECT r.stars, r.text, r.at, r.cid, pr.data FROM shop_reviews r LEFT JOIN profiles pr ON pr.uid=r.cid WHERE r.sid=? ORDER BY r.at DESC`, p.uid);
    o.rating = rv.length ? Math.round(rv.reduce((a, r) => a + r.stars, 0) / rv.length * 10) / 10 : 0; o.nrev = rv.length;
    o.reviews = rv.slice(0, 8).map(r => ({ stars: r.stars, text: r.text, at: r.at, name: ((r.data ? JSON.parse(r.data).name : "") || "Driver").split(" ")[0], mine: r.cid === uid }));
    const mine = rv.find(r => r.cid === uid); if (mine) o.myReview = { stars: mine.stars, text: mine.text };
    if (admin || p.uid === uid) { const since = new Date(Date.now() + 3 * 3600000 - 30 * 864e5).toISOString().slice(0, 10); const h = { view: 0, call: 0, wa: 0, map: 0 }; for (const r of this.q(`SELECT kind, SUM(n) AS n FROM shop_hits WHERE sid=? AND day>=? GROUP BY kind`, p.uid, since)) h[r.kind] = r.n; o.hits = h; }
    return o;
  }
  pinRequest(b, ip) {
    const phone = normPhone(b.phone);
    if (!phone) throw bad("bad_phone", "Enter a Kenyan mobile number, e.g. 712 345 678.");
    if (!this.limit("ip-pinreq:" + ip, 5, 60 * MIN)) throw new ApiError(429, "too_many", "Too many requests. Try again later.");
    if (this.one(`SELECT id FROM users WHERE phone=?`, phone)) { this.sql.exec(`INSERT INTO pin_reqs(phone,created) VALUES(?,?) ON CONFLICT(phone) DO UPDATE SET created=excluded.created`, phone, Date.now()); this.notify(this.adminUids(), { title: "PIN reset request", body: `0${phone.slice(3)} forgot their PIN. Call them, then reset it in Owner tools.`, tag: "pinreq" }); }
    return { ok: true };
  }
  async otpVerify(b, ip) {
    const phone = normPhone(b.phone); const code = String(b.code || "");
    if (!phone || !/^\d{4}$/.test(code)) throw bad("bad_code", "Enter the 4-digit code.");
    if (!this.limit("ip-verify:" + ip, 40, 60 * MIN)) throw new ApiError(429, "too_many", "Too many tries. Try again later.");
    const row = this.one(`SELECT * FROM otps WHERE phone=?`, phone); const now = Date.now();
    if (!row || row.exp < now) throw bad("expired", "That code has expired. Ask for a new one.");
    if (row.tries >= 5) throw bad("locked", "Too many wrong tries. Ask for a new code.");
    if (row.ch !== await sha(phone + ":" + code + ":" + (this.env.CODE_PEPPER || "gf"))) {
      this.sql.exec(`UPDATE otps SET tries=tries+1 WHERE phone=?`, phone);
      throw bad("wrong_code", "That code is not right.", { triesLeft: Math.max(0, 4 - row.tries) });
    }
    this.sql.exec(`DELETE FROM otps WHERE phone=?`, phone);
    let u = this.one(`SELECT * FROM users WHERE phone=?`, phone);
    if (!u) { u = { id: "u_" + rand(8), phone, created: now }; this.sql.exec(`INSERT INTO users(id,phone,created) VALUES(?,?,?)`, u.id, phone, now); }
    const token = rand(24);
    this.sql.exec(`INSERT INTO sessions(th,uid,exp) VALUES(?,?,?)`, await sha(token), u.id, now + SESSION_TTL);
    this.sql.exec(`DELETE FROM sessions WHERE exp<?`, now);
    return { ok: true, token, uid: u.id };
  }

  // ---------- push notifications
  async vapid() {
    if (this.vapid_) return this.vapid_;
    const row = this.one(`SELECT v FROM kv WHERE k='vapid'`);
    if (row) return (this.vapid_ = JSON.parse(row.v));
    const v = await makeVapid(); this.sql.exec(`INSERT OR IGNORE INTO kv(k,v) VALUES('vapid',?)`, JSON.stringify(v));
    return (this.vapid_ = JSON.parse(this.one(`SELECT v FROM kv WHERE k='vapid'`).v));
  }
  pushSub(uid, b) {
    const ep = String(b.endpoint || ""); let host = "";
    try { const u = new URL(ep); if (u.protocol !== "https:") throw 0; host = u.hostname; } catch (e) { throw bad("bad_sub", "Could not turn on alerts on this phone."); }
    const okHost = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com|android\.googleapis\.com|push\.test)$/.test(host);
    const k = b.keys || {};
    if (!okHost || ep.length > 800 || !/^[A-Za-z0-9_-]{80,100}$/.test(String(k.p256dh || "")) || !/^[A-Za-z0-9_-]{16,32}$/.test(String(k.auth || ""))) throw bad("bad_sub", "Could not turn on alerts on this phone.");
    this.sql.exec(`INSERT INTO push_subs(endpoint,uid,p256dh,auth,created) VALUES(?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET uid=excluded.uid, p256dh=excluded.p256dh, auth=excluded.auth`, ep, uid, k.p256dh, k.auth, Date.now());
    const mine = this.q(`SELECT endpoint FROM push_subs WHERE uid=? ORDER BY created DESC`, uid);
    for (const x of mine.slice(5)) this.sql.exec(`DELETE FROM push_subs WHERE endpoint=?`, x.endpoint);
  }
  notify(uids, msg) {
    if (!msg) return; const list = [...new Set(uids.filter(Boolean))]; if (!list.length) return;
    const subs = this.q(`SELECT endpoint,uid,p256dh,auth FROM push_subs WHERE uid IN (${list.map(() => "?").join(",")})`, ...list);
    if (!subs.length) return;
    const subject = "https://" + (this.otpHost || "automek.pages.dev");
    const run = (async () => {
      const v = await this.vapid();
      await Promise.allSettled(subs.map(async s => {
        try { const st = await sendPush(this.fetch_, v, s, msg, subject); if (st === 404 || st === 410) this.sql.exec(`DELETE FROM push_subs WHERE endpoint=?`, s.endpoint); }
        catch (e) { /* push service unreachable; try again next event */ }
      }));
    })();
    this.defer(run);
  }
  pushNewJob(r) {
    // live location counts only if shared in the last 30 minutes (experts who move around rely on it)
    const near = (p) => areaNear(p.areas, r.area, r.radius || 5) || (p.loc && r.loc && Date.now() - (p.loc.at || 0) <= 30 * MIN && hav(p.loc, r.loc) <= (r.radius || 5));
    const fundis = this.q(`SELECT uid, data FROM profiles WHERE role='provider'`).map(x => ({ ...JSON.parse(x.data), uid: x.uid }))
      .filter(p => p.uid !== r.cid && p.online && p.verified && !p.suspended && canDo(p, r) && near(p) && !this.unpaid(p));
    this.notify(fundis.map(p => p.uid), { title: "New job near you", body: `${r.problem} · ${r.area}`, tag: "job-" + r.id, job: r.id, alarm: true });
    if (!fundis.length) {
      // nobody online nearby: also tell verified experts nearby who are offline, so the driver isn't left waiting
      const off = this.q(`SELECT uid, data FROM profiles WHERE role='provider'`).map(x => ({ ...JSON.parse(x.data), uid: x.uid }))
        .filter(p => p.uid !== r.cid && !p.online && p.verified && !p.suspended && canDo(p, r) && areaNear(p.areas, r.area, r.radius || 5) && !this.unpaid(p));
      this.notify(off.map(p => p.uid), { title: "Someone near you needs help", body: `${r.problem} · ${r.area}. Tap to see it. Accepting puts you online.`, tag: "job-" + r.id, job: r.id, alarm: true });
    }
  }
  pushChange(prev, r) {
    if (prev === r.status) return;
    const f = String(r.pname || "Your expert").split(" ")[0], c = String(r.cname || "The driver").split(" ")[0];
    const toC = { accepted: [`${f} accepted your request`, "Expect a call now. Confirm the call so they can set off."], enroute: [`${f} is on the way`, r.eta ? `About ${r.eta} minutes. Track them live in the app.` : "Track them live in the app."],
      arrived: [`${f} has arrived`, "Check their face and plate, then give your job code."], quoted: ["Your quote is ready", "Approve it before any work starts."],
      completed: ["Work done", "Check your car, then pay."], open: ["Finding someone else", "Your request is back with experts nearby."] }[r.status];
    const toP = { approved: [`${c} approved your quote`, "You can start the work."], cashpending: [`${c} says they paid`, "Confirm the payment to close the job."],
      cancelled: [`${c} cancelled the job`, "No need to travel. Look out for the next one."] }[r.status];
    if (toC && prev !== undefined) this.notify([r.cid], { title: toC[0], body: toC[1], tag: "job-" + r.id, job: r.id });
    if (toP && r.pid) this.notify([r.pid], { title: toP[0], body: toP[1], tag: "job-" + r.id, job: r.id });
    if (r.status === "paid") { this.notify([r.cid], { title: "Payment confirmed", body: `Please rate ${f} so other drivers know.`, tag: "job-" + r.id, job: r.id }); this.notify([r.pid], { title: "Payment confirmed", body: "Nice work! The job is closed.", tag: "job-" + r.id, job: r.id }); }
  }

  // ---------- visitor statistics (anonymous: a random id per browser, no IP or personal data stored)
  visit(b) {
    const kind = ["app", "site"].includes(b.kind) ? b.kind : null; const vid = /^[a-z0-9]{8,32}$/.test(String(b.vid || "")) ? b.vid : null;
    if (!kind || !vid) return;
    const day = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10); // Nairobi date
    this.sql.exec(`INSERT INTO visits(day,kind,vid,n) VALUES(?,?,?,1) ON CONFLICT(day,kind,vid) DO UPDATE SET n=n+1`, day, kind, vid);
  }
  // ---------- free period reminders for experts and shops (drivers are always free)
  freeEnd(createdAt) { const d = new Date(createdAt); d.setUTCMonth(d.getUTCMonth() + 3); return d.getTime(); }
  freeWarn(now = Date.now()) {
    let sent = 0;
    for (const r of this.q(`SELECT uid, data FROM profiles WHERE role IN ('provider','shop')`)) {
      let p; try { p = JSON.parse(r.data); } catch (e) { continue; } if (!p.createdAt) continue;
      if ((p.paidUntil || 0) > this.freeEnd(p.createdAt)) continue;
      const end = this.freeEnd(p.createdAt), left = end - now, day = new Date(end + 3 * 3600e3).toISOString().slice(0, 10);
      const fmt = new Date(end + 3 * 3600e3).toLocaleDateString("en-KE", { day: "numeric", month: "short", timeZone: "UTC" });
      const step = left <= 0 ? null : left <= 864e5 ? "1" : left <= 14 * 864e5 ? "14" : null; if (!step) continue;
      const k = "fw" + step + ":" + r.uid; if (this.one(`SELECT v FROM kv WHERE k=?`, k)) continue;
      this.sql.exec(`INSERT INTO kv(k,v) VALUES(?,?)`, k, day);
      const fa = this.fee().amount, feeTxt = fa > 0 ? "the fee is KSh " + fa + " a month" : "a small monthly fee applies";
      this.notify([r.uid], step === "1" ? { title: "Your free months end tomorrow", body: "From " + fmt + " " + feeTxt + " to keep getting jobs. Open Automek for details." } : { title: "2 weeks left of your free months", body: "Automek is free for you until " + fmt + ". After that " + feeTxt + "." });
      sent++;
    }
    return sent;
  }
  install(b, uid) {
    const vid = /^[a-z0-9]{8,32}$/.test(String(b.vid || "")) ? b.vid : null; if (!vid) return;
    const plat = ["android", "iphone", "computer", "other"].includes(b.plat) ? b.plat : "other"; const now = Date.now();
    this.sql.exec(`INSERT INTO installs(vid,uid,plat,first,last,opens) VALUES(?,?,?,?,?,1) ON CONFLICT(vid) DO UPDATE SET last=excluded.last, opens=opens+1, plat=excluded.plat, uid=COALESCE(excluded.uid, installs.uid)`, vid, uid || null, plat, now, now);
  }
  billing() {
    return this.q(`SELECT p.uid, p.data, u.phone FROM profiles p JOIN users u ON u.id=p.uid WHERE p.role IN ('provider','shop')`).map(x => { const p = JSON.parse(x.data);
      return { uid: x.uid, name: p.name || "", role: p.role, phone: localFmt(x.phone), free: this.freeEnd(p.createdAt || Date.now()), paidUntil: p.paidUntil || 0, due: this.dueOf(p), unpaid: this.unpaid(p), last: (p.payLog || []).slice(-1)[0] || null }; })
      .sort((a, b) => a.due - b.due);
  }
  installList() {
    return this.q(`SELECT i.uid, i.plat, i.first, i.last, i.opens, u.phone, p.data FROM installs i LEFT JOIN users u ON u.id=i.uid LEFT JOIN profiles p ON p.uid=i.uid ORDER BY i.last DESC LIMIT 200`).map(r => { let d = {}; try { d = r.data ? JSON.parse(r.data) : {}; } catch (e) {}
      return { uid: r.uid || null, name: d.name || "", role: d.role || "", phone: r.phone ? localFmt(r.phone) : "", plat: r.plat, first: r.first, last: r.last, opens: r.opens }; });
  }
  stats() {
    const now = Date.now(), dayOf = t => new Date(t + 3 * 3600e3).toISOString().slice(0, 10);
    const days = Array.from({ length: 14 }, (_, i) => dayOf(now - (13 - i) * 864e5));
    const rows = this.q(`SELECT day, kind, COUNT(*) AS u, SUM(n) AS v FROM visits WHERE day>=? GROUP BY day, kind`, days[0]);
    const daily = days.map(d => { const g = k => rows.find(r => r.day === d && r.kind === k) || { u: 0, v: 0 }; return { day: d, app: g("app").u, site: g("site").u, views: g("app").v + g("site").v }; });
    const uniq = (from, kind) => this.one(`SELECT COUNT(DISTINCT vid) AS n FROM visits WHERE day>=?${kind ? " AND kind=?" : ""}`, ...(kind ? [from, kind] : [from])).n;
    const d7 = days[7], d30 = dayOf(now - 29 * 864e5);
    const cnt = (q, ...b) => this.one(q, ...b).n;
    return { daily, today: { app: daily[13].app, site: daily[13].site },
      week: { app: uniq(d7, "app"), site: uniq(d7, "site"), all: uniq(d7) }, month: { all: uniq(d30) },
      users: { total: cnt(`SELECT COUNT(*) AS n FROM users`), new7: cnt(`SELECT COUNT(*) AS n FROM users WHERE created>=?`, now - 7 * 864e5),
        clients: cnt(`SELECT COUNT(*) AS n FROM profiles WHERE role='customer'`), fundis: cnt(`SELECT COUNT(*) AS n FROM profiles WHERE role='provider'`), shops: cnt(`SELECT COUNT(*) AS n FROM profiles WHERE role='shop'`) },
      installs: { total: cnt(`SELECT COUNT(*) AS n FROM installs`), new7: cnt(`SELECT COUNT(*) AS n FROM installs WHERE first>=?`, now - 7 * 864e5), active7: cnt(`SELECT COUNT(*) AS n FROM installs WHERE last>=?`, now - 7 * 864e5), signedIn: cnt(`SELECT COUNT(DISTINCT uid) AS n FROM installs WHERE uid IS NOT NULL`) },
      sources: this.q(`SELECT src, SUM(n) AS n FROM go_hits WHERE day>=? GROUP BY src ORDER BY n DESC LIMIT 20`, d30),
      jobs: { week: cnt(`SELECT COUNT(*) AS n FROM requests WHERE created>=?`, now - 7 * 864e5), paid: cnt(`SELECT COUNT(*) AS n FROM requests WHERE status='paid'`), total: cnt(`SELECT COUNT(*) AS n FROM requests`) } };
  }

  // ---------- profiles
  ownedPhoto(uid, id) { return typeof id === "string" && /^p_[a-f0-9]{16}$/.test(id) && !!this.one(`SELECT id FROM photos WHERE id=? AND uid=?`, id, uid); }
  profileSave(uid, d, isSet) {
    if (!d || typeof d !== "object") throw bad("bad_profile", "Could not read the profile.");
    const old = this.profile(uid) || {}; const p = isSet ? { verified: !!old.verified, createdAt: old.createdAt, photos: old.photos, avatar: old.avatar, idv: old.idv, suspended: old.suspended, paidUntil: old.paidUntil } : { ...old };
    const now = Date.now(); const has = k => Object.prototype.hasOwnProperty.call(d, k);
    if (has("role")) { if (!["customer", "provider", "shop"].includes(d.role)) throw bad("bad_role", "Choose client, expert or shop."); p.role = d.role; }
    if (has("name")) p.name = str(d.name, 60);
    if (has("car")) p.car = str(d.car, 60);
    if (has("bio")) p.bio = longStr(d.bio, 300);
    if (has("workshop")) p.workshop = str(d.workshop, 80);
    if (has("plate")) { const v = str(d.plate, 12).toUpperCase(); if (v && !/^[A-Z0-9 ]{4,12}$/.test(v)) throw bad("bad_plate", "Enter a number plate with letters and numbers only."); p.plate = v; }
    if (has("years")) p.years = intIn(d.years, 0, 60) ?? "";
    if (has("services")) p.services = [...new Set((Array.isArray(d.services) ? d.services : []).filter(s => SERVICES.includes(s)))];
    if (has("extra")) { const seen = new Set(); p.extra = (Array.isArray(d.extra) ? d.extra : []).map(x => str(x, 30)).filter(x => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase())).slice(0, 15); }
    if (has("areas")) p.areas = [...new Set((Array.isArray(d.areas) ? d.areas : []).filter(a => AREAS.includes(a)))];
    if (has("callout")) p.callout = intIn(d.callout, 0, 5000) ?? 0;
    if (has("hours")) { const h = d.hours && typeof d.hours === "object" ? d.hours : {}; const tm = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null;
      const days = [...new Set((Array.isArray(h.days) ? h.days : []).filter(x => Number.isInteger(x) && x >= 0 && x <= 6))].sort();
      p.hours = { days, open: tm(h.open) || "08:00", close: tm(h.close) || "18:00", allDay: !!h.allDay, emergency: !!h.emergency }; }
    if (has("mpesa")) { const v = str(d.mpesa, 24); if (v && !/^[0-9 +]{5,16}$/.test(v)) throw bad("bad_mpesa", "Enter an M-Pesa phone number or Till number, digits only."); p.mpesa = v; }
    if (has("shopTypes")) p.shopTypes = [...new Set((Array.isArray(d.shopTypes) ? d.shopTypes : []).filter(t => SHOP_TYPES.includes(t)))];
    if (has("brands")) p.brands = (Array.isArray(d.brands) ? d.brands : String(d.brands || "").split(",")).map(x => str(x, 24)).filter(Boolean).slice(0, 12);
    if (has("owner")) p.owner = str(d.owner, 60);
    if (has("spot")) { const sp = d.spot; p.spot = sp && Number.isFinite(+sp.lat) && Number.isFinite(+sp.lng) && Math.abs(+sp.lat) <= 90 && Math.abs(+sp.lng) <= 180 ? { lat: +(+sp.lat).toFixed(5), lng: +(+sp.lng).toFixed(5) } : null; }
    if (has("online")) p.online = !!d.online;
    if (has("roam")) p.roam = !!d.roam;
    if (has("loc")) p.loc = d.loc ? cleanLoc(d.loc, now) : null;
    if (has("photos")) p.photos = (Array.isArray(d.photos) ? d.photos : []).map(x => x && x.id).filter(id => this.ownedPhoto(uid, id)).slice(0, 6).map(id => ({ id, at: ((old.photos || []).find(o => o.id === id) || {}).at || now }));
    if (has("avatar")) p.avatar = this.ownedPhoto(uid, d.avatar) ? d.avatar : "";
    if (!p.name) throw bad("bad_name", "Please enter your name.");
    if (!p.role) p.role = "customer";
    if (p.role === "shop") { p.online = false; if (!(p.shopTypes || []).length) throw bad("incomplete", "Choose what your shop sells."); if (!(p.areas || []).length) throw bad("incomplete", "Choose where your shop is."); }
    if (p.role === "provider" && p.online) {
      if (!old.online && this.unpaid(p)) throw new ApiError(402, "fee_due", this.payMsg());
      if (!((p.services || []).length || (p.extra || []).length) || (!(p.areas || []).length && !p.roam)) throw bad("incomplete", "Add your services and areas before going online.");
      if (old.suspended) throw new ApiError(403, "suspended", "Your account is paused while we review a report. Contact Automek customer care.");
      if (!old.verified) throw new ApiError(403, "not_verified", "Get verified first: upload your ID and a selfie in Account. We check it before you can take jobs.");
    }
    if (!p.online) p.loc = null;
    p.createdAt = p.createdAt || this.priorStart(uid) || now; p.verified = !!old.verified; p.idv = old.idv; p.suspended = !!old.suspended;
    // remove photos this person no longer uses
    const keep = new Set([...(p.photos || []).map(x => x.id), p.avatar, p.idv && p.idv.idPhoto, p.idv && p.idv.selfie].filter(Boolean));
    for (const id of new Set([...(old.photos || []).map(x => x.id), old.avatar].filter(Boolean))) {
      if (!keep.has(id)) this.sql.exec(`DELETE FROM photos WHERE id=? AND uid=?`, id, uid);
    }
    this.saveProfile(uid, p);
  }
  // ---------- monthly fee for experts and shops (drivers are free). Off until the admin sets an amount.
  fee() { try { const r = this.one(`SELECT v FROM kv WHERE k='fee'`); return r ? JSON.parse(r.v) : { amount: 0, till: "" }; } catch (e) { return { amount: 0, till: "" }; } }
  dueOf(p) { return Math.max(this.freeEnd(p.createdAt || Date.now()), p.paidUntil || 0); }
  unpaid(p, now = Date.now()) { return !!p && (p.role === "provider" || p.role === "shop") && this.fee().amount > 0 && now > this.dueOf(p) + 5 * 864e5; }
  payMsg() { const f = this.fee(); return `Your free months are over. Pay KSh ${f.amount} to ${f.till ? "Till " + f.till : "Automek"} to keep getting jobs, then call 0726 354 988.`; }
  adminFee(uid, b) {
    if (!this.isAdmin(uid)) throw new ApiError(403, "not_admin", "Only Automek admins can do that.");
    const amount = intIn(b.amount, 0, 100000) ?? 0, till = str(b.till, 20).replace(/[^0-9 ]/g, "").trim();
    this.sql.exec(`INSERT INTO kv(k,v) VALUES('fee',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`, JSON.stringify({ amount, till }));
  }
  adminPaid(uid, b) {
    if (!this.isAdmin(uid)) throw new ApiError(403, "not_admin", "Only Automek admins can do that.");
    const p = this.profile(b.uid); if (!p || !["provider", "shop"].includes(p.role)) throw bad("not_found", "Not found.");
    const months = [-1, 1, 3, 6, 12].includes(+b.months) ? +b.months : 0; if (!months) throw bad("bad_months", "Choose how many months.");
    const d = new Date(months > 0 ? Math.max(Date.now(), this.dueOf(p)) : (p.paidUntil || 0)); if (!d.getTime() && months < 0) return;
    d.setUTCMonth(d.getUTCMonth() + months); p.paidUntil = months < 0 && d.getTime() <= this.freeEnd(p.createdAt || 0) ? 0 : d.getTime();
    p.payLog = [...(p.payLog || []), { at: Date.now(), months }].slice(-24);
    this.saveProfile(b.uid, p);
  }
  adminVerify(uid, b) {
    if (!this.isAdmin(uid)) throw new ApiError(403, "not_admin", "Only Automek admins can do that.");
    const p = this.profile(b.uid); if (!p) throw bad("not_found", "Not found.");
    p.verified = !!b.verified;
    if (p.verified) { p.suspended = false; if (p.idv) p.idv = { ...p.idv, status: "verified", note: "", at: Date.now() }; if (p.role === "provider") p.online = true; }
    else { p.online = false; p.loc = null; if (b.reject && p.idv) p.idv = { ...p.idv, status: "rejected", note: longStr(b.note, 200) || "Please upload clearer photos.", at: Date.now() }; }
    this.saveProfile(b.uid, p);
    if (p.role === "provider") this.notify([b.uid], p.verified ? { title: "You are verified on Automek", body: "You are now online. New jobs near you will come as alerts, even when Automek is closed.", tag: "idv" }
      : b.reject ? { title: "Please send your ID again", body: p.idv && p.idv.note ? p.idv.note : "Please upload clearer photos.", tag: "idv" } : null);
  }
  idvSubmit(uid, b) {
    const p = this.profile(uid); if (!p || p.role !== "provider") throw bad("not_fundi", "Only experts can submit ID.");
    if (p.verified) throw bad("already", "You're already verified.");
    const own = id => typeof id === "string" && /^p_[a-f0-9]{16}$/.test(id) && !!this.one(`SELECT id FROM photos WHERE id=? AND uid=? AND private=1`, id, uid);
    if (!own(b.idPhoto) || !own(b.selfie)) throw bad("bad_photos", "Add both photos: your ID and a selfie holding it.");
    const idName = str(b.idName, 60); if (idName.length < 4) throw bad("bad_name", "Type your full name exactly as it is on your ID.");
    const old = p.idv || {};
    for (const id of [old.idPhoto, old.selfie]) if (id && id !== b.idPhoto && id !== b.selfie) this.sql.exec(`DELETE FROM photos WHERE id=? AND uid=?`, id, uid);
    p.idv = { status: "pending", idPhoto: b.idPhoto, selfie: b.selfie, idName, at: Date.now(), note: "" };
    this.saveProfile(uid, p);
    this.notify(this.adminUids(), { title: "ID to check", body: `${p.name || "An expert"} sent their ID. Open Owner tools to verify them.`, tag: "idv" });
  }
  reportCreate(uid, b) {
    const pid = String(b.pid || ""); const p = this.profile(pid); if (!p || p.role !== "provider" || pid === uid) throw bad("not_found", "Not found.");
    const reason = ["impostor", "theft", "unsafe", "overcharge", "noshow", "rude", "other"].includes(b.reason) ? b.reason : null; if (!reason) throw bad("bad_reason", "Choose what happened.");
    if (!this.limit("report:" + uid, 6, 60 * MIN)) throw new ApiError(429, "too_many", "Too many reports. Please contact customer care.");
    const jobId = /^r_[a-f0-9]{16}$/.test(String(b.job || "")) ? b.job : null;
    const job = jobId ? this.getReq(jobId) : null;
    const hadJob = job ? (job.cid === uid && job.pid === pid) : !!this.one(`SELECT id FROM requests WHERE cid=? AND pid=? LIMIT 1`, uid, pid);
    this.sql.exec(`INSERT INTO reports(id,by,pid,job,reason,note,created) VALUES(?,?,?,?,?,?,?)`, "rp_" + rand(8), uid, pid, jobId, reason, longStr(b.note, 300), Date.now());
    // serious reports from a real client of this fundi pause the fundi until an admin reviews
    if (hadJob && ["impostor", "theft", "unsafe"].includes(reason)) { p.suspended = true; p.online = false; p.loc = null; this.saveProfile(pid, p); }
    // "this isn't my expert": stop the job at once, no fee for the client
    if (job && job.cid === uid && reason === "impostor" && ["accepted", "enroute", "arrived", "quoted"].includes(job.status)) {
      Object.assign(job, { status: "cancelled", cancelReason: "impostor", noFee: true, updatedAt: Date.now() }); this.saveReq(job);
    }
  }

  // ---------- photos
  async photoPut(uid, req, priv) {
    const type = (req.headers.get("content-type") || "").split(";")[0].trim();
    if (!["image/jpeg", "image/png", "image/webp"].includes(type)) throw bad("bad_type", "Please upload a photo (JPG, PNG or WebP).");
    if (!this.limit("photo:" + uid, 30, 60 * MIN)) throw new ApiError(429, "too_many", "Too many uploads. Try again later.");
    const buf = await req.arrayBuffer();
    if (buf.byteLength < 100 || buf.byteLength > 1500 * 1024) throw bad("too_large", "That photo is too large. Try a smaller one.");
    const count = this.one(`SELECT COUNT(*) AS n FROM photos WHERE uid=?`, uid).n;
    if (count >= 40) throw bad("too_many_photos", "You have too many photos. Remove some first.");
    const id = "p_" + rand(8);
    this.sql.exec(`INSERT INTO photos(id,uid,type,b64,created,private) VALUES(?,?,?,?,?,?)`, id, uid, type, b64(buf), Date.now(), priv ? 1 : 0);
    return { ok: true, id };
  }
  photoGet(id) {
    const r = this.one(`SELECT type,b64 FROM photos WHERE id=? AND private=0`, id);
    if (!r) return new Response("Not found", { status: 404 });
    return new Response(unb64(r.b64), { headers: { "content-type": r.type, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } });
  }

  privatePhotoGet(uid, id) {
    const r = this.one(`SELECT uid,type,b64 FROM photos WHERE id=? AND private=1`, id);
    if (!r || (r.uid !== uid && !this.isAdmin(uid))) return new Response("Not found", { status: 404 });
    return new Response(unb64(r.b64), { headers: { "content-type": r.type, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  }

  // ---------- requests
  goneKey(phone) { let h = 2166136261; for (const c of "gf|" + phone) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return "gone:" + h.toString(36); }
  priorStart(uid) { const u = this.one(`SELECT phone FROM users WHERE id=?`, uid); const r = u && this.one(`SELECT v FROM kv WHERE k=?`, this.goneKey(u.phone)); return r ? +r.v || 0 : 0; }
  accountDelete(uid) {
    if (this.activeFor("cid", uid).length || this.activeFor("pid", uid).length) throw bad("active_job", "Finish or cancel your current job first, then delete your account.");
    const u = this.one(`SELECT phone FROM users WHERE id=?`, uid); const p = this.profile(uid) || {};
    if (u && p.createdAt && (p.role === "provider" || p.role === "shop")) this.sql.exec(`INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`, this.goneKey(u.phone), String(p.createdAt));
    for (const r of this.q(`SELECT id, cid, pid, data FROM requests WHERE cid=? OR pid=?`, uid, uid)) {
      let d; try { d = JSON.parse(r.data); } catch (e) { continue; }
      if (r.cid === uid) Object.assign(d, { cname: "Deleted user", cphone: "", car: "", carModel: "", landmark: "", note: "", photos: [], loc: null });
      if (r.pid === uid) Object.assign(d, { pname: "Deleted expert", pphone: "", pmpesa: "", pplate: "" });
      this.sql.exec(`UPDATE requests SET data=? WHERE id=?`, JSON.stringify(d), r.id);
    }
    for (const s of [`DELETE FROM profiles WHERE uid=?`, `DELETE FROM sessions WHERE uid=?`, `DELETE FROM push_subs WHERE uid=?`, `DELETE FROM photos WHERE uid=?`, `DELETE FROM shop_reviews WHERE cid=? OR sid=?`, `DELETE FROM shop_hits WHERE sid=?`, `DELETE FROM reports WHERE by=?`, `UPDATE installs SET uid=NULL WHERE uid=?`, `DELETE FROM kv WHERE k IN ('fw1:'||?, 'fw14:'||?)`, `DELETE FROM users WHERE id=?`]) {
      const n = (s.match(/\?/g) || []).length; this.sql.exec(s, ...Array(n).fill(uid));
    }
    if (u) { this.sql.exec(`DELETE FROM otps WHERE phone=?`, u.phone); this.sql.exec(`DELETE FROM pin_reqs WHERE phone=?`, u.phone); }
  }
  activeFor(field, uid) { return this.q(`SELECT data FROM requests WHERE ${field}=? AND status IN (${ACTIVE.map(() => "?").join(",")})`, uid, ...ACTIVE).map(r => JSON.parse(r.data)); }
  quoteCreate(uid, d) {
    const me = this.profile(uid); const u = this.user(uid);
    if (!me || !me.name) throw bad("no_profile", "Set up your account first.");
    if (!this.limit("req:" + uid, 10, 60 * MIN)) throw new ApiError(429, "too_many", "Too many requests. Please wait a while.");
    if (this.q(`SELECT data FROM requests WHERE cid=? AND status='open'`, uid).map(x => JSON.parse(x.data)).filter(r => r.kind === "quote").length >= 3) throw new ApiError(409, "too_many_quotes", "You already have 3 open quote requests. Close one first.");
    const items = [...new Set((Array.isArray(d.items) ? d.items : []).map(x => str(x, 50)).filter(Boolean))].slice(0, 8);
    if (!items.length) throw bad("bad_items", "Choose what you want done.");
    const carModel = str(d.carModel, 60); if (!carModel) throw bad("bad_car", "Add your car's make, model and year.");
    if (!AREAS.includes(d.area)) throw bad("bad_area", "Choose your area.");
    const where = WHERES.includes(d.where) ? d.where : "shop"; const now = Date.now();
    const r = { id: "r_" + rand(8), kind: "quote", cid: uid, cname: me.name, cphone: localFmt(u.phone), car: carModel, carModel, service: d.service, problem: items.join(", "), items, custom: false, area: d.area,
      landmark: where === "me" ? (str(d.landmark, 120) || d.area) : "Driver will bring the car", where, budget: BUDGETS.includes(d.budget) ? d.budget : "", when: WHENS.includes(d.when) ? d.when : "asking", note: longStr(d.note, 300),
      photos: (Array.isArray(d.photos) ? d.photos : []).filter(id => typeof id === "string" && !!this.one(`SELECT id FROM photos WHERE id=? AND uid=?`, id, uid)).slice(0, 3), radius: 40, quotes: [], status: "open", code: digits(4), createdAt: now, openedAt: now, updatedAt: now };
    this.saveReq(r);
    const fundis = this.q(`SELECT uid, data FROM profiles WHERE role='provider'`).map(x => ({ ...JSON.parse(x.data), uid: x.uid })).filter(p => p.uid !== uid && p.verified && !p.suspended && (p.services || []).includes(r.service));
    this.notify(fundis.map(p => p.uid), { title: "New quote request", body: `${r.problem} · ${r.carModel}`, tag: "job-" + r.id, job: r.id });
    return r.id;
  }
  quoteSend(uid, b) {
    const r = this.getReq(String(b.id || "")); if (!r || r.kind !== "quote") throw bad("not_found", "That request no longer exists.");
    if (r.status !== "open" || Date.now() - r.createdAt > QUOTE_DAYS * 24 * 60 * MIN) throw new ApiError(409, "closed", "This request is closed.");
    const me = this.profile(uid); if (!me || me.role !== "provider") throw new ApiError(403, "not_fundi", "Switch to work mode to send quotes.");
    if (!me.verified || me.suspended) throw new ApiError(403, "not_verified", "Only verified experts can send quotes.");
    if (!(me.services || []).includes(r.service)) throw bad("not_service", "This isn't one of your services.");
    if (b.withdraw) { r.quotes = (r.quotes || []).filter(q => q.pid !== uid); r.updatedAt = Date.now(); this.saveReq(r); return; }
    const price = intIn(b.price, 100, 5000000); if (!price) throw bad("bad_price", "Enter your price in KSh.");
    const days = intIn(b.days, 1, 90) || 1; const now = Date.now();
    const q = { pid: uid, pname: me.name, price, priceTo: intIn(b.priceTo, price, 5000000) || null, days, note: longStr(b.note, 200), at: now };
    const had = (r.quotes || []).some(x => x.pid === uid);
    r.quotes = [...(r.quotes || []).filter(x => x.pid !== uid), q].slice(-20); r.updatedAt = now; this.saveReq(r);
    if (!had) this.notify([r.cid], { title: "New quote", body: `${String(me.name).split(" ")[0]} quoted KSh ${price.toLocaleString("en-KE")} for ${r.problem}`, tag: "job-" + r.id, job: r.id });
  }
  quoteAccept(uid, b) {
    const r = this.getReq(String(b.id || "")); if (!r || r.kind !== "quote") throw bad("not_found", "That request no longer exists.");
    if (r.cid !== uid) throw new ApiError(403, "not_yours", "Only the driver can accept a quote.");
    if (r.status !== "open") throw new ApiError(409, "closed", "This request is no longer open.");
    const q = (r.quotes || []).find(x => x.pid === b.pid); if (!q) throw bad("no_quote", "That quote was withdrawn.");
    const me = this.profile(q.pid); const u = this.user(q.pid); if (!me || !me.verified || me.suspended) throw bad("unavailable", "That expert is not available any more.");
    const prev = r.status; const now = Date.now();
    Object.assign(r, { status: "accepted", pid: q.pid, pname: me.name, pphone: localFmt(u.phone), pmpesa: me.mpesa || localFmt(u.phone), pplate: me.plate || "", callF: false, callC: false, acceptedAt: now, eta: null, agreed: { price: q.price, priceTo: q.priceTo, days: q.days, note: q.note }, updatedAt: now });
    this.saveReq(r); this.pushChange(prev, r);
  }
  reqCreate(uid, d) {
    if (d && QUOTE_SVC.includes(d.service) && d.kind === "quote") return this.quoteCreate(uid, d);
    if (!d || typeof d !== "object") throw bad("bad_request", "Could not read the request.");
    const me = this.profile(uid); const u = this.user(uid);
    if (!me || !me.name) throw bad("no_profile", "Set up your account first.");
    if (this.activeFor("cid", uid).filter(x => !(x.kind === "quote" && x.status === "open")).length) throw new ApiError(409, "active_exists", "You already have an active request. Open it from Home.");
    if (!this.limit("req:" + uid, 10, 60 * MIN)) throw new ApiError(429, "too_many", "Too many requests. Please wait a while.");
    if (!SERVICES.includes(d.service)) throw bad("bad_service", "Choose a service.");
    const problem = str(d.problem, 80); if (!problem) throw bad("bad_problem", "Tell us the problem.");
    if (!AREAS.includes(d.area)) throw bad("bad_area", "Choose your area.");
    const landmark = str(d.landmark, 120); if (!landmark) throw bad("bad_landmark", "Add a landmark so they can find you.");
    const now = Date.now();
    const r = { id: "r_" + rand(8), cid: uid, cname: me.name, cphone: localFmt(u.phone), car: me.car || "", service: d.service, problem, custom: !!d.custom, area: d.area, landmark, note: longStr(d.note, 300), photos: (Array.isArray(d.photos) ? d.photos : []).filter(id => typeof id === "string" && !!this.one(`SELECT id FROM photos WHERE id=? AND uid=? AND private=0`, id, uid)).slice(0, 3),
      radius: RADII.includes(Number(d.radius)) ? Number(d.radius) : 5, status: "open", code: digits(4), createdAt: now, openedAt: now, updatedAt: now };
    const loc = cleanLoc(d.loc, now); if (loc) { delete loc.at; r.loc = loc; }
    this.saveReq(r); this.pushNewJob(r); return r.id;
  }
  reqUpdate(uid, id, d) {
    const r = this.getReq(id); if (!r) throw bad("not_found", "That job no longer exists.");
    const now = Date.now(); const isC = r.cid === uid, isP = !!r.pid && r.pid === uid, admin = this.isAdmin(uid);
    const st = d.status; let patch = null;
    const nope = (msg) => new ApiError(409, "not_allowed", msg || "That action isn't possible right now. Refresh and try again.");
    if (st === undefined) {
      if (isC && r.status === "accepted" && d.callC === true) {
        patch = { callC: true };
        if (d.area !== undefined || d.landmark !== undefined) {
          if (!AREAS.includes(d.area)) throw bad("bad_area", "Choose your area.");
          const lm = str(d.landmark, 120); if (!lm) throw bad("bad_landmark", "Add a landmark.");
          Object.assign(patch, { area: d.area, landmark: lm, moved: true, callF: false });
          if (r.loc) patch.loc = null;
        }
      } else if (isP && r.status === "accepted" && d.callF === true) patch = { callF: true };
      else if (isC && r.status === "open" && (d.radius !== undefined || d.openedAt !== undefined)) {
        patch = {};
        if (d.radius !== undefined) { const rad = Number(d.radius); if (!RADII.includes(rad) || rad < (r.radius || 5)) throw bad("bad_radius", "Choose a wider search."); patch.radius = rad; }
        if (d.openedAt !== undefined) patch.openedAt = now;
      } else if (isC && r.status === "paid" && !r.rating && d.rating !== undefined) {
        const rating = intIn(d.rating, 1, 5); if (!rating) throw bad("bad_rating", "Choose 1 to 5 stars.");
        patch = { rating, review: longStr(d.review, 300), reviewedAt: now, recommend: typeof d.recommend === "boolean" ? d.recommend : null };
      } else throw nope();
    } else if (st === "accepted") {
      const me = this.profile(uid);
      if (r.status !== "open") throw new ApiError(409, "taken", "Sorry, this job was just taken.");
      if (isC) throw nope("You can't accept your own request.");
      if (!me || me.role !== "provider") throw nope("Switch to work mode to accept jobs.");
      if (!me.verified || me.suspended) throw nope("Only verified experts can accept jobs.");
      if (!me.online) { me.online = true; this.saveProfile(uid, me); }
      if ((r.released || []).includes(uid)) throw nope("You released this job earlier.");
      if (!canDo(me, r)) throw nope("This job isn't one of your services.");
      if (this.unpaid(me)) throw new ApiError(402, "fee_due", this.payMsg());
      if (now - (r.openedAt || r.createdAt) > 45 * MIN) throw nope("This request has expired.");
      if (this.activeFor("pid", uid).filter(x => x.status !== "disputed").length >= 2) throw nope("Finish your current jobs first (2 at a time).");
      const u = this.user(uid);
      patch = { status: "accepted", pid: uid, pname: me.name, pphone: localFmt(u.phone), pmpesa: me.mpesa || localFmt(u.phone), pplate: me.plate || "", callF: false, callC: false, acceptedAt: now, eta: null };
    } else if (st === "cancelled") {
      if (isC && ["open", "accepted", "enroute"].includes(r.status)) patch = { status: "cancelled", lateCancel: r.status === "enroute" };
      else if (isC && ["arrived", "quoted"].includes(r.status) && !(Number((this.profile(r.pid) || {}).callout) > 0)) patch = { status: "cancelled", noWork: true };
      else if (admin && r.status === "disputed") patch = { status: "cancelled" };
      else throw nope();
    } else if (st === "open") {
      const reset = { status: "open", openedAt: now, pid: null, pname: null, pphone: null, pmpesa: null, eta: null, callF: false, callC: false, moved: false };
      if (isP && ["accepted", "enroute", "arrived"].includes(r.status)) {
        patch = { ...reset, released: [...new Set([...(r.released || []), uid])] };
        if (d.unreachable && r.status === "accepted" && !r.callC && now - (r.acceptedAt || 0) > 10 * MIN) {
          patch.noPenalty = [...new Set([...(r.noPenalty || []), uid])]; patch.unreachable = (r.unreachable || 0) + 1;
        }
      } else if (isC && r.status === "accepted" && now - (r.acceptedAt || 0) > 10 * MIN) patch = { ...reset, released: [...new Set([...(r.released || []), r.pid])] };
      else if (isC && r.status === "enroute" && now - (r.enrouteAt || r.updatedAt) > ((Number(r.eta) || 20) + 15) * MIN) patch = { ...reset, released: [...new Set([...(r.released || []), r.pid])] };
      else throw nope();
    } else if (st === "enroute") {
      if (!(isP && r.status === "accepted")) throw nope();
      if (!(r.callF && r.callC)) throw nope("Confirm the call with the client first.");
      const eta = Number(d.eta); if (!ETAS.includes(eta)) throw bad("bad_eta", "Choose an arrival time.");
      patch = { status: "enroute", eta, enrouteAt: now };
    } else if (st === "arrived") {
      if (isP && r.status === "enroute") {
        if ((r.codeTries || 0) >= 5) throw nope("Too many wrong codes. Call the client to check.");
        if (String(d.code || "") !== String(r.code)) {
          r.codeTries = (r.codeTries || 0) + 1; this.saveReq(r);
          throw bad("wrong_code", r.codeTries >= 3 ? "Wrong code 3 times. Call the client to check." : "That code is not right. Ask the client again.");
        }
        patch = { status: "arrived", arrivedAt: now };
      } else if (isC && r.status === "quoted") patch = { status: "arrived", quote: null, declined: true };
      else throw nope();
    } else if (st === "quoted") {
      if (!(isP && r.status === "arrived")) throw nope();
      const items = (Array.isArray(d.quote && d.quote.items) ? d.quote.items : []).map(x => ({ l: str(x && x.l, 60), a: intIn(x && x.a, 1, 1000000) })).filter(x => x.l && x.a).slice(0, 15);
      if (!items.length) throw bad("bad_quote", "Add at least one item with an amount.");
      patch = { status: "quoted", quote: { items, total: items.reduce((s, x) => s + x.a, 0), note: longStr(d.quote.note, 300) } };
    } else if (st === "approved") {
      if (isP && r.kind === "quote" && r.status === "accepted" && r.agreed) {
        const lo = r.agreed.price, hi = r.agreed.priceTo || r.agreed.price; const total = intIn(d.total, lo, hi) || lo;
        patch = { status: "approved", startedAt: now, quote: { items: [{ l: str(r.problem, 60) || "Agreed work", a: total }], total, note: r.agreed.note || "" } };
      } else { if (!(isC && r.status === "quoted")) throw nope(); patch = { status: "approved" }; }
    } else if (st === "completed") {
      if (isP && r.status === "approved") patch = { status: "completed" };
      else if (isC && ["arrived", "quoted"].includes(r.status)) {
        const fee = Number((this.profile(r.pid) || {}).callout) || 0; if (!(fee > 0)) throw nope();
        patch = { status: "completed", quote: { items: [{ l: "Call-out / inspection fee", a: fee }], total: fee, note: "Client chose not to go ahead with the work.", calloutOnly: true } };
      } else if (admin && r.status === "disputed") patch = { status: "completed" };
      else throw nope();
    } else if (st === "cashpending") {
      if (!(isC && r.status === "completed")) throw nope();
      if (!["cash", "mpesa"].includes(d.payMethod)) throw bad("bad_method", "Choose how you paid.");
      patch = { status: "cashpending", payMethod: d.payMethod };
    } else if (st === "paid") {
      if (!(isP && r.status === "cashpending")) throw nope(); patch = { status: "paid", paidAt: now };
    } else if (st === "disputed") {
      if (isC && r.status === "completed") { const note = longStr(d.disputeNote, 300); if (!note) throw bad("bad_note", "Tell us what went wrong."); patch = { status: "disputed", disputeNote: note }; }
      else if (isP && r.status === "cashpending") patch = { status: "disputed", disputeNote: "The expert says the payment was not received." };
      else throw nope();
    } else throw nope();
    const prevStatus = r.status;
    Object.assign(r, patch, { updatedAt: now });
    this.saveReq(r); this.pushChange(prevStatus, r); if (r.status === "open" && prevStatus !== "open") this.pushNewJob(r);
  }

  // ---------- what each person is allowed to see
  viewReq(r, uid, admin) {
    if (r.cid === uid) { const o = { ...r }; delete o.codeTries; return o; }
    if (r.pid && r.pid === uid) { const o = { ...r }; delete o.code; delete o.codeTries; return o; }
    if (admin) { const o = { ...r }; delete o.code; delete o.codeTries; return o; }
    const o = { id: r.id, cid: r.cid, pid: r.pid || null, pname: r.pname || null, cname: firstName(r.cname), status: r.status, service: r.service, area: r.area, custom: !!r.custom,
      radius: r.radius, createdAt: r.createdAt, openedAt: r.openedAt, updatedAt: r.updatedAt, lateCancel: !!r.lateCancel, unreachable: r.unreachable || 0,
      released: r.released || [], noPenalty: r.noPenalty || [], photos: r.status === "open" ? (r.photos || []) : [], rating: r.rating || null, review: r.review || "", reviewedAt: r.reviewedAt || null, cancelReason: r.cancelReason || null, recommend: typeof r.recommend === "boolean" ? r.recommend : null };
    if (r.status === "open") { o.problem = r.problem; o.landmark = r.landmark; o.note = r.note; o.car = r.car; if (r.loc) o.loc = { lat: Math.round(r.loc.lat * 100) / 100, lng: Math.round(r.loc.lng * 100) / 100 }; }
    if (r.kind === "quote") { Object.assign(o, { kind: "quote", items: r.items, carModel: r.carModel, budget: r.budget, when: r.when, where: r.where, nquotes: (r.quotes || []).length }); const mine = (r.quotes || []).find(q => q.pid === uid); if (mine) o.myQuote = mine; }
    return o;
  }
  viewProvider(p, uid, admin) {
    const o = { id: p.uid, role: p.role, name: p.name, services: p.services || [], extra: p.extra || [], areas: p.areas || [], callout: p.callout || 0, bio: p.bio || "", years: p.years || "",
      workshop: p.workshop || "", hours: p.hours || null, photos: p.photos || [], avatar: p.avatar || "", verified: !!p.verified, online: !!p.online, roam: !!p.roam, createdAt: p.createdAt };
    if (p.online && p.loc) o.loc = p.loc;
    if (p.suspended) o.suspended = true;
    if (admin) { o.phone = p.phone; o.plate = p.plate || ""; o.idv = p.idv || null; o.reports = this.q(`SELECT id,reason,note,job,created,done FROM reports WHERE pid=? ORDER BY created DESC LIMIT 20`, p.uid); }
    return o;
  }
  payload(uid) {
    const admin = this.isAdmin(uid); const u = this.user(uid);
    const meRaw = this.profile(uid); const me = meRaw ? { ...meRaw, phone: u ? localFmt(u.phone) : "" } : null;
    const providers = this.q(`SELECT p.uid, p.data, u.phone FROM profiles p JOIN users u ON u.id=p.uid WHERE p.role='provider'`).map(x => ({ ...JSON.parse(x.data), uid: x.uid, phone: localFmt(x.phone) })).map(p => this.viewProvider(p, uid, admin));
    const requests = this.q(`SELECT data FROM requests ORDER BY created DESC LIMIT 400`).map(x => this.viewReq(JSON.parse(x.data), uid, admin));
    const shops = this.q(`SELECT p.uid, p.data, u.phone FROM profiles p JOIN users u ON u.id=p.uid WHERE p.role='shop'`).map(x => ({ ...JSON.parse(x.data), uid: x.uid, phone: localFmt(x.phone) })).map(p => this.viewShop(p, uid, admin));
    const fee = this.fee(); const shopsOut = admin ? shops : shops.filter(s => s.uid === uid || !this.unpaid(this.profile(s.uid)));
    return { uid, admin, me: me ? { ...me, payLog: undefined } : null, fee: fee.amount > 0 ? fee : null, phone: u ? localFmt(u.phone) : "", providers, requests, shops: shopsOut, ...(admin ? { feeCfg: fee, billing: this.billing(), stats: this.stats(), installs: this.installList(), pinReqs: this.q(`SELECT phone, created FROM pin_reqs ORDER BY created DESC LIMIT 30`).map(r => ({ phone: localFmt(r.phone), created: r.created })) } : {}), hasSq: !!(u && u.sq), at: Date.now() };
  }
  broadcast() {
    for (const ws of this.sockets.list()) {
      try { const a = this.sockets.attachment(ws); if (a && a.uid) ws.send(JSON.stringify({ t: "sync", sync: this.payload(a.uid) })); } catch (e) { /* socket gone */ }
    }
  }
}
