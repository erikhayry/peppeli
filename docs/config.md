# peppeli.config.json

Every key is optional; `peppeli config` prints the config with the defaults
filled in, and `peppeli config check` validates it. `peppeli.schema.json` gives
editors completion (`"$schema"`). The defaults live in `lib/config.mjs`.

| Key                         | Default                 | What it is                                                                  |
| --------------------------- | ----------------------- | --------------------------------------------------------------------------- |
| `defaultBranch`             | `main`                  | The branch PRs target                                                       |
| `ci.workflow`               | `ci.yml`                | Your CI workflow file; the pipeline dispatches and lists its runs           |
| `ci.name`                   | `CI`                    | Its `name:`; `peppeli init` puts it in the Pipeline trigger                 |
| `ci.check`                  | `test`                  | The required check (job name) whose failure sends a PR back                 |
| `workflows.agents`          | `agents.yml`            | The caller of the agents workflow                                           |
| `workflows.regenerate`      | `regenerate.yml`        | The caller of the regenerate workflow                                       |
| `wipLimit`                  | `5`                     | Issues in progress at once; more wait with the `queued` label               |
| `agentTimeout`              | `60`                    | Minutes an agent job may run; a run that hits it blocks its issue           |
| `notify`                    | `[]`                    | Logins (or `org/team`) mentioned whenever a human must act, so they get a notification |
| `rules`                     | `docs/rules`            | The project's rules; every role reads them, and `pipeline.md` per role      |
| `requirements`              | see below               | Scenarios in feature files plus an optional Markdown ledger, or `false`     |
| `requirements.ledger`       | `docs/requirements.md`  | The older Markdown ledger; a missing file is fine                           |
| `requirements.featureSuffixes` | `[".feature"]`       | Feature files under `testDirs`; each scenario is a requirement              |
| `requirements.testDirs`     | `["src"]`               | Where tests carrying `@REQ-…` tags are                                      |
| `requirements.testSuffixes` | `[".e2e.ts"]`           | Which files there are tests (they may tag requirements too)                 |
| `requirements.lastLegacyId` | `0`                     | Sequential ids allowed up to REQ-<n>; newer ones are REQ-<issue>-<n>        |
| `testFiles`                 | tests, steps, fixtures  | Globs (`*` matches `/`): what the tester may change besides files with the two suffixes above; the full default is in `lib/config.mjs` |
| `gates`                     | `false`                 | Hold every issue to a goal and a definition of done, and local sessions to the pipeline's steps ([upkeep.md](upkeep.md#gates)) |
| `changelog`                 | `{ "dir": "changelog" }`| One entry per issue in `<dir>/<issue>.<type>.md`, or `false`                |
| `commands.checks`           | `[]`                    | Run before every push and in review, each as its own command                |
| `commands.test`             | `""`                    | The full test suite                                                         |
| `commands.testOne`          | `""`                    | Runs tests whose title matches (the title is appended)                      |
| `commands.listTests`        | `""`                    | Lists tests carrying a tag (tech lead's audit; the tag is appended)         |
| `commands.updateSnapshots`  | `""`                    | Renders snapshot baselines for the current branch                           |
| `setup.node`                | `24`                    | Node version for agent jobs                                                 |
| `setup.pnpm`                | `""`                    | pnpm version, if the project uses pnpm                                      |
| `setup.commands`            | `[]`                    | Shell commands that prepare a checkout (install, code generation)           |
| `container`                 | `""`                    | Image for agent and regenerate jobs (e.g. your CI's, for screenshots)       |
| `env`                       | `{}`                    | Extra environment for agent jobs                                            |
| `plugins.marketplaces`      | `[]`                    | Claude Code plugin marketplaces (git URLs) for agent runs                   |
| `plugins.enabled`           | `[]`                    | Plugins to enable from them, `name@marketplace`                             |
| `tools`                     | `[]`                    | Extra tools for `/test`, `/develop` and `/reviewer` (e.g. MCP tools)        |
| `roles.<role>.model`        | see `lib/roles.mjs`     | Model per role; roles: plan, test, develop, reviewer, triage, tech-lead, audit |
| `roles.<role>.turns`        | see `lib/roles.mjs`     | Turn cap per role                                                           |
| `modelTrial.roles`          | `[]`                    | Roles to try other models on, one role per issue (plan, test, develop, reviewer, triage); see [upkeep.md](upkeep.md#trying-models) |
| `modelTrial.models`         | `[]`                    | The models to try, e.g. `["opus", "sonnet", "haiku"]`; both lists empty turns it off |
| `merge.json`                | `[]`                    | Flat JSON maps merged per key when the pipeline merges the default branch   |
| `merge.union`               | `[]`                    | Files where both sides' lines are kept (e.g. the ledger)                    |
| `merge.regenerate.paths`    | `[]`                    | Generated files (globs, `*` matches `/`) that take the default branch's version |
| `merge.regenerate.command`  | `""`                    | Renders them again on the PR branch (the regenerate workflow)               |
| `approve.humanPaths`        | `[]`                    | Globs (`*` matches `/`) whose change always needs you, e.g. screenshots     |
| `approve.mergeMethod`       | `merge`                 | How auto-merge merges: `merge`, `squash` or `rebase`                        |
| `approve.bot`               | `""`                    | The approver App's bot name (`<slug>[bot]`); its merges may start agents    |
| `sonar.project`             | `""`                    | SonarCloud project key; a failed quality gate sends the PR back             |
| `lightPaths`                | docs, changelog, `.claude/` | A regex; a change touching only these is `light` for `peppeli ci-scope`  |
