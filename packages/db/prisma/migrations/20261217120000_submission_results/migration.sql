-- AlterEnum: old failures carried no reason, so they become runtime errors
ALTER TYPE "SubmissionStatus" RENAME VALUE 'Failure' TO 'RuntimeError';
ALTER TYPE "SubmissionStatus" ADD VALUE 'CompileError' BEFORE 'RuntimeError';
ALTER TYPE "SubmissionStatus" ADD VALUE 'TimeLimitExceeded';
ALTER TYPE "SubmissionStatus" ADD VALUE 'MemoryLimitExceeded';
ALTER TYPE "SubmissionStatus" ADD VALUE 'InternalError';

-- AlterTable
ALTER TABLE "Submissions"
    ALTER COLUMN "status" SET DEFAULT 'Processing',
    ADD COLUMN "input" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "errorOutput" TEXT,
    ADD COLUMN "exitCode" INTEGER,
    ADD COLUMN "timeMs" INTEGER,
    ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
