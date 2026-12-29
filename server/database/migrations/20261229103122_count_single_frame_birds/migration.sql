-- A bird seen by Frigate on a single frame was not counted: a species seen was there with one bird at least.
UPDATE `visit_species` SET `birds` = 1 WHERE `birds` < 1;
