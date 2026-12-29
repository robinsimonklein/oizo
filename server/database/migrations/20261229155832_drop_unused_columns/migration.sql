-- Videos copied before their pre-roll was kept were all cut 2 seconds before the visit: said in the column, like the others.
UPDATE `visit` SET `clip_pre_roll` = 2 WHERE `clip_saved_at` IS NOT NULL AND `clip_pre_roll` IS NULL;--> statement-breakpoint
ALTER TABLE `detection` DROP COLUMN `has_clip`;--> statement-breakpoint
ALTER TABLE `species_info` DROP COLUMN `wikidata_id`;
