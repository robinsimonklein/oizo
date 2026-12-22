CREATE TABLE `visit_sound` (
	`visit_id` integer NOT NULL,
	`species_id` integer NOT NULL,
	`start` real NOT NULL,
	`end` real NOT NULL,
	`score` real NOT NULL,
	CONSTRAINT `fk_visit_sound_visit_id_visit_id_fk` FOREIGN KEY (`visit_id`) REFERENCES `visit`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_visit_sound_species_id_species_id_fk` FOREIGN KEY (`species_id`) REFERENCES `species`(`id`)
);
--> statement-breakpoint
ALTER TABLE `visit` ADD `sound_started_at` integer;--> statement-breakpoint
ALTER TABLE `visit` ADD `sound_ended_at` integer;--> statement-breakpoint
ALTER TABLE `visit` ADD `sound_model` text;--> statement-breakpoint
CREATE INDEX `visit_sound_visit_id_idx` ON `visit_sound` (`visit_id`);