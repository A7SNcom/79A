CREATE TABLE `recurrence_checks` (
	`task_id` text NOT NULL,
	`kind` text NOT NULL,
	`occurrence_date` text NOT NULL,
	`done` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`task_id`, `kind`, `occurrence_date`)
);
--> statement-breakpoint
ALTER TABLE `tasks` ADD `daily_anchor` integer;--> statement-breakpoint
ALTER TABLE `tasks` ADD `weekly_anchor` integer;--> statement-breakpoint
ALTER TABLE `tasks` ADD `is_note` integer DEFAULT 0 NOT NULL;