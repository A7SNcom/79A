CREATE TABLE `daily_journals` (
	`user_id` text NOT NULL,
	`journal_date` text NOT NULL,
	`content` text DEFAULT '' NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `journal_date`)
);
