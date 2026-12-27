#!/usr/bin/env node
// The peppeli command. Each subcommand is a script in scripts/; this file only
// finds it and passes the arguments on. `peppeli help` lists them.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configPath, get, loadConfig } from '../lib/config.mjs';
import { roleSettings } from '../lib/roles.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** name → [script, description]. Scripts run with the caller's working directory. */
const SCRIPTS = {
	init: ['init.mjs', 'Set up peppeli in this repository (workflows, config, labels)'],
	'check-requirements': ['check-requirements.mjs', 'Check the requirements ledger against test tags'],
	changelog: ['changelog.mjs', 'Print the changelog; `changelog check` validates the entries'],
	'ci-scope': ['ci-scope.sh', 'Print `light` or `full` for a git range'],
	'check-issue': ['check-issue.mjs', 'Fail when an issue (<n>, --body <file> or --pr) has no goal or definition of done'],
	'check-handoff': ['check-handoff.mjs', "Fail when a role's last comment and label don't hand the issue on"],
	'check-agent-commits': ['check-agent-commits.mjs', "Fail when an agent commit changes files its role may not"],
	hook: ['hook.mjs', 'Claude Code PreToolUse hook that holds a local session to the steps (`init --gates`)'],
	'ci-failures': ['ci-failures.mjs', "List failed tests from Playwright's JSON report as Markdown"],
	costs: ['costs.mjs', 'Agent run costs (row, digest, summary, actions, …)'],
	trust: ['trust.mjs', 'Trust measurements (plan, pr, verdicts, summary)'],
	'record-run': ['record-run.mjs', "Add a local role run to the ledger (used by /peppeli:run)"],
	'model-report': ['model-report.mjs', 'Compare the models tried per role: time, cost and your verdicts'],
	lifecycle: ['lifecycle.mjs', 'Where issues spend their time (issue, summary, ci)'],
	'sync-labels': ['sync-labels.mjs', "Create or update the pipeline's labels"],
	'merge-json': ['merge-json.mjs', 'Git merge driver for flat JSON maps'],
	'self-check': ['check-pipeline-scripts.sh', "Run the pipeline scripts' own checks (peppeli only)"],
};

function run(script, args) {
	const path = join(ROOT, 'scripts', script);
	const [command, commandArgs] = script.endsWith('.sh') ? ['bash', [path, ...args]] : [process.execPath, [path, ...args]];
	const result = spawnSync(command, commandArgs, {
		stdio: 'inherit',
		env: { ...process.env, PEPPELI_ROOT: ROOT },
	});
	process.exit(result.status ?? 1);
}

function help() {
	console.log('Usage: peppeli <command> [args]\n');
	const rows = [
		['config [key]', 'Print the config (with defaults), or one value; `config check` validates it'],
		['role <skill> [audit] [--issue <n>]', 'Print model, turns and tools for an agent run, with the issue\'s model trial'],
		['root', "Print peppeli's install directory"],
		...Object.entries(SCRIPTS).map(([name, [, description]]) => [name, description]),
	];
	const width = Math.max(...rows.map(([name]) => name.length));
	for (const [name, description] of rows) {
		console.log(`  ${name.padEnd(width)}  ${description}`);
	}
}

function printValue(value) {
	if (Array.isArray(value)) {
		// One item per line, so shell scripts can loop over a list.
		for (const item of value) {
			console.log(typeof item === 'string' ? item : JSON.stringify(item));
		}
	} else if (value !== null && typeof value === 'object') {
		console.log(JSON.stringify(value, null, 2));
	} else if (value !== undefined) {
		console.log(String(value));
	}
}

const [command, ...args] = process.argv.slice(2);
try {
	if (!command || command === 'help' || command === '--help') {
		help();
	} else if (command === 'root') {
		console.log(ROOT);
	} else if (command === 'config') {
		const config = loadConfig();
		if (args[0] === 'check') {
			console.log(`${configPath()}: ok`);
		} else {
			printValue(args[0] ? get(config, args[0]) : config);
		}
	} else if (command === 'role') {
		const at = args.indexOf('--issue');
		const issue = at < 0 ? undefined : args[at + 1];
		if (at >= 0 && !/^\d+$/.test(issue ?? '')) {
			throw new Error('usage: peppeli role <skill> [audit] [--issue <n>]');
		}
		const settings = roleSettings(loadConfig(), args[0], { audit: args[1] === 'audit', issue });
		for (const [key, value] of Object.entries(settings)) {
			console.log(`${key}=${value}`);
		}
	} else if (SCRIPTS[command]) {
		run(SCRIPTS[command][0], args);
	} else {
		console.error(`Unknown command: ${command}\n`);
		help();
		process.exit(2);
	}
} catch (error) {
	console.error(error.message);
	process.exit(1);
}
