CREATE TABLE `device_metric` (
	`device_id` text NOT NULL,
	`name` text NOT NULL,
	`instance` text DEFAULT '' NOT NULL,
	`time` integer NOT NULL,
	`value` real NOT NULL,
	CONSTRAINT `device_metric_pk` PRIMARY KEY(`device_id`, `name`, `instance`, `time`),
	CONSTRAINT `fk_device_metric_device_id_device_id_fk` FOREIGN KEY (`device_id`) REFERENCES `device`(`id`) ON DELETE CASCADE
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
--> statement-breakpoint
CREATE TABLE `device_trend` (
	`device_id` text NOT NULL,
	`name` text NOT NULL,
	`instance` text DEFAULT '' NOT NULL,
	`time` integer NOT NULL,
	`sum` real NOT NULL,
	`count` integer NOT NULL,
	CONSTRAINT `device_trend_pk` PRIMARY KEY(`device_id`, `name`, `instance`, `time`),
	CONSTRAINT `fk_device_trend_device_id_device_id_fk` FOREIGN KEY (`device_id`) REFERENCES `device`(`id`) ON DELETE CASCADE
);
