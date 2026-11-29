# Better Call Gașcu 💈

Site-ul frizeriei, cu programări online, agendă pentru frizer și notificări pe Telegram.

- **Site-ul public** (`/`): servicii, prețuri, program și programare online. Clienții nu au nevoie de cont.
- **Agenda** (`/admin`): programările pe zile, anulări, programări primite la telefon, ore blocate, prețuri, program și Telegram. Intri cu parola ta.
- **Notificări**: un mesaj pe Telegram la fiecare programare nouă sau anulare.

## Punerea online (o singură dată, ~10 minute)

1. Apasă butonul de mai jos și fă-ți cont gratuit pe Cloudflare (sau intră în cel pe care îl ai).

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/gascu17-cmd/better-call-gascu)

2. Cloudflare îți cere să conectezi GitHub-ul: acceptă. Va face o copie a proiectului în contul tău.
3. La **ADMIN_PASSWORD** scrie parola cu care vei intra în agendă. Alege una lungă, doar a ta.
4. La **TELEGRAM_BOT_TOKEN** poți lăsa gol deocamdată (vezi mai jos).
5. Baza de date **DB** se creează singură. Apasă **Create and deploy**.
6. După 1–2 minute primești adresa site-ului, de forma `better-call-gascu.<cont>.workers.dev`.
   Agenda e la aceeași adresă, cu `/admin` la final.

## Notificări pe Telegram

1. În Telegram caută **@BotFather**, scrie `/newbot`, alege un nume (ex. *Gascu Programari*) și un username care se termină în `bot`.
2. BotFather îți dă o cheie (token), de forma `123456:ABC...`. N-o da nimănui.
3. În Cloudflare: **Workers & Pages → better-call-gascu → Settings → Variables and Secrets → Add**.
   Tip **Secret**, nume `TELEGRAM_BOT_TOKEN`, valoarea = cheia. Salvează (**Deploy**).
4. În Telegram, deschide botul tău și apasă **Start**.
5. Intră în agendă (`/admin`) → **Notificări Telegram** → **Conectează Telegram**. Primești un mesaj de confirmare.

## Agenda pe telefon

Deschide `/admin` în Chrome sau Safari pe telefon și alege **Adaugă pe ecranul principal**. Se deschide ca o aplicație.

## Domeniu propriu (opțional)

Cumpără un domeniu (ex. `bettercallgascu.ro`) și adaugă-l în Cloudflare la **Workers & Pages → better-call-gascu → Settings → Domains & Routes**.

## Pentru programatori

- Cloudflare Worker (`src/index.js`), fișiere statice în `public/`, bază de date D1 (tabelele se creează singure la prima cerere).
- Local: `npm install`, creează `.dev.vars` după `.dev.vars.example`, apoi `npm run dev`.
