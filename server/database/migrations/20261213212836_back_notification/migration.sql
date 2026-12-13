-- New "back after an absence" notification type: accounts that saved their preferences get it like those on the
-- defaults, unless they turned off "first of the season", the closest type, which says they want fewer returns.
UPDATE `notification_preference` SET `types` = json_insert(`types`, '$[#]', 'back')
WHERE EXISTS (SELECT 1 FROM json_each(`notification_preference`.`types`) WHERE `value` = 'season_first')
  AND NOT EXISTS (SELECT 1 FROM json_each(`notification_preference`.`types`) WHERE `value` = 'back');
