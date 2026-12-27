// The format every issue follows, and what GitHub knows about an issue. Used by
// `peppeli check-issue`, `check-handoff`, the issue gate in agents.yml and the hook.
//
//   ## Goal        one sentence on the outcome
//   ## Done when   Given/When/Then scenarios, or one line saying why no scenario fits
//                  and a list of checks that each end in "Verified by: …"
//
// plugin/protocol.md, "The issue format", describes it for people and agents.
import { execFileSync } from 'node:child_process';

const FENCE = /^\s*(```|~~~)/;
const SCENARIO = /^\s*(?:Scenario Outline|Scenario Template|Scenario|Example):\s*(.*)$/;
const GHERKIN = /^\s*(?:(?:Feature|Rule|Background|Examples|Scenarios):|(?:Given|When|Then|And|But)\s|[@|]|""")/;
const ID = /REQ-(<issue>|\d+)(?:-(\d+))?/;

/** The body without HTML comments and Windows line ends. */
const clean = (body) => (body ?? '').replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->/g, '');

/**
 * The lines under a heading, or null when it is missing. GitHub's issue forms write
 * `###` headings, so both levels count; "Scenarios" and "Checks" never end a section.
 */
function section(body, title) {
	let level = 0;
	let fenced = false;
	const lines = [];
	for (const line of clean(body).split('\n')) {
		if (FENCE.test(line)) {
			fenced = !fenced;
		}
		const heading = fenced ? null : /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
		if (level === 0) {
			if (heading && [2, 3].includes(heading[1].length) && heading[2].toLowerCase() === title.toLowerCase()) {
				level = heading[1].length;
			}
		} else if (heading && heading[1].length <= level && !/^(scenarios|checks)\b/i.test(heading[2])) {
			break;
		} else {
			lines.push(line);
		}
	}
	// "_No response_" is what an issue form writes for an empty field.
	return level === 0 ? null : lines.filter((line) => line.trim() !== '_No response_');
}

/** What "Done when" holds: scenarios, checks (list items) and other prose. */
export function doneWhen(body) {
	const scenarios = [];
	const checks = [];
	const prose = [];
	let fenced = false;
	let gherkin = false;
	let tags = '';
	let item = false; // inside a check
	let blank = false; // the line before was blank
	for (const line of section(body, 'Done when') ?? []) {
		if (FENCE.test(line)) {
			fenced = !fenced;
			gherkin = false;
			continue;
		}
		const scenario = SCENARIO.exec(line);
		if (scenario) {
			scenarios.push({ title: scenario[1].trim(), id: ID.exec(`${tags} ${scenario[1]}`)?.[0] ?? null, steps: '' });
			tags = '';
			gherkin = true;
			item = false;
			continue;
		}
		if (/^\s*@\S/.test(line)) {
			tags += ` ${line.trim()}`;
			continue;
		}
		if (/^\s*Feature:/.test(line)) {
			tags = '';
			gherkin = true;
			continue;
		}
		if (fenced || (gherkin && (line.trim() === '' || GHERKIN.test(line)))) {
			if (scenarios.length > 0) {
				scenarios.at(-1).steps += `${line}\n`;
			}
			continue;
		}
		gherkin = false;
		if (line.trim() === '') {
			blank = true;
			continue;
		}
		if (/^#{1,6}\s/.test(line)) {
			item = false;
		} else if (/^ {0,1}(?:[-*+]|\d+[.)])\s+\S/.test(line)) {
			checks.push(line.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, ''));
			item = true;
		} else if (item && (/^\s/.test(line) || !blank)) {
			// A wrapped or nested line belongs to its check.
			checks[checks.length - 1] += `\n${line.trim()}`;
		} else {
			prose.push(line.trim());
			item = false;
		}
		blank = false;
	}
	return { scenarios, checks, prose };
}

/** What is missing from an issue body, one message each; empty when it follows the format. */
export function checkBody(body) {
	const problems = [];
	if (!(section(body, 'Goal') ?? []).some((line) => line.trim())) {
		problems.push('The issue has no goal');
	}
	const { scenarios, checks, prose } = doneWhen(body);
	if (scenarios.length === 0 && checks.length === 0) {
		problems.push('The issue has no definition of done');
		return problems;
	}
	for (const { title, steps } of scenarios) {
		if (!/^\s*When\s/m.test(steps) || !/^\s*Then\s/m.test(steps)) {
			problems.push(`Scenario "${title}" needs Given, When and Then`);
		}
	}
	if (checks.length > 0 && prose.length === 0) {
		problems.push("Say why a scenario doesn't fit");
	}
	for (const [index, check] of checks.entries()) {
		if (!/verified by\W*\w/i.test(check)) {
			problems.push(`Check ${index + 1} doesn't say how it is verified`);
		}
	}
	return problems;
}

/**
 * The requirement ids an issue promises. `REQ-<issue>-1`, written before the number
 * is known, means this issue. A scenario without an id gets the one the tester gives
 * it: REQ-<issue>-<n>, in ticket order.
 */
export function promisedIds(body, issue) {
	const ids = [];
	let next = 1;
	for (const { id } of doneWhen(body).scenarios) {
		const known = id?.replace('<issue>', String(issue));
		if (known) {
			ids.push(known);
			const own = new RegExp(`^REQ-${issue}-(\\d+)$`).exec(known);
			next = own ? Math.max(next, Number(own[1]) + 1) : next;
		} else {
			ids.push(`REQ-${issue}-${next}`);
			next += 1;
		}
	}
	return [...new Set(ids)];
}

/** The issue number in a pipeline branch name (issue-<n>-<slug>), or null. */
export const issueOfBranch = (branch) => /^issue-(\d+)(?:-|$)/.exec(branch ?? '')?.[1] ?? null;

/**
 * A role's own comment. Locally agents comment as the human, so the heading tells; the
 * scripts' comments ("### Pipeline: …", "### Approver: …") and the human's are not a role's.
 */
export const ROLE_HEADING = /^### (?!Pipeline:|Approver:|Human:)[A-Z][\w -]*:/m;

// --- GitHub ---------------------------------------------------------------

/** Runs gh and returns its output. `{owner}/{repo}` in a path is filled in by gh. */
export function gh(...args) {
	try {
		return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000 });
	} catch (error) {
		throw new Error(`GitHub couldn't be read: ${String(error.stderr || error.message).trim().split('\n')[0]}`);
	}
}

const pages = (path) => JSON.parse(gh('api', '--paginate', '--slurp', `${path}?per_page=100`)).flat();

export const readIssue = (n) => JSON.parse(gh('api', `repos/{owner}/{repo}/issues/${n}`));
export const readComments = (n) => pages(`repos/{owner}/{repo}/issues/${n}/comments`);
export const labelNames = (issue) => (issue.labels ?? []).map((label) => label.name ?? label);

/** Every time a status:* label was added, oldest first: [{ label, at }]. */
export function statusHistory(n) {
	return pages(`repos/{owner}/{repo}/issues/${n}/timeline`)
		.filter((event) => event.event === 'labeled' && event.label?.name?.startsWith('status:'))
		.map((event) => ({ label: event.label.name, at: event.created_at }))
		.sort((a, b) => a.at.localeCompare(b.at));
}

/** What keeps work on issue `n` from being done: its body, and no approval so far. */
export function issueProblems(n, body = readIssue(n).body) {
	const approved = statusHistory(n).some(({ label }) => label === 'status:approved');
	return [...(approved ? [] : [`Issue ${n} was not approved`]), ...checkBody(body)];
}
