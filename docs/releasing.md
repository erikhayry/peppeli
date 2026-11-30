# Releasing

Projects call peppeli at the `v1` tag, so moving it changes every project's
pipeline at once.

1. Merge to `main` with `npm test` green (peppeli's CI also lints the scripts and
   the workflows).
2. Try it where it matters: point one project's callers at the commit
   (`@<sha>` in `uses:` and `ref: <sha>`), run one issue through, then put them back.
3. Tag and move `v1`:

   ```sh
   git tag v1.<minor>.<patch> && git push origin v1.<minor>.<patch>
   git tag -f v1 && git push -f origin v1
   ```

4. Bump `version` in `package.json` and `plugin/.claude-plugin/plugin.json` with
   the tag, so Claude Code sees the plugin changed.

A change that needs projects to change too (a renamed config key, a new required
input) is `v2`: projects move to it when they're ready.

To undo a bad release, move `v1` back to the previous `v1.x.y` tag.
