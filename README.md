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

Coming next: receipt reading (OCR + LLM), email and SMS intake, the review queue, and the chat assistant.

## Run locally

```bash
npm install
npm run dev            # http://localhost:3000, data stored in .data/
npm test               # unit tests (in-memory database)
```

With no `DATABASE_URL`, the app uses PGlite, an in-process Postgres stored in `.data/`.
Set `DATABASE_URL` to a Supabase Postgres URL to use the real database (run `npm run db:migrate` first).

## Configuration

See `.env.example`. In production `APP_PASSWORD` must be set; the site is behind HTTP Basic auth
until proper sign-in is added.

## Layout

- `src/db/schema.ts`: tables (users, companies, categories, receipts, expenses, merchant rules, chat messages)
- `src/lib/tax-forms.ts`: entity types, tax forms and category-to-form-line mapping
- `src/lib/report/`: report data, PDF, CSV and zip bundles
- `src/app/`: pages and API routes

The tax-line mapping is a starting point for you and your accountant; it is not tax advice.
