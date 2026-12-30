ALTER TABLE `inaturalist_observation` ADD `taxon_rank` text DEFAULT 'species' NOT NULL;--> statement-breakpoint
ALTER TABLE `inaturalist_observation` ADD `taxon_name` text;