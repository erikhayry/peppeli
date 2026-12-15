// Model, turn cap and allowed tools per role, for agent runs on GitHub
// (plugin/protocol.md, "Models" and "Running commands"). A project overrides model
// and turns in peppeli.config.json (`roles`) and adds tools for the shell roles
// (`tools`). Keep the narrow lists equal to `allowed-tools` in each skill.

const GH = (...commands) => commands.map((command) => `Bash(gh ${command}:*)`);

/** Tools every Claude run needs to read and write files. */
const FILES = ['Read', 'Grep', 'Glob', 'Write'];

/**
 * Edit for roles that only write their own notes (`.agent-tmp/`): Write can already
 * replace any file, so Edit adds no power, and without it a role revising a comment it
 * drafted was denied (the planner, 36 times in a week).
 */
const NOTES = [...FILES, 'Edit'];

/**
 * /test, /develop and /reviewer run the project's own tooling and get a plain shell:
 * narrow patterns denied every compound command (`a && b | tail`), the most common
 * reason a run stopped without handing off. The roles that only read and comment
 * keep narrow lists. check-agent-commits (a CI step) stands in for what the
 * patterns used to prevent.
 */
const DEFAULTS = {
	plan: {
		model: 'opus',
		turns: 60,
		tools: [...NOTES, ...GH('issue view', 'issue create', 'issue edit', 'issue comment', 'issue list')],
	},
	test: { model: 'sonnet', turns: 120, tools: [...FILES, 'Edit', 'Bash'], shell: true },
	develop: { model: 'haiku', turns: 150, tools: [...FILES, 'Edit', 'Bash'], shell: true },
	reviewer: { model: 'sonnet', turns: 100, tools: [...FILES, 'Bash'], shell: true },
	triage: {
		model: 'sonnet',
		turns: 50,
		tools: [
			...NOTES,
			...GH('issue view', 'issue edit', 'issue comment', 'issue create', 'pr view', 'pr list', 'api'),
		],
	},
	'tech-lead': {
		model: 'sonnet',
		turns: 50,
		tools: [
			...FILES,
			'Edit',
			...GH(
				'issue view',
				'issue list',
				'issue comment',
				'issue create',
				'pr view',
				'pr create',
				'pr comment',
				'pr diff',
				'api',
			),
			'Bash(git:*)',
			// Through the project's package manager (plugin/protocol.md, "The project").
			'Bash(pnpm exec peppeli check-requirements)',
			'Bash(npx peppeli check-requirements)',
		],
	},
	// The weekly audit reads every requirement, so it gets judgement and more turns.
	audit: { model: 'opus', turns: 100 },
	// Runs after the audit in the same job; works from a pre-aggregated digest.
	automate: {
		model: 'sonnet',
		turns: 40,
		tools: [...NOTES, ...GH('issue list', 'issue view', 'issue create', 'issue comment')],
	},
};

export const SKILLS = ['plan', 'test', 'develop', 'reviewer', 'triage', 'tech-lead', 'automate'];

/**
 * Settings for one run. `skill` is the role skill; `audit` is true for the weekly
 * tech-lead audit, which takes the audit's model and turns but the tech lead's tools.
 */
export function roleSettings(config, skill, { audit = false } = {}) {
	const base = DEFAULTS[skill];
	if (!base) {
		throw new Error(`Unknown role: ${skill}`);
	}
	const key = audit ? 'audit' : skill;
	const settings = { ...base, ...(audit ? DEFAULTS.audit : {}) };
	const override = config.roles?.[key] ?? {};
	const tools = [...base.tools];
	if (base.shell) {
		tools.push(...config.tools);
	}
	if (skill === 'tech-lead' && config.commands.listTests) {
		tools.push(`Bash(${config.commands.listTests}:*)`);
	}
	return {
		model: override.model ?? settings.model,
		turns: override.turns ?? settings.turns,
		tools: [...new Set(tools)].join(','),
	};
}
