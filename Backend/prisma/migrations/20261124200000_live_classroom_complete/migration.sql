-- Live classroom: chat, automatic attendance, persistent screen snapshots,
-- and certificates for completed live trainings.
-- CreateTable
CREATE TABLE "live_classroom_messages" (
    "id" TEXT NOT NULL,
    "trainingId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "live_classroom_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "live_classroom_attendance" (
    "id" TEXT NOT NULL,
    "trainingId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionDate" DATE NOT NULL,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "minutesPresent" INTEGER NOT NULL DEFAULT 0,
    "present" BOOLEAN NOT NULL DEFAULT true,
    "markedByTrainer" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "live_classroom_attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- UNLOGGED: snapshots are overwritten every few seconds and worthless after
-- a minute, so skipping the WAL keeps this write load off the database's
-- durability path. Contents are lost only on a database crash, never on an
-- app restart.
CREATE UNLOGGED TABLE "live_classroom_screen_frames" (
    "trainingId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "studentName" TEXT NOT NULL,
    "studentEmail" TEXT NOT NULL,
    "imageDataUrl" TEXT NOT NULL,
    "activeTool" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "live_classroom_screen_frames_pkey" PRIMARY KEY ("trainingId","userId")
);

-- CreateTable
CREATE TABLE "live_training_certificates" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "liveTrainingId" TEXT NOT NULL,
    "verificationCode" TEXT NOT NULL,
    "instructorName" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "emailSentAt" TIMESTAMP(3),

    CONSTRAINT "live_training_certificates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "live_classroom_messages_trainingId_createdAt_idx" ON "live_classroom_messages"("trainingId", "createdAt");

-- CreateIndex
CREATE INDEX "live_classroom_attendance_trainingId_sessionDate_idx" ON "live_classroom_attendance"("trainingId", "sessionDate");

-- CreateIndex
CREATE UNIQUE INDEX "live_classroom_attendance_trainingId_userId_sessionDate_key" ON "live_classroom_attendance"("trainingId", "userId", "sessionDate");

-- CreateIndex
CREATE INDEX "live_classroom_screen_frames_updatedAt_idx" ON "live_classroom_screen_frames"("updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "live_training_certificates_verificationCode_key" ON "live_training_certificates"("verificationCode");

-- CreateIndex
CREATE UNIQUE INDEX "live_training_certificates_userId_liveTrainingId_key" ON "live_training_certificates"("userId", "liveTrainingId");

-- AddForeignKey
ALTER TABLE "live_classroom_messages" ADD CONSTRAINT "live_classroom_messages_trainingId_fkey" FOREIGN KEY ("trainingId") REFERENCES "live_trainings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_classroom_messages" ADD CONSTRAINT "live_classroom_messages_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_classroom_attendance" ADD CONSTRAINT "live_classroom_attendance_trainingId_fkey" FOREIGN KEY ("trainingId") REFERENCES "live_trainings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_classroom_attendance" ADD CONSTRAINT "live_classroom_attendance_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_classroom_screen_frames" ADD CONSTRAINT "live_classroom_screen_frames_trainingId_fkey" FOREIGN KEY ("trainingId") REFERENCES "live_trainings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_training_certificates" ADD CONSTRAINT "live_training_certificates_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_training_certificates" ADD CONSTRAINT "live_training_certificates_liveTrainingId_fkey" FOREIGN KEY ("liveTrainingId") REFERENCES "live_trainings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

