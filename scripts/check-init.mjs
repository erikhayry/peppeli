// Runs `peppeli init` in a temporary repository and checks what it writes:
// workflow callers with the ref filled in, a valid config guessed from package.json,
// the plugin in .claude/settings.json, and that a second run changes nothing.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from '../lib/config.mjs';

const bin = fileURLToPath(new URL('../bin/peppeli.mjs', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'peppeli-init-'));
const problems = [];
const expect = (ok, message) => {
	if (!ok) {
		problems.push(message);
	}
};

try {
	execFileSync('git', ['init', '--quiet', dir]);
	writeFileSync(
		join(dir, 'package.json'),
		JSON.stringify({ packageManager: 'pnpm@12.6.0', scripts: { lint: 'eslint .', test: 'vitest' } }),
	);
	writeFileSync(join(dir, 'pnpm-lock.yaml'), '');
	mkdirSync(join(dir, '.claude'));
	writeFileSync(join(dir, '.claude/settings.json'), JSON.stringify({ enabledPlugins: { 'x@y': true } }));
	writeFileSync(join(dir, '.gitignore'), 'node_modules');
	const env = { ...process.env, PEPPELI_CONFIG: '' };
	execFileSync(process.execPath, [bin, 'init', '--ref', 'v9'], { cwd: dir, env, stdio: 'pipe' });

	const agents = readFileSync(join(dir, '.github/workflows/agents.yml'), 'utf8');
	expect(agents.includes('erikhayry/peppeli/.github/workflows/agents.yml@v9'), 'agents.yml: ref not filled in');
	expect(!/\{\{\w+\}\}/.test(agents), 'agents.yml: placeholder left');
	const pipeline = readFileSync(join(dir, '.github/workflows/pipeline.yml'), 'utf8');
	expect(pipeline.includes('workflows: [CI]') && pipeline.includes('branches: [main]'), 'pipeline.yml: CI name or branch missing');
	expect(pipeline.includes('APPROVER_PRIVATE_KEY: ${{ secrets.APPROVER_PRIVATE_KEY }}'), 'pipeline.yml: approver secrets missing');

	const config = JSON.parse(readFileSync(join(dir, 'peppeli.config.json'), 'utf8'));
	expect(validate(config).length === 0, `config invalid: ${validate(config).join('; ')}`);
	expect(config.setup.pnpm === '12.6.0', `pnpm version: ${config.setup.pnpm}`);
	expect(config.commands.checks[0] === 'pnpm run lint', `checks: ${config.commands.checks}`);
	expect(config.commands.checks.includes('pnpm exec peppeli check-requirements'), `checks: ${config.commands.checks}`);
	expect(config.commands.test === 'pnpm run test', `test: ${config.commands.test}`);

	// Requirements are scenarios in feature files, so a new repository has none yet.
	expect(!existsSync(join(dir, 'docs/requirements.md')), 'wrote a Markdown ledger');
	const ledger = execFileSync(process.execPath, [bin, 'check-requirements'], { cwd: dir, env, encoding: 'utf8' });
	expect(ledger.startsWith('0 requirements (0 scenarios)'), `new repo requirements check: ${ledger}`);

	const settings = JSON.parse(readFileSync(join(dir, '.claude/settings.json'), 'utf8'));
	expect(settings.enabledPlugins['x@y'] === true, 'settings: existing plugin lost');
	expect(settings.enabledPlugins['peppeli@peppeli'] === true, 'settings: peppeli plugin missing');
	expect(settings.extraKnownMarketplaces.peppeli.source.repo === 'erikhayry/peppeli', 'settings: marketplace missing');
	expect(readFileSync(join(dir, '.gitignore'), 'utf8') === 'node_modules\n# Comment and PR bodies written by agents (peppeli)\n.agent-tmp/\n', '.gitignore not appended');

	expect(!settings.hooks, 'settings: hooks without --gates');
	expect(!('gates' in config), 'config: gates without --gates');

	// The issue form asks for what check-issue checks, and requires it.
	const form = readFileSync(join(dir, '.github/ISSUE_TEMPLATE/issue.yml'), 'utf8');
	for (const label of ['Goal', 'Done when']) {
		const field = form.split('  - type: ').find((part) => part.includes(`label: ${label}\n`));
		expect(/validations:\n\s+required: true/.test(field ?? ''), `issue form: ${label} missing or not required`);
	}

	// An ignore rule written another way counts too.
	writeFileSync(join(dir, '.gitignore'), 'node_modules\n/.agent-tmp/\n');
	const second = execFileSync(process.execPath, [bin, 'init', '--ref', 'v9'], { cwd: dir, env, encoding: 'utf8' });
	expect(!/^(created|updated)/m.test(second), `second run changed files:\n${second}`);

	// --gates adds the hook to the settings, once, and turns gates on in a new config.
	const gated = mkdtempSync(join(tmpdir(), 'peppeli-init-'));
	execFileSync('git', ['init', '--quiet', gated]);
	const init = () => execFileSync(process.execPath, [bin, 'init', '--gates'], { cwd: gated, env, encoding: 'utf8' });
	init();
	const hooks = JSON.parse(readFileSync(join(gated, '.claude/settings.json'), 'utf8')).hooks?.PreToolUse ?? [];
	expect(hooks.length === 1 && hooks[0].hooks[0].command.endsWith('peppeli.mjs" hook'), `--gates: hooks ${JSON.stringify(hooks)}`);
	expect(['Bash', 'Edit', 'Write'].every((tool) => hooks[0]?.matcher.split('|').includes(tool)), '--gates: matcher');
	const gatedConfig = JSON.parse(readFileSync(join(gated, 'peppeli.config.json'), 'utf8'));
	expect(gatedConfig.gates === true && validate(gatedConfig).length === 0, '--gates: config');
	expect(!/^(created|updated)/m.test(init()), '--gates: second run changed files');
	rmSync(gated, { recursive: true, force: true });

	// No .gitignore yet: the new one ignores dependencies too.
	const bare = mkdtempSync(join(tmpdir(), 'peppeli-init-'));
	execFileSync('git', ['init', '--quiet', bare]);
	execFileSync(process.execPath, [bin, 'init'], { cwd: bare, env, stdio: 'pipe' });
	expect(readFileSync(join(bare, '.gitignore'), 'utf8').startsWith('node_modules/\n'), 'new .gitignore lacks node_modules/');
	expect(readFileSync(join(bare, '.github/workflows/agents.yml'), 'utf8').includes('agents.yml@v2'), 'default ref is not v2');
	rmSync(bare, { recursive: true, force: true });
} finally {
	rmSync(dir, { recursive: true, force: true });
}

if (problems.length) {
	console.log(problems.map((p) => `FAIL init: ${p}`).join('\n'));
	process.exit(1);
}
console.log('init ok');
