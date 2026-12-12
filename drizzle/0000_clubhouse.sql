CREATE TABLE `players` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`normalized` text NOT NULL,
	`token` text NOT NULL,
	`recovery` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `players_normalized_unique` ON `players` (`normalized`);--> statement-breakpoint
CREATE UNIQUE INDEX `players_token_unique` ON `players` (`token`);--> statement-breakpoint
CREATE UNIQUE INDEX `players_recovery_unique` ON `players` (`recovery`);--> statement-breakpoint
CREATE TABLE `rounds` (
	`board` text NOT NULL,
	`player` integer NOT NULL,
	`revision` text NOT NULL,
	`updated` integer NOT NULL,
	`game` text NOT NULL,
	`score` integer,
	PRIMARY KEY(`board`, `player`),
	FOREIGN KEY (`player`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `best` ON `rounds` (`board`,`score`);