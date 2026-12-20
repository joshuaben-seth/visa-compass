CREATE TABLE `billing_customers` (
	`mode` text NOT NULL,
	`user_id` text NOT NULL,
	`customer_id` text NOT NULL,
	PRIMARY KEY(`mode`, `user_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `billing_customer_identity` ON `billing_customers` (`mode`,`customer_id`);--> statement-breakpoint
ALTER TABLE `service_orders` ADD `payment_route` text;