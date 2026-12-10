-- A device's subscription is now bound to the session that registered it. Existing subscriptions have no session to
-- bind to (and were made with a VAPID key stored in plain, which is replaced): they are dropped, and each device
-- subscribes again when the application opens.
DROP TABLE `push_subscription`;--> statement-breakpoint
CREATE TABLE `push_subscription` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`user_id` text NOT NULL,
	`session_id` text NOT NULL,
	`endpoint` text NOT NULL UNIQUE,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_push_subscription_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_push_subscription_session_id_session_id_fk` FOREIGN KEY (`session_id`) REFERENCES `session`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `push_subscription_user_id_idx` ON `push_subscription` (`user_id`);--> statement-breakpoint
CREATE INDEX `push_subscription_session_id_idx` ON `push_subscription` (`session_id`);
