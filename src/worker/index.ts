import { Worker } from "bullmq";
import { logger } from "../config/logger.js";
import { closeDb } from "../db/index.js";
import { ingestKbDocument } from "../kb/retriever.js";
import { sendWebhookToChannel } from "../notify/sender.js";
import {
	closeQueues,
	createBullConnection,
	QUEUE_NAMES,
	type HandleMentionJobData,
	type IngestKbJobData,
	type ReviewPrJobData,
	type SendWebhookJobData,
} from "../queue/queues.js";
import { processHandleMentionJob } from "../review/mention.js";
import { processReviewPrJob } from "../review/state.js";

async function startWorkers() {
	const workers = [
		new Worker<ReviewPrJobData>(
			QUEUE_NAMES.REVIEW_PR,
			async (job) => {
				logger.info(
					{
						jobId: job.id,
						repoId: job.data.repoId,
						prNumber: job.data.prNumber,
					},
					"Processing review_pr",
				);
				await processReviewPrJob(job.data);
			},
			{ connection: createBullConnection(), concurrency: 3 },
		),
			new Worker<HandleMentionJobData>(
				QUEUE_NAMES.HANDLE_MENTION,
				async (job) => {
					logger.info(
						{
							jobId: job.id,
							repoId: job.data.repoId,
							prNumber: job.data.prNumber,
						},
						"Processing handle_mention",
					);
					await processHandleMentionJob(job.data);
				},
				{ connection: createBullConnection(), concurrency: 4 },
			),
			new Worker<IngestKbJobData>(
				QUEUE_NAMES.INGEST_KB,
				async (job) => {
					logger.info(
						{ jobId: job.id, docId: job.data.docId },
						"Processing ingest_kb",
					);
					await ingestKbDocument(job.data.docId);
				},
				{ connection: createBullConnection(), concurrency: 2 },
			),
			new Worker<SendWebhookJobData>(
				QUEUE_NAMES.SEND_WEBHOOK,
				async (job) => {
					logger.info(
						{
							jobId: job.id,
							channelId: job.data.channelId,
							event: job.data.event.event,
						},
						"Processing send_webhook",
					);
					await sendWebhookToChannel(job.data.channelId, job.data.event);
				},
				{ connection: createBullConnection(), concurrency: 8 },
			),
	];

	for (const worker of workers) {
		worker.on("failed", (job, err) => {
			logger.error(
				{ queue: worker.name, jobId: job?.id, err },
				"Worker job failed",
			);
		});
	}

	const shutdown = async (signal: string) => {
		logger.info({ signal }, "Shutting down BullMQ workers");
		await Promise.all(workers.map((w) => w.close()));
		await closeQueues();
		await closeDb();
		process.exit(0);
	};

	process.on("SIGTERM", () => void shutdown("SIGTERM"));
	process.on("SIGINT", () => void shutdown("SIGINT"));

	logger.info("PR Review Bot BullMQ workers started");
}

startWorkers().catch((err) => {
	logger.fatal({ err }, "Failed to start workers");
	process.exit(1);
});
