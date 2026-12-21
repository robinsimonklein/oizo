CREATE TABLE `climate_normal` (
	`site_id` integer NOT NULL,
	`day` integer NOT NULL,
	`temperature` real NOT NULL,
	CONSTRAINT `climate_normal_pk` PRIMARY KEY(`site_id`, `day`),
	CONSTRAINT `fk_climate_normal_site_id_site_id_fk` FOREIGN KEY (`site_id`) REFERENCES `site`(`id`) ON DELETE CASCADE
);
