-- Additive: login tokens issued before this moment are rejected (password change / reset).
ALTER TABLE "users" ADD COLUMN "sessionsRevokedAt" TIMESTAMP(3);
