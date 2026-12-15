# Better Call Gașcu 💈

Site-ul frizeriei, cu programări online, agendă pentru frizer și notificări pe Telegram.

- **Site-ul public** (`/`): servicii, prețuri, program și programare online. Clienții nu au nevoie de cont.
- **Agenda** (`/admin`): programările pe zile, anulări, programări primite la telefon, ore blocate, prețuri, program și Telegram. Intri cu parola ta.
- **Notificări**: un mesaj pe Telegram la fiecare programare nouă sau anulare.

## Punerea online

1. În Cloudflare: **Workers & Pages → Create → Import a repository** și alege repository-ul ăsta. Apasă **Deploy**.
2. În **Settings → Domains & Routes**, pornește adresa **workers.dev**.
3. Deschide `adresa-ta/admin`. Prima dată îți cere **codul de activare** (îl are proprietarul) și îți alegi parola.

## Notificări pe Telegram

1. În Telegram caută **@BotFather**, scrie `/newbot`, alege un nume și un username care se termină în `bot`.
2. Copiază cheia primită și lipește-o în agendă, la **Notificări Telegram**.
3. Deschide botul tău în Telegram și apasă **Start**, apoi în agendă apasă **Conectează Telegram**.

## Agenda pe telefon

Deschide `/admin` în Chrome sau Safari pe telefon și alege **Adaugă pe ecranul principal**. Se deschide ca o aplicație.

## Programările în Calendarul iPhone-ului

În agendă, la **Notificări → Agenda în Calendarul telefonului**, apasă **📅 Adaugă în Calendar** pe iPhone și confirmă cu **Subscribe**. Programările (nume, serviciu, telefon) apar în aplicația Calendar și în widgetul ei și se actualizează singure. Linkul e secret; dacă ajunge la altcineva, apasă **Schimbă linkul** și adaugă calendarul din nou.

Agenda deschide direct o zi cu `/admin?day=2026-12-18`.

## Domeniu propriu (opțional)

Cumpără un domeniu (ex. `bettercallgascu.ro`) și adaugă-l în Cloudflare la **Workers & Pages → better-call-gascu → Settings → Domains & Routes**.

## Pentru programatori

- Cloudflare Worker (`src/index.js`), fișiere statice în `public/`, bază de date D1 (tabelele se creează singure la prima cerere).
- Local: `npm install`, opțional `.dev.vars` după `.dev.vars.example`, apoi `npm run dev`.
