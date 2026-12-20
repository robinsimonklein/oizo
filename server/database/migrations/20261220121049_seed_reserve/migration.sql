CREATE TABLE `reserve` (
	`camera_id` integer PRIMARY KEY,
	`x` real NOT NULL,
	`y` real NOT NULL,
	`width` real NOT NULL,
	`height` real NOT NULL,
	`filled_at` integer NOT NULL,
	`learned_from` integer NOT NULL,
	`unreadable` integer DEFAULT false NOT NULL,
	`level` real,
	`read_at` integer,
	`last_level` real,
	`recolored_since` text,
	CONSTRAINT `fk_reserve_camera_id_camera_id_fk` FOREIGN KEY (`camera_id`) REFERENCES `camera`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `reserve_view` (
	`camera_id` integer NOT NULL,
	`hour` integer NOT NULL,
	`view` text NOT NULL,
	`learned_at` integer NOT NULL,
	CONSTRAINT `reserve_view_pk` PRIMARY KEY(`camera_id`, `hour`),
	CONSTRAINT `fk_reserve_view_camera_id_reserve_camera_id_fk` FOREIGN KEY (`camera_id`) REFERENCES `reserve`(`camera_id`) ON DELETE CASCADE
);
--> statement-breakpoint
-- New "seeds" notification type, on by default: accounts that saved their preferences get it like the others, unless
-- they turned every type off.
UPDATE `notification_preference` SET `types` = json_insert(`types`, '$[#]', 'seeds')
WHERE json_array_length(`types`) > 0
  AND NOT EXISTS (SELECT 1 FROM json_each(`notification_preference`.`types`) WHERE `value` = 'seeds');
