ALTER TABLE `user` ADD `onboarded_at` integer;--> statement-breakpoint
-- New "evening summary" notification type, on by default: accounts that saved their preferences get it like the
-- others, unless they turned every type off.
UPDATE `notification_preference` SET `types` = json_insert(`types`, '$[#]', 'evening_summary')
WHERE json_array_length(`types`) > 0
  AND NOT EXISTS (SELECT 1 FROM json_each(`notification_preference`.`types`) WHERE `value` = 'evening_summary');
