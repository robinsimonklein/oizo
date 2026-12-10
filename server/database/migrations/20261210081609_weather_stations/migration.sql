CREATE TABLE `integration` (
	`key` text PRIMARY KEY,
	`config` text NOT NULL,
	`connected_at` integer,
	`last_error` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `weather_station_reading` (
	`station_id` integer NOT NULL,
	`time` integer NOT NULL,
	`temperature` real,
	`humidity` real,
	`precipitation` real,
	`wind_speed` real,
	CONSTRAINT `weather_station_reading_pk` PRIMARY KEY(`station_id`, `time`),
	CONSTRAINT `fk_weather_station_reading_station_id_weather_station_id_fk` FOREIGN KEY (`station_id`) REFERENCES `weather_station`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `weather_station` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`site_id` integer NOT NULL UNIQUE,
	`provider` text NOT NULL,
	`external_id` text NOT NULL,
	`config` text NOT NULL,
	`name` text NOT NULL,
	`last_reading_at` integer,
	`last_success_at` integer,
	`last_error` text,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_weather_station_site_id_site_id_fk` FOREIGN KEY (`site_id`) REFERENCES `site`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `weather` ADD `humidity` real;