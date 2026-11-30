// Runs `peppeli init` in a temporary repository and checks what it writes:
// workflow callers with the ref filled in, a valid config guessed from package.json,
// the plugin in .claude/settings.json, and that a second run changes nothing.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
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

	const config = JSON.parse(readFileSync(join(dir, 'peppeli.config.json'), 'utf8'));
	expect(validate(config).length === 0, `config invalid: ${validate(config).join('; ')}`);
	expect(config.setup.pnpm === '12.6.0', `pnpm version: ${config.setup.pnpm}`);
	expect(config.commands.checks[0] === 'pnpm run lint', `checks: ${config.commands.checks}`);
	expect(config.commands.checks.includes('pnpm exec peppeli check-requirements'), `checks: ${config.commands.checks}`);
	expect(config.commands.test === 'pnpm run test', `test: ${config.commands.test}`);

	expect(readFileSync(join(dir, 'docs/requirements.md'), 'utf8').startsWith('# Requirements'), 'no starter ledger');
	const ledger = execFileSync(process.execPath, [bin, 'check-requirements'], { cwd: dir, env, encoding: 'utf8' });
	expect(ledger.startsWith('0 requirements'), `starter ledger check: ${ledger}`);

	const settings = JSON.parse(readFileSync(join(dir, '.claude/settings.json'), 'utf8'));
	expect(settings.enabledPlugins['x@y'] === true, 'settings: existing plugin lost');
	expect(settings.enabledPlugins['peppeli@peppeli'] === true, 'settings: peppeli plugin missing');
	expect(settings.extraKnownMarketplaces.peppeli.source.repo === 'erikhayry/peppeli', 'settings: marketplace missing');
	expect(readFileSync(join(dir, '.gitignore'), 'utf8') === 'node_modules\n# Comment and PR bodies written by agents (peppeli)\n.agent-tmp/\n', '.gitignore not appended');

	// An ignore rule written another way counts too.
	writeFileSync(join(dir, '.gitignore'), 'node_modules\n/.agent-tmp/\n');
	const second = execFileSync(process.execPath, [bin, 'init', '--ref', 'v9'], { cwd: dir, env, encoding: 'utf8' });
	expect(!/^(created|updated)/m.test(second), `second run changed files:\n${second}`);

	// No .gitignore yet: the new one ignores dependencies too.
	const bare = mkdtempSync(join(tmpdir(), 'peppeli-init-'));
	execFileSync('git', ['init', '--quiet', bare]);
	execFileSync(process.execPath, [bin, 'init'], { cwd: bare, env, stdio: 'pipe' });
	expect(readFileSync(join(bare, '.gitignore'), 'utf8').startsWith('node_modules/\n'), 'new .gitignore lacks node_modules/');
	// Without a ledger the check says what to do instead of throwing.
	rmSync(join(bare, 'docs/requirements.md'));
	let missing = '';
	try {
		execFileSync(process.execPath, [bin, 'check-requirements'], { cwd: bare, env, stdio: 'pipe' });
	} catch (error) {
		missing = String(error.stderr);
	}
	expect(missing.startsWith('No requirements ledger at docs/requirements.md.'), `missing ledger: ${missing}`);
	rmSync(bare, { recursive: true, force: true });
} finally {
	rmSync(dir, { recursive: true, force: true });
}

if (problems.length) {
	console.log(problems.map((p) => `FAIL init: ${p}`).join('\n'));
	process.exit(1);
}
console.log('init ok');
