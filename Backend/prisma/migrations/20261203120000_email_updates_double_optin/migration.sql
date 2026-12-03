-- Double opt-in for update e-mails: when the last confirmation mail was sent (services/updateNotifications/confirmation.ts).
-- Additive and nullable.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "emailUpdatesConfirmSentAt" TIMESTAMP(3);
