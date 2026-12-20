-- AlterTable
ALTER TABLE "MediaHost" ADD COLUMN     "hostSecretHash" TEXT;

-- CreateTable
CREATE TABLE "MediaHostConnection" (
    "id" UUID NOT NULL,
    "hostId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "deviceName" TEXT NOT NULL,
    "platform" "DevicePlatform" NOT NULL DEFAULT 'ANDROID',
    "clientIp" TEXT,
    "pairedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "MediaHostConnection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MediaHostConnection_hostId_revokedAt_idx" ON "MediaHostConnection"("hostId", "revokedAt");

-- CreateIndex
CREATE INDEX "MediaHostConnection_userId_idx" ON "MediaHostConnection"("userId");

-- AddForeignKey
ALTER TABLE "MediaHostConnection" ADD CONSTRAINT "MediaHostConnection_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "MediaHost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaHostConnection" ADD CONSTRAINT "MediaHostConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
