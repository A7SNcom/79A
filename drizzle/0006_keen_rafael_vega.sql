ALTER TABLE `tasks` ADD `weekly` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `tasks_weekly` ON `tasks` (`weekly`,`deleted_at`);