-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('MEMBER', 'BUSINESS', 'ADMIN');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "display_name" TEXT,
ADD COLUMN     "role" "UserRole" NOT NULL DEFAULT 'MEMBER';

