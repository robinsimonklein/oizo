CREATE TABLE `favorite` (
	`user_id` text NOT NULL,
	`visit_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `favorite_pk` PRIMARY KEY(`user_id`, `visit_id`),
	CONSTRAINT `fk_favorite_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_favorite_visit_id_visit_id_fk` FOREIGN KEY (`visit_id`) REFERENCES `visit`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `favorite_visit_id_idx` ON `favorite` (`visit_id`);--> statement-breakpoint
-- The favorites were the household's: every account keeps them all, with their date.
INSERT INTO `favorite` (`user_id`, `visit_id`, `created_at`) SELECT `user`.`id`, `visit`.`id`, `visit`.`favorite_at` FROM `visit` CROSS JOIN `user` WHERE `visit`.`favorite_at` IS NOT NULL;--> statement-breakpoint
ALTER TABLE `visit` DROP COLUMN `favorite_at`;