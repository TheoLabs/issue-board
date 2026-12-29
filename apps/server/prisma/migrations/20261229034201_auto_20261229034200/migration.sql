-- DropForeignKey
ALTER TABLE `Design` DROP FOREIGN KEY `Design_projectId_fkey`;

-- DropIndex
DROP INDEX `Design_projectId_key` ON `Design`;

-- AlterTable
ALTER TABLE `Design` ADD COLUMN `applicationId` VARCHAR(191) NULL;

-- CreateIndex
CREATE INDEX `Design_projectId_idx` ON `Design`(`projectId`);

-- CreateIndex
CREATE INDEX `Design_applicationId_idx` ON `Design`(`applicationId`);

-- AddForeignKey
ALTER TABLE `Design` ADD CONSTRAINT `Design_projectId_fkey` FOREIGN KEY (`projectId`) REFERENCES `Project`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Design` ADD CONSTRAINT `Design_applicationId_fkey` FOREIGN KEY (`applicationId`) REFERENCES `Application`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
