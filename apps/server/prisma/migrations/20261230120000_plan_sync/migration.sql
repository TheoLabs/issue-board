-- AlterTable
ALTER TABLE `Plan` ADD COLUMN `syncBase` LONGTEXT NULL;

-- CreateTable
CREATE TABLE `PlanSync` (
    `id` VARCHAR(191) NOT NULL,
    `planId` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'running',
    `verdict` VARCHAR(191) NULL,
    `summary` TEXT NULL,
    `error` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `PlanSync_planId_createdAt_idx`(`planId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `IssueSyncChange` (
    `id` VARCHAR(191) NOT NULL,
    `syncId` VARCHAR(191) NOT NULL,
    `sequence` INTEGER NOT NULL,
    `kind` VARCHAR(191) NOT NULL,
    `state` VARCHAR(191) NOT NULL,
    `reason` TEXT NOT NULL,
    `issueId` VARCHAR(191) NULL,
    `issueKey` VARCHAR(191) NULL,
    `before` LONGTEXT NULL,
    `after` LONGTEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `IssueSyncChange_syncId_idx`(`syncId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `PlanSync` ADD CONSTRAINT `PlanSync_planId_fkey` FOREIGN KEY (`planId`) REFERENCES `Plan`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `IssueSyncChange` ADD CONSTRAINT `IssueSyncChange_syncId_fkey` FOREIGN KEY (`syncId`) REFERENCES `PlanSync`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

