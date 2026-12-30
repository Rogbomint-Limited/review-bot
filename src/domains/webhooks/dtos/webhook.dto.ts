export interface WebhookAckDto {
	ok: boolean;
	queued?: string;
	jobId?: string;
	ignored?: string;
	deduplicated?: boolean;
}
