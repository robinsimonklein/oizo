CREATE TABLE `share` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`token` text NOT NULL UNIQUE,
	`visit_id` integer,
	`site_id` integer,
	`place_label` text,
	`show_times` integer DEFAULT true NOT NULL,
	`show_live` integer DEFAULT false NOT NULL,
	`expires_at` integer,
	`views` integer DEFAULT 0 NOT NULL,
	`last_viewed_at` integer,
	`created_by` text,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_share_visit_id_visit_id_fk` FOREIGN KEY (`visit_id`) REFERENCES `visit`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_share_site_id_site_id_fk` FOREIGN KEY (`site_id`) REFERENCES `site`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_share_created_by_user_id_fk` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE INDEX `share_visit_id_idx` ON `share` (`visit_id`);--> statement-breakpoint
CREATE INDEX `share_site_id_idx` ON `share` (`site_id`);