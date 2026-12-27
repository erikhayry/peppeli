// The ledger: costs.csv (one row per agent run) and trust.csv (what the human said), on
// the `bookkeeping` branch. New columns go at the end, so rows written before them, and
// files with an older header, still read right.

export const COST_COLUMNS = [
	'date',
	'issue',
	'skill',
	'target',
	'model',
	'turns',
	'input_tokens',
	'output_tokens',
	'cache_read_tokens',
	'cache_write_tokens',
	'cost_usd',
	'duration_s',
	'conclusion',
	'run_url',
	'where', // github or local; empty before 2.6 (github)
	'trial', // the model tried, when this run is its issue's trial (`modelTrial`)
];

export const TRUST_COLUMNS = [
	'date',
	'kind', // plan (a planner round), pr (a merged PR) or verdict (one thing the human said)
	'issue',
	'pr',
	'asked',
	'accepted',
	'changed',
	'review_comments',
	'changes_requested',
	'triage_rounds',
	'clean',
	'run_url',
	'dev_returns', // pr: times the issue went back to the developer after a review
	'subject', // verdict: scenarios or pr
	'verdict', // verdict: "approved" or "changes asked"
];

// CSV-safe: no commas, quotes or newlines inside a field.
const field = (value) => String(value ?? '').replace(/[",\n\r]/g, ' ');

export const csvRow = (columns, values) => columns.map((column) => field(values[column])).join(',');

/** The rows of a ledger file as objects; its header line is skipped. */
export function readRows(columns, text) {
	const [, ...lines] = text.trim().split('\n');
	return lines
		.filter(Boolean)
		.map((line) => Object.fromEntries(line.split(',').map((value, i) => [columns[i], value])));
}

// --- Prices ---------------------------------------------------------------
// A local transcript has tokens but no cost, so record-run.mjs works it out from the API
// prices (https://platform.claude.com/docs/en/about-claude/pricing, read 2026-12-27), as
// Claude Code does for the runs on GitHub. USD per million tokens:
// [input, output, cache read, 5-minute cache write, 1-hour cache write].
const HAIKU_LONG = [0.5, 2.5, 0.05, 0.625, 1];
const PRICES = {
	'claude-fable-5-2': [8, 40, 0.2, 10, 16],
	'claude-opus-5-6': [4, 20, 0.2, 5, 8],
	'claude-opus-5-5': [4, 20, 0.2, 5, 8],
	'claude-sonnet-5-6': [2, 10, 0.1, 2.5, 4],
	'claude-sonnet-5-5': [2, 10, 0.1, 2.5, 4],
	'claude-haiku-5-5': [0.1, 0.5, 0.01, 0.125, 0.2],
};

/** What one request cost in USD, or null for a model without a price here. */
export function costOf(model, usage) {
	// An id may end in a date: claude-haiku-5-5-20261001.
	const id = String(model ?? '').replace(/-\d{8}$/, '');
	if (!PRICES[id]) {
		return null;
	}
	const input = usage.input_tokens ?? 0;
	const read = usage.cache_read_input_tokens ?? 0;
	const written = usage.cache_creation_input_tokens ?? 0;
	const hour = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
	// Haiku 5.5 costs more per token when a request's prompt is over 100,000 tokens.
	const long = id === 'claude-haiku-5-5' && input + read + written > 100_000;
	const [i, o, r, w5, w60] = long ? HAIKU_LONG : PRICES[id];
	return (input * i + (usage.output_tokens ?? 0) * o + read * r + (written - hour) * w5 + hour * w60) / 1e6;
}
