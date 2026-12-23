**English** | [Português](README.pt-BR.md)

# Amana

*Amana* means "rain" in Tupi, an Indigenous Brazilian language. In Belém, the afternoon rain is the relief after the muggy heat; Amana is the relief for whoever spends the day answering "do you have a slot?" on WhatsApp.

Online scheduling for small service businesses, such as barbershops, salons and studios, made for people who organize everything on their phone, working alone or with a small team. The interface is in Portuguese.

The owner installs the schedule on the phone's home screen, like an app. The customer gets a link, picks the service, day and time and books by themselves, without downloading anything or creating an account. On the other side, the owner sees the booking appear and talks to the customer on WhatsApp with ready-made messages.

## What it does

**For the owner**
- Day and week views, with free slots visible.
- Book, confirm, complete, edit and cancel appointments, with a ready-made WhatsApp message for each case.
- One-tap reminder for tomorrow's customers.
- Working hours per weekday (morning and afternoon, for example), days off, blocked and extra time slots.
- Optional price per service, shown on the booking link (no payment in the app).
- Services with their own duration: a 60-minute "Haircut + beard" takes a full hour in the schedule.
- Several staff members: each with the services they perform, their own days off and schedule, with a filter by person. With a single person, none of this shows up.
- A schedule link for each staff member: no login and read-only, it shows their customers for today and tomorrow. The owner can change the link at any time and decides whether it shows customers' WhatsApp numbers.
- Customer list with search and history.
- Automatic weekly backup to Google Drive, and manual backup on demand.

**For the customer, through the booking link**
- Can book more than one service in the same visit (durations add up).
- Picks the service, the day and a time where that service fits entirely.
- When more than one person performs the service, picks who, or "No preference".
- Gives only name and WhatsApp number.
- Never sees other customers' data, only free slots.

## How it works inside

| Part | Tool |
|---|---|
| App | React + TypeScript, bundled with Vite and installable as a PWA |
| Database, login and access rules | Supabase (Postgres with RLS) |
| Site hosting | Cloudflare, which publishes every change to `main` |
| Automatic backup | Google Apps Script in the business's own Drive |

Each business has everything in its own accounts (Google, Supabase, GitHub and Cloudflare). There is no central server, and no customer's data is mixed with another's.

The important rules live in the database, not only in the app. The public page reads no table: it only calls two functions, `horarios_publicos()` (public slots) and `agendar_publico()` (public booking). The database checks again that the slot is free, that the service is active and that the request respects the anti-abuse limits (per IP, per WhatsApp number and in total per hour). This way two customers never get the same slot, even when booking at the same time.

## Run locally

Requires Node 22 or newer.

```bash
npm install
cp .env.example .env   # fill in VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY and VITE_NOME_NEGOCIO (business name)
npm run dev            # opens the app in development mode
npm test               # runs all tests
npm run build          # builds the site into dist/
```

To check the look of every screen with sample data (without a real Supabase), `node scripts/prints/tirar-prints.mjs <folder>` starts a fake Supabase and the app and takes screenshots at 360, 390 and 1280 px in a headless Chromium (`NAVEGADOR=` picks the browser; `PORTA_FALSO`, `PORTA_APP` and `PORTA_CDP` change the ports).

Database tests use PGlite, a Postgres that runs inside the process itself, with the same migrations as production. You do not need a Supabase project to run them.

## Code layout

```
src/
  lib/        screen-independent rules: free slots, phone, WhatsApp, backup
  data/       Supabase access
  ui/         owner screens
  ui/publico/ customer booking page
supabase/
  migrations/ database schema, in order (0001, 0002, …)
  seed.sql    initial configuration
apps-script/  automatic backup to Google Drive
scripts/      backup restore
tests/        tests of rules, data, database and screens
docs/         deployment guide and owner manual
```

## Database changes

Each database change is a new, sequentially numbered file in `supabase/migrations/`. Files already applied are not edited.

To update a live project, run in Supabase's **SQL Editor** only the missing migrations, in order. When a migration changes what the public page receives or sends, publish the site first and apply the migration afterwards, so whoever has the page open is not caught mid-change.

The exception is `0006_pessoas.sql`: the new app already reads the staff members, so apply 0006 **before** publishing that version. The old app and page keep working with the new database (bookings without a person go to the first free one).

## Deployment and use

- [Deployment guide](docs/implantacao.md): step by step to put the schedule online for a new business.
- [Owner manual](docs/manual-cliente.md) (Portuguese only): short guide for the business owner's daily use.

## Restoring a backup

The backup is a JSON file with customers, services, staff (and who performs each service), appointments, settings and blocked or extra slots. Old backups from before staff support also restore: the script creates the single person, as migration 0006 does. To put it back into the database:

```bash
SUPABASE_DB_URL='postgresql://postgres:PASSWORD@db.XXXX.supabase.co:5432/postgres' \
SUPABASE_CA_CERT=prod-ca-2021.crt \
  npx tsx scripts/restore.ts backup-agenda-YYYY-MM-DD.json
```

`SUPABASE_CA_CERT` is Supabase's certificate (Project Settings → Database → SSL Configuration). With it, the connection verifies it is really talking to your database.

If the database already has data, the script stops and asks for `--confirmar-substituir` (confirm replace). That option erases everything before restoring, so use it only when you are sure.
