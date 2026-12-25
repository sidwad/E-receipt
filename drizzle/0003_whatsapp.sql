CREATE TABLE "inbound_whatsapp" (
	"message_id" text PRIMARY KEY NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TYPE "public"."receipt_source" RENAME VALUE 'sms' TO 'whatsapp';
