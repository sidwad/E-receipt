// Last resort when both the authenticator and the recovery codes are lost.
// Turns off the owner's MFA and signs out every device; the next sign-in sets it up again.
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
const email = (process.env.OWNER_EMAIL || "owner@example.com").trim().toLowerCase();
const client = postgres(url, { max: 1, prepare: false });
try {
  const found = await client.begin(async (tx) => {
    const [user] = await tx`
      update users set totp_secret = null, totp_last_step = null where email = ${email} returning id`;
    if (!user) return false;
    await tx`delete from sessions where user_id = ${user.id}`;
    await tx`delete from recovery_codes where user_id = ${user.id}`;
    await tx`delete from auth_attempts where key = ${`code:${user.id}`}`;
    return true;
  });
  if (found) console.log("MFA reset. Sign in with the password to set it up again.");
  else {
    console.error("No account matches OWNER_EMAIL");
    process.exitCode = 1;
  }
} finally {
  await client.end();
}
