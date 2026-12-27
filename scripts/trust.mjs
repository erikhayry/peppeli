#!/usr/bin/env node
// Agent trust measurement (erikhayry/tusch#181): how often the human goes with the planner's
// suggested answers, and how often a pipeline PR is merged without friction.
// One trust.csv row per planner round, per merged PR and per verdict of the human.
//
//   node scripts/trust.mjs header
//   node scripts/trust.mjs plan <issue>     row from the latest `<!-- trust:plan … -->` marker
//   node scripts/trust.mjs pr <pr>          row for a merged PR on a branch issue-<n>-…
//   node scripts/trust.mjs verdicts <pr>    a row for each time the human approved or asked
//                                           for changes, on the scenarios and on the PR
//   node scripts/trust.mjs summary <trust.csv>   Markdown for the weekly audit
//
// Context from env: RUN_URL (optional), GH_REPO (optional). Like costs.mjs this
// never fails: when gh fails or data is missing, it prints nothing and exits 0,
// because bookkeeping must not block the pipeline. This only measures; acting on
// the numbers is erikhayry/tusch#182.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { ROLE_HEADING, labelNames, readIssue, statusHistory } from '../lib/issue.mjs';
import { TRUST_COLUMNS as COLUMNS, csvRow as rowOf, readRows as rowsOf } from '../lib/ledger.mjs';

const MARKER = /<!-- trust:plan asked=(\d+) accepted=(\d+) changed=(\d+) -->/;
const RECENT_ISSUES = 10;

const csvRow = (values) => rowOf(COLUMNS, values);

const today = () => new Date().toISOString().slice(0, 10);

function gh(args) {
	return execFileSync('gh', args, {
		encoding: 'utf8',
		maxBuffer: 64 * 1024 * 1024,
		stdio: ['ignore', 'pipe', 'ignore'],
	});
}

// All pages of a list endpoint, reduced to the fields we use (one JSON object per line).
function list(path) {
	const projection = '{login: .user.login, type: .user.type, body: (.body // ""), state: .state, at: (.created_at // .submitted_at // "")}';
	return gh(['api', '--paginate', path, '--jq', `.[] | ${projection}`])
		.split('\n')
		.filter(Boolean)
		.map((line) => JSON.parse(line));
}

const isBot = (item) => item.type === 'Bot' || String(item.login ?? '').endsWith('[bot]');

function planRow(issue) {
	// Bot comments only: anyone could post a fake marker, and erikhayry/tusch#182 would act on it.
	const marker = list(`repos/{owner}/{repo}/issues/${issue}/comments`)
		.filter(isBot)
		.map((comment) => MARKER.exec(comment.body))
		.findLast(Boolean);
	if (!marker) {
		return '';
	}
	const [, asked, accepted, changed] = marker;
	return csvRow({
		date: today(),
		kind: 'plan',
		issue,
		asked,
		accepted,
		changed,
		run_url: process.env.RUN_URL,
	});
}

function prRow(pr) {
	const info = JSON.parse(gh(['pr', 'view', String(pr), '--json', 'headRefName,mergedAt']));
	const issue = /^issue-(\d+)-/.exec(info.headRefName ?? '')?.[1];
	if (!issue || !info.mergedAt) {
		return '';
	}

	const human = (items) => items.filter((item) => !isBot(item));
	const inline = human(list(`repos/{owner}/{repo}/pulls/${pr}/comments`));
	const reviews = list(`repos/{owner}/{repo}/pulls/${pr}/reviews`);
	const conversation = human(list(`repos/{owner}/{repo}/issues/${pr}/comments`));
	const reviewBodies = human(reviews).filter((review) => review.body.trim() !== '');
	const reviewComments = inline.length + reviewBodies.length + conversation.length;
	const changesRequested = human(reviews).filter((r) => r.state === 'CHANGES_REQUESTED').length;
	const triageRounds = list(`repos/{owner}/{repo}/issues/${issue}/comments`).filter(
		(comment) => isBot(comment) && comment.body.startsWith('### Triage'),
	).length;

	return csvRow({
		date: today(),
		kind: 'pr',
		issue,
		pr,
		review_comments: reviewComments,
		changes_requested: changesRequested,
		triage_rounds: triageRounds,
		clean: reviewComments + changesRequested + triageRounds === 0,
		run_url: process.env.RUN_URL,
		dev_returns: developerReturns(statusHistory(issue)),
	});
}

/** Times the issue came back to the developer once it had reached a review. */
function developerReturns(moves) {
	const labels = moves.map(({ label }) => label);
	const reviewed = labels.indexOf('status:needs-review');
	return labels.filter(
		(label, i) =>
			label === 'status:needs-dev' &&
			reviewed >= 0 &&
			i > reviewed &&
			labels[i - 1] !== 'status:blocked', // a human putting the label back
	).length;
}

const byTime = (a, b) => a.at.localeCompare(b.at);
const CHANGES = /^### Human: changes asked/;

/**
 * What the human said about the scenarios, from the issue's labels and comments. A
 * comment under status:needs-approval asks for changes once the planner has answered it,
 * unless the planner took it as a yes or as a question (the plan skill marks that).
 * Several comments before one answer are one request.
 */
function scenarioVerdicts(comments, moves) {
	const verdicts = [];
	let waiting = false; // under status:needs-approval
	let asked = false; // and commented on since the planner's last comment
	for (const event of [...moves, ...comments].sort(byTime)) {
		if (event.label) {
			if (event.label === 'status:approved' && (waiting || verdicts.length === 0)) {
				verdicts.push('approved');
			}
			waiting = event.label === 'status:needs-approval';
			asked = false;
		} else if (CHANGES.test(event.body)) {
			verdicts.push('changes asked'); // /peppeli:run and /peppeli:plan write down what they were told
		} else if (isBot(event) || ROLE_HEADING.test(event.body)) {
			const yes = /^[ \t*]*Next:?\**:?[ \t]*`?status:approved/m.test(event.body);
			if (ROLE_HEADING.test(event.body)) {
				if (asked && !yes && !event.body.includes('<!-- verdict:question -->')) {
					verdicts.push('changes asked');
				}
				asked = false;
			}
		} else if (waiting && !event.body.startsWith('### Human:')) {
			asked = true;
		}
	}
	return verdicts;
}

/**
 * What the human said about the PR: "changes asked" per round of comments (triage or
 * another agent answers in between), and "approved" when they approved or merged it. A PR
 * only the approver App handled has no verdict.
 */
function prVerdicts(pr, mergedBy, comments, local) {
	const reviews = list(`repos/{owner}/{repo}/pulls/${pr}/reviews`);
	const said = [
		...reviews.filter((review) => review.state === 'CHANGES_REQUESTED' || review.body.trim() !== ''),
		...list(`repos/{owner}/{repo}/pulls/${pr}/comments`),
		...list(`repos/{owner}/{repo}/issues/${pr}/comments`),
	];
	const triage = comments.filter((comment) => comment.body.startsWith('### Triage'));
	const verdicts = [];
	if (local) {
		// The local reviewer comments on the PR as the human; only triage tells them apart.
		verdicts.push(...triage.map(() => 'changes asked'));
	} else {
		let open = false;
		for (const entry of [...said, ...triage].sort(byTime)) {
			const agent = entry.login === 'claude[bot]' || ROLE_HEADING.test(entry.body);
			if (!agent && isBot(entry)) {
				continue; // SonarCloud, a deploy preview, the approver
			}
			if (!agent && !open) {
				verdicts.push('changes asked');
			}
			open = !agent;
		}
	}
	const merger = mergedBy?.login ?? '';
	const human = merger !== '' && !mergedBy.is_bot && !/^app\/|\[bot\]$/.test(merger);
	if (human || reviews.some((review) => review.state === 'APPROVED' && !isBot(review))) {
		verdicts.push('approved');
	}
	return verdicts;
}

function verdictRows(pr) {
	const info = JSON.parse(gh(['pr', 'view', String(pr), '--json', 'headRefName,mergedAt,mergedBy']));
	const issue = /^issue-(\d+)-/.exec(info.headRefName ?? '')?.[1];
	if (!issue || !info.mergedAt) {
		return '';
	}
	const comments = list(`repos/{owner}/{repo}/issues/${issue}/comments`);
	const local = labelNames(readIssue(issue)).includes('local');
	const rows = (subject, verdicts) =>
		verdicts.map((verdict) =>
			csvRow({ date: today(), kind: 'verdict', issue, pr, run_url: process.env.RUN_URL, subject, verdict }),
		);
	return [
		...rows('scenarios', scenarioVerdicts(comments, statusHistory(issue))),
		...rows('pr', prVerdicts(pr, info.mergedBy, comments, local)),
	].join('\n');
}

const readRows = (csv) => rowsOf(COLUMNS, readFileSync(csv, 'utf8'));

const percent = (part, whole) => (whole === 0 ? 'n/a' : `${Math.round((part / whole) * 100)} %`);
const sum = (rows, key) => rows.reduce((total, r) => total + (Number(r[key]) || 0), 0);

// Rows of the last N distinct issues, ordered by their latest row in the file.
function lastIssues(rows) {
	const latest = new Map(rows.map((r, index) => [r.issue, index]));
	const recent = new Set(
		[...latest]
			.sort((a, b) => b[1] - a[1])
			.slice(0, RECENT_ISSUES)
			.map(([issue]) => issue),
	);
	return rows.filter((r) => recent.has(r.issue));
}

function summary(csv) {
	let rows = [];
	try {
		rows = readRows(csv);
	} catch {
		// Missing file: same as an empty one.
	}
	const plans = rows.filter((r) => r.kind === 'plan');
	const prs = rows.filter((r) => r.kind === 'pr');
	if (plans.length === 0 && prs.length === 0) {
		return 'No trust data yet.';
	}

	const recentPlans = lastIssues(plans);
	const recentPrs = lastIssues(prs);
	const clean = (items) => items.filter((r) => r.clean === 'true').length;
	const issues = (items) => new Set(items.map((r) => r.issue)).size;
	return [
		'## Trust',
		'',
		`| Measure | Last ${RECENT_ISSUES} issues | All time |`,
		'| --- | ---: | ---: |',
		`| Planner answers accepted | ${percent(sum(recentPlans, 'accepted'), sum(recentPlans, 'asked'))} (${sum(recentPlans, 'accepted')} of ${sum(recentPlans, 'asked')}, ${issues(recentPlans)} issues) | ${percent(sum(plans, 'accepted'), sum(plans, 'asked'))} (${sum(plans, 'accepted')} of ${sum(plans, 'asked')}, ${issues(plans)} issues) |`,
		`| PRs merged clean | ${percent(clean(recentPrs), recentPrs.length)} (${clean(recentPrs)} of ${recentPrs.length}) | ${percent(clean(prs), prs.length)} (${clean(prs)} of ${prs.length}) |`,
		'',
		'A planner answer is accepted when it matches the suggestion. A PR is clean when it had no human review comments, no changes requested and no `/triage` rounds.',
		'',
	].join('\n');
}

const [command, arg] = process.argv.slice(2);
const handlers = {
	header: () => COLUMNS.join(','),
	plan: () => planRow(arg),
	pr: () => prRow(arg),
	verdicts: () => verdictRows(arg),
	summary: () => summary(arg),
};
if (!handlers[command]) {
	console.error('usage: trust.mjs header | plan <issue> | pr <pr> | verdicts <pr> | summary <trust.csv>');
	process.exit(2);
}
let output = '';
try {
	output = arg || command === 'header' ? handlers[command]() : '';
} catch {
	// gh failed or data is missing: print nothing, never block.
}
if (output) {
	console.log(output);
}
