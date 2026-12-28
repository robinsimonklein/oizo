ALTER TABLE `detection` ADD `identification_retry_at` integer;--> statement-breakpoint
ALTER TABLE `detection` ADD `media_retry_at` integer;--> statement-breakpoint
ALTER TABLE `visit` ADD `clip_retry_at` integer;--> statement-breakpoint
ALTER TABLE `visit` ADD `sound_attempts` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `visit` ADD `sound_retry_at` integer;