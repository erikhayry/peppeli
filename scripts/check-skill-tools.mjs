// Checks that each role skill's `allowed-tools` and `model:` (local runs) match
// lib/roles.mjs (runs on GitHub), so a role can't do more or less depending on where
// it runs. Part of `peppeli self-check`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULTS } from '../lib/config.mjs';
import { roleSettings, SKILLS } from '../lib/roles.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
// `Bash(gh pr view *)` in a skill and `Bash(gh pr view:*)` on the command line are the same rule.
const normalise = (tool) => tool.replace(/:\*\)$/, ' *)').replace(/\s+\*\)$/, ' *)');

let failed = false;
for (const skill of SKILLS) {
	const text = readFileSync(join(root, 'plugin/skills', skill, 'SKILL.md'), 'utf8');
	const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '';
	const field = (name) => new RegExp(`^${name}:\\s*(.*)$`, 'm').exec(front)?.[1]?.trim() ?? '';
	// Tools are space-separated, but a pattern like `Bash(gh issue view *)` holds spaces.
	const local = (field('allowed-tools').match(/\w+\([^)]*\)|[\w-]+/g) ?? []).map(normalise);
	const settings = roleSettings(structuredClone(DEFAULTS), skill);
	const github = settings.tools.split(',').map(normalise);
	// The reviewer may run a subagent locally; on GitHub it applies the checklists inline.
	const localOnly = skill === 'reviewer' ? ['Agent'] : [];
	const missing = github.filter((tool) => !local.includes(tool));
	const extra = local.filter((tool) => !github.includes(tool) && !localOnly.includes(tool));
	if (missing.length || extra.length) {
		failed = true;
		console.log(`FAIL ${skill}: tools differ`);
		if (missing.length) {
			console.log(`  only on GitHub (lib/roles.mjs): ${missing.join(', ')}`);
		}
		if (extra.length) {
			console.log(`  only locally (SKILL.md): ${extra.join(', ')}`);
		}
	}
	if (field('model') !== settings.model) {
		failed = true;
		console.log(`FAIL ${skill}: model is ${field('model')} locally, ${settings.model} on GitHub`);
	}
}

// The agents /peppeli:run starts have the role's model, turns and tools too. An agent
// lists whole tools (`Bash`): Claude Code has no command patterns there.
const AGENTS = { planner: 'plan', tester: 'test', developer: 'develop', reviewer: 'reviewer', triage: 'triage' };
for (const [agent, skill] of Object.entries(AGENTS)) {
	const text = readFileSync(join(root, 'plugin/agents', `${agent}.md`), 'utf8');
	const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '';
	const field = (name) => new RegExp(`^${name}:\\s*(.*)$`, 'm').exec(front)?.[1]?.trim() ?? '';
	const settings = roleSettings(structuredClone(DEFAULTS), skill);
	const want = [...new Set(settings.tools.split(',').map((tool) => tool.replace(/\(.*$/, '')))];
	const got = field('tools').split(/,\s*/).filter((tool) => !(skill === 'reviewer' && tool === 'Agent'));
	const problems = [];
	if ([...want].sort().join() !== [...got].sort().join()) {
		problems.push(`tools are ${got.join(', ')}, want ${want.join(', ')}`);
	}
	if (field('model') !== settings.model || field('maxTurns') !== String(settings.turns)) {
		problems.push(`model and turns are ${field('model')}, ${field('maxTurns')}, want ${settings.model}, ${settings.turns}`);
	}
	if (!text.includes(`/skills/${skill}/SKILL.md`)) {
		problems.push(`doesn't read the ${skill} skill`);
	}
	if (/^\w+: [^"'\n]*: /m.test(front)) {
		problems.push('a frontmatter value holds ": ", which is not valid YAML unquoted');
	}
	for (const problem of problems) {
		failed = true;
		console.log(`FAIL agent ${agent}: ${problem}`);
	}
}
if (!failed) {
	console.log('skill tools ok');
}
process.exit(failed ? 1 : 0);
