CREATE TABLE `device_sample` (
	`device_id` text NOT NULL,
	`time` integer NOT NULL,
	`cpu` real,
	`memory` real,
	`disk` real,
	`temperature` real,
	CONSTRAINT `device_sample_pk` PRIMARY KEY(`device_id`, `time`),
	CONSTRAINT `fk_device_sample_device_id_device_id_fk` FOREIGN KEY (`device_id`) REFERENCES `device`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `device` (
	`id` text PRIMARY KEY,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`last_seen_at` integer NOT NULL,
	`latest` text NOT NULL,
	`created_at` integer NOT NULL
);
