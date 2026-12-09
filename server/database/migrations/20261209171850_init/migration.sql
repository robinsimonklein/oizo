CREATE TABLE `account` (
	`id` text PRIMARY KEY,
	`user_id` text NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`id_token` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_account_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `camera` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`site_id` integer NOT NULL,
	`frigate_name` text NOT NULL UNIQUE,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_camera_site_id_site_id_fk` FOREIGN KEY (`site_id`) REFERENCES `site`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `detection` (
	`id` text PRIMARY KEY,
	`camera_id` integer NOT NULL,
	`visit_id` integer,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`score` real,
	`species_id` integer,
	`species_score` real,
	`identified_at` integer,
	`identification_attempts` integer DEFAULT 0 NOT NULL,
	`has_snapshot` integer NOT NULL,
	`has_clip` integer NOT NULL,
	`dismissed_at` integer,
	`media_saved_at` integer,
	`media_attempts` integer DEFAULT 0 NOT NULL,
	CONSTRAINT `fk_detection_camera_id_camera_id_fk` FOREIGN KEY (`camera_id`) REFERENCES `camera`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_detection_visit_id_visit_id_fk` FOREIGN KEY (`visit_id`) REFERENCES `visit`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_detection_species_id_species_id_fk` FOREIGN KEY (`species_id`) REFERENCES `species`(`id`)
);
--> statement-breakpoint
CREATE TABLE `notification_preference` (
	`user_id` text PRIMARY KEY,
	`types` text NOT NULL,
	`quiet_start` integer NOT NULL,
	`quiet_end` integer NOT NULL,
	`timezone` text NOT NULL,
	CONSTRAINT `fk_notification_preference_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `notification` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`key` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`url` text NOT NULL,
	`created_at` integer NOT NULL,
	`sent_at` integer,
	`read_at` integer,
	CONSTRAINT `fk_notification_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `notification_user_id_key_unique` UNIQUE(`user_id`,`key`)
);
--> statement-breakpoint
CREATE TABLE `push_subscription` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`user_id` text NOT NULL,
	`endpoint` text NOT NULL UNIQUE,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_push_subscription_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY,
	`user_id` text NOT NULL,
	`token` text NOT NULL UNIQUE,
	`expires_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`impersonated_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_session_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `setting` (
	`key` text PRIMARY KEY,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `site_species` (
	`site_id` integer NOT NULL,
	`species_id` integer NOT NULL,
	`occurrences` integer DEFAULT 0 NOT NULL,
	`choice` text,
	CONSTRAINT `site_species_pk` PRIMARY KEY(`site_id`, `species_id`),
	CONSTRAINT `fk_site_species_site_id_site_id_fk` FOREIGN KEY (`site_id`) REFERENCES `site`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_site_species_species_id_species_id_fk` FOREIGN KEY (`species_id`) REFERENCES `species`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `site` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`latitude` real,
	`longitude` real,
	`species_fetched_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `species_info` (
	`species_id` integer NOT NULL,
	`locale` text NOT NULL,
	`wikidata_id` text,
	`iucn_status` text,
	`length_cm` real,
	`wingspan_cm` real,
	`wikipedia_url` text,
	`extract` text,
	`image_url` text,
	`fetched_at` integer NOT NULL,
	CONSTRAINT `species_info_pk` PRIMARY KEY(`species_id`, `locale`),
	CONSTRAINT `fk_species_info_species_id_species_id_fk` FOREIGN KEY (`species_id`) REFERENCES `species`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `species` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`english_name` text NOT NULL UNIQUE,
	`scientific_name` text,
	`french_name` text NOT NULL,
	`cover_detection_id` text
);
--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`email` text NOT NULL UNIQUE,
	`email_verified` integer NOT NULL,
	`image` text,
	`username` text UNIQUE,
	`display_username` text,
	`role` text,
	`banned` integer,
	`ban_reason` text,
	`ban_expires` integer,
	`locale` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `visit` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`site_id` integer NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`species_id` integer,
	`species_score` real,
	`reviewed_at` integer,
	`favorite_at` integer,
	`locked_at` integer,
	`clip_saved_at` integer,
	`clip_started_at` integer,
	`clip_ended_at` integer,
	`clip_attempts` integer DEFAULT 0 NOT NULL,
	CONSTRAINT `fk_visit_site_id_site_id_fk` FOREIGN KEY (`site_id`) REFERENCES `site`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_visit_species_id_species_id_fk` FOREIGN KEY (`species_id`) REFERENCES `species`(`id`)
);
--> statement-breakpoint
CREATE TABLE `weather` (
	`site_id` integer NOT NULL,
	`time` integer NOT NULL,
	`temperature` real,
	`precipitation` real,
	`snowfall` real,
	`wind_speed` real,
	`cloud_cover` real,
	`weather_code` integer,
	CONSTRAINT `weather_pk` PRIMARY KEY(`site_id`, `time`),
	CONSTRAINT `fk_weather_site_id_site_id_fk` FOREIGN KEY (`site_id`) REFERENCES `site`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `account_user_id_idx` ON `account` (`user_id`);--> statement-breakpoint
CREATE INDEX `camera_site_id_idx` ON `camera` (`site_id`);--> statement-breakpoint
CREATE INDEX `detection_visit_id_idx` ON `detection` (`visit_id`);--> statement-breakpoint
CREATE INDEX `notification_user_id_created_at_idx` ON `notification` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `push_subscription_user_id_idx` ON `push_subscription` (`user_id`);--> statement-breakpoint
CREATE INDEX `session_user_id_idx` ON `session` (`user_id`);--> statement-breakpoint
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);--> statement-breakpoint
CREATE INDEX `visit_site_id_started_at_idx` ON `visit` (`site_id`,`started_at`);