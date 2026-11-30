# Releasing

Projects call peppeli at the `v1` tag, so moving it changes every project's
pipeline at once.

1. Bump `version` in `package.json` and `plugin/.claude-plugin/plugin.json` in
   the release's PR, so the tag's files carry its number and Claude Code sees the
   plugin changed.
2. Merge to `main` with `npm test` green (peppeli's CI also lints the scripts and
   the workflows).
3. Try it where it matters: point one project's callers at the commit
   (`@<sha>` in `uses:` and `ref: <sha>`), run one issue through, then put them back.
4. Tag the merge commit with the same version and move `v1`:

   ```sh
   git tag -a v1.<minor>.<patch> -m "…" && git push origin v1.<minor>.<patch>
   git tag -fa v1 -m "Moving major tag" && git push -f origin v1
   ```

   Never move a `v1.x.y` tag once pushed; release the next number instead.

A change that needs projects to change too (a renamed config key, a new required
input) is `v2`: projects move to it when they're ready.

To undo a bad release, move `v1` back to the previous `v1.x.y` tag.
