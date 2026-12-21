CREATE TABLE `inaturalist_observation` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`observation_id` integer NOT NULL UNIQUE,
	`detection_id` text,
	`species_id` integer NOT NULL,
	`user_id` text,
	`sent_at` integer NOT NULL,
	CONSTRAINT `fk_inaturalist_observation_detection_id_detection_id_fk` FOREIGN KEY (`detection_id`) REFERENCES `detection`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_inaturalist_observation_species_id_species_id_fk` FOREIGN KEY (`species_id`) REFERENCES `species`(`id`),
	CONSTRAINT `fk_inaturalist_observation_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE INDEX `inaturalist_observation_detection_id_idx` ON `inaturalist_observation` (`detection_id`);