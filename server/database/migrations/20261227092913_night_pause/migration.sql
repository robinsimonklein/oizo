ALTER TABLE `camera` ADD `detection_paused_at` integer;--> statement-breakpoint
ALTER TABLE `site` ADD `night_pause` integer DEFAULT false NOT NULL;