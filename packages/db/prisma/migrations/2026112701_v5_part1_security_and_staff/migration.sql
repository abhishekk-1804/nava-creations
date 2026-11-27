-- V5 Part 1: Admin 2FA (encrypted TOTP + hashed recovery codes), forced temp-password change, and session idle/reauth tracking
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "totp_secret_encrypted" TEXT,
  ADD COLUMN IF NOT EXISTS "totp_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "totp_recovery_hashes" JSONB,
  ADD COLUMN IF NOT EXISTS "must_change_password" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "last_login_at" TIMESTAMP(3);

ALTER TABLE "admin_sessions"
  ADD COLUMN IF NOT EXISTS "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "totp_verified_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "reauth_at" TIMESTAMP(3);
