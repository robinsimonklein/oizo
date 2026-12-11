CREATE TABLE `visit_species` (
	`visit_id` integer NOT NULL,
	`species_id` integer NOT NULL,
	`birds` integer NOT NULL,
	`detections` integer NOT NULL,
	`score` real,
	`reviewed` integer NOT NULL,
	CONSTRAINT `visit_species_pk` PRIMARY KEY(`visit_id`, `species_id`),
	CONSTRAINT `fk_visit_species_visit_id_visit_id_fk` FOREIGN KEY (`visit_id`) REFERENCES `visit`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_visit_species_species_id_species_id_fk` FOREIGN KEY (`species_id`) REFERENCES `species`(`id`)
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_visit` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`site_id` integer NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`favorite_at` integer,
	`locked_at` integer,
	`clip_saved_at` integer,
	`clip_started_at` integer,
	`clip_ended_at` integer,
	`clip_attempts` integer DEFAULT 0 NOT NULL,
	CONSTRAINT `fk_visit_site_id_site_id_fk` FOREIGN KEY (`site_id`) REFERENCES `site`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
INSERT INTO `__new_visit`(`id`, `site_id`, `started_at`, `ended_at`, `favorite_at`, `locked_at`, `clip_saved_at`, `clip_started_at`, `clip_ended_at`, `clip_attempts`) SELECT `id`, `site_id`, `started_at`, `ended_at`, `favorite_at`, `locked_at`, `clip_saved_at`, `clip_started_at`, `clip_ended_at`, `clip_attempts` FROM `visit`;--> statement-breakpoint
DROP TABLE `visit`;--> statement-breakpoint
ALTER TABLE `__new_visit` RENAME TO `visit`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `visit_site_id_started_at_idx` ON `visit` (`site_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `visit_species_species_id_idx` ON `visit_species` (`species_id`);