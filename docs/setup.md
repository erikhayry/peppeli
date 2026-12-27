# Setting up a repository

Commands below use pnpm; with npm, use `npx peppeli` instead of `pnpm exec peppeli`.

1. **Install** the CLI as a dev dependency, from the `v2` tag:

   ```sh
   pnpm add -D github:erikhayry/peppeli#v2
   ```

2. **Run `pnpm exec peppeli init`.** It writes three short workflows
   (`.github/workflows/agents.yml`, `pipeline.yml`, `regenerate.yml`), a
   `peppeli.config.json` guessed from `package.json`, the plugin in
   `.claude/settings.json`, an issue form, `docs/rules/pipeline.md`, and `.agent-tmp/` in
   `.gitignore`. With `--gates` it also turns the gates on (step 10). Existing files are kept; `--force` rewrites the workflows.

3. **Edit `peppeli.config.json`** ([config.md](config.md)): the commands agents
   run, how a job sets the project up, the name of your CI workflow and its
   required check, and `notify`: your GitHub login, so agents mention you when
   they need you.

4. **Labels:** `pnpm exec peppeli sync-labels` (needs `gh` logged in).

5. **GitHub:**
   - Install the [Claude GitHub App](https://github.com/apps/claude) on the
     repository; agents push and comment as `claude[bot]`.
   - Add the secret `CLAUDE_CODE_OAUTH_TOKEN` (`claude setup-token`).
   - Settings → Actions → General: allow GitHub Actions to create and approve pull
     requests.
   - Protect the default branch and require your CI check.
   - Settings → General: allow auto-merge.

6. **CI:** add a step that keeps agents out of their own instructions, and each role to
   its own files (check out with `fetch-depth: 0`). Set `testFiles` in the config if your
   steps or test helpers live somewhere its default doesn't cover:

   ```yaml
   - run: pnpm exec peppeli check-agent-commits "origin/${{ github.base_ref }}...HEAD"
     if: github.event_name == 'pull_request'
   ```

   If requirements and the changelog are on, also run `pnpm exec peppeli check-requirements`
   and `pnpm exec peppeli changelog check`. For failed tests to reach the developer, upload
   a Markdown list of them as the artifact `ci-failures`
   (`pnpm exec peppeli ci-failures <playwright-results.json>` makes one from Playwright's
   JSON report).

7. **Scenarios:** requirements are Gherkin scenarios in `.feature` files next to
   your tests. Add a runner that turns them into tests, e.g.
   [playwright-bdd](https://vitalets.github.io/playwright-bdd/), and say in your
   testing rules where feature files and step definitions go.

8. **Rules:** write the project's conventions in `docs/rules/`, and the
   project-specific steps per role in `docs/rules/pipeline.md`.

9. **Approver** (optional; without it every PR waits for you):
   1. Create a GitHub App (Settings → Developer settings → GitHub Apps) with
      repository permissions Contents and Pull requests: read and write. No
      webhook. Install it on the repository.
   2. Add its Client ID as the secret `APPROVER_CLIENT_ID` and a private key as
      `APPROVER_PRIVATE_KEY`.
   3. Set `approve.bot` in the config to its bot name (`<app-slug>[bot]`), and
      `approve.humanPaths` to files that always need you (e.g. screenshots).
   4. Branch protection: require 1 approval and dismiss stale approvals when new
      commits are pushed, so a push after the approval can't merge unreviewed.

10. **Gates** (optional): hold every issue to a goal and a definition of done, and local
    sessions to the pipeline's steps ([upkeep.md](upkeep.md#gates)):
    1. Set `"gates": true` in the config, and run `pnpm exec peppeli init`: it adds the
       hook to `.claude/settings.json`. (`init --gates` does both in a new repository.)
    2. Run `pnpm exec peppeli sync-labels` for the `local` label.
    3. `.github/workflows/agents.yml` from before 2.5 lacks the triggers: make its
       `issues` types `[labeled, opened, edited]`.
    4. Add a CI step on pull requests. It reads the issue, so its job needs
       `issues: read`:

       ```yaml
       - run: pnpm exec peppeli check-issue --pr
         if: github.event_name == 'pull_request'
         env:
           GH_TOKEN: ${{ github.token }}
       ```

Then add `status:idea` to an issue.

## Trust

The workflows read `peppeli.config.json` from the default branch only, and CI
fails a PR in which an agent's commit changes it, `.github/` or `.claude/`: the
config decides which commands agent jobs run and which tools agents get.
