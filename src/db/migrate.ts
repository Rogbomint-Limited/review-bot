import "dotenv/config";
import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { logger } from "../lib/logger.js";
import { closeDb, db } from "./index.js";

async function runMigrations() {
	const migrationsFolder = path.resolve(process.cwd(), "drizzle");
	logger.info({ migrationsFolder }, "Running database migrations");
	await migrate(db, { migrationsFolder });
	logger.info("Database migrations completed");
}

runMigrations()
	.catch((err) => {
		logger.fatal({ err }, "Database migration failed");
		process.exitCode = 1;
	})
	.finally(async () => {
		await closeDb();
	});
