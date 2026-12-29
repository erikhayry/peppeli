// A Claude Code PreToolUse hook (`peppeli init --gates` writes it to
// .claude/settings.json). It holds a local session to the pipeline's steps:
//
//   gh issue create           the body has a goal and a definition of done, unless it is
//                             labelled status:idea: the planner writes them (/peppeli:idea)
//   git commit, gh pr create  on an issue-<n> branch: the issue has both and was approved
//   Edit, Write               on an issue-<n> branch: only in a subagent, so code changes
//                             through a role (/peppeli:run), not the main session
//
// Reads the tool call as JSON on stdin. Exit 2 blocks the call and shows stderr to
// Claude; 0 lets it go on to the normal permission check. Off when `gates` is off, and
// on GitHub, where agents.yml and CI do the same and each role is a main session.
//
// It reads the command's text, so it catches a session that skips a step, not one that
// hides it. CI (`check-issue --pr`, `check-agent-commits`) is the gate behind it.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { loadConfig } from '../lib/config.mjs';
import { checkBody, issueOfBranch, issueProblems } from '../lib/issue.mjs';

function block(message) {
	console.error(message);
	process.exit(2);
}

const git = (cwd, ...args) => {
	try {
		return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
	} catch {
		return '';
	}
};

/**
 * The simple commands in a shell command line, each a list of words. Reads quotes and
 * takes heredocs out (their text is data); `heredocs` holds them in order. It is no
 * full shell: a word made by `$(…)` or `$VAR` stays as written.
 */
function parse(text) {
	const heredocs = [];
	const source = text.replace(
		/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n([\s\S]*?)\n?[ \t]*\2(?=\s|\)|$)/g,
		(_, quote, tag, rest, body) => `<<HEREDOC${heredocs.push(body) - 1}${rest}`,
	);
	const commands = [[]];
	let word = null;
	let quote = '';
	const endWord = () => {
		if (word !== null) {
			commands.at(-1).push(word);
			word = null;
		}
	};
	for (let i = 0; i < source.length; i += 1) {
		const c = source[i];
		if (quote) {
			if (c === quote) {
				quote = '';
			} else if (c === '\\' && quote === '"' && '"\\$`\n'.includes(source[i + 1])) {
				i += 1;
				word += source[i] === '\n' ? '' : source[i];
			} else {
				word += c;
			}
		} else if (c === "'" || c === '"') {
			quote = c;
			word ??= '';
		} else if (c === '\\') {
			i += 1;
			word = source[i] === '\n' ? word : (word ?? '') + (source[i] ?? '');
		} else if (/[;&|\n()]/.test(c)) {
			endWord();
			commands.push([]);
		} else if (/\s/.test(c)) {
			endWord();
		} else {
			word = (word ?? '') + c;
		}
	}
	endWord();
	return { commands: commands.filter((words) => words.length > 0), heredocs };
}

/** The value of an option: `--name value`, `--name=value`, `-n value` or `-nvalue`. */
function option(words, long, short) {
	for (const [i, word] of words.entries()) {
		if (word === long || word === short) {
			return words[i + 1] ?? '';
		}
		if (word.startsWith(`${long}=`)) {
			return word.slice(long.length + 1);
		}
		if (word.startsWith(short) && !word.startsWith('--')) {
			return word.slice(short.length).replace(/^=/, '');
		}
	}
	return null;
}

/** The labels a `gh issue create` sets: `--label` may repeat, and each may hold several. */
function labelsOf(words) {
	return words
		.flatMap((word, i) => {
			if (word === '--label' || word === '-l') {
				return (words[i + 1] ?? '').split(',');
			}
			return word.startsWith('--label=') ? word.slice('--label='.length).split(',') : [];
		})
		.map((label) => label.trim());
}

const UNREADABLE = 'Write the issue body to a file first and pass it with --body-file, so it can be checked.';

function checkNewIssue(words, heredocs, cwd) {
	const repo = option(words, '--repo', '-R');
	const origin = git(cwd, 'remote', 'get-url', 'origin').replace(/\.git$/, '');
	if (repo && origin && !origin.toLowerCase().endsWith(repo.replace(/^.*github\.com\//, '').toLowerCase())) {
		return; // another repository's issue
	}
	if (labelsOf(words).includes('status:idea')) {
		return; // the planner writes its goal, and nothing is built before it is approved
	}
	const file = option(words, '--body-file', '-F');
	let body = option(words, '--body', '-b');
	const heredoc = /<<HEREDOC(\d+)/.exec(file === '-' ? words.join(' ') : (body ?? ''));
	if (heredoc) {
		body = heredocs[Number(heredoc[1])];
	} else if (file !== null) {
		try {
			body = readFileSync(resolve(cwd, file), 'utf8');
		} catch {
			block(UNREADABLE);
		}
	} else if (body === null || /^\$[\w({]/.test(body)) {
		block(UNREADABLE);
	}
	const problems = checkBody(body);
	if (problems.length > 0) {
		block(`This issue isn't ready to file (peppeli's protocol, "The issue format"):\n${problems.join('\n')}`);
	}
}

function checkIssueOf(branch, action) {
	const n = issueOfBranch(branch);
	if (!n) {
		return;
	}
	let problems;
	try {
		problems = issueProblems(n);
	} catch (error) {
		block(`Can't check issue #${n} before the ${action}. ${error.message}`);
	}
	if (problems.length > 0) {
		block(
			`No ${action} on ${branch} yet:\n${problems.join('\n')}\nThe human approves an issue's definition of done (status:approved, with \`local\` for local work): ask them.`,
		);
	}
}

function checkCommand(command, start) {
	const { commands, heredocs } = parse(command);
	let cwd = start;
	let branch = null; // set by a switch earlier on the same line
	for (const raw of commands) {
		let words = raw;
		while (/^\w+=/.test(words[0] ?? '') || ['command', 'env', 'exec', 'time'].includes(words[0])) {
			words = words.slice(1);
		}
		if (words[0] === 'cd' && words[1]) {
			cwd = resolve(cwd, words[1]);
		} else if (words[0] === 'gh' && words[1] === 'issue' && ['create', 'new'].includes(words[2])) {
			checkNewIssue(words.slice(3), heredocs, cwd);
		} else if (words[0] === 'gh' && words[1] === 'pr' && ['create', 'new'].includes(words[2])) {
			const head = option(words.slice(3), '--head', '-H')?.replace(/^.*:/, '');
			checkIssueOf(head || (branch ?? git(cwd, 'branch', '--show-current')), 'pull request');
		} else if (words[0] === 'git') {
			let dir = cwd;
			let i = 1;
			while (words[i]?.startsWith('-')) {
				if (words[i] === '-C') {
					dir = resolve(dir, words[i + 1] ?? '');
				}
				i += ['-C', '-c', '--git-dir', '--work-tree'].includes(words[i]) ? 2 : 1;
			}
			const rest = words.slice(i + 1);
			if (['switch', 'checkout'].includes(words[i])) {
				branch = rest.find((word) => issueOfBranch(word)) ?? branch;
			} else if (words[i] === 'commit') {
				checkIssueOf(branch ?? git(dir, 'branch', '--show-current'), 'commit');
			}
		}
	}
}

/** `path` with its symlinks resolved, as far as it exists. */
function real(path) {
	try {
		return realpathSync(path);
	} catch {
		return dirname(path) === path ? path : join(real(dirname(path)), basename(path));
	}
}

function checkEdit(path, cwd, inSubagent) {
	if (inSubagent || !path) {
		return;
	}
	const target = real(resolve(cwd, path));
	const root = git(cwd, 'rev-parse', '--show-toplevel');
	const inside = root ? relative(real(root), target) : '..';
	if (inside.startsWith('..') || isAbsolute(inside) || inside.startsWith('.agent-tmp/')) {
		return; // notes, comment bodies and files outside the repository
	}
	const branch = git(cwd, 'branch', '--show-current');
	const n = issueOfBranch(branch);
	if (n) {
		block(
			`The main session doesn't edit files on ${branch}: each role does its part in its own subagent. Run /peppeli:run ${n}, or start the role's agent (peppeli:tester, peppeli:developer). A human can edit the file themselves.`,
		);
	}
}

if (process.env.GITHUB_ACTIONS === 'true') {
	process.exit(0);
}
const call = JSON.parse(readFileSync(0, 'utf8'));
const cwd = call.cwd || process.cwd();
process.chdir(cwd);
if (!loadConfig().gates) {
	process.exit(0);
}
const input = call.tool_input ?? {};
if (call.tool_name === 'Bash') {
	checkCommand(input.command ?? '', cwd);
} else if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(call.tool_name)) {
	checkEdit(input.file_path ?? input.notebook_path, cwd, Boolean(call.agent_id));
}
