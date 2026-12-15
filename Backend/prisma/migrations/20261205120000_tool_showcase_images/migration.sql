-- Admin-managed landing showcase photos per ecosystem tool (additive, nullable JSON array).
ALTER TABLE "tool_access_configs" ADD COLUMN "showcaseImages" JSONB;
