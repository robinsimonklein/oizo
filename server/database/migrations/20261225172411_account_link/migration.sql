CREATE TABLE `account_link` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`kind` text NOT NULL,
	`token_hash` text NOT NULL UNIQUE,
	`role` text,
	`label` text,
	`user_id` text,
	`created_by` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_account_link_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_account_link_created_by_user_id_fk` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `account_link_user_id_idx` ON `account_link` (`user_id`);--> statement-breakpoint
CREATE INDEX `account_link_created_by_idx` ON `account_link` (`created_by`);