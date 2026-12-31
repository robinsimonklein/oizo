ALTER TABLE `inaturalist_observation` ADD `reactions_seen_at` integer;--> statement-breakpoint
-- What was said of the observations already sent, before this version, is not notified in one burst.
UPDATE `inaturalist_observation` SET `reactions_seen_at` = CAST(unixepoch('subsec') * 1000 AS INTEGER);
--> statement-breakpoint
-- New "inaturalist" notification type, on by default: accounts that saved their preferences get it like the others,
-- unless they turned every type off.
UPDATE `notification_preference` SET `types` = json_insert(`types`, '$[#]', 'inaturalist')
WHERE json_array_length(`types`) > 0
  AND NOT EXISTS (SELECT 1 FROM json_each(`notification_preference`.`types`) WHERE `value` = 'inaturalist');
