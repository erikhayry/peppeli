// The pipeline's labels. `peppeli sync-labels` creates or updates them (it never
// deletes a label). Their meaning is in plugin/protocol.md, "State".
export const LABELS = [
	{
		"name": "status:idea",
		"color": "c5def5",
		"description": "Raw idea; the planner is asking questions"
	},
	{
		"name": "status:needs-approval",
		"color": "d876e3",
		"description": "Scenarios ready; approve them (status:approved) or comment changes"
	},
	{
		"name": "status:approved",
		"color": "fbca04",
		"description": "Scenarios approved; tester writes the feature files and steps"
	},
	{
		"name": "status:needs-tests",
		"color": "fbca04",
		"description": "Sent back to the tester (or a bug with clear steps); tester writes failing tests"
	},
	{
		"name": "status:needs-dev",
		"color": "f9a03f",
		"description": "Tests exist and fail; developer implements"
	},
	{
		"name": "status:needs-review",
		"color": "1d76db",
		"description": "Tests pass; reviewer reviews and opens the PR"
	},
	{
		"name": "status:reviewed",
		"color": "0e8a16",
		"description": "PR open, review clean; the approver approves it once checks pass"
	},
	{
		"name": "status:needs-human",
		"color": "0e8a16",
		"description": "PR open; needs your eyes (the last comment says why)"
	},
	{
		"name": "status:blocked",
		"color": "b60205",
		"description": "An agent gave up; needs a human"
	},
	{
		"name": "backlog",
		"color": "9058ae",
		"description": "Idea not yet planned; run /plan (or add status:idea) to start it"
	},
	{
		"name": "type:feature",
		"color": "a2eeef",
		"description": "New or changed behaviour"
	},
	{
		"name": "type:bug",
		"color": "d73a4a",
		"description": "Something is broken; starts with a test that reproduces it"
	},
	{
		"name": "type:chore",
		"color": "ededed",
		"description": "Tooling, docs, refactoring; no user-facing change"
	},
	{
		"name": "queued",
		"color": "d4c5f9",
		"description": "Waiting for a free pipeline slot (WIP limit); starts automatically"
	},
	{
		"name": "local",
		"color": "bfdadc",
		"description": "A local session works on this; the GitHub agents skip it"
	},
	{
		"name": "main-broken",
		"color": "b60205",
		"description": "CI fails on main; filed and closed by the pipeline"
	}
];
