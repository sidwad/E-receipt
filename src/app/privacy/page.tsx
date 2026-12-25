import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy policy and terms | Expenses",
  description: "What this private expense tracker collects and how it is used.",
};

/** Public: Meta needs a privacy policy it can open before the WhatsApp app can be published. */
export default function PrivacyPage() {
  return (
    <article className="card space-y-3 text-sm text-slate-700 [&_h2]:pt-2 [&_h2]:font-semibold [&_h2]:text-slate-900 [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
      <h1 className="text-lg font-semibold text-slate-900">Privacy policy and terms</h1>
      <p>Last updated December 25, 2026</p>
      <p>
        This is a private expense tracker used by one person, its owner, to file business receipts for US taxes. It is
        not open to the public, and nobody else can create an account.
      </p>

      <h2>What it collects</h2>
      <ul>
        <li>Receipts the owner uploads, emails or sends by WhatsApp: the photo, file or email text.</li>
        <li>Details read from them, such as merchant, date, amount and the last four digits of the card.</li>
        <li>Expenses, company details and assistant messages the owner enters.</li>
        <li>The owner&apos;s name, email address and phone number, used to recognize their messages.</li>
        <li>The ID and time of each WhatsApp message and email it takes in, so none is filed twice.</li>
      </ul>

      <h2>WhatsApp messages from other people</h2>
      <p>
        Messages from any number other than the owner&apos;s are ignored. The app doesn&apos;t reply to them or save their
        content.
      </p>

      <h2>How it is used</h2>
      <p>
        Only to record expenses, answer the owner&apos;s questions about them and prepare annual tax reports. Data is never
        sold, and never used for advertising.
      </p>

      <h2>Services that process it</h2>
      <ul>
        <li>Meta (WhatsApp) and Resend (email) deliver receipts to the app.</li>
        <li>Anthropic&apos;s Claude reads the receipts and powers the assistant.</li>
        <li>The app&apos;s hosting and storage providers keep the database and receipt files.</li>
      </ul>

      <h2>Keeping data</h2>
      <p>
        Receipts and expenses are kept as tax records until the owner deletes them. Signing in needs a password and a
        one-time code.
      </p>

      <h2 id="delete">How to have your data deleted</h2>
      <ol>
        <li>
          Write to the contact email shown for this app on Meta, with the subject &ldquo;Delete my data&rdquo;. Include
          the phone number or email address you used.
        </li>
        <li>The owner deletes everything linked to it, including receipt files, within 30 days and confirms by email.</li>
      </ol>
      <p>If you sent the app a message but aren&apos;t its owner, it saved nothing about you.</p>

      <h2 id="terms">Terms of use</h2>
      <p>
        Only the owner may use this app. It is provided as is, without warranty, and its reports are not tax advice.
      </p>

      <h2>Contact</h2>
      <p>For any other question about your data, use the same contact email.</p>
    </article>
  );
}
