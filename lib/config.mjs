// Loads a project's peppeli.config.json and fills in the defaults. No dependencies,
// so `peppeli` installs from git without a build step.
//
// The file is found at $PEPPELI_CONFIG, or at the root of the git repository the
// command runs in. Workflows set PEPPELI_CONFIG to a copy taken from the default
// branch, so a pull request can't change the commands its own pipeline runs.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const CONFIG_FILE = 'peppeli.config.json';

const ROLES = ['plan', 'test', 'develop', 'reviewer', 'triage', 'tech-lead', 'audit'];
/** The roles that work on one issue, so a trial can be put down to them. */
const TRIAL_ROLES = ['plan', 'test', 'develop', 'reviewer', 'triage'];

/** Defaults: every key a project may set. docs/config.md explains each one. */
export const DEFAULTS = {
	defaultBranch: 'main',
	// The project's own CI: its workflow file, its `name:` and the required check (job) name.
	ci: { workflow: 'ci.yml', name: 'CI', check: 'test' },
	// File names of the caller workflows `peppeli init` writes; scripts dispatch them.
	workflows: { agents: 'agents.yml', regenerate: 'regenerate.yml' },
	// Issues in progress at once (needs-tests … needs-human); more wait as `queued`.
	wipLimit: 5,
	// Minutes an agent job may run before GitHub stops it; a stopped run blocks the issue.
	agentTimeout: 60,
	// GitHub logins (or org/team) mentioned whenever a human must act, so they get a
	// notification: questions, scenarios to approve, blocks, PRs that need them.
	notify: [],
	// The project's rules; every role reads all of them, plus pipeline.md's section for it.
	rules: 'docs/rules',
	// The requirements and the tests that prove them (false turns it off). Each
	// scenario in a feature file is a requirement; the Markdown ledger is optional
	// (older projects keep theirs while they move it to feature files).
	requirements: {
		ledger: 'docs/requirements.md',
		testDirs: ['src'],
		testSuffixes: ['.e2e.ts'],
		// Gherkin feature files under testDirs; every scenario carries one @REQ-… tag.
		featureSuffixes: ['.feature'],
		// Ids up to REQ-<n> are legacy sequential ids; anything new is REQ-<issue>-<n>.
		lastLegacyId: 0,
	},
	// Files the tester may change besides those with `testSuffixes` and
	// `featureSuffixes`: steps, helpers, fixtures (globs, `*` matches `/`).
	testFiles: [
		'*.test.*',
		'*.spec.*',
		'*.steps.*',
		'*/steps/*',
		'*/fixtures/*',
		'*/__tests__/*',
		'test/*',
		'tests/*',
		'*/test/*',
		'*/tests/*',
		'e2e/*',
		'*/e2e/*',
	],
	// Hold every issue to a goal and a definition of done, and local sessions to the
	// pipeline's steps (docs/upkeep.md, "Gates").
	gates: false,
	// One file per issue: <dir>/<issue>.<feature|fix|chore>.md (false turns it off).
	changelog: { dir: 'changelog' },
	commands: {
		// Each runs as its own command before a push and in review.
		checks: [],
		// The full test suite.
		test: '',
		// Runs the tests whose title matches; the title is appended in quotes.
		testOne: '',
		// Lists the tests that carry a tag; the tag is appended (tech lead's audit).
		listTests: '',
		// Regenerates snapshot baselines (screenshots) for the current branch.
		updateSnapshots: '',
	},
	// How agent and regenerate jobs prepare the checkout.
	setup: { node: '24', pnpm: '', commands: [] },
	// Image for the agent and regenerate jobs, e.g. the one CI uses for screenshots.
	container: '',
	// Extra environment for the agent job, e.g. { "PLAYWRIGHT_SCREENSHOTS": "1" }.
	env: {},
	// Claude Code plugins to load in agent runs besides peppeli itself.
	plugins: { marketplaces: [], enabled: [] },
	// Extra tools for the roles with a shell (test, develop, reviewer), e.g. MCP tools.
	tools: [],
	// Per-role overrides: { "develop": { "model": "sonnet", "turns": 120 } }.
	roles: {},
	// Try another model on one role per issue, to compare them (`peppeli model-report`):
	// { "roles": ["test", "develop"], "models": ["sonnet", "haiku"] }. Empty lists: off.
	modelTrial: { roles: [], models: [] },
	// How the pipeline resolves conflicts when it merges the default branch into a PR.
	merge: {
		// Flat JSON maps merged per key (e.g. translation files).
		json: [],
		// Files where both sides' lines are kept (git's union merge).
		union: [],
		// Generated files that take the default branch's version and are rendered again.
		regenerate: { paths: [], command: '' },
	},
	// The approver: approves a clean pipeline PR and turns on auto-merge.
	approve: {
		// Files whose change always needs a human (globs, `*` matches `/`), e.g. screenshots.
		humanPaths: [],
		// How auto-merge merges: merge, squash or rebase.
		mergeMethod: 'merge',
		// The approver App's bot login, e.g. "acme-approver[bot]": its merges start agent runs.
		bot: '',
	},
	// SonarCloud project key; empty means no SonarCloud bounce.
	sonar: { project: '' },
	// A change touching only paths matching this regex counts as "light" (ci-scope).
	lightPaths: '^(docs/|changelog/|\\.claude/|[^/]+\\.md$)',
};

function isObject(value) {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Deep merge for plain objects; arrays and scalars from `override` replace. */
function merge(base, override) {
	if (!isObject(base) || !isObject(override)) {
		return override === undefined ? base : override;
	}
	const out = { ...base };
	for (const [key, value] of Object.entries(override)) {
		out[key] = key in base ? merge(base[key], value) : value;
	}
	return out;
}

/** Problems in a raw config, one line each; empty when it is valid. */
export function validate(raw) {
	const problems = [];
	if (!isObject(raw)) {
		return [`${CONFIG_FILE} must hold a JSON object`];
	}
	const check = (path, value, base) => {
		if (base === undefined) {
			if (path.startsWith('roles.') || path.startsWith('env.')) {
				return;
			}
			problems.push(`${path}: unknown key`);
			return;
		}
		if (path === 'requirements' || path === 'changelog') {
			if (value === false) {
				return;
			}
		}
		if (Array.isArray(base)) {
			if (!Array.isArray(value)) {
				problems.push(`${path}: expected a list`);
			}
			return;
		}
		if (isObject(base)) {
			if (!isObject(value)) {
				problems.push(`${path}: expected an object`);
				return;
			}
			for (const [key, child] of Object.entries(value)) {
				check(`${path}.${key}`, child, base[key]);
			}
			return;
		}
		if (typeof value !== typeof base) {
			problems.push(`${path}: expected a ${typeof base}`);
		}
	};
	for (const [key, value] of Object.entries(raw)) {
		if (key === '$schema') {
			continue;
		}
		check(key, value, DEFAULTS[key]);
	}
	for (const login of Array.isArray(raw.notify) ? raw.notify : []) {
		if (typeof login !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9-]*(\/[A-Za-z0-9_.-]+)?$/.test(login)) {
			problems.push(`notify: "${login}" is not a GitHub login or org/team (no @)`);
		}
	}
	const method = raw.approve?.mergeMethod;
	if (typeof method === 'string' && !['merge', 'squash', 'rebase'].includes(method)) {
		problems.push(`approve.mergeMethod: one of merge, squash, rebase`);
	}
	for (const [role, settings] of Object.entries(raw.roles ?? {})) {
		if (!ROLES.includes(role)) {
			problems.push(`roles.${role}: unknown role (one of ${ROLES.join(', ')})`);
		} else if (!isObject(settings)) {
			problems.push(`roles.${role}: expected an object`);
		} else {
			for (const [key, value] of Object.entries(settings)) {
				if (key === 'model' && typeof value !== 'string') {
					problems.push(`roles.${role}.model: expected a string`);
				} else if (key === 'turns' && !Number.isInteger(value)) {
					problems.push(`roles.${role}.turns: expected a whole number`);
				} else if (key !== 'model' && key !== 'turns') {
					problems.push(`roles.${role}.${key}: unknown key (model, turns)`);
				}
			}
		}
	}
	if (isObject(raw.modelTrial)) {
		const list = (key) => (Array.isArray(raw.modelTrial[key]) ? raw.modelTrial[key] : []);
		for (const role of list('roles').filter((name) => !TRIAL_ROLES.includes(name))) {
			problems.push(`modelTrial.roles: unknown role "${role}" (one of ${TRIAL_ROLES.join(', ')})`);
		}
		for (const model of list('models')) {
			// It becomes an argument of the agent's command line.
			if (typeof model !== 'string' || !/^[a-z0-9][a-z0-9.-]*$/i.test(model)) {
				problems.push(`modelTrial.models: "${model}" is not a model name`);
			}
		}
		if ((list('roles').length === 0) !== (list('models').length === 0)) {
			problems.push('modelTrial: needs both roles and models');
		}
	}
	return problems;
}

/** The root of the git repository the command runs in, else the working directory. */
export function repoRoot() {
	try {
		return execFileSync('git', ['rev-parse', '--show-toplevel'], {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore'],
		}).trim();
	} catch {
		return process.cwd();
	}
}

/** Path of the config file in use (it may not exist). */
export function configPath() {
	return process.env.PEPPELI_CONFIG || join(repoRoot(), CONFIG_FILE);
}

/** The project's config with defaults filled in. A missing file means all defaults. */
export function loadConfig(path = configPath()) {
	if (!existsSync(path)) {
		return structuredClone(DEFAULTS);
	}
	let raw;
	try {
		raw = JSON.parse(readFileSync(path, 'utf8'));
	} catch (error) {
		throw new Error(`${path}: not valid JSON (${error.message})`);
	}
	const problems = validate(raw);
	if (problems.length > 0) {
		throw new Error(`${path}:\n${problems.map((p) => `  ${p}`).join('\n')}`);
	}
	return merge(structuredClone(DEFAULTS), raw);
}

/** A value by dotted path, e.g. get(config, 'ci.workflow'). */
export function get(config, path) {
	return path
		.split('.')
		.filter(Boolean)
		.reduce((value, key) => (value == null ? undefined : value[key]), config);
}
