CREATE TABLE `task_order` (
	`user_id` text NOT NULL,
	`task_id` text NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`user_id`, `task_id`)
);
--> statement-breakpoint
ALTER TABLE `tasks` ADD `daily` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `tasks` ADD `daily_since` integer;--> statement-breakpoint
ALTER TABLE `tasks` ADD `recurrence_source_id` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `recurrence_date` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `recurrence_run_id` text;--> statement-breakpoint
CREATE UNIQUE INDEX `tasks_occurrence_unique` ON `tasks` (`recurrence_source_id`,`recurrence_date`);--> statement-breakpoint
CREATE INDEX `tasks_daily` ON `tasks` (`daily`,`deleted_at`);