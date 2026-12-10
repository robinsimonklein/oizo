ALTER TABLE `detection` ADD `box` text;--> statement-breakpoint
ALTER TABLE `detection` ADD `reviewed_at` integer;--> statement-breakpoint
-- A species set by hand on a visit used to apply to the detections present when it was set: it now lives on each
-- detection. The model's score only stays when it suggested that species.
UPDATE `detection` SET
  `species_score` = CASE
    WHEN `species_id` = (SELECT `species_id` FROM `visit` WHERE `visit`.`id` = `detection`.`visit_id`) THEN `species_score`
  END,
  `species_id` = (SELECT `species_id` FROM `visit` WHERE `visit`.`id` = `detection`.`visit_id`),
  `reviewed_at` = (SELECT `reviewed_at` FROM `visit` WHERE `visit`.`id` = `detection`.`visit_id`),
  `identified_at` = coalesce(`identified_at`, (SELECT `reviewed_at` FROM `visit` WHERE `visit`.`id` = `detection`.`visit_id`))
WHERE `started_at` <= (
  SELECT `reviewed_at` FROM `visit`
  WHERE `visit`.`id` = `detection`.`visit_id` AND `visit`.`reviewed_at` IS NOT NULL AND `visit`.`species_id` IS NOT NULL
);
