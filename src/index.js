// Better Call Gașcu — programări online
// Cloudflare Worker: servește site-ul (public/) și API-ul de programări (D1).

const TZ = "Europe/Bucharest";
// SHA-256 al codului de activare (codul în sine nu e în cod, îl are doar proprietarul)
const SETUP_HASH = "e73d8e2cf10007158f1c4d42c50631fa138982a79029858eafa961970bd45f90";

const DEFAULTS = {
  services: [
    { id: "tuns", n: "Tuns", p: 80, m: 40, d: "Tuns în părți, luat de sus, spălat", nEn: "Haircut", dEn: "Sectioned cut, top trimmed, wash" },
    { id: "mega", n: "Mega tuns", p: 100, m: 60, d: "Tuns, luat de sus, cioc / mustață, sprâncene", nEn: "Mega cut", dEn: "Haircut, top trimmed, goatee / moustache, eyebrows" },
    { id: "barba", n: "Tuns cu barbă", p: 120, m: 90, d: "Tuns și aranjat barba", nEn: "Haircut & beard", dEn: "Haircut and beard trim" },
    { id: "vip", n: "VIP tuns", p: 180, m: 80, d: "Tuns, cioc / mustață, bărbierit cu cremă și prosop fierbinte, mască, scrub facial", nEn: "VIP cut", dEn: "Haircut, goatee / moustache, shave with cream and hot towel, face mask, face scrub" },
    { id: "vipb", n: "VIP tuns cu barbă", p: 220, m: 120, d: "Tuns, barbă, bărbierit cu cremă și prosop fierbinte, mască, scrub facial", nEn: "VIP cut & beard", dEn: "Haircut, beard, shave with cream and hot towel, face mask, face scrub" },
  ],
  // 0 = duminică … 6 = sâmbătă; [ora deschidere, ora închidere] sau null
  hours: { 0: null, 1: [13, 19], 2: [13, 19], 3: [13, 19], 4: [13, 19], 5: [13, 19], 6: [13, 19] },
  step: 20,
  daysAhead: 21,
  bookUntil: "", // dacă e setată: programările sunt deschise cel puțin până la data asta
  loyaltyGoal: 10, // buline pe card; după ele, următorul tuns e gratuit
  phone: "0747 754 936",
  address: "",
};

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS bookings (id TEXT PRIMARY KEY, code TEXT NOT NULL, day TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, service TEXT NOT NULL, service_name TEXT NOT NULL, price INTEGER NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, created TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ok')`,
  `CREATE INDEX IF NOT EXISTS bookings_day ON bookings(day, status)`,
  `CREATE TABLE IF NOT EXISTS cards (id TEXT PRIMARY KEY, phone_key TEXT UNIQUE, name TEXT NOT NULL, phone TEXT NOT NULL, stamps INTEGER NOT NULL DEFAULT 0, visits INTEGER NOT NULL DEFAULT 0, rewards INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, updated TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS card_log (id TEXT PRIMARY KEY, card_id TEXT NOT NULL, ts TEXT NOT NULL, kind TEXT NOT NULL, booking_id TEXT)`,
  `CREATE INDEX IF NOT EXISTS card_log_card ON card_log(card_id, ts)`,
  `CREATE INDEX IF NOT EXISTS card_log_booking ON card_log(booking_id)`,
  `CREATE TABLE IF NOT EXISTS prizes (id TEXT PRIMARY KEY, card_id TEXT NOT NULL, label TEXT NOT NULL, label_en TEXT, created TEXT NOT NULL, used TEXT)`,
  `CREATE INDEX IF NOT EXISTS prizes_card ON prizes(card_id, created)`,
  `CREATE TABLE IF NOT EXISTS vouchers (id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, svc TEXT, title TEXT NOT NULL, title_en TEXT, amount INTEGER NOT NULL, from_name TEXT NOT NULL, to_name TEXT NOT NULL, message TEXT, buyer_phone TEXT, lang TEXT, status TEXT NOT NULL, created TEXT NOT NULL, paid TEXT, expires TEXT, used TEXT, note TEXT)`,
  `CREATE INDEX IF NOT EXISTS vouchers_status ON vouchers(status, created)`,
  `CREATE TABLE IF NOT EXISTS blocks (id TEXT PRIMARY KEY, day TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, note TEXT)`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, label TEXT, created TEXT NOT NULL)`,
  // magazin: produse de styling (rezervi online, plătești la frizerie când le ridici)
  `CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, name TEXT NOT NULL, name_en TEXT, brand TEXT, descr TEXT, descr_en TEXT, price INTEGER NOT NULL, stock INTEGER, img TEXT, img_v TEXT, pic TEXT, active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, updated TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, k TEXT NOT NULL, code TEXT NOT NULL, items TEXT NOT NULL, total INTEGER NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, note TEXT, lang TEXT, status TEXT NOT NULL, created TEXT NOT NULL, updated TEXT)`,
  `CREATE INDEX IF NOT EXISTS orders_status ON orders(status, created)`,
];

// produsele de la început (pozele sunt în public/produse/)
const SHOP_SEED = [
  { id: "agiva-dust-strong", brand: "Agiva", name: "Pudră de păr Strong", nameEn: "Hair powder Strong", price: 45, stock: 2,
    descr: "Styling Dust, fixare puternică (2). Volum și aspect mat, fără luciu.", descrEn: "Styling Dust, strong hold (2). Volume and a matte finish, zero shine." },
  { id: "agiva-dust-flexible", brand: "Agiva", name: "Pudră de păr Flexible", nameEn: "Hair powder Flexible", price: 45, stock: 1,
    descr: "Styling Dust, fixare flexibilă (1). Volum și aspect mat, fără luciu.", descrEn: "Styling Dust, flexible hold (1). Volume and a matte finish, zero shine." },
  { id: "bandido-sea-salt", brand: "Bandido", name: "Spray cu sare de mare", nameEn: "Sea salt spray", price: 50, stock: 2,
    descr: "Sea Salt Spray. Textură și volum, look de plajă.", descrEn: "Sea Salt Spray. Texture and volume for a beach look." },
  { id: "nishman-sea-salt-01", brand: "Nishman", name: "Sea Salt Spray 01", nameEn: "Sea Salt Spray 01", price: 50, stock: 2,
    descr: "Spray texturizant cu sare de mare, keratină și aloe vera. 200 ml.", descrEn: "Texturizing sea salt spray with keratin and aloe vera. 200 ml." },
  { id: "nishman-sea-salt-02", brand: "Nishman", name: "Sea Salt Spray 02", nameEn: "Sea Salt Spray 02", price: 50, stock: 2,
    descr: "Spray texturizant cu sare de mare, alge și aloe vera. Volum, pentru orice tip de păr. 200 ml.", descrEn: "Texturizing sea salt spray with kelp and aloe vera. Volume, for all hair types. 200 ml." },
  { id: "bandido-rome", brand: "Bandido", name: "After shave Rome", nameEn: "After shave Rome", price: 47, stock: 1,
    descr: "Colonie after shave nr. 10 · 150 ml", descrEn: "After shave cologne no. 10 · 150 ml" },
  { id: "bandido-paris", brand: "Bandido", name: "After shave Paris", nameEn: "After shave Paris", price: 47, stock: 1,
    descr: "Colonie after shave nr. 11 · 150 ml", descrEn: "After shave cologne no. 11 · 150 ml" },
  { id: "bandido-babylon", brand: "Bandido", name: "After shave Babylon", nameEn: "After shave Babylon", price: 47, stock: 1, pic: null,
    descr: "Colonie after shave nr. 8 · 150 ml", descrEn: "After shave cologne no. 8 · 150 ml" },
  { id: "bandido-moscow", brand: "Bandido", name: "After shave Moscow", nameEn: "After shave Moscow", price: 47, stock: 1,
    descr: "Colonie after shave nr. 6 · 350 ml", descrEn: "After shave cologne no. 6 · 350 ml" },
];

let schemaReady = false;
async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  // coloane adăugate după prima versiune (conturi clienți, beta)
  for (const sql of ["ALTER TABLE cards ADD COLUMN pin TEXT", "ALTER TABLE cards ADD COLUMN fails INTEGER NOT NULL DEFAULT 0", "ALTER TABLE cards ADD COLUMN locked_until TEXT", "ALTER TABLE cards ADD COLUMN lang TEXT", "ALTER TABLE bookings ADD COLUMN lang TEXT", "ALTER TABLE cards ADD COLUMN wheel_cycle INTEGER", "ALTER TABLE products ADD COLUMN pic TEXT"]) {
    try { await db.prepare(sql).run(); } catch (e) { /* coloana există deja */ }
  }
  await db.prepare("CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, card_id TEXT NOT NULL, created TEXT NOT NULL)").run();
  // cererea frizerului: programări deschise până pe 31 decembrie 2026 (o singură dată; se poate schimba din agendă)
  if (!(await getSetting(db, "cfg_until_2026_12_31", null))) {
    const c = (await getSetting(db, "config", null)) || {};
    if (!c.bookUntil || c.bookUntil < "2026-12-31") await setSetting(db, "config", { ...c, bookUntil: "2026-12-31" });
    await setSetting(db, "cfg_until_2026_12_31", true);
  }
  // produsele pe care le are frizerul acum (o singură dată; după asta le schimbă el din agendă)
  if (!(await getSetting(db, "shop_seed_1", null))) {
    const now = new Date().toISOString();
    await db.batch(SHOP_SEED.map((x, i) => db.prepare("INSERT OR IGNORE INTO products (id, name, name_en, brand, descr, descr_en, price, stock, pic, active, sort, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)")
      .bind(x.id, x.name, x.nameEn, x.brand, x.descr, x.descrEn, x.price, x.stock, x.pic === undefined ? `/produse/${x.id}.jpg` : x.pic, i + 1, now, now)));
    await setSetting(db, "shop_seed_1", true);
  }
  // prețurile stabilite de Gașcu (o singură dată; după asta le schimbă el din agendă)
  if (!(await getSetting(db, "shop_prices_1", null))) {
    await db.batch([
      ...SHOP_SEED.map((x) => db.prepare("UPDATE products SET price = ? WHERE id = ?").bind(x.price, x.id)),
      db.prepare("UPDATE products SET pic = NULL WHERE id = 'bandido-babylon' AND pic = '/produse/bandido-babylon.jpg'"),
    ]);
    await setSetting(db, "shop_prices_1", true);
  }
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
// ---- program special (sărbători, zile cu alt program) ----
// Se folosește doar până când frizerul salvează propria listă din agendă.
const SPECIAL_SEED = [
  { from: "2026-12-20", to: "2026-12-23", open: [9, 20], note: "Program de sărbători" },
  { from: "2026-12-24", to: "2026-12-24", open: [9, 13], surcharge: 50, note: "Ajunul Crăciunului" },
  { from: "2026-12-25", to: "2026-12-26", open: null, note: "Crăciun" },
  { from: "2026-12-31", to: "2026-12-31", open: [9, 15], surcharge: 50, note: "Revelion" },
];
const AJUN = { from: "2026-12-24", to: "2026-12-24", open: [9, 13], surcharge: 50, note: "Ajunul Crăciunului" };
// pune Ajunul (24 dec) separat, tăind din perioada care îl cuprindea deja
function withAjun(list) {
  const out = [];
  for (const x of list) {
    if (!(x.from <= AJUN.from && AJUN.to <= x.to)) { out.push(x); continue; }
    if (x.from < AJUN.from) out.push({ ...x, to: "2026-12-23" });
    if (x.to > AJUN.to) out.push({ ...x, from: "2026-12-25" });
  }
  out.push(AJUN);
  return out.sort((a, c) => a.from.localeCompare(c.from));
}
// Perioade adăugate la cererea frizerului după ce lista exista deja: se adaugă o singură dată
// (dacă le șterge din agendă, nu mai apar), și doar dacă zilele nu au deja alt program special.
const SPECIAL_ADD = [
  { key: "sp_add_craciun_2026", entry: { from: "2026-12-25", to: "2026-12-26", open: null, note: "Crăciun" } },
  { key: "sp_add_revelion_2026", entry: { from: "2026-12-31", to: "2026-12-31", open: [9, 15], surcharge: 50, note: "Revelion" } },
];
async function getSpecial(db) {
  let list = await getSetting(db, "special", null);
  if (Array.isArray(list) && !(await getSetting(db, "sp_ajun_2026", null))) {
    list = withAjun(list);
    await setSetting(db, "special", list);
    await setSetting(db, "sp_ajun_2026", true);
  }
  for (const m of SPECIAL_ADD) {
    if (!Array.isArray(list) || (await getSetting(db, m.key, null))) continue;
    if (!list.some((x) => x.from <= m.entry.to && x.to >= m.entry.from)) {
      list = [...list, m.entry].sort((a, c) => a.from.localeCompare(c.from));
      await setSetting(db, "special", list);
    }
    await setSetting(db, m.key, true);
  }
  // cererea frizerului: pe 31 decembrie 2026 toate serviciile +50 lei (o singură dată)
  if (Array.isArray(list) && !(await getSetting(db, "sp_rev_plus50_2026", null))) {
    const d = "2026-12-31";
    if (list.some((x) => x.from <= d && d <= x.to)) list = list.map((x) => (x.from <= d && d <= x.to && x.open ? { ...x, surcharge: 50 } : x));
    else list = [...list, { from: d, to: d, open: [9, 15], surcharge: 50, note: "Revelion" }].sort((a, c) => a.from.localeCompare(c.from));
    await setSetting(db, "special", list);
    await setSetting(db, "sp_rev_plus50_2026", true);
  }
  return Array.isArray(list) ? list : SPECIAL_SEED;
}
function hoursFor(cfg, special, day) {
  const sp = special.find((x) => x.from <= day && day <= x.to);
  return sp ? sp.open : cfg.hours[weekday(day)];
}
// adaosul la preț dintr-o perioadă specială (ex. +50 lei în Ajun)
function surchargeFor(special, day) {
  const sp = special.find((x) => x.from <= day && day <= x.to);
  return sp && sp.surcharge > 0 ? sp.surcharge : 0;
}

async function getConfig(db) {
  const c = await getSetting(db, "config", null);
  const cfg = { ...DEFAULTS, ...(c || {}) };
  // traducerea în engleză a serviciilor standard, dacă n-a fost scrisă alta
  cfg.services = cfg.services.map((x) => {
    const d = DEFAULTS.services.find((y) => y.id === x.id && y.n === x.n);
    return { ...x, nEn: x.nEn || (d ? d.nEn : ""), dEn: x.dEn || (d && x.d === d.d ? d.dEn : "") };
  });
  return cfg;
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
// ultima zi în care se poate face o programare: cel puțin daysAhead zile, sau până la bookUntil
const lastBookDay = (cfg, today) => { const a = addDays(today, cfg.daysAhead); return cfg.bookUntil && cfg.bookUntil > a ? cfg.bookUntil : a; };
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
// ---- Web Push (notificări pe telefon, fără aplicații în plus) ----
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); };
const concat = (...arrs) => { const out = new Uint8Array(arrs.reduce((n, a) => n + a.length, 0)); let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; } return out; };
const utf8 = (s) => new TextEncoder().encode(s);

async function vapidKeys(db) {
  let k = await getSetting(db, "vapid", null);
  if (!k) {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    k = { jwk: await crypto.subtle.exportKey("jwk", pair.privateKey), pub: b64u(await crypto.subtle.exportKey("raw", pair.publicKey)) };
    await setSetting(db, "vapid", k);
  }
  return k;
}
async function hkdf(salt, ikm, info, bytes) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}
// RFC 8291 (aes128gcm)
async function encryptPayload(sub, payload) {
  const uaPub = unb64u(sub.p256dh), authSecret = unb64u(sub.auth);
  const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, eph.privateKey, 256));
  const ikm = await hkdf(authSecret, ecdh, concat(utf8("WebPush: info\0"), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, utf8("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, utf8("Content-Encoding: nonce\0"), 12);
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, concat(utf8(payload), new Uint8Array([2]))));
  const header = new Uint8Array(21); header.set(salt, 0); new DataView(header.buffer).setUint32(16, 4096); header[20] = asPub.length;
  return concat(header, asPub, ct);
}
async function vapidAuth(endpoint, keys, subject) {
  const aud = new URL(endpoint).origin;
  const head = b64u(utf8(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u(utf8(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const key = await crypto.subtle.importKey("jwk", keys.jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, utf8(head + "." + claims));
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${keys.pub}`;
}
async function pushAll(env, db, msg, origin) {
  const subs = (await db.prepare("SELECT * FROM push_subs").all()).results;
  if (!subs.length) return 0;
  const keys = await vapidKeys(db);
  let sent = 0;
  await Promise.all(subs.map(async (sub) => {
    try {
      const r = await fetch(sub.endpoint, {
        method: "POST",
        headers: { "content-encoding": "aes128gcm", "content-type": "application/octet-stream", ttl: "86400", urgency: "high", authorization: await vapidAuth(sub.endpoint, keys, origin || "https://example.com") },
        body: await encryptPayload(sub, JSON.stringify(msg)),
      });
      if (r.status === 404 || r.status === 410) await db.prepare("DELETE FROM push_subs WHERE endpoint = ?").bind(sub.endpoint).run();
      else if (r.ok) sent++;
      else console.error("push", r.status, await r.text());
    } catch (e) { console.error("push", e); }
  }));
  return sent;
}
async function notify(env, db, title, body, origin, url = "/admin") {
  await Promise.all([
    pushAll(env, db, { title, body, url }, origin).catch((e) => console.error(e)),
    telegram(env, db, title + "\n" + body).catch(() => {}),
  ]);
}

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
  const acct = await sessionCard(req, db);
  const lang = b.lang === "en" ? "en" : "ro";
  const name = acct ? acct.name : clean(b.name, 60), phone = acct ? acct.phone : clean(b.phone, 20);
  const day = String(b.day || ""), t = String(b.time || "");
  if (!svc) return err("Serviciul nu există.");
  if (name.length < 2) return err("Scrie-ți numele.");
  if (phone.replace(/\D/g, "").length < 9) return err("Scrie un număr de telefon valid.");
  if (!DAY_RE.test(day) || !/^\d{2}:\d{2}$/.test(t)) return err("Ziua sau ora nu sunt valide.");
  const start = Number(t.slice(0, 2)) * 60 + Number(t.slice(3)), end = start + svc.m;
  const special = await getSpecial(db);
  const hours = hoursFor(cfg, special, day);
  const price = svc.p + surchargeFor(special, day);
  const now = nowRO();
  if (!hours) return err("În ziua aceasta e închis.");
  if (start < hours[0] * 60 || end > hours[1] * 60 || (start - hours[0] * 60) % cfg.step) return err("Ora nu e în program.");
  if (day < now.day || (day === now.day && start <= now.min)) return err("Ora a trecut deja.");
  const last = lastBookDay(cfg, now.day);
  if (day > last) return err(`Poți programa până pe ${Number(last.slice(8))}.${last.slice(5, 7)}.${last.slice(0, 4)}.`);

  const digits = phone.replace(/\D/g, "");
  const active = await db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE status = 'ok' AND day >= ? AND replace(replace(replace(phone,' ',''),'-',''),'+','') LIKE ?")
    .bind(now.day, "%" + digits.slice(-9)).first();
  if (active && active.n >= 3) return err("Ai deja 3 programări active. Sună-mă pentru mai multe.");

  const id = rid(10), code = rid(16), created = new Date().toISOString();
  // inserare atomică: reușește doar dacă intervalul nu se suprapune cu altă programare sau blocare
  const res = await db.prepare(
    `INSERT INTO bookings (id, code, day, start, end, service, service_name, price, name, phone, created, lang)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12
     WHERE NOT EXISTS (SELECT 1 FROM bookings WHERE day = ?3 AND status = 'ok' AND start < ?5 AND ?4 < end)
       AND NOT EXISTS (SELECT 1 FROM blocks WHERE day = ?3 AND start < ?5 AND ?4 < end)`
  ).bind(id, code, day, start, end, svc.id, svc.n, price, name, phone, created, lang).run();
  if (!res.meta.changes) return err("Ora asta nu mai e liberă. Alege alta.", 409);
  await db.prepare("UPDATE cards SET lang = ? WHERE phone_key = ?").bind(lang, phoneKey(phone)).run();

  ctx.waitUntil(notify(env, db, "💈 Programare nouă",
    `${name} · ${phone}\n${svc.n} (${price} lei)\n${prettyDay(day)}, ${hm(start)}–${hm(end)}`, new URL(req.url).origin));
  return json({ id, code, day, start, end, service: svc.n, svc: svc.id, price });
}

// ---- conturi clienți (beta): nume + telefon + PIN de 4 cifre ----
async function sessionCard(req, db) {
  const t = req.headers.get("x-session") || "";
  if (t.length < 20) return null;
  return await db.prepare("SELECT c.* FROM sessions s JOIN cards c ON c.id = s.card_id WHERE s.token = ?").bind(t).first();
}
async function newSession(db, cardId) {
  const token = rid(32);
  await db.prepare("INSERT INTO sessions (token, card_id, created) VALUES (?, ?, ?)").bind(token, cardId, new Date().toISOString()).run();
  return token;
}
const PIN_RE = /^\d{4}$/;
async function accountView(db, row) {
  const now = nowRO();
  const rows = (await db.prepare("SELECT id, code, day, start, end, service, service_name, price, phone, status FROM bookings WHERE day >= ? AND status = 'ok' ORDER BY day, start").bind(now.day).all()).results;
  const upcoming = rows.filter((b) => phoneKey(b.phone) === row.phone_key && (b.day > now.day || b.end > now.min))
    .map((b) => ({ id: b.id, code: b.code, day: b.day, start: b.start, end: b.end, service: b.service_name, svc: b.service, price: b.price, status: b.status }));
  return { name: row.name, phone: row.phone, card: await cardView(db, row), upcoming };
}
async function account(req, env, url, ctx) {
  const db = env.DB;
  const p = url.pathname.replace("/api/account", "");
  if (p === "/me" && req.method === "GET") {
    const row = await sessionCard(req, db);
    return row ? json(await accountView(db, row)) : err("Nu ești conectat.", 401);
  }
  if (p === "/logout" && req.method === "POST") {
    await db.prepare("DELETE FROM sessions WHERE token = ?").bind(req.headers.get("x-session") || "").run();
    return json({ ok: true });
  }
  const b = await body(req);
  const pin = String(b.pin || "");
  if (p === "/signup" && req.method === "POST") {
    const name = clean(b.name, 60), phone = clean(b.phone, 20), key = phoneKey(phone);
    if (name.length < 2) return err("Scrie-ți numele.");
    if (key.length < 9) return err("Scrie un număr de telefon valid.");
    if (!PIN_RE.test(pin)) return err("PIN-ul trebuie să aibă exact 4 cifre.");
    let row = await db.prepare("SELECT * FROM cards WHERE phone_key = ?").bind(key).first();
    if (row && row.pin) return err("Există deja un cont cu numărul ăsta. Intră cu PIN-ul tău.", 409);
    if (row && row.id !== String(b.cardId || "")) return json({ error: "Ai deja card de fidelitate la Gașcu. Deschide linkul cardului primit pe WhatsApp și fă-ți contul de acolo (sau cere-i lui Gașcu linkul).", needCard: true }, 409);
    if (!row) { const r = await findOrCreateCard(db, name, phone); row = r.row; }
    await db.prepare("UPDATE cards SET lang = ? WHERE id = ?").bind(b.lang === "en" ? "en" : "ro", row.id).run();
    await db.prepare("UPDATE cards SET pin = ?, fails = 0, locked_until = NULL, name = ?, updated = ? WHERE id = ?")
      .bind(JSON.stringify(await hashPassword(pin)), name, new Date().toISOString(), row.id).run();
    row = await db.prepare("SELECT * FROM cards WHERE id = ?").bind(row.id).first();
    return json({ token: await newSession(db, row.id), account: await accountView(db, row) });
  }
  if (p === "/claim" && req.method === "POST") {
    let row = await db.prepare("SELECT * FROM cards WHERE id = ?").bind(String(b.cardId || "")).first();
    if (!row) return err("Cardul nu a fost găsit.", 404);
    if (row.pin) return err("Cardul ăsta are deja cont. Intră cu PIN-ul pe site.", 409);
    if (!PIN_RE.test(pin)) return err("PIN-ul trebuie să aibă exact 4 cifre.");
    await db.prepare("UPDATE cards SET pin = ?, fails = 0, locked_until = NULL, updated = ?, lang = ? WHERE id = ?").bind(JSON.stringify(await hashPassword(pin)), new Date().toISOString(), b.lang === "en" ? "en" : "ro", row.id).run();
    row = await db.prepare("SELECT * FROM cards WHERE id = ?").bind(row.id).first();
    return json({ token: await newSession(db, row.id), account: await accountView(db, row) });
  }
  if (p === "/login" && req.method === "POST") {
    const key = phoneKey(b.phone);
    const row = key.length === 9 ? await db.prepare("SELECT * FROM cards WHERE phone_key = ?").bind(key).first() : null;
    if (!row || !row.pin) return err("Nu există cont cu numărul ăsta. Fă-ți unul nou.", 404);
    const now = Date.now();
    if (row.locked_until && Date.parse(row.locked_until) > now) {
      return err(`Prea multe încercări greșite. Încearcă din nou peste ${Math.ceil((Date.parse(row.locked_until) - now) / 60000)} minute.`, 429);
    }
    const stored = JSON.parse(row.pin);
    if (!(await safeEqual(await pbkdf2(pin, stored.salt), stored.hash))) {
      const fails = (row.fails || 0) + 1;
      if (fails >= 5) await db.prepare("UPDATE cards SET fails = 0, locked_until = ? WHERE id = ?").bind(new Date(now + 15 * 60000).toISOString(), row.id).run();
      else await db.prepare("UPDATE cards SET fails = ? WHERE id = ?").bind(fails, row.id).run();
      return err(fails >= 5 ? "PIN greșit. Contul e blocat 15 minute." : 5 - fails === 1 ? "PIN greșit. Mai ai o singură încercare." : `PIN greșit. Mai ai ${5 - fails} încercări.`, 401);
    }
    await db.prepare("UPDATE cards SET fails = 0, locked_until = NULL, lang = ? WHERE id = ?").bind(b.lang === "en" ? "en" : "ro", row.id).run();
    return json({ token: await newSession(db, row.id), account: await accountView(db, row) });
  }
  return err("Nu există.", 404);
}

async function cancelByClient(req, env, ctx) {
  const db = env.DB;
  const b = await body(req);
  const row = await db.prepare("SELECT * FROM bookings WHERE id = ? AND status = 'ok'").bind(String(b.id || "")).first();
  if (!row || !(await safeEqual(String(b.code || ""), row.code))) return err("Programarea nu a fost găsită.", 404);
  await db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").bind(row.id).run();
  ctx.waitUntil(notify(env, db, "❌ Programare anulată", `${row.name} · ${row.phone}\n${row.service_name}\n${prettyDay(row.day)}, ${hm(row.start)}`, new URL(req.url).origin));
  return json({ ok: true });
}

// ---- calendar (.ics) pentru clienți ----
function roToUtc(day, minutes) {
  const [y, mo, d] = day.split("-").map(Number);
  const guess = Date.UTC(y, mo - 1, d, Math.floor(minutes / 60), minutes % 60);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
    .formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
  const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
  return new Date(guess - (shown - guess));
}
const icsDate = (dt) => dt.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = (s) => String(s).replace(/\\/g, "\\\\").replace(/[,;]/g, (m) => "\\" + m).replace(/\n/g, "\\n");
async function ics(req, env, url) {
  const row = await env.DB.prepare("SELECT * FROM bookings WHERE id = ?").bind(url.searchParams.get("id") || "").first();
  if (!row || !(await safeEqual(url.searchParams.get("code") || "", row.code))) return new Response("Programarea nu a fost găsită.", { status: 404 });
  const cfg = await getConfig(env.DB);
  const en = url.searchParams.get("lang") === "en";
  const svc = cfg.services.find((x) => x.id === row.service);
  const svcName = en && svc && svc.nEn ? svc.nEn : row.service_name;
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Better Call Gascu//Programari//RO", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT", `UID:${row.id}@bettercallgascu`, `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(roToUtc(row.day, row.start))}`, `DTEND:${icsDate(roToUtc(row.day, row.end))}`,
    `SUMMARY:${icsText("💈 " + svcName + " · Better Call Gașcu")}`,
    `DESCRIPTION:${icsText(en ? `${svcName} (${row.price} lei). If you can't make it, call ${cfg.phone}.` : `${row.service_name} (${row.price} lei). Dacă nu poți ajunge, sună la ${cfg.phone}.`)}`,
    ...(cfg.address ? [`LOCATION:${icsText(cfg.address)}`] : []),
    row.status === "ok" ? "STATUS:CONFIRMED" : "STATUS:CANCELLED",
    "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${en ? "Your Better Call Gașcu appointment is in one hour" : "Peste o oră ai programare la Better Call Gașcu"}`, "TRIGGER:-PT1H", "END:VALARM",
    "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${en ? "Tomorrow you have an appointment at Better Call Gașcu" : "Mâine ai programare la Better Call Gașcu"}`, "TRIGGER:-P1D", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ];
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'inline; filename="programare-gascu.ics"', "cache-control": "no-store" },
  });
}

// ---- carduri de fidelitate ----
const phoneKey = (p) => String(p || "").replace(/\D/g, "").slice(-9);
async function cardView(db, row) {
  const cfg = await getConfig(db);
  const wheel = await getWheel(db);
  return { id: row.id, name: row.name, phone: row.phone, stamps: row.stamps, goal: cfg.loyaltyGoal, visits: row.visits, rewards: row.rewards, ready: row.stamps >= cfg.loyaltyGoal, updated: row.updated, hasPin: !!row.pin, lang: row.lang === "en" ? "en" : "ro", wheelAt: wheel.enabled ? wheel.at : 0, wheel: wheelEligible(row, wheel) };
}
// ---- roata norocului: la N buline (implicit 5) clientul învârte o dată pe card ----
// Premiile de aici sunt exemple; frizerul le schimbă din agendă (Prețuri și program → Roata norocului).
const WHEEL_DEFAULT = {
  enabled: true,
  at: 5,
  prizes: [
    { id: "p10", l: "10% reducere", e: "10% off", w: 35 },
    { id: "l20", l: "20 lei reducere", e: "20 lei off", w: 25 },
    { id: "spr", l: "Sprâncene gratis", e: "Free eyebrows", w: 18 },
    { id: "pst", l: "Produs styling cadou", e: "Free styling product", w: 11, d: "Produs de styling cadou, la alegere", de: "Free styling product of your choice" },
    { id: "p50", l: "50% reducere", e: "50% off", w: 7 },
    { id: "tun", l: "Tuns gratis", e: "Free haircut", w: 3 },
    { id: "vip", l: "Tuns VIP gratis", e: "Free VIP cut", w: 1 },
  ],
};
async function getWheel(db) {
  const w = await getSetting(db, "wheel", null);
  return w && Array.isArray(w.prizes) && w.prizes.length >= 2 ? { ...WHEEL_DEFAULT, ...w } : WHEEL_DEFAULT;
}
const wheelEligible = (row, wheel) => !!wheel.enabled && row.stamps >= wheel.at && (row.wheel_cycle === null || row.wheel_cycle === undefined || row.wheel_cycle !== row.rewards);
async function spinWheel(env, db, row, origin, ctx) {
  const wheel = await getWheel(db);
  if (!wheelEligible(row, wheel)) return { error: row.stamps < wheel.at ? `Roata se deblochează la ${wheel.at} buline.` : "Ai învârtit deja roata pe cardul ăsta." };
  // marcăm întâi învârtirea, ca să nu se poată învârti de două ori în același timp
  const lock = await db.prepare("UPDATE cards SET wheel_cycle = rewards WHERE id = ? AND stamps >= ? AND (wheel_cycle IS NULL OR wheel_cycle <> rewards)").bind(row.id, wheel.at).run();
  if (!lock.meta.changes) return { error: "Ai învârtit deja roata pe cardul ăsta." };
  const total = wheel.prizes.reduce((a, x) => a + Math.max(0, Number(x.w) || 0), 0) || 1;
  const r = (crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * total;
  let acc = 0, index = wheel.prizes.length - 1;
  for (let i = 0; i < wheel.prizes.length; i++) { acc += Math.max(0, Number(wheel.prizes[i].w) || 0); if (r < acc) { index = i; break; } }
  const prize = wheel.prizes[index];
  const pid = rid(10);
  await db.prepare("INSERT INTO prizes (id, card_id, label, label_en, created) VALUES (?, ?, ?, ?, ?)").bind(pid, row.id, prize.d || prize.l, prize.de || prize.e || "", new Date().toISOString()).run();
  ctx.waitUntil(notify(env, db, "🎡 Roata norocului", `${row.name} (${row.phone}) a câștigat: ${prize.d || prize.l}`, origin));
  return { index, prize: { l: prize.d || prize.l, e: prize.de || prize.e || "" }, prizeId: pid };
}
// ziua (ora României) a unui moment salvat în ISO
function roDayOf(iso) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}
async function usedTodayPrize(db, cardId) {
  const rows = (await db.prepare("SELECT used FROM prizes WHERE card_id = ? AND used IS NOT NULL ORDER BY used DESC LIMIT 5").bind(cardId).all()).results;
  const today = nowRO().day;
  return rows.some((r) => roDayOf(r.used) === today);
}
async function rewardToday(db, cardId) {
  const rows = (await db.prepare("SELECT ts FROM card_log WHERE card_id = ? AND kind = 'reward' ORDER BY ts DESC LIMIT 3").bind(cardId).all()).results;
  const today = nowRO().day;
  return rows.some((r) => roDayOf(r.ts) === today);
}
async function cardPrizes(db, cardId) {
  return (await db.prepare("SELECT id, label, label_en, created, used FROM prizes WHERE card_id = ? ORDER BY created DESC LIMIT 20").bind(cardId).all()).results;
}

async function publicCard(env, url) {
  const id = url.searchParams.get("id") || "";
  const row = id.length >= 10 ? await env.DB.prepare("SELECT * FROM cards WHERE id = ?").bind(id).first() : null;
  if (!row) return err("Cardul nu a fost găsit.", 404);
  const v = await cardView(env.DB, row);
  const log = (await env.DB.prepare("SELECT ts, kind FROM card_log WHERE card_id = ? ORDER BY ts DESC LIMIT 12").bind(row.id).all()).results;
  const cfg = await getConfig(env.DB);
  const wheel = await getWheel(env.DB);
  return json({ name: v.name, stamps: v.stamps, goal: v.goal, visits: v.visits, rewards: v.rewards, ready: v.ready, log, phone: cfg.phone, hasPin: v.hasPin,
    wheel: { enabled: !!wheel.enabled, at: wheel.at, slices: wheel.prizes.map((x) => ({ l: x.l, e: x.e || "" })), eligible: wheelEligible(row, wheel) },
    prizes: await cardPrizes(env.DB, row.id) });
}
async function findOrCreateCard(db, name, phone, lang) {
  const key = phoneKey(phone);
  if (key.length < 9) return null;
  let row = await db.prepare("SELECT * FROM cards WHERE phone_key = ?").bind(key).first();
  if (row) return { row, created: false };
  const now = new Date().toISOString();
  await db.prepare("INSERT OR IGNORE INTO cards (id, phone_key, name, phone, created, updated, lang) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(rid(16), key, clean(name, 60) || "Client", clean(phone, 20), now, now, lang === "en" ? "en" : "ro").run();
  row = await db.prepare("SELECT * FROM cards WHERE phone_key = ?").bind(key).first();
  return { row, created: true };
}
async function stampCard(db, row, bookingId) {
  const cfg = await getConfig(db);
  if (row.stamps >= cfg.loyaltyGoal) return { error: "Cardul e plin. Folosește întâi tunsul gratuit." };
  const now = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE cards SET stamps = stamps + 1, visits = visits + 1, updated = ? WHERE id = ?").bind(now, row.id),
    db.prepare("INSERT INTO card_log (id, card_id, ts, kind, booking_id) VALUES (?, ?, ?, 'stamp', ?)").bind(rid(12), row.id, now, bookingId || null),
  ]);
  return { row: await db.prepare("SELECT * FROM cards WHERE id = ?").bind(row.id).first() };
}
async function adminCards(req, env, p, url) {
  const db = env.DB;
  const one = async (id) => db.prepare("SELECT * FROM cards WHERE id = ?").bind(String(id || "")).first();
  if (p === "/cards" && req.method === "GET") {
    const q = (url.searchParams.get("q") || "").trim();
    const digits = q.replace(/\D/g, "").replace(/^(00)?40(?=\d{9})/, "").replace(/^0/, "");
    const rows = q
      ? (await db.prepare("SELECT * FROM cards WHERE name LIKE ?1 OR (?2 <> '' AND phone_key LIKE ?3) ORDER BY updated DESC LIMIT 100").bind(`%${q}%`, digits, `%${digits}%`).all()).results
      : (await db.prepare("SELECT * FROM cards ORDER BY updated DESC LIMIT 100").all()).results;
    const total = await db.prepare("SELECT COUNT(*) AS n FROM cards").first();
    return json({ cards: await Promise.all(rows.map((r) => cardView(db, r))), total: total ? total.n : 0 });
  }
  if (p === "/clients" && req.method === "GET") {
    const q = (url.searchParams.get("q") || "").trim();
    const all = url.searchParams.get("all") === "1";
    const digits = q.replace(/\D/g, "").replace(/^(00)?40(?=\d{9})/, "").replace(/^0/, "");
    const where = [all ? "1 = 1" : "pin IS NOT NULL"];
    const args = [];
    if (q) { where.push(digits ? "(name LIKE ? OR phone_key LIKE ?)" : "name LIKE ?"); args.push(`%${q}%`); if (digits) args.push(`%${digits}%`); }
    const rows = (await db.prepare(`SELECT * FROM cards WHERE ${where.join(" AND ")} ORDER BY name COLLATE NOCASE LIMIT 300`).bind(...args).all()).results;
    const now = nowRO();
    const up = (await db.prepare("SELECT day, start, service_name, phone FROM bookings WHERE status = 'ok' AND day >= ? ORDER BY day, start").bind(now.day).all()).results;
    const next = {};
    for (const b of up) { const k = phoneKey(b.phone); if (!next[k] && (b.day > now.day || b.start >= now.min)) next[k] = { day: b.day, start: b.start, service: b.service_name }; }
    const counts = await db.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN pin IS NOT NULL THEN 1 ELSE 0 END) AS accounts FROM cards").first();
    const clients = await Promise.all(rows.map(async (r) => ({ ...(await cardView(db, r)), next: next[r.phone_key] || null })));
    return json({ clients, total: counts ? counts.total : 0, accounts: counts ? counts.accounts || 0 : 0 });
  }
  if (p === "/cards/one" && req.method === "GET") {
    const row = await one(url.searchParams.get("id"));
    return row ? json(await cardView(db, row)) : err("Cardul nu a fost găsit.", 404);
  }
  if (p === "/cards/new" && req.method === "POST") {
    const b = await body(req);
    if (clean(b.name, 60).length < 2) return err("Scrie numele clientului.");
    const r = await findOrCreateCard(db, b.name, b.phone);
    if (!r) return err("Scrie un număr de telefon valid.");
    return json({ ...(await cardView(db, r.row)), created: r.created });
  }
  if (p === "/cards/stamp" && req.method === "POST") {
    const b = await body(req);
    let row, created = false;
    if (b.bookingId) {
      const bk = await db.prepare("SELECT * FROM bookings WHERE id = ?").bind(String(b.bookingId)).first();
      if (!bk) return err("Programarea nu există.", 404);
      if (await db.prepare("SELECT 1 FROM card_log WHERE booking_id = ? AND kind = 'stamp'").bind(bk.id).first()) return err("Programarea asta are deja bulina pusă.", 409);
      const r = await findOrCreateCard(db, bk.name, bk.phone, bk.lang);
      if (!r) return err("Clientul nu are un număr de telefon valid.");
      row = r.row; created = r.created;
    } else {
      row = await one(b.id);
      if (!row) return err("Cardul nu a fost găsit.", 404);
    }
    const res = await stampCard(db, row, b.bookingId);
    if (res.error) return json({ ...(await cardView(db, row)), created, error: res.error }, 409);
    return json({ ...(await cardView(db, res.row)), created });
  }
  if (p === "/cards/undo" && req.method === "POST") {
    const b = await body(req);
    const row = await one(b.id);
    if (!row) return err("Cardul nu a fost găsit.", 404);
    const last = await db.prepare("SELECT id FROM card_log WHERE card_id = ? AND kind = 'stamp' ORDER BY ts DESC LIMIT 1").bind(row.id).first();
    if (!last || row.stamps <= 0) return err("Nu e nicio bulină de anulat.");
    await db.batch([
      db.prepare("DELETE FROM card_log WHERE id = ?").bind(last.id),
      db.prepare("UPDATE cards SET stamps = MAX(0, stamps - 1), visits = MAX(0, visits - 1), updated = ? WHERE id = ?").bind(new Date().toISOString(), row.id),
    ]);
    return json(await cardView(db, await one(row.id)));
  }
  if (p === "/cards/prizes" && req.method === "GET") {
    return json({ prizes: await cardPrizes(db, url.searchParams.get("id") || "") });
  }
  if (p === "/cards/prize-use" && req.method === "POST") {
    const b = await body(req);
    const pr = await db.prepare("SELECT * FROM prizes WHERE id = ?").bind(String(b.prizeId || "")).first();
    if (!pr) return err("Premiul nu a fost găsit.", 404);
    if (!b.undo && (await rewardToday(db, pr.card_id))) return err("Azi clientul a folosit tunsul gratuit. Premiile de la roată nu se pot combina cu el: îl poate folosi la vizita următoare.", 409);
    await db.prepare("UPDATE prizes SET used = ? WHERE id = ?").bind(b.undo ? null : new Date().toISOString(), String(b.prizeId || "")).run();
    return json({ ok: true });
  }
  if (p === "/cards/spin" && req.method === "POST") {
    const b = await body(req);
    const row = await one(b.id);
    if (!row) return err("Cardul nu a fost găsit.", 404);
    const r = await spinWheel(env, db, row, url.origin, { waitUntil: () => {} });
    if (r.error) return err(r.error, 409);
    return json(r);
  }
  if (p === "/cards/redeem" && req.method === "POST") {
    const b = await body(req);
    const row = await one(b.id);
    if (!row) return err("Cardul nu a fost găsit.", 404);
    const cfg = await getConfig(db);
    if (await usedTodayPrize(db, row.id)) return err("Azi clientul a folosit un premiu de la roată. Tunsul gratuit nu se poate combina cu el: îl poate folosi la vizita următoare.", 409);
    if (row.stamps < cfg.loyaltyGoal) { const n = cfg.loyaltyGoal - row.stamps; return err(`Mai are nevoie de ${n === 1 ? "o bulină" : n + (n >= 20 ? " de" : "") + " buline"}.`); }
    const now = new Date().toISOString();
    await db.batch([
      db.prepare("UPDATE cards SET stamps = 0, rewards = rewards + 1, updated = ? WHERE id = ?").bind(now, row.id),
      db.prepare("INSERT INTO card_log (id, card_id, ts, kind) VALUES (?, ?, ?, 'reward')").bind(rid(12), row.id, now),
    ]);
    return json(await cardView(db, await one(row.id)));
  }
  if (p === "/cards/edit" && req.method === "POST") {
    const b = await body(req);
    const row = await one(b.id);
    if (!row) return err("Cardul nu a fost găsit.", 404);
    const name = clean(b.name, 60) || row.name;
    await db.prepare("UPDATE cards SET name = ?, updated = ? WHERE id = ?").bind(name, new Date().toISOString(), row.id).run();
    return json(await cardView(db, await one(row.id)));
  }
  if (p === "/cards/lang" && req.method === "POST") {
    const b = await body(req);
    await db.prepare("UPDATE cards SET lang = ? WHERE id = ?").bind(b.lang === "en" ? "en" : "ro", String(b.id || "")).run();
    return json({ ok: true });
  }
  if (p === "/cards/resetpin" && req.method === "POST") {
    const b = await body(req);
    const row = await one(b.id);
    if (!row) return err("Cardul nu a fost găsit.", 404);
    await db.batch([
      db.prepare("UPDATE cards SET pin = NULL, fails = 0, locked_until = NULL WHERE id = ?").bind(row.id),
      db.prepare("DELETE FROM sessions WHERE card_id = ?").bind(row.id),
    ]);
    return json(await cardView(db, await one(row.id)));
  }
  if (p === "/cards/delete" && req.method === "POST") {
    const b = await body(req);
    await db.batch([
      db.prepare("DELETE FROM card_log WHERE card_id = ?").bind(String(b.id || "")),
      db.prepare("DELETE FROM sessions WHERE card_id = ?").bind(String(b.id || "")),
      db.prepare("DELETE FROM cards WHERE id = ?").bind(String(b.id || "")),
    ]);
    return json({ ok: true });
  }
  return null;
}

async function clientStatus(req, env) {
  const b = await body(req);
  const list = Array.isArray(b.items) ? b.items.slice(0, 20) : [];
  const out = [];
  for (const it of list) {
    const row = await env.DB.prepare("SELECT id, code, day, start, end, service, service_name, status FROM bookings WHERE id = ?").bind(String(it.id || "")).first();
    if (row && (await safeEqual(String(it.code || ""), row.code))) out.push({ id: row.id, day: row.day, start: row.start, end: row.end, service: row.service_name, svc: row.service, status: row.status });
  }
  return json(out);
}

// ---- vouchere cadou: cerere pe site → plată la frizerie sau prin transfer → frizerul îl activează ----
const VOUCHER_DEFAULT = { enabled: true, amounts: [50, 100, 150, 200], months: 3, payInfo: "" };
// ---- tema de sărbători (zăpadă, luminițe, urare) ----
const HOLIDAY_DEFAULT = { enabled: true, until: "2027-01-07" };
async function getHoliday(db) { return { ...HOLIDAY_DEFAULT, ...((await getSetting(db, "holiday", null)) || {}) }; }
async function getVoucherCfg(db) {
  const v = await getSetting(db, "voucher", null);
  return { ...VOUCHER_DEFAULT, ...(v || {}) };
}
function voucherCode() {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", r = crypto.getRandomValues(new Uint8Array(6));
  return "GASCU-" + Array.from(r, (b) => a[b % a.length]).join("");
}
function addMonths(day, n) { const d = new Date(day + "T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); }
function voucherStatus(v) {
  if (v.status === "active" && v.expires && v.expires < nowRO().day) return "expired";
  return v.status;
}
function voucherPublic(v) {
  const st = voucherStatus(v);
  return { id: v.id, code: st === "pending" ? "" : v.code, kind: v.kind, title: v.title, titleEn: v.title_en || "", amount: v.amount, from: v.from_name, to: v.to_name,
    message: v.message || "", status: st, created: v.created, expires: v.expires || "", used: v.used || "" };
}
async function makeVoucher(db, b, status) {
  const cfg = await getConfig(db), vc = await getVoucherCfg(db);
  const from = clean(b.from, 40), to = clean(b.to, 40), message = clean(b.message, 160), phone = clean(b.phone, 20);
  if (from.length < 2) return { error: "Scrie de la cine e voucherul." };
  if (to.length < 2) return { error: "Scrie pentru cine e voucherul." };
  let kind, svcId = null, title, titleEn, amount;
  if (b.kind === "svc") {
    const svc = cfg.services.find((x) => x.id === b.svc);
    if (!svc) return { error: "Alege un serviciu." };
    kind = "svc"; svcId = svc.id; title = svc.n; titleEn = svc.nEn || svc.n; amount = svc.p;
  } else {
    amount = Math.round(Number(b.amount) || 0);
    if (status === "pending" && !vc.amounts.includes(amount)) return { error: "Alege o sumă din listă." };
    if (amount < 10 || amount > 5000) return { error: "Suma nu e validă." };
    kind = "sum"; title = `${amount} lei`; titleEn = `${amount} lei`;
  }
  if (status === "pending" && phone.replace(/\D/g, "").length < 9) return { error: "Scrie numărul tău de telefon, ca Gașcu să te poată contacta pentru plată." };
  const id = rid(14), now = new Date().toISOString();
  let code = voucherCode();
  for (let i = 0; i < 3 && (await db.prepare("SELECT 1 FROM vouchers WHERE code = ?").bind(code).first()); i++) code = voucherCode();
  const active = status === "active";
  await db.prepare("INSERT INTO vouchers (id, code, kind, svc, title, title_en, amount, from_name, to_name, message, buyer_phone, lang, status, created, paid, expires) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, code, kind, svcId, title, titleEn, amount, from, to, message, phone, b.lang === "en" ? "en" : "ro", status, now, active ? now : null, active ? addMonths(nowRO().day, vc.months) : null).run();
  return { v: await db.prepare("SELECT * FROM vouchers WHERE id = ?").bind(id).first() };
}
async function publicVoucher(req, env, url, ctx) {
  const db = env.DB;
  if (req.method === "GET") {
    const v = await db.prepare("SELECT * FROM vouchers WHERE id = ?").bind(url.searchParams.get("id") || "").first();
    if (!v) return err("Voucherul nu a fost găsit.", 404);
    const vc = await getVoucherCfg(db), cfg = await getConfig(db);
    return json({ ...voucherPublic(v), payInfo: vc.payInfo, months: vc.months, phone: cfg.phone, address: cfg.address });
  }
  const vc = await getVoucherCfg(db);
  if (!vc.enabled) return err("Voucherele nu sunt disponibile acum.", 403);
  const b = await body(req);
  const pend = await db.prepare("SELECT COUNT(*) AS n FROM vouchers WHERE status = 'pending' AND buyer_phone = ?").bind(clean(b.phone, 20)).first();
  if (pend && pend.n >= 5) return err("Ai deja mai multe vouchere care așteaptă plata. Sună-l pe Gașcu.", 429);
  const r = await makeVoucher(db, b, "pending");
  if (r.error) return err(r.error);
  ctx.waitUntil(notify(env, db, "🎁 Cerere voucher cadou", `${r.v.title} · de la ${r.v.from_name} (${r.v.buyer_phone}) pentru ${r.v.to_name}. Activează-l din agendă după plată.`, url.origin));
  return json(voucherPublic(r.v));
}
async function adminVouchers(req, env, p, url) {
  const db = env.DB;
  const one = async (id) => db.prepare("SELECT * FROM vouchers WHERE id = ? OR code = ?").bind(String(id || ""), String(id || "").toUpperCase()).first();
  const out = (v) => ({ ...voucherPublic(v), code: v.code, buyerPhone: v.buyer_phone || "", lang: v.lang || "ro", paid: v.paid || "", rawStatus: v.status });
  if (p === "/vouchers" && req.method === "GET") {
    const q = (url.searchParams.get("q") || "").trim();
    const rows = q
      ? (await db.prepare("SELECT * FROM vouchers WHERE code LIKE ?1 OR from_name LIKE ?1 OR to_name LIKE ?1 OR buyer_phone LIKE ?1 ORDER BY created DESC LIMIT 200").bind(`%${q}%`).all()).results
      : (await db.prepare("SELECT * FROM vouchers ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, created DESC LIMIT 200").all()).results;
    return json({ vouchers: rows.map(out) });
  }
  if (p === "/vouchers/one" && req.method === "GET") { const v = await one(url.searchParams.get("id")); return v ? json(out(v)) : err("Voucherul nu a fost găsit.", 404); }
  if (p === "/vouchers/new" && req.method === "POST") { const r = await makeVoucher(db, await body(req), "active"); return r.error ? err(r.error) : json(out(r.v)); }
  const b = await body(req);
  const v = await one(b.id);
  if (!v) return err("Voucherul nu a fost găsit.", 404);
  const now = new Date().toISOString();
  if (p === "/vouchers/pay" && req.method === "POST") {
    if (v.status !== "pending") return err("Voucherul nu mai așteaptă plata.");
    const vc = await getVoucherCfg(db);
    await db.prepare("UPDATE vouchers SET status = 'active', paid = ?, expires = ? WHERE id = ?").bind(now, addMonths(nowRO().day, vc.months), v.id).run();
  } else if (p === "/vouchers/use" && req.method === "POST") {
    const st = voucherStatus(v);
    if (st === "pending") return err("Voucherul n-a fost plătit încă.");
    if (st === "used") return err("Voucherul a fost deja folosit.");
    if (st === "cancelled") return err("Voucherul a fost anulat.");
    if (st === "expired" && !b.force) return err("Voucherul a expirat. Apasă din nou dacă vrei să-l accepți totuși.", 409);
    await db.prepare("UPDATE vouchers SET status = 'used', used = ? WHERE id = ?").bind(now, v.id).run();
  } else if (p === "/vouchers/unuse" && req.method === "POST") {
    if (v.status !== "used") return err("Voucherul nu e folosit.");
    await db.prepare("UPDATE vouchers SET status = 'active', used = NULL WHERE id = ?").bind(v.id).run();
  } else if (p === "/vouchers/cancel" && req.method === "POST") {
    await db.prepare("UPDATE vouchers SET status = 'cancelled' WHERE id = ?").bind(v.id).run();
  } else return err("Nu există.", 404);
  return json(out(await one(v.id)));
}

// ---- magazin: produse de styling ----
// Clientul rezervă online, iar produsele îl așteaptă la frizerie; plătește când le ridică (fără plăți online).
// Stocul se scade la rezervare și revine dacă se anulează comanda. Stoc gol (NULL) = nelimitat.
const SHOP_MAX_QTY = 5, SHOP_MAX_LINES = 10;
const IMG_MAX = 1_400_000; // ~1 MB de poză (base64)
const orderCode = () => { const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", r = crypto.getRandomValues(new Uint8Array(4)); return Array.from(r, (b) => a[b % a.length]).join(""); };
// poza pusă din agendă (în baza de date) are prioritate; altfel poza de început din public/produse/
const imgUrl = (p) => (p.img_v ? `/api/shop/img?id=${encodeURIComponent(p.id)}&v=${encodeURIComponent(p.img_v)}` : p.pic || "");
function productPublic(p) {
  return { id: p.id, name: p.name, nameEn: p.name_en || "", brand: p.brand || "", descr: p.descr || "", descrEn: p.descr_en || "", price: p.price,
    stock: p.stock === null || p.stock === undefined ? null : Math.max(0, p.stock), img: imgUrl(p) };
}
const PRODUCT_COLS = "id, name, name_en, brand, descr, descr_en, price, stock, img_v, pic, active, sort, created, updated"; // fără poză (e mare)
async function shopList(db, all) {
  return (await db.prepare(`SELECT ${PRODUCT_COLS} FROM products ${all ? "" : "WHERE active = 1"} ORDER BY sort, created`).all()).results;
}
function orderPublic(o) {
  let items = []; try { items = JSON.parse(o.items); } catch (e) {}
  return { id: o.id, code: o.code, items, total: o.total, status: o.status, created: o.created, updated: o.updated || "" };
}
// poza vine din agendă ca data URL (JPEG/WEBP/PNG micșorat în telefon); verificăm că e chiar o imagine
function parseImg(s) {
  const m = /^data:image\/(jpeg|webp|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(s || ""));
  if (!m || m[2].length > IMG_MAX) return null;
  let bin; try { bin = atob(m[2].slice(0, 24)); } catch (e) { return null; }
  const b = Array.from(bin, (c) => c.charCodeAt(0));
  const ok = m[1] === "jpeg" ? b[0] === 0xff && b[1] === 0xd8 : m[1] === "png" ? b[0] === 0x89 && b[1] === 0x50 : bin.slice(0, 4) === "RIFF" && bin.slice(8, 12) === "WEBP";
  return ok ? m[1] + ";" + m[2] : null;
}
async function shopImage(env, url) {
  const row = await env.DB.prepare("SELECT img FROM products WHERE id = ?").bind(url.searchParams.get("id") || "").first();
  if (!row || !row.img) return new Response("", { status: 404 });
  const [type, b64] = row.img.split(";");
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return new Response(bin, { headers: { "content-type": "image/" + type, "cache-control": "public, max-age=31536000, immutable" } });
}
async function restock(db, items) {
  const st = items.filter((x) => x.id && x.qty > 0).map((x) => db.prepare("UPDATE products SET stock = stock + ? WHERE id = ? AND stock IS NOT NULL").bind(x.qty, x.id));
  if (st.length) await db.batch(st);
}
async function placeOrder(req, env, ctx) {
  const db = env.DB, b = await body(req);
  const lang = b.lang === "en" ? "en" : "ro";
  const name = clean(b.name, 60), phone = clean(b.phone, 20), note = clean(b.note, 200);
  if (name.length < 2) return err("Scrie-ți numele.");
  if (phone.replace(/\D/g, "").length < 9) return err("Scrie un număr de telefon valid.");
  const want = new Map();
  for (const x of Array.isArray(b.items) ? b.items : []) {
    const id = String(x && x.id || ""), q = Math.round(Number(x && x.qty) || 0);
    if (id && q > 0) want.set(id, Math.min(SHOP_MAX_QTY, (want.get(id) || 0) + q));
  }
  if (!want.size) return err("Coșul e gol.");
  if (want.size > SHOP_MAX_LINES) return err("Prea multe produse într-o comandă.");
  const open = await db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status IN ('new','ready') AND replace(replace(replace(phone,' ',''),'-',''),'+','') LIKE ?").bind("%" + phone.replace(/\D/g, "").slice(-9)).first();
  if (open && open.n >= 3) return err("Ai deja 3 comenzi care te așteaptă. Ridică-le sau sună-l pe Gașcu.", 429);
  const ids = [...want.keys()];
  const rows = (await db.prepare(`SELECT ${PRODUCT_COLS} FROM products WHERE active = 1 AND id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all()).results;
  if (rows.length !== ids.length) return err("Un produs din coș nu mai e disponibil. Reîncarcă pagina.", 409);
  const items = rows.map((p) => ({ id: p.id, name: p.name, nameEn: p.name_en || "", brand: p.brand || "", price: p.price, qty: want.get(p.id) }));
  // rezervăm stocul: fiecare scădere reușește doar dacă mai e destul; dacă una nu reușește, le punem pe celelalte la loc
  const limited = items.filter((x) => rows.find((p) => p.id === x.id).stock !== null);
  if (limited.length) {
    const res = await db.batch(limited.map((x) => db.prepare("UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?").bind(x.qty, x.id, x.qty)));
    const failed = limited.filter((x, i) => !res[i].meta.changes);
    if (failed.length) {
      await restock(db, limited.filter((x, i) => res[i].meta.changes));
      const f = failed[0], left = Math.max(0, rows.find((p) => p.id === f.id).stock);
      return err(left ? `Din „${f.name}” mai sunt doar ${left} bucăți.` : `„${f.name}” s-a epuizat între timp.`, 409);
    }
  }
  const total = items.reduce((a, x) => a + x.price * x.qty, 0);
  const id = rid(12), k = rid(16), code = orderCode(), now = new Date().toISOString();
  await db.prepare("INSERT INTO orders (id, k, code, items, total, name, phone, note, lang, status, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)")
    .bind(id, k, code, JSON.stringify(items), total, name, phone, note, lang, now).run();
  const lines = items.map((x) => `${x.qty}× ${x.brand ? x.brand + " " : ""}${x.name} (${x.price * x.qty} lei)`).join("\n");
  ctx.waitUntil(notify(env, db, `🛍️ Comandă produse #${code}`, `${name} · ${phone}\n${lines}\nTotal: ${total} lei · plătește la ridicare${note ? "\nNotă: " + note : ""}`, new URL(req.url).origin, "/admin?tab=produse"));
  return json({ ...orderPublic({ id, code, items: JSON.stringify(items), total, status: "new", created: now }), k });
}
async function publicShop(req, env, url, ctx) {
  const db = env.DB;
  if (url.pathname === "/api/shop" && req.method === "GET") {
    const cfg = await getConfig(db);
    return json({ products: (await shopList(db, false)).map(productPublic), phone: cfg.phone, address: cfg.address });
  }
  if (url.pathname === "/api/shop/img" && req.method === "GET") return await shopImage(env, url);
  if (url.pathname === "/api/shop/order" && req.method === "POST") return await placeOrder(req, env, ctx);
  // comenzile mele: clientul trimite [{id,k}] salvate în telefon
  if (url.pathname === "/api/shop/mine" && req.method === "POST") {
    const b = await body(req), out = [];
    for (const x of (Array.isArray(b.items) ? b.items : []).slice(0, 20)) {
      const o = await db.prepare("SELECT * FROM orders WHERE id = ?").bind(String(x && x.id || "")).first();
      if (o && (await safeEqual(String(x.k || ""), o.k))) out.push(orderPublic(o));
    }
    return json({ orders: out });
  }
  if (url.pathname === "/api/shop/cancel" && req.method === "POST") {
    const b = await body(req);
    const o = await db.prepare("SELECT * FROM orders WHERE id = ?").bind(String(b.id || "")).first();
    if (!o || !(await safeEqual(String(b.k || ""), o.k))) return err("Comanda nu a fost găsită.", 404);
    if (o.status !== "new" && o.status !== "ready") return err("Comanda nu mai poate fi anulată.", 409);
    const r = await db.prepare("UPDATE orders SET status = 'cancelled', updated = ? WHERE id = ? AND status IN ('new','ready')").bind(new Date().toISOString(), o.id).run();
    if (r.meta.changes) {
      await restock(db, JSON.parse(o.items));
      ctx.waitUntil(notify(env, db, `❌ Comandă anulată #${o.code}`, `${o.name} · ${o.phone} a anulat comanda de produse (${o.total} lei).`, url.origin, "/admin?tab=produse"));
    }
    return json(orderPublic(await db.prepare("SELECT * FROM orders WHERE id = ?").bind(o.id).first()));
  }
  return err("Nu există.", 404);
}
async function adminShop(req, env, p, url) {
  const db = env.DB;
  const out = (x) => ({ ...productPublic(x), active: !!x.active, sort: x.sort });
  if (p === "/products" && req.method === "GET") return json({ products: (await shopList(db, true)).map(out) });
  if (p === "/products/save" && req.method === "POST") {
    const b = await body(req);
    const name = clean(b.name, 60);
    if (name.length < 2) return err("Scrie numele produsului.");
    const price = Math.round(Number(b.price));
    if (!(price >= 1 && price <= 5000)) return err("Prețul trebuie să fie între 1 și 5000 lei.");
    const stockRaw = String(b.stock ?? "").trim();
    const stock = stockRaw === "" ? null : Math.round(Number(stockRaw));
    if (stock !== null && !(stock >= 0 && stock <= 9999)) return err("Stocul nu e valid (lasă gol dacă nu vrei să-l numeri).");
    const now = new Date().toISOString();
    let img;                                   // undefined = rămâne poza veche; null = fără poză
    if (b.img === null || b.img === "") img = null;
    else if (b.img !== undefined) { img = parseImg(b.img); if (!img) return err("Poza nu a putut fi citită. Încearcă altă poză (JPG sau PNG)."); }
    const f = [name, clean(b.nameEn, 60), clean(b.brand, 40), clean(b.descr, 220), clean(b.descrEn, 220), price, stock, b.active === false ? 0 : 1];
    let id = String(b.id || "");
    if (id) {
      const cur = await db.prepare("SELECT id FROM products WHERE id = ?").bind(id).first();
      if (!cur) return err("Produsul nu a fost găsit.", 404);
      await db.prepare("UPDATE products SET name = ?, name_en = ?, brand = ?, descr = ?, descr_en = ?, price = ?, stock = ?, active = ?, updated = ? WHERE id = ?").bind(...f, now, id).run();
    } else {
      id = rid(10);
      const last = await db.prepare("SELECT COALESCE(MAX(sort), 0) AS m FROM products").first();
      await db.prepare("INSERT INTO products (id, name, name_en, brand, descr, descr_en, price, stock, active, sort, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(id, ...f, (last ? last.m : 0) + 1, now, now).run();
    }
    if (img !== undefined) await db.prepare("UPDATE products SET img = ?, img_v = ?, pic = CASE WHEN ? IS NULL THEN NULL ELSE pic END WHERE id = ?").bind(img, img ? rid(6) : null, img, id).run();
    return json(out(await db.prepare(`SELECT ${PRODUCT_COLS} FROM products WHERE id = ?`).bind(id).first()));
  }
  if (p === "/products/delete" && req.method === "POST") {
    const b = await body(req);
    await db.prepare("DELETE FROM products WHERE id = ?").bind(String(b.id || "")).run();
    return json({ ok: true });
  }
  if (p === "/products/order" && req.method === "POST") {
    const b = await body(req);
    const ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, 200).map(String);
    if (ids.length) await db.batch(ids.map((id, i) => db.prepare("UPDATE products SET sort = ? WHERE id = ?").bind(i + 1, id)));
    return json({ ok: true });
  }
  if (p === "/orders" && req.method === "GET") {
    const all = url.searchParams.get("all") === "1";
    const rows = (await db.prepare(`SELECT * FROM orders ${all ? "" : "WHERE status IN ('new','ready')"} ORDER BY CASE status WHEN 'new' THEN 0 WHEN 'ready' THEN 1 ELSE 2 END, created DESC LIMIT 200`).all()).results;
    const n = await db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'new'").first();
    return json({ orders: rows.map((o) => ({ ...orderPublic(o), name: o.name, phone: o.phone, note: o.note || "", lang: o.lang || "ro" })), fresh: n ? n.n : 0 });
  }
  if (p === "/orders/status" && req.method === "POST") {
    const b = await body(req);
    const to = String(b.status || "");
    if (!["new", "ready", "done", "cancelled"].includes(to)) return err("Stare necunoscută.");
    const o = await db.prepare("SELECT * FROM orders WHERE id = ?").bind(String(b.id || "")).first();
    if (!o) return err("Comanda nu a fost găsită.", 404);
    if (o.status === "cancelled" && to !== "cancelled") return err("Comanda e anulată. Fă una nouă dacă e nevoie.", 409);
    if (o.status !== to) {
      await db.prepare("UPDATE orders SET status = ?, updated = ? WHERE id = ?").bind(to, new Date().toISOString(), o.id).run();
      if (to === "cancelled") await restock(db, JSON.parse(o.items));
    }
    const r = await db.prepare("SELECT * FROM orders WHERE id = ?").bind(o.id).first();
    return json({ ...orderPublic(r), name: r.name, phone: r.phone, note: r.note || "", lang: r.lang || "ro" });
  }
  return null;
}

// ---- admin ----
async function admin(req, env, url) {
  const db = env.DB;
  const p = url.pathname.replace("/api/admin", "");
  if (p === "/login") return json({ ok: true });
  if (p.startsWith("/cards") || p === "/clients") { const r = await adminCards(req, env, p, url); if (r) return r; }
  if (p.startsWith("/vouchers")) return await adminVouchers(req, env, p, url);
  if (p.startsWith("/products") || p.startsWith("/orders")) { const r = await adminShop(req, env, p, url); if (r) return r; }
  if (p === "/voucher-cfg" && req.method === "GET") return json(await getVoucherCfg(db));
  if (p === "/voucher-cfg" && req.method === "POST") {
    const b = await body(req);
    const amounts = [...new Set((Array.isArray(b.amounts) ? b.amounts : []).map((x) => Math.round(Number(x) || 0)).filter((x) => x >= 10 && x <= 5000))].sort((a, c) => a - c).slice(0, 8);
    if (!amounts.length) return err("Pune cel puțin o sumă.");
    const months = Math.round(Number(b.months) || 3);
    const v = { enabled: !!b.enabled, amounts, months: months >= 1 && months <= 24 ? months : 3, payInfo: String(b.payInfo ?? "").replace(/\r/g, "").replace(/[\u0000-\u0009\u000b-\u001f<>]/g, "").trim().slice(0, 300) };
    await setSetting(db, "voucher", v);
    return json(v);
  }
  if (p === "/holiday" && req.method === "GET") return json(await getHoliday(db));
  if (p === "/holiday" && req.method === "POST") {
    const b = await body(req);
    const v = { enabled: !!b.enabled, until: DAY_RE.test(String(b.until || "")) ? String(b.until) : HOLIDAY_DEFAULT.until };
    await setSetting(db, "holiday", v);
    return json(v);
  }
  if (p === "/bookings" && req.method === "GET") {
    const from = url.searchParams.get("from"), to = url.searchParams.get("to");
    if (!DAY_RE.test(from || "") || !DAY_RE.test(to || "")) return err("Interval invalid.");
    const b = await db.prepare("SELECT id, day, start, end, service, service_name, price, name, phone, created, status, lang, EXISTS(SELECT 1 FROM card_log l WHERE l.booking_id = bookings.id AND l.kind = 'stamp') AS stamped FROM bookings WHERE day >= ? AND day <= ? ORDER BY day, start").bind(from, to).all();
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
      `INSERT INTO bookings (id, code, day, start, end, service, service_name, price, name, phone, created, lang)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12
       WHERE NOT EXISTS (SELECT 1 FROM bookings WHERE day = ?3 AND status = 'ok' AND start < ?5 AND ?4 < end)`
    ).bind(rid(10), rid(16), day, start, end, svc.id, svc.n, svc.p + surchargeFor(await getSpecial(db), day), name, phone, new Date().toISOString(), b.lang === "en" ? "en" : "ro").run();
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
  if (p === "/special" && req.method === "GET") return json({ list: await getSpecial(db) });
  if (p === "/wheel" && req.method === "GET") return json(await getWheel(db));
  if (p === "/wheel" && req.method === "POST") {
    const b = await body(req);
    const prizes = (Array.isArray(b.prizes) ? b.prizes : []).slice(0, 12).map((x, i) => ({
      id: clean(x.id, 20).replace(/[^a-z0-9_-]/gi, "") || "x" + i, l: clean(x.l, 28), e: clean(x.e, 28), d: clean(x.d, 60), de: clean(x.de, 60), w: Math.max(0, Math.min(1000, Math.round(Number(x.w) || 0))),
    })).filter((x) => x.l);
    if (prizes.length < 2) return err("Roata trebuie să aibă cel puțin 2 premii.");
    if (!prizes.some((x) => x.w > 0)) return err("Măcar un premiu trebuie să aibă șanse mai mari ca 0.");
    const cfg = await getConfig(db);
    const at = Math.round(Number(b.at) || 5);
    if (at < 1 || at >= cfg.loyaltyGoal) return err(`Roata trebuie să vină înainte de tunsul gratuit (între 1 și ${cfg.loyaltyGoal - 1} buline).`);
    const w = { enabled: !!b.enabled, at, prizes };
    await setSetting(db, "wheel", w);
    return json(w);
  }
  if (p === "/special" && req.method === "POST") {
    const b = await body(req);
    const list = (Array.isArray(b.list) ? b.list : []).slice(0, 60).map((x) => {
      const from = String(x.from || ""), to = String(x.to || x.from || "");
      if (!DAY_RE.test(from) || !DAY_RE.test(to) || to < from) return null;
      const o = Array.isArray(x.open) ? [Math.round(Number(x.open[0])), Math.round(Number(x.open[1]))] : null;
      const open = o && o[0] >= 0 && o[1] <= 24 && o[1] > o[0] ? o : null;
      if (Array.isArray(x.open) && !open) return null;
      const sur = Math.round(Number(x.surcharge) || 0);
      return { from, to, open, note: clean(x.note, 60), ...(open && sur > 0 && sur <= 1000 ? { surcharge: sur } : {}) };
    });
    if (list.some((x) => !x)) return err("Verifică datele: ziua de sfârșit nu poate fi înaintea celei de început, iar ora de închidere trebuie să fie după cea de deschidere.");
    list.sort((a, c) => a.from.localeCompare(c.from));
    await setSetting(db, "special", list);
    // frizerul a salvat lista lui: modificările automate de sărbători nu se mai aplică peste ea
    for (const k of ["sp_ajun_2026", "sp_rev_plus50_2026", ...SPECIAL_ADD.map((m) => m.key)]) await setSetting(db, k, true);
    return json({ list });
  }
  if (p === "/config" && req.method === "POST") {
    const b = await body(req);
    const cur = await getConfig(db);
    const services = Array.isArray(b.services) ? b.services.slice(0, 20).map((s, i) => ({
      id: clean(s.id, 30).replace(/[^a-z0-9_-]/gi, "") || "s" + i, n: clean(s.n, 40), d: clean(s.d, 160),
      p: Math.max(0, Math.round(Number(s.p) || 0)), m: Math.min(480, Math.max(10, Math.round((Number(s.m) || 30) / 10) * 10)),
      nEn: clean(s.nEn, 40), dEn: clean(s.dEn, 160),
    })).filter((s) => s.n) : cur.services;
    const hours = {};
    for (let d = 0; d < 7; d++) {
      const h = b.hours ? b.hours[d] : cur.hours[d];
      hours[d] = Array.isArray(h) && h[1] > h[0] && h[0] >= 0 && h[1] <= 24 ? [Math.round(h[0]), Math.round(h[1])] : null;
    }
    const goal = Math.round(Number(b.loyaltyGoal ?? cur.loyaltyGoal));
    const da = Math.round(Number(b.daysAhead ?? cur.daysAhead));
    const until = b.bookUntil === undefined ? cur.bookUntil : DAY_RE.test(String(b.bookUntil)) ? String(b.bookUntil) : "";
    const next = { services, hours, step: cur.step, daysAhead: da >= 1 && da <= 120 ? da : cur.daysAhead, bookUntil: until, loyaltyGoal: goal >= 3 && goal <= 30 ? goal : cur.loyaltyGoal, phone: clean(b.phone ?? cur.phone, 30), address: clean(b.address ?? cur.address, 120) };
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
  if (p === "/push/key" && req.method === "GET") return json({ key: (await vapidKeys(db)).pub });
  if (p === "/push/subscribe" && req.method === "POST") {
    const b = await body(req);
    const sub = b.subscription || {};
    if (!/^https:\/\//.test(sub.endpoint || "") || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return err("Abonare invalidă.");
    await db.prepare("INSERT INTO push_subs (endpoint, p256dh, auth, label, created) VALUES (?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth")
      .bind(sub.endpoint, sub.keys.p256dh, sub.keys.auth, clean(b.label, 60), new Date().toISOString()).run();
    return json({ ok: true });
  }
  if (p === "/push/unsubscribe" && req.method === "POST") {
    const b = await body(req);
    await db.prepare("DELETE FROM push_subs WHERE endpoint = ?").bind(String(b.endpoint || "")).run();
    return json({ ok: true });
  }
  if (p === "/push/status" && req.method === "GET") {
    const r = await db.prepare("SELECT COUNT(*) AS n FROM push_subs").first();
    return json({ devices: r ? r.n : 0 });
  }
  if (p === "/push/test" && req.method === "POST") {
    const n = await pushAll(env, db, { title: "🔔 Test Better Call Gașcu", body: "Notificările funcționează. Așa vei afla de fiecare programare nouă.", url: "/admin" }, url.origin);
    return n ? json({ ok: true, sent: n }) : err("N-am putut trimite. Pornește întâi notificările pe telefon.");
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
    if (!url.pathname.startsWith("/api/")) {
      // adrese scrise greșit: /Admin, /admin.html/, /agenda etc. duc la agendă
      const low = decodeURIComponent(url.pathname).toLowerCase().replace(/\/+$/, "");
      if (low !== "/admin" && /admin|agend|programari/.test(low)) return Response.redirect(url.origin + "/admin", 302);
      return env.ASSETS.fetch(req);
    }
    await ensureSchema(env.DB);
    try {
      if (url.pathname === "/api/config") {
        const cfg = await getConfig(env.DB);
        const now = nowRO();
        const special = (await getSpecial(env.DB)).filter((x) => x.to >= now.day);
        const wheel = await getWheel(env.DB);
        const hol = await getHoliday(env.DB), vc = await getVoucherCfg(env.DB);
        return json({ holiday: !!hol.enabled && now.day <= hol.until, voucher: { enabled: !!vc.enabled, amounts: vc.amounts, months: vc.months, transfer: !!vc.payInfo }, wheel: { enabled: !!wheel.enabled, at: wheel.at, slices: wheel.prizes.map((x) => ({ l: x.l, e: x.e || "" })) }, loyaltyGoal: cfg.loyaltyGoal, services: cfg.services, hours: cfg.hours, special, step: cfg.step, daysAhead: cfg.daysAhead, bookUntil: cfg.bookUntil, lastDay: lastBookDay(cfg, now.day), phone: cfg.phone, address: cfg.address, now });
      }
      if (url.pathname === "/api/busy") {
        const now = nowRO();
        return json({ now, busy: await busyFor(env.DB, now.day, addDays(now.day, 60)) });
      }
      if (url.pathname === "/api/book" && req.method === "POST") return await book(req, env, ctx);
      if (url.pathname === "/api/cancel" && req.method === "POST") return await cancelByClient(req, env, ctx);
      if (url.pathname === "/api/mine" && req.method === "POST") return await clientStatus(req, env);
      if (url.pathname === "/api/ics" && req.method === "GET") return await ics(req, env, url);
      if (url.pathname === "/api/card" && req.method === "GET") return await publicCard(env, url);
      if (url.pathname === "/api/card/spin" && req.method === "POST") {
        const b = await body(req);
        const id = String(b.id || "");
        const row = id.length >= 10 ? await env.DB.prepare("SELECT * FROM cards WHERE id = ?").bind(id).first() : null;
        if (!row) return err("Cardul nu a fost găsit.", 404);
        const r = await spinWheel(env, env.DB, row, url.origin, ctx);
        return r.error ? err(r.error, 409) : json(r);
      }
      if (url.pathname.startsWith("/api/account/")) return await account(req, env, url, ctx);
      if (url.pathname === "/api/voucher") return await publicVoucher(req, env, url, ctx);
      if (url.pathname === "/api/shop" || url.pathname.startsWith("/api/shop/")) return await publicShop(req, env, url, ctx);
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
