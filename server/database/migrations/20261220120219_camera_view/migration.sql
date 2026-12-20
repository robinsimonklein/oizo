CREATE TABLE `camera_view` (
	`camera_id` integer NOT NULL,
	`day` integer NOT NULL,
	`detail` real,
	CONSTRAINT `camera_view_pk` PRIMARY KEY(`camera_id`, `day`),
	CONSTRAINT `fk_camera_view_camera_id_camera_id_fk` FOREIGN KEY (`camera_id`) REFERENCES `camera`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `camera` ADD `obstructed_at` integer;