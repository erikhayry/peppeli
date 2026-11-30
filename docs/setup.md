# Setting up a repository

Commands below use pnpm; with npm, use `npx peppeli` instead of `pnpm exec peppeli`.

1. **Install** the CLI as a dev dependency, from the `v1` tag:

   ```sh
   pnpm add -D github:erikhayry/peppeli#v1
   ```

2. **Run `pnpm exec peppeli init`.** It writes three short workflows
   (`.github/workflows/agents.yml`, `pipeline.yml`, `regenerate.yml`), a
   `peppeli.config.json` guessed from `package.json`, the plugin in
   `.claude/settings.json`, `docs/rules/pipeline.md`, and `.agent-tmp/` in
   `.gitignore`. Existing files are kept; `--force` rewrites the workflows.

3. **Edit `peppeli.config.json`** ([config.md](config.md)): the commands agents
   run, how a job sets the project up, and the name of your CI workflow and its
   required check.

4. **Labels:** `pnpm exec peppeli sync-labels` (needs `gh` logged in).

5. **GitHub:**
   - Install the [Claude GitHub App](https://github.com/apps/claude) on the
     repository; agents push and comment as `claude[bot]`.
   - Add the secret `CLAUDE_CODE_OAUTH_TOKEN` (`claude setup-token`).
   - Settings → Actions → General: allow GitHub Actions to create and approve pull
     requests.
   - Protect the default branch and require your CI check.

6. **CI:** add a step that keeps agents out of their own instructions:

   ```yaml
   - run: pnpm exec peppeli check-agent-commits "origin/${{ github.base_ref }}...HEAD"
     if: github.event_name == 'pull_request'
   ```

   If the ledger and changelog are on, also run `pnpm exec peppeli check-requirements`
   and `pnpm exec peppeli changelog check`. For failed tests to reach the developer, upload
   a Markdown list of them as the artifact `ci-failures`
   (`pnpm exec peppeli ci-failures <playwright-results.json>` makes one from Playwright's
   JSON report).

7. **Rules:** write the project's conventions in `docs/rules/`, and the
   project-specific steps per role in `docs/rules/pipeline.md`.

Then add `status:idea` to an issue.

## Trust

The workflows read `peppeli.config.json` from the default branch only, and CI
fails a PR in which an agent's commit changes it, `.github/` or `.claude/`: the
config decides which commands agent jobs run and which tools agents get.
