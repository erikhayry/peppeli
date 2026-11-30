# peppeli

Agent-driven development with GitHub issues and labels. Put a label on an issue
and a chain of Claude agents plans it, writes failing tests, implements it,
reviews it and opens a pull request for you to merge. Scripts with no AI keep the
pull requests mergeable and the default branch green.

```
status:idea → /plan → status:needs-tests → /test → status:needs-dev → /develop
  → status:needs-review → /reviewer → PR + status:needs-human → you merge
                                         ↑ your PR comments → /triage
```

## What's in it

| Part                                    | Where                 | Used by                                        |
| --------------------------------------- | --------------------- | ---------------------------------------------- |
| Shared workflows (agents, upkeep)       | `.github/workflows/`  | Each repo's short callers, through `@v1`       |
| Claude Code plugin: role skills, agents | `plugin/`             | Agent runs on GitHub, and you locally          |
| CLI and scripts                         | `bin/`, `scripts/`    | The workflows, CI steps, and you locally       |
| Templates for `peppeli init`            | `templates/`          | Setting up a new repo                          |

A project keeps only what is its own: `peppeli.config.json` (commands, setup,
models), its rules in `docs/rules/`, its CI, and project-specific subagents.

## Updates

Projects call `erikhayry/peppeli/...@v1`. Moving the `v1` tag
([docs/releasing.md](docs/releasing.md)) changes the pipeline in every project at
once, with no commit there. The plugin follows the default branch for local
sessions; the CLI in `node_modules` updates when a project bumps its dependency.

## Set up a repository

```sh
pnpm add -D github:erikhayry/peppeli#v1
pnpm exec peppeli init
pnpm exec peppeli sync-labels
```

With npm: `npm install -D github:erikhayry/peppeli#v1`, then `npx peppeli …`.
In a pnpm project use `pnpm exec`; `npx` fails where the project requires pnpm.

Then follow the steps `init` prints: [docs/setup.md](docs/setup.md).

## Use it

- **On GitHub:** add `status:idea` to an issue (or `type:bug` to a new bug). Answer
  the planner's questions in the issue. Review and merge the PR it opens; comment
  on it to send work back.
- **Locally:** the same skills, e.g. `/peppeli:plan "an idea"` or `/peppeli:develop 42`.

The rules every agent follows are in [plugin/protocol.md](plugin/protocol.md); the
config in [docs/config.md](docs/config.md); what the upkeep does in
[docs/upkeep.md](docs/upkeep.md).

## Develop peppeli

No dependencies. `npm test` runs every script against fixtures, stubbed `gh` and
temporary git repositories (`scripts/check-pipeline-scripts.sh`). After changing
`lib/config.mjs`, run `npm run schema`.
