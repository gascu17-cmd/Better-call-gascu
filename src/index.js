// Better Call Gașcu — programări online
// Cloudflare Worker: servește site-ul (public/) și API-ul de programări (D1).

const TZ = "Europe/Bucharest";
// SHA-256 al codului de activare (codul în sine nu e în cod, îl are doar proprietarul)
const SETUP_HASH = "e73d8e2cf10007158f1c4d42c50631fa138982a79029858eafa961970bd45f90";

const DEFAULTS = {
  services: [
    { id: "tuns", n: "Tuns", p: 80, m: 40, d: "Tuns în părți, luat de sus, spălat" },
    { id: "mega", n: "Mega tuns", p: 100, m: 60, d: "Tuns, luat de sus, cioc / mustață, sprâncene" },
    { id: "barba", n: "Tuns cu barbă", p: 120, m: 90, d: "Tuns și aranjat barba" },
    { id: "vip", n: "VIP tuns", p: 180, m: 80, d: "Tuns, cioc / mustață, bărbierit cu cremă și prosop fierbinte, mască, scrub facial" },
    { id: "vipb", n: "VIP tuns cu barbă", p: 220, m: 120, d: "Tuns, barbă, bărbierit cu cremă și prosop fierbinte, mască, scrub facial" },
  ],
  // 0 = duminică … 6 = sâmbătă; [ora deschidere, ora închidere] sau null
  hours: { 0: null, 1: [13, 19], 2: [13, 19], 3: [13, 19], 4: [13, 19], 5: [13, 19], 6: [13, 19] },
  step: 20,
  daysAhead: 21,
  phone: "0747 754 936",
  address: "",
};

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS bookings (id TEXT PRIMARY KEY, code TEXT NOT NULL, day TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, service TEXT NOT NULL, service_name TEXT NOT NULL, price INTEGER NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, created TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ok')`,
  `CREATE INDEX IF NOT EXISTS bookings_day ON bookings(day, status)`,
  `CREATE TABLE IF NOT EXISTS blocks (id TEXT PRIMARY KEY, day TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, note TEXT)`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
];

let schemaReady = false;
async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  schemaReady = true;
}

async function getSetting(db, key, fallback) {
  const r = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first();
  if (!r) return fallback;
  try { return JSON.parse(r.value); } catch { return fallback; }
}
async function setSetting(db, key, value) {
  await db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(key, JSON.stringify(value)).run();
}
async function getConfig(db) {
  const c = await getSetting(db, "config", null);
  return { ...DEFAULTS, ...(c || {}) };
}

// ---- timp în România ----
function nowRO() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  const h = Number(parts.hour) % 24;
  return { day: `${parts.year}-${parts.month}-${parts.day}`, min: h * 60 + Number(parts.minute) };
}
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const weekday = (day) => new Date(day + "T12:00:00Z").getUTCDay();
function addDays(day, n) { const d = new Date(day + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
const hm = (m) => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
const DN = ["duminică", "luni", "marți", "miercuri", "joi", "vineri", "sâmbătă"];
const prettyDay = (day) => { const [y, mo, d] = day.split("-"); return `${DN[weekday(day)]}, ${Number(d)}.${mo}`; };

// ---- utilitare HTTP ----
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});
const err = (msg, status = 400) => json({ error: msg }, status);
async function body(req) { try { return await req.json(); } catch { return {}; } }
const rid = (n = 12) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return Array.from(a, (b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join(""); };
const clean = (s, max) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, max);

async function safeEqual(a, b) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const x = new Uint8Array(ha), y = new Uint8Array(hb);
  let diff = 0; for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
async function sha256(s) { return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
async function pbkdf2(password, saltHex) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const salt = new Uint8Array(saltHex.match(/../g).map((h) => parseInt(h, 16)));
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 100000 }, key, 256));
}
async function hashPassword(password) {
  const s = new Uint8Array(16); crypto.getRandomValues(s);
  const salt = hex(s);
  return { salt, hash: await pbkdf2(password, salt) };
}
async function setupNeeded(env) {
  return !env.ADMIN_PASSWORD && !(await getSetting(env.DB, "admin_pw", null));
}
async function isAdmin(req, env) {
  const h = req.headers.get("authorization") || "";
  const pw = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!pw) return false;
  if (env.ADMIN_PASSWORD && (await safeEqual(pw, env.ADMIN_PASSWORD))) return true;
  const stored = await getSetting(env.DB, "admin_pw", null);
  return !!stored && (await safeEqual(await pbkdf2(pw, stored.salt), stored.hash));
}
async function botToken(env, db) {
  return env.TELEGRAM_BOT_TOKEN || (await getSetting(db, "telegram_token", null));
}

// ---- Telegram ----
async function telegram(env, db, text) {
  const token = await botToken(env, db);
  if (!token) return false;
  const chat = await getSetting(db, "telegram_chat", null);
  if (!chat) return false;
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
  });
  return r.ok;
}

// ---- disponibilitate ----
async function busyFor(db, fromDay, toDay) {
  const b = await db.prepare("SELECT day AS d, start AS s, end AS e FROM bookings WHERE status = 'ok' AND day >= ? AND day <= ?").bind(fromDay, toDay).all();
  const k = await db.prepare("SELECT day AS d, start AS s, end AS e FROM blocks WHERE day >= ? AND day <= ?").bind(fromDay, toDay).all();
  return [...b.results, ...k.results];
}

async function book(req, env, ctx) {
  const db = env.DB;
  const cfg = await getConfig(db);
  const b = await body(req);
  const svc = cfg.services.find((s) => s.id === b.svc);
  const name = clean(b.name, 60), phone = clean(b.phone, 20);
  const day = String(b.day || ""), t = String(b.time || "");
  if (!svc) return err("Serviciul nu există.");
  if (name.length < 2) return err("Scrie-ți numele.");
  if (phone.replace(/\D/g, "").length < 9) return err("Scrie un număr de telefon valid.");
  if (!DAY_RE.test(day) || !/^\d{2}:\d{2}$/.test(t)) return err("Ziua sau ora nu sunt valide.");
  const start = Number(t.slice(0, 2)) * 60 + Number(t.slice(3)), end = start + svc.m;
  const hours = cfg.hours[weekday(day)];
  const now = nowRO();
  if (!hours) return err("În ziua aceasta e închis.");
  if (start < hours[0] * 60 || end > hours[1] * 60 || (start - hours[0] * 60) % cfg.step) return err("Ora nu e în program.");
  if (day < now.day || (day === now.day && start <= now.min)) return err("Ora a trecut deja.");
  if (day > addDays(now.day, cfg.daysAhead)) return err("Poți programa doar în următoarele " + cfg.daysAhead + " zile.");

  const digits = phone.replace(/\D/g, "");
  const active = await db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE status = 'ok' AND day >= ? AND replace(replace(replace(phone,' ',''),'-',''),'+','') LIKE ?")
    .bind(now.day, "%" + digits.slice(-9)).first();
  if (active && active.n >= 3) return err("Ai deja 3 programări active. Sună-mă pentru mai multe.");

  const id = rid(10), code = rid(16), created = new Date().toISOString();
  // inserare atomică: reușește doar dacă intervalul nu se suprapune cu altă programare sau blocare
  const res = await db.prepare(
    `INSERT INTO bookings (id, code, day, start, end, service, service_name, price, name, phone, created)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11
     WHERE NOT EXISTS (SELECT 1 FROM bookings WHERE day = ?3 AND status = 'ok' AND start < ?5 AND ?4 < end)
       AND NOT EXISTS (SELECT 1 FROM blocks WHERE day = ?3 AND start < ?5 AND ?4 < end)`
  ).bind(id, code, day, start, end, svc.id, svc.n, svc.p, name, phone, created).run();
  if (!res.meta.changes) return err("Ora asta nu mai e liberă. Alege alta.", 409);

  ctx.waitUntil(telegram(env, db,
    `💈 Programare nouă\n${name} · ${phone}\n${svc.n} (${svc.p} lei, ${svc.m} min)\n${prettyDay(day)}, ${hm(start)}–${hm(end)}`).catch(() => {}));
  return json({ id, code, day, start, end, service: svc.n, price: svc.p });
}

async function cancelByClient(req, env, ctx) {
  const db = env.DB;
  const b = await body(req);
  const row = await db.prepare("SELECT * FROM bookings WHERE id = ? AND status = 'ok'").bind(String(b.id || "")).first();
  if (!row || !(await safeEqual(String(b.code || ""), row.code))) return err("Programarea nu a fost găsită.", 404);
  await db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").bind(row.id).run();
  ctx.waitUntil(telegram(env, db, `❌ Anulată de client\n${row.name} · ${row.phone}\n${row.service_name}\n${prettyDay(row.day)}, ${hm(row.start)}`).catch(() => {}));
  return json({ ok: true });
}

async function clientStatus(req, env) {
  const b = await body(req);
  const list = Array.isArray(b.items) ? b.items.slice(0, 20) : [];
  const out = [];
  for (const it of list) {
    const row = await env.DB.prepare("SELECT id, code, day, start, end, service_name, status FROM bookings WHERE id = ?").bind(String(it.id || "")).first();
    if (row && (await safeEqual(String(it.code || ""), row.code))) out.push({ id: row.id, day: row.day, start: row.start, end: row.end, service: row.service_name, status: row.status });
  }
  return json(out);
}

// ---- admin ----
async function admin(req, env, url) {
  const db = env.DB;
  const p = url.pathname.replace("/api/admin", "");
  if (p === "/login") return json({ ok: true });
  if (p === "/bookings" && req.method === "GET") {
    const from = url.searchParams.get("from"), to = url.searchParams.get("to");
    if (!DAY_RE.test(from || "") || !DAY_RE.test(to || "")) return err("Interval invalid.");
    const b = await db.prepare("SELECT id, day, start, end, service_name, price, name, phone, created, status FROM bookings WHERE day >= ? AND day <= ? ORDER BY day, start").bind(from, to).all();
    const k = await db.prepare("SELECT * FROM blocks WHERE day >= ? AND day <= ? ORDER BY day, start").bind(from, to).all();
    return json({ bookings: b.results, blocks: k.results, now: nowRO() });
  }
  if (p === "/add" && req.method === "POST") {
    const b = await body(req);
    const cfg = await getConfig(db);
    const svc = cfg.services.find((x) => x.id === b.svc);
    const name = clean(b.name, 60), phone = clean(b.phone, 20), day = String(b.day || ""), t = String(b.time || "");
    if (!svc || !name || !DAY_RE.test(day) || !/^\d{2}:\d{2}$/.test(t)) return err("Completează serviciul, ziua, ora și numele.");
    const start = Number(t.slice(0, 2)) * 60 + Number(t.slice(3)), end = start + svc.m;
    if (end > 1440) return err("Ora nu e validă.");
    const res = await db.prepare(
      `INSERT INTO bookings (id, code, day, start, end, service, service_name, price, name, phone, created)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11
       WHERE NOT EXISTS (SELECT 1 FROM bookings WHERE day = ?3 AND status = 'ok' AND start < ?5 AND ?4 < end)`
    ).bind(rid(10), rid(16), day, start, end, svc.id, svc.n, svc.p, name, phone, new Date().toISOString()).run();
    if (!res.meta.changes) return err("Se suprapune cu altă programare.", 409);
    return json({ ok: true });
  }
  if (p === "/cancel" && req.method === "POST") {
    const b = await body(req);
    await db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").bind(String(b.id || "")).run();
    return json({ ok: true });
  }
  if (p === "/block" && req.method === "POST") {
    const b = await body(req);
    const s = Number(b.start), e = Number(b.end);
    if (!DAY_RE.test(b.day || "") || !(s >= 0 && e > s && e <= 1440)) return err("Interval invalid.");
    await db.prepare("INSERT INTO blocks (id, day, start, end, note) VALUES (?, ?, ?, ?, ?)").bind(rid(10), b.day, s, e, clean(b.note, 80)).run();
    return json({ ok: true });
  }
  if (p === "/unblock" && req.method === "POST") {
    const b = await body(req);
    await db.prepare("DELETE FROM blocks WHERE id = ?").bind(String(b.id || "")).run();
    return json({ ok: true });
  }
  if (p === "/config" && req.method === "GET") return json(await getConfig(db));
  if (p === "/config" && req.method === "POST") {
    const b = await body(req);
    const cur = await getConfig(db);
    const services = Array.isArray(b.services) ? b.services.slice(0, 20).map((s, i) => ({
      id: clean(s.id, 30).replace(/[^a-z0-9_-]/gi, "") || "s" + i, n: clean(s.n, 40), d: clean(s.d, 160),
      p: Math.max(0, Math.round(Number(s.p) || 0)), m: Math.min(480, Math.max(10, Math.round((Number(s.m) || 30) / 10) * 10)),
    })).filter((s) => s.n) : cur.services;
    const hours = {};
    for (let d = 0; d < 7; d++) {
      const h = b.hours ? b.hours[d] : cur.hours[d];
      hours[d] = Array.isArray(h) && h[1] > h[0] && h[0] >= 0 && h[1] <= 24 ? [Math.round(h[0]), Math.round(h[1])] : null;
    }
    const next = { services, hours, step: cur.step, daysAhead: cur.daysAhead, phone: clean(b.phone ?? cur.phone, 30), address: clean(b.address ?? cur.address, 120) };
    await setSetting(db, "config", next);
    return json(next);
  }
  if (p === "/telegram" && req.method === "GET") {
    return json({ token: !!(await botToken(env, db)), connected: !!(await getSetting(db, "telegram_chat", null)) });
  }
  if (p === "/telegram/token" && req.method === "POST") {
    const b = await body(req);
    const token = String(b.token || "").trim();
    if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token)) return err("Cheia nu arată bine. Copiaz-o exact cum ți-a dat-o BotFather.");
    const r = await fetch(`https://api.telegram.org/bot${token}/getMe`);
    const data = await r.json().catch(() => ({}));
    if (!data.ok) return err("Telegram nu recunoaște cheia asta.");
    await setSetting(db, "telegram_token", token);
    await db.prepare("DELETE FROM settings WHERE key = 'telegram_chat'").run();
    return json({ ok: true, bot: data.result.username });
  }
  if (p === "/password" && req.method === "POST") {
    const b = await body(req);
    const np = String(b.password || "");
    if (np.length < 6) return err("Parola trebuie să aibă cel puțin 6 caractere.");
    await setSetting(db, "admin_pw", await hashPassword(np));
    return json({ ok: true });
  }
  if (p === "/telegram/connect" && req.method === "POST") {
    const token = await botToken(env, db);
    if (!token) return err("Pune întâi cheia botului (pasul 2).");
    const r = await fetch(`https://api.telegram.org/bot${token}/getUpdates`);
    const data = await r.json().catch(() => ({}));
    if (!data.ok) return err("Cheia botului Telegram nu e bună.");
    const msgs = (data.result || []).map((u) => u.message || u.my_chat_member).filter(Boolean);
    const last = msgs[msgs.length - 1];
    if (!last || !last.chat) return err("Trimite întâi un mesaj botului tău în Telegram (de ex. /start), apoi apasă din nou.");
    await setSetting(db, "telegram_chat", last.chat.id);
    await telegram(env, db, "✅ Gata! De acum primești aici fiecare programare nouă de pe site.");
    return json({ ok: true });
  }
  if (p === "/telegram/test" && req.method === "POST") {
    const ok = await telegram(env, db, "🔔 Test: notificările funcționează.");
    return ok ? json({ ok: true }) : err("Telegram nu e conectat.");
  }
  return err("Nu există.", 404);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    await ensureSchema(env.DB);
    try {
      if (url.pathname === "/api/config") {
        const cfg = await getConfig(env.DB);
        return json({ services: cfg.services, hours: cfg.hours, step: cfg.step, daysAhead: cfg.daysAhead, phone: cfg.phone, address: cfg.address, now: nowRO() });
      }
      if (url.pathname === "/api/busy") {
        const now = nowRO();
        return json({ now, busy: await busyFor(env.DB, now.day, addDays(now.day, 60)) });
      }
      if (url.pathname === "/api/book" && req.method === "POST") return await book(req, env, ctx);
      if (url.pathname === "/api/cancel" && req.method === "POST") return await cancelByClient(req, env, ctx);
      if (url.pathname === "/api/mine" && req.method === "POST") return await clientStatus(req, env);
      if (url.pathname === "/api/setup" && req.method === "GET") return json({ needed: await setupNeeded(env) });
      if (url.pathname === "/api/setup" && req.method === "POST") {
        if (!(await setupNeeded(env))) return err("Parola e deja setată.", 409);
        const b = await body(req);
        if (!(await safeEqual(await sha256(String(b.code || "").trim().toLowerCase()), SETUP_HASH))) return err("Codul de activare nu e bun.", 401);
        const np = String(b.password || "");
        if (np.length < 6) return err("Parola trebuie să aibă cel puțin 6 caractere.");
        await setSetting(env.DB, "admin_pw", await hashPassword(np));
        return json({ ok: true });
      }
      if (url.pathname.startsWith("/api/admin/")) {
        if (await setupNeeded(env)) return err("Alege-ți întâi parola.", 503);
        if (!(await isAdmin(req, env))) return err("Parolă greșită.", 401);
        return await admin(req, env, url);
      }
      return err("Nu există.", 404);
    } catch (e) {
      console.error(e);
      return err("Eroare pe server. Încearcă din nou.", 500);
    }
  },
};
