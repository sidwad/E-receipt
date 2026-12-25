# Expense Tracker

Receipts in by photo, forwarded email or WhatsApp; one annual tax report out per company.
Design: https://claude.ai/artifact/PiQn5TyXXyfps5n6QkgmNy

## What works now

- Companies, each with an entity type, its tax return (Schedule C, 1065, 1120-S, 1120),
  a private forwarding address and a short code for WhatsApp.
- Expenses with receipt photo or PDF upload, categories and notes.
- Editing an expense can remember the merchant, so it is filed to the same company and category next time.
- Overview per company and year: total spent, missing receipts, spend by month and by category. Deductible amounts and tax lines are in the downloaded reports.
- Annual report per company: PDF (tax summary by form line, missing receipts, meals at 50%,
  category by month, top merchants, every expense), CSV, and a zip with receipts in folders by category.
  Also an all-companies zip.

- Receipts in three ways, all through one pipeline (`src/lib/pipeline.ts`):
  - **Snap** page: take a photo in the browser (add the site to your phone's home screen).
  - **Email**: forward to the company's private address (Resend webhook at `/api/inbound/email`).
  - **WhatsApp**: send a photo or PDF to the app's number, with `#code` in the caption to pick the company
    (`/api/inbound/whatsapp`). It only takes in receipts; it can't answer questions about expenses or change them.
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
5. **WhatsApp**: set up a Meta app (see [Receipts by WhatsApp](#receipts-by-whatsapp)).

Receipt files go to a private Supabase Storage bucket named `receipts` when `SUPABASE_URL` and
`SUPABASE_SERVICE_ROLE_KEY` are set, and to `$DATA_DIR/files` (default `.data/files`) otherwise.

## Deploying on Railway

`railway.json` sets everything about the service: `npm run build`, `npm start`, and a health check on `/api/health`.
`npm start` applies database migrations first (`node scripts/migrate.mjs`) and stops if it can't. The deploy log
then says which database they went to.

1. New Project > Deploy from GitHub repo > pick this repository.
2. Add a Postgres database to the project. On the app service, add the variable
   `DATABASE_URL=${{Postgres.DATABASE_URL}}`.
3. Receipt files: either attach a volume to the app service (mount path `/data`) and set `DATA_DIR=/data`,
   or set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to use Supabase Storage. Without one of these
   the app refuses to start, because the container disk is wiped on each deploy.
4. Settings > Networking > Generate Domain, then set `PUBLIC_BASE_URL` to that `https://...up.railway.app` URL.
5. Set the remaining variables from `.env.example`. For `AUTH_SECRET`, use a long random value
   (`openssl rand -hex 32`).
6. Set up [Receipts by email](#receipts-by-email) and [Receipts by WhatsApp](#receipts-by-whatsapp).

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

## Receipts by WhatsApp

The app talks to Meta's WhatsApp Cloud API directly. Messages you send to it are free, and so are its first
1,000 replies a month ([pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)).
It sends one reply per receipt. Without a payment method on the account, Meta stops replies past that
instead of charging.

1. At [Meta for Developers](https://developers.facebook.com/apps), create an app with the use case
   **Connect with customers through WhatsApp**.
2. In API Setup, select the free test number under From and add your own number under To. Set
   `WHATSAPP_PHONE_NUMBER_ID` to the test number's Phone number ID.
3. Set `WHATSAPP_APP_SECRET` to App settings > Basic > App secret.
4. In [Business settings > System users](https://business.facebook.com/settings/system-users), add an Admin system
   user and assign it the app and the WhatsApp account with full control. Generate a token that never expires, with
   `whatsapp_business_messaging`, `whatsapp_business_management` and `business_management`, and set it as
   `WHATSAPP_ACCESS_TOKEN`.
5. Set `WHATSAPP_VERIFY_TOKEN` to a long random string, and `OWNER_PHONE` to your own WhatsApp number.
   Messages from any other number are ignored.
6. Once the app is deployed with these variables, open the WhatsApp use case > Configuration in the Meta app. Set the
   callback URL to `https://<your app>/api/inbound/whatsapp` and the verify token to `WHATSAPP_VERIFY_TOKEN`, save, then
   subscribe to the `messages` field.
7. Publish the Meta app, because Meta doesn't deliver real messages before that. Use `https://<your app>/privacy` as the
   privacy policy URL, `/privacy#delete` for data deletion instructions and `/privacy#terms` for terms of service.
8. Send the test number a photo of a receipt. If nothing comes back, check the Railway logs.

The test number is meant for testing. To move to a number of your own, which must not be in use on WhatsApp, add it in
API Setup, then register it and subscribe the app to its WhatsApp account:

```bash
curl -X POST "https://graph.facebook.com/v27.0/$WHATSAPP_PHONE_NUMBER_ID/register" \
  -H "Authorization: Bearer $WHATSAPP_ACCESS_TOKEN" -H "Content-Type: application/json" \
  -d '{"messaging_product":"whatsapp","pin":"<a 6-digit PIN you choose>"}'
curl -X POST "https://graph.facebook.com/v27.0/<WhatsApp Business Account ID>/subscribed_apps" \
  -H "Authorization: Bearer $WHATSAPP_ACCESS_TOKEN"
```

Use the new number's ID for `WHATSAPP_PHONE_NUMBER_ID`, and give the system user access to its WhatsApp account.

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
- The email and WhatsApp webhooks don't use this sign-in. They check Resend's and Meta's signatures, and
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
