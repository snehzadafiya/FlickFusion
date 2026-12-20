-- CreateTable
CREATE TABLE "TranscriptChunk" (
    "id" UUID NOT NULL,
    "mediaId" UUID NOT NULL,
    "subtitleId" UUID,
    "chunkIndex" INTEGER NOT NULL,
    "startSec" DOUBLE PRECISION NOT NULL,
    "endSec" DOUBLE PRECISION NOT NULL,
    "text" TEXT NOT NULL,
    "embedding" DOUBLE PRECISION[] DEFAULT ARRAY[]::DOUBLE PRECISION[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TranscriptChunk_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TranscriptChunk_mediaId_startSec_idx" ON "TranscriptChunk"("mediaId", "startSec");

-- CreateIndex
CREATE INDEX "TranscriptChunk_subtitleId_idx" ON "TranscriptChunk"("subtitleId");

-- AddForeignKey
ALTER TABLE "TranscriptChunk" ADD CONSTRAINT "TranscriptChunk_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE CASCADE ON UPDATE CASCADE;
