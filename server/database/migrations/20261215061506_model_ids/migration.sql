-- The European models now have the region in their ids, like the world ones: the chosen model follows (its files are
-- renamed at startup, `renameOldModelFiles`).
UPDATE `setting` SET `value` = CASE `value`
    WHEN '"light"' THEN '"europe-light"'
    WHEN '"default"' THEN '"europe"'
    WHEN '"accurate"' THEN '"europe-accurate"'
    ELSE `value`
  END
WHERE `key` = 'identificationModel';
