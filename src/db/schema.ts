import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  date,
  timestamp,
  jsonb,
  real,
  pgEnum,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const taxFormEnum = pgEnum("tax_form", [
  "schedule_c",
  "form_1065",
  "form_1120s",
  "form_1120",
]);

export const entityTypeEnum = pgEnum("entity_type", [
  "sole_prop",
  "single_member_llc",
  "partnership",
  "multi_member_llc",
  "s_corp",
  "c_corp",
]);

export const receiptSourceEnum = pgEnum("receipt_source", [
  "photo",
  "email",
  "whatsapp",
  "chat",
  "manual",
]);

export const receiptStatusEnum = pgEnum("receipt_status", [
  "processing",
  "needs_review",
  "ready",
  "duplicate",
  "failed",
]);

export const contactKindEnum = pgEnum("contact_kind", ["email", "phone"]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  defaultCompanyId: uuid("default_company_id"),
  /** Authenticator app secret, encrypted with AUTH_SECRET. null = MFA not set up yet. */
  totpSecret: text("totp_secret"),
  /** 30-second step of the last accepted code, so a code can't be used twice. */
  totpLastStep: integer("totp_last_step"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * How far a sign-in has got. Only "full" can see any data.
 * "verify": password accepted, second step pending. "setup": enrolling an authenticator app.
 */
export const sessionStageEnum = pgEnum("session_stage", ["verify", "setup", "full"]);

export const sessions = pgTable("sessions", {
  /** Keyed hash of the cookie's token; the token itself is never stored. */
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  stage: sessionStageEnum("stage").notNull(),
  /** Encrypted secret being enrolled, until its first code is confirmed. */
  pendingTotpSecret: text("pending_totp_secret"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Unused one-time recovery codes; a code's row is deleted when it is used. */
export const recoveryCodes = pgTable("recovery_codes", {
  codeHash: text("code_hash").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
});

/** Sign-in attempts per key in the current time window. */
export const authAttempts = pgTable("auth_attempts", {
  key: text("key").primaryKey(),
  attempts: integer("attempts").notNull(),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
});

export const companies = pgTable(
  "companies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Short code used in WhatsApp captions, e.g. "acme" for "#acme". */
    shortCode: text("short_code").notNull(),
    /** Local part of this company's private forwarding address. */
    inboundAlias: text("inbound_alias").notNull().unique(),
    entityType: entityTypeEnum("entity_type").notNull(),
    taxForm: taxFormEnum("tax_form").notNull(),
    taxId: text("tax_id"),
    /** Month (1-12) the tax year starts. All of Sid's companies use 1. */
    fiscalYearStartMonth: integer("fiscal_year_start_month").notNull().default(1),
    archived: boolean("archived").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("companies_user_code_idx").on(t.userId, t.shortCode)],
);

export const contactPoints = pgTable(
  "contact_points",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: contactKindEnum("kind").notNull(),
    value: text("value").notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("contact_points_kind_value_idx").on(t.kind, t.value)],
);

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** null = shared by all of the user's companies. */
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Which kind of deduction this is; drives the tax-form line (see lib/tax-forms). */
    taxKind: text("tax_kind").notNull(),
    archived: boolean("archived").notNull().default(false),
  },
  (t) => [index("categories_user_idx").on(t.userId)],
);

export const receipts = pgTable(
  "receipts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    source: receiptSourceEnum("source").notNull(),
    /** Storage key of the original file (image/PDF/HTML render). */
    fileKey: text("file_key"),
    fileName: text("file_name"),
    mimeType: text("mime_type"),
    rawText: text("raw_text"),
    extracted: jsonb("extracted"),
    status: receiptStatusEnum("status").notNull().default("processing"),
    reviewReason: text("review_reason"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("receipts_user_status_idx").on(t.userId, t.status)],
);

export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    receiptId: uuid("receipt_id").references(() => receipts.id, { onDelete: "set null" }),
    date: date("date").notNull(),
    merchant: text("merchant").notNull(),
    /** USD cents. */
    amountCents: integer("amount_cents").notNull(),
    taxCents: integer("tax_cents"),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
    note: text("note"),
    isDeductible: boolean("is_deductible").notNull().default(true),
    confidence: real("confidence"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("expenses_company_date_idx").on(t.companyId, t.date)],
);

export const merchantRules = pgTable(
  "merchant_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Normalized merchant name (see lib/merchant normalizeMerchant). */
    merchantKey: text("merchant_key").notNull(),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "cascade" }),
    hits: integer("hits").notNull().default(0),
  },
  (t) => [uniqueIndex("merchant_rules_user_key_idx").on(t.userId, t.merchantKey)],
);

/** Emails already taken in, because the same webhook can be delivered more than once. */
export const inboundEmails = pgTable("inbound_emails", {
  emailId: text("email_id").primaryKey(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

/** WhatsApp messages already taken in, because the same webhook can be delivered more than once. */
export const inboundWhatsapp = pgTable("inbound_whatsapp", {
  messageId: text("message_id").primaryKey(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

export const chatMessages = pgTable("chat_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  channel: text("channel").notNull(),
  role: text("role").notNull(),
  content: text("content").notNull(),
  actionsTaken: jsonb("actions_taken"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type Company = typeof companies.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Expense = typeof expenses.$inferSelect;
export type Receipt = typeof receipts.$inferSelect;
export type TaxForm = (typeof taxFormEnum.enumValues)[number];
export type EntityType = (typeof entityTypeEnum.enumValues)[number];
