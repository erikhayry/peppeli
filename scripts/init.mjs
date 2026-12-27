// Sets up peppeli in the current repository:
//
//   .github/workflows/agents.yml, pipeline.yml, regenerate.yml   short callers of
//                                       peppeli's workflows (the triggers live here)
//   peppeli.config.json                 commands and setup, guessed from package.json
//   .claude/settings.json               the peppeli plugin, for local runs
//   .github/ISSUE_TEMPLATE/issue.yml    an issue form that asks for a goal and a
//                                       definition of done
//   docs/rules/pipeline.md              a place for project-specific role steps
//   .gitignore                          .agent-tmp/, where agents write comment bodies
//                                       (and node_modules/ when init creates the file)
//
//   peppeli init [--ref v2] [--gates] [--force] [--dry-run]
//
// --gates turns the gates on (docs/upkeep.md, "Gates"): `gates` in a new config, and
// the hooks in .claude/settings.json. A config that has `gates: true` gets them too.
//
// Existing files are left alone, except that .claude/settings.json and .gitignore
// get the lines they lack. --force rewrites the workflow files. Prints what is
// left to do by hand (labels, the token secret, the GitHub App, a CI step).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG_FILE, repoRoot } from '../lib/config.mjs';

const TEMPLATES = fileURLToPath(new URL('../templates/', import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => {
	const index = args.indexOf(name);
	return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const ref = option('--ref', 'v2');
const force = flag('--force');
const dryRun = flag('--dry-run');
const askedGates = flag('--gates');
const root = option('--dir', repoRoot());
const log = [];

function write(path, content, { overwrite = false } = {}) {
	const target = join(root, path);
	if (existsSync(target) && !overwrite) {
		log.push(`kept     ${path} (exists)`);
		return;
	}
	log.push(`${existsSync(target) ? 'updated ' : 'created '} ${path}`);
	if (!dryRun) {
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, content);
	}
}

function readJson(path) {
	const target = join(root, path);
	return existsSync(target) ? JSON.parse(readFileSync(target, 'utf8')) : null;
}

/** A config guessed from package.json; every guess is a plain value to edit later. */
function guessConfig() {
	const pkg = readJson('package.json') ?? {};
	const scripts = pkg.scripts ?? {};
	const pnpm = existsSync(join(root, 'pnpm-lock.yaml'));
	const run = (name) => (pnpm ? `pnpm run ${name}` : `npm run ${name}`);
	const peppeli = pnpm ? 'pnpm exec peppeli' : 'npx peppeli';
	const pnpmVersion = /^pnpm@([\d.]+)/.exec(pkg.packageManager ?? '')?.[1] ?? (pnpm ? '10' : '');
	const checks = ['check', 'typecheck', 'lint'].filter((name) => scripts[name]).map(run);
	const config = {
		$schema: 'https://raw.githubusercontent.com/erikhayry/peppeli/v2/peppeli.schema.json',
		defaultBranch: 'main',
		ci: { workflow: 'ci.yml', name: 'CI', check: 'test' },
		...(askedGates ? { gates: true } : {}),
		commands: {
			checks: [...checks, `${peppeli} check-requirements`, `${peppeli} changelog check`],
			test: scripts.test ? run('test') : '',
			testOne: '',
		},
		setup: {
			node: '24',
			pnpm: pnpmVersion,
			commands: [pnpm ? 'pnpm install --frozen-lockfile' : 'npm ci'],
		},
	};
	return `${JSON.stringify(config, null, '\t')}\n`;
}

function fill(template, values) {
	return template.replace(/\{\{(\w+)\}\}/g, (_, key) => values[key] ?? '');
}

const config = readJson(CONFIG_FILE);
const values = {
	REF: ref,
	CI_NAME: config?.ci?.name ?? 'CI',
	DEFAULT_BRANCH: config?.defaultBranch ?? 'main',
};

for (const name of ['agents.yml', 'pipeline.yml', 'regenerate.yml']) {
	const template = readFileSync(join(TEMPLATES, 'workflows', name), 'utf8');
	write(join('.github/workflows', name), fill(template, values), { overwrite: force });
}

write('.github/ISSUE_TEMPLATE/issue.yml', readFileSync(join(TEMPLATES, 'issue.yml'), 'utf8'));
write(CONFIG_FILE, guessConfig());
write(join(config?.rules ?? 'docs/rules', 'pipeline.md'), readFileSync(join(TEMPLATES, 'docs/pipeline.md'), 'utf8'));

// The plugin for local runs: Claude Code installs it from the peppeli repository.
const settingsPath = '.claude/settings.json';
const settings = readJson(settingsPath) ?? {};
const before = JSON.stringify(settings);
settings.extraKnownMarketplaces ??= {};
settings.extraKnownMarketplaces.peppeli ??= { source: { source: 'github', repo: 'erikhayry/peppeli' } };
settings.enabledPlugins ??= {};
settings.enabledPlugins['peppeli@peppeli'] ??= true;
// The hook runs before every edit and shell command, so it calls the installed CLI
// directly: `pnpm exec` and `npx` would add their start-up time to each.
const HOOK = 'node "$CLAUDE_PROJECT_DIR/node_modules/peppeli/bin/peppeli.mjs" hook';
const gates = askedGates || config?.gates === true;
if (gates && !JSON.stringify(settings.hooks ?? {}).includes('peppeli.mjs')) {
	settings.hooks ??= {};
	settings.hooks.PreToolUse ??= [];
	settings.hooks.PreToolUse.push({
		matcher: 'Bash|Edit|Write|MultiEdit|NotebookEdit',
		hooks: [{ type: 'command', command: HOOK, timeout: 60 }],
	});
}
if (JSON.stringify(settings) !== before) {
	write(settingsPath, `${JSON.stringify(settings, null, '\t')}\n`, { overwrite: true });
} else {
	log.push(`kept     ${settingsPath} (has the plugin)`);
}

const gitignorePath = join(root, '.gitignore');
const gitignore = existsSync(gitignorePath) ? readFileSync(gitignorePath, 'utf8') : '';
// `.agent-tmp`, `.agent-tmp/` and `/.agent-tmp/` all ignore it.
if (!gitignore.split('\n').some((line) => line.trim().replace(/^\/|\/$/g, '') === '.agent-tmp')) {
	const separator = gitignore === '' || gitignore.endsWith('\n') ? '' : '\n';
	// A new .gitignore must not leave dependencies to be committed.
	const dependencies = existsSync(gitignorePath) ? '' : 'node_modules/\n';
	write('.gitignore', `${dependencies}${gitignore}${separator}# Comment and PR bodies written by agents (peppeli)\n.agent-tmp/\n`, {
		overwrite: true,
	});
} else {
	log.push('kept     .gitignore (has .agent-tmp/)');
}

// `npx` fails in a project that requires pnpm (devEngines), so name the right runner.
const peppeli = existsSync(join(root, 'pnpm-lock.yaml')) ? 'pnpm exec peppeli' : 'npx peppeli';
console.log(log.join('\n'));
console.log(`
${dryRun ? 'Dry run: nothing was written.\n\n' : ''}Left to do by hand (docs/setup.md in peppeli has the details):

1. Edit ${CONFIG_FILE}: the commands, setup and CI names are guesses.
2. Create the labels: ${peppeli} sync-labels
3. Install the Claude GitHub App on the repository, and add the
   CLAUDE_CODE_OAUTH_TOKEN secret (claude setup-token).
4. Add a step to CI that runs: ${peppeli} check-agent-commits <base>...HEAD
5. Settings → Actions → General: allow GitHub Actions to create and approve
   pull requests.
6. Requirements are scenarios in .feature files: add a Gherkin runner for your
   tests (e.g. playwright-bdd).
7. Optional: the approver App, so clean PRs merge without you.
8. ${
	gates
		? `Gates: ${config && !config.gates ? `set "gates": true in ${CONFIG_FILE}, and ` : ''}add a CI step that runs: ${peppeli} check-issue --pr`
		: `Optional: hold every issue to a goal and a definition of done, and local sessions
   to the pipeline's steps, with ${peppeli} init --gates (docs/upkeep.md, "Gates").`
}`);
