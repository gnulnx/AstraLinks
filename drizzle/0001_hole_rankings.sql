CREATE TABLE `hole_scores` (
	`hole` text NOT NULL,
	`player` integer NOT NULL,
	`score` integer NOT NULL,
	PRIMARY KEY(`hole`, `player`),
	FOREIGN KEY (`player`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `hole_best` ON `hole_scores` (`hole`,`score`);--> statement-breakpoint
CREATE INDEX `hole_player` ON `hole_scores` (`player`);--> statement-breakpoint
CREATE TABLE `top_shots` (
	`hole` text PRIMARY KEY NOT NULL,
	`player` integer NOT NULL,
	`quality` real NOT NULL,
	`wind` text NOT NULL,
	`shot` text NOT NULL,
	FOREIGN KEY (`player`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
