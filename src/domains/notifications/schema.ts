import { sql } from "drizzle-orm";
import { boolean, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { repos } from "../repos/schema.js";

export const notificationPlatformEnum = pgEnum("notification_platform", [
	"slack",
	"telegram",
	"google_chat",
]);

export const notificationChannels = pgTable("notification_channels", {
	id: uuid("id").defaultRandom().primaryKey(),
	repoId: uuid("repo_id").references(() => repos.id, { onDelete: "cascade" }),
	platform: notificationPlatformEnum("platform").notNull(),
	name: text("name").notNull(),
	configEnc: text("config_enc").notNull(),
	events: text("events")
		.array()
		.notNull()
		.default(sql`ARRAY['review.completed','blocker.detected','issue.missing']::text[]`),
	isActive: boolean("is_active").notNull().default(true),
	createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export type NotificationChannelRow = typeof notificationChannels.$inferSelect;
