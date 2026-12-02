# Releasing

Projects call peppeli at a major tag (`v2`), so moving it changes every
project's pipeline at once. `v1` stays at `v1.0.2` for projects that haven't
moved.

1. Bump `version` in `package.json` and `plugin/.claude-plugin/plugin.json` in
   the release's PR, so the tag's files carry its number and Claude Code sees the
   plugin changed.
2. Merge to `main` with `npm test` green (peppeli's CI also lints the scripts and
   the workflows).
3. Try it where it matters: point one project's callers at the commit
   (`@<sha>` in `uses:` and `ref: <sha>`), run one issue through, then put them back.
4. Tag the merge commit with the same version and move `v2`:

   ```sh
   git tag -a v2.<minor>.<patch> -m "…" && git push origin v2.<minor>.<patch>
   git tag -fa v2 -m "Moving major tag" && git push -f origin v2
   ```

   Never move a `v2.x.y` tag once pushed; release the next number instead. The
   first `v2` is a new tag: `git tag -a v2 -m "…"`, no `-f`.

A change that needs projects to change too (a renamed config key, a new required
input, a new state) is the next major (`v3`): projects move to it when they're ready.

To undo a bad release, move `v2` back to the previous `v2.x.y` tag.
