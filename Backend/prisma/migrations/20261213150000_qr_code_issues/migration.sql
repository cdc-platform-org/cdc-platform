-- LEGO QR codes made per account: 5 free codes per account and the daily limit of a paid plan. Additive (new table only).
CREATE TABLE "qr_code_issues" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "qr_code_issues_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "qr_code_issues_userId_source_createdAt_idx" ON "qr_code_issues"("userId", "source", "createdAt");
