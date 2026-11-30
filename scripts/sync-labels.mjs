// Creates or updates the pipeline's labels in the current repository (lib/labels.mjs).
// Never deletes a label. Needs gh, logged in with access to the repository.
//
//   peppeli sync-labels
import { spawnSync } from 'node:child_process';
import { LABELS } from '../lib/labels.mjs';

let failed = 0;
for (const { name, color, description } of LABELS) {
	const result = spawnSync(
		'gh',
		['label', 'create', name, '--color', color, '--description', description, '--force'],
		{ stdio: ['ignore', 'ignore', 'inherit'] },
	);
	if (result.status === 0) {
		console.log(`ok  ${name}`);
	} else {
		failed += 1;
		console.error(`failed  ${name}`);
	}
}
process.exit(failed > 0 ? 1 : 0);
