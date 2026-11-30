CREATE TABLE `task_attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`task_id` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`url` text,
	`object_key` text,
	`mime` text,
	`size` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `attachments_task` ON `task_attachments` (`task_id`);--> statement-breakpoint
CREATE TABLE `task_details` (
	`task_id` text PRIMARY KEY NOT NULL,
	`description` text DEFAULT '' NOT NULL
);
