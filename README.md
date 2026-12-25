# Expense Tracker

Receipts in by photo, forwarded email or text; one annual tax report out per company.
Design: https://claude.ai/artifact/PiQn5TyXXyfps5n6QkgmNy

## What works now

- Companies, each with an entity type, its tax return (Schedule C, 1065, 1120-S, 1120),
  a private forwarding address and a short code for texts.
- Expenses with receipt photo or PDF upload, categories, notes, and a deductible flag.
- Editing an expense can remember the merchant, so it is filed to the same company and category next time.
- Overview per company and year: totals, deductible amount, missing receipts, spend by month and by tax line.
- Annual report per company: PDF (tax summary by form line, missing receipts, meals at 50%,
  category by month, top merchants, every expense), CSV, and a zip with receipts in folders by category.
  Also an all-companies zip.

- Receipts in three ways, all through one pipeline (`src/lib/pipeline.ts`):
  - **Snap** page: take a photo in the browser (add the site to your phone's home screen).
  - **Email**: forward to the company's private address (Resend webhook at `/api/inbound/email`).
  - **Text**: send a photo to the Twilio number, with `#code` to pick the company (`/api/inbound/sms`).
    Texts only take in receipt pictures; they can't ask about or change expenses.
- Claude reads each receipt (merchant, date, total, tax, category), the app picks the company from the
  address, the `#code`, a learned merchant rule or your default, and catches duplicates within 3 days.
  Anything unclear lands in the **Review** queue.
- **Assistant** in the app: answers questions about spending, adds expenses, proposes edits and
  applies them only after you confirm in a later message, undoes the last change, and links reports.

- **Two-step sign-in**: a password plus a code from an authenticator app (see [Sign-in](#sign-in)).

## Run locally

```bash
npm install
npm run dev            # http://localhost:3000, data stored in .data/
npm test               # unit tests (in-memory database)
```

With no `DATABASE_URL`, the app uses PGlite, an in-process Postgres stored in `.data/`.
Set `DATABASE_URL` to a Supabase Postgres URL to use the real database (run `npm run db:migrate` first).

## Setting up the live services

1. **Database and files**: create a Supabase project, put its Postgres URL in `DATABASE_URL` and run
   `npm run db:migrate`; create a private bucket `receipts` and set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
2. **Claude**: set `ANTHROPIC_API_KEY`.
3. **Hosting**: deploy to Railway (see below) or Vercel, and set the variables from `.env.example`, including
   `APP_PASSWORD`, `AUTH_SECRET` and `PUBLIC_BASE_URL`.
4. **Email**: set up Resend (see [Receipts by email](#receipts-by-email)).
5. **Text**: buy a US Twilio number with MMS, set its "A message comes in" webhook to `<your app>/api/inbound/sms` (POST),
   and fill the `TWILIO_*` and `OWNER_PHONE` variables. US texting needs A2P 10DLC registration.

Receipt files go to a private Supabase Storage bucket named `receipts` when `SUPABASE_URL` and
`SUPABASE_SERVICE_ROLE_KEY` are set, and to `$DATA_DIR/files` (default `.data/files`) otherwise.

## Deploying on Railway

`railway.json` sets everything about the service: `npm run build`, database migrations before each deploy
(`node scripts/migrate.mjs`), `npm start`, and a health check on `/api/health`.

1. New Project > Deploy from GitHub repo > pick this repository.
2. Add a Postgres database to the project. On the app service, add the variable
   `DATABASE_URL=${{Postgres.DATABASE_URL}}`.
3. Receipt files: either attach a volume to the app service (mount path `/data`) and set `DATA_DIR=/data`,
   or set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to use Supabase Storage. Without one of these
   the app refuses to start, because the container disk is wiped on each deploy.
4. Settings > Networking > Generate Domain, then set `PUBLIC_BASE_URL` to that `https://...up.railway.app` URL.
5. Set the remaining variables from `.env.example`. For `AUTH_SECRET`, use a long random value
   (`openssl rand -hex 32`).
6. Set up [Receipts by email](#receipts-by-email), and point Twilio at `https://<domain>/api/inbound/sms` (POST).

## Receipts by email

[Resend](https://resend.com) receives the email. Its free plan is enough, and you don't need your own domain.

1. On Resend's [Emails](https://resend.com/emails) page, open the Receiving tab, then the three-dot menu >
   Receiving address. Set `INBOUND_EMAIL_DOMAIN` to the part after the `@`, such as `abc123.resend.app`.
2. Create an [API key](https://resend.com/api-keys) with **Full access** and set it as `RESEND_API_KEY`.
   A Sending access key can't read received emails.
3. Add a [webhook](https://resend.com/webhooks) to `https://<your app>/api/inbound/email` for the event
   `email.received`, and set `RESEND_WEBHOOK_SECRET` to its signing secret (`whsec_...`).
4. Set `OWNER_EMAIL` to the address you forward from. Email from any other sender is ignored.

Each company's forwarding address is on the **Companies** page.

## Configuration

See `.env.example`. In production `APP_PASSWORD` and `AUTH_SECRET` must be set, or the app serves no pages.

## Sign-in

Sign in with `APP_PASSWORD`, then a 6-digit code from an authenticator app. The first sign-in shows a QR code to
set the app up and ten one-time recovery codes, so do it as soon as the app is deployed: until then the password
alone is enough to enroll a phone.

- A sign-in lasts 30 days on each device. Changing `APP_PASSWORD` signs every device out.
- The **Security** page moves MFA to a new phone, makes new recovery codes, and signs devices out.
- Ten wrong passwords from one address, or five wrong codes, block further tries for 15 minutes.
- Lost both the phone and the recovery codes, or changed `AUTH_SECRET`? Run `npm run mfa:reset` where
  `DATABASE_URL` and `OWNER_EMAIL` are set (on Railway, in a `railway ssh` shell on the app service), then sign in again.
- The email and text webhooks don't use this sign-in. They check Resend's and Twilio's signatures, and
  only accept your own email address and phone number. They can only send receipts in: neither can
  read or change your expenses.
- Locally, leaving `APP_PASSWORD` unset turns sign-in off.

## Layout

- `src/db/schema.ts`: tables (users, sessions, companies, categories, receipts, expenses, merchant rules, chat messages)
- `src/lib/tax-forms.ts`: entity types, tax forms and category-to-form-line mapping
- `src/lib/auth/`: two-step sign-in (codes, sessions, recovery codes, attempt limits)
- `src/lib/report/`: report data, PDF, CSV and zip bundles
- `src/app/`: pages and API routes

The tax-line mapping is a starting point for you and your accountant; it is not tax advice.
