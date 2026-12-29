# peppeli

Agent-driven development with GitHub issues and labels. You approve what to
build as BDD scenarios; a chain of Claude agents turns them into failing tests,
implements them, reviews the result and opens a pull request. A script approves
and merges a clean PR. You see a PR only when it needs your eyes: review notes,
SonarCloud findings or changed screenshots. Scripts with no AI also keep the pull
requests mergeable and the default branch green.

```
status:idea → /plan (asks you questions) → status:needs-approval → you: status:approved
  → /test → status:needs-dev → /develop → status:needs-review → /reviewer
  → PR + status:reviewed → approver: approves, auto-merge
                         or status:needs-human → you ← your PR comments → /triage
```

## What's in it

| Part                                    | Where                 | Used by                                        |
| --------------------------------------- | --------------------- | ---------------------------------------------- |
| Shared workflows (agents, upkeep)       | `.github/workflows/`  | Each repo's short callers, through `@v2`       |
| Claude Code plugin: role skills, agents | `plugin/`             | Agent runs on GitHub, and you locally          |
| CLI and scripts                         | `bin/`, `scripts/`    | The workflows, CI steps, and you locally       |
| Templates for `peppeli init`            | `templates/`          | Setting up a new repo                          |

A project keeps only what is its own: `peppeli.config.json` (commands, setup,
models), its rules in `docs/rules/`, its CI, and project-specific subagents.

## Updates

Projects call `erikhayry/peppeli/...@v2`. Moving the `v2` tag
([docs/releasing.md](docs/releasing.md)) changes the pipeline in every project at
once, with no commit there. The plugin follows the default branch for local
sessions; the CLI in `node_modules` updates when a project bumps its dependency.

## Set up a repository

```sh
pnpm add -D github:erikhayry/peppeli#v2
pnpm exec peppeli init
pnpm exec peppeli sync-labels
```

With npm: `npm install -D github:erikhayry/peppeli#v2`, then `npx peppeli …`.
In a pnpm project use `pnpm exec`; `npx` fails where the project requires pnpm.

Then follow the steps `init` prints: [docs/setup.md](docs/setup.md).

## Use it

- **On GitHub:** add `status:idea` to an issue (or `type:bug` to a new bug).
  1. Answer the planner's questions in the issue: `1a 2b`, where `a` is always
     its recommendation.
  2. Read its scenarios. Add `status:approved`, or comment what to change.
  3. Clean PRs merge on their own. A PR that needs you gets `status:needs-human`
     and a comment saying why: merge it, or comment on it to send work back.

  Every comment that needs you mentions the logins in `notify`, so GitHub
  notifies you.
- **From an idea:** `/peppeli:idea let me undo a delete` files it as an issue, runs the
  planner on it as a subagent, and asks you its questions and for the approval right there.
  It builds nothing: the GitHub agents go on from there, or `/peppeli:run`.
- **Locally:** `/peppeli:run 42` takes an issue through the same steps, each role as its
  own subagent; the `local` label keeps the GitHub agents off it. Single roles work too,
  e.g. `/peppeli:plan "an idea"`.

Every issue has a **Goal** and a **Done when** (scenarios, or checks that say how they are
verified). `"gates": true` in the config enforces that, and holds local sessions to the
same steps: [docs/upkeep.md](docs/upkeep.md#gates).

The rules every agent follows are in [plugin/protocol.md](plugin/protocol.md); the
config in [docs/config.md](docs/config.md); what the upkeep does in
[docs/upkeep.md](docs/upkeep.md).

## Develop peppeli

No dependencies. `npm test` runs every script against fixtures, stubbed `gh` and
temporary git repositories (`scripts/check-pipeline-scripts.sh`). After changing
`lib/config.mjs`, run `npm run schema`.
