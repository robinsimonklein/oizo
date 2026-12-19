-- The species reference now holds the species of the world models too: placed sites ask GBIF again at start
-- (`refreshMissingMonths`), for the species around them that only the world models know.
UPDATE `site` SET `month_totals` = NULL WHERE `latitude` IS NOT NULL AND `longitude` IS NOT NULL;
