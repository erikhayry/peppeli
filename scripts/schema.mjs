// Writes peppeli.schema.json, the JSON Schema for peppeli.config.json, from the
// defaults in lib/config.mjs, so editors can complete and check the config.
//
//   node scripts/schema.mjs          write it
//   node scripts/schema.mjs check    fail when the file is out of date (self-check)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULTS } from '../lib/config.mjs';

const path = fileURLToPath(new URL('../peppeli.schema.json', import.meta.url));
const ROLE = {
	type: 'object',
	additionalProperties: false,
	properties: { model: { type: 'string' }, turns: { type: 'integer', minimum: 1 } },
};
const ROLES = ['plan', 'test', 'develop', 'reviewer', 'triage', 'tech-lead', 'audit', 'automate'];

function schemaOf(value, path) {
	if (path === 'roles') {
		return { type: 'object', additionalProperties: false, properties: Object.fromEntries(ROLES.map((r) => [r, ROLE])) };
	}
	if (path === 'env') {
		return { type: 'object', additionalProperties: { type: 'string' } };
	}
	if (Array.isArray(value)) {
		return { type: 'array', items: { type: 'string' } };
	}
	if (value !== null && typeof value === 'object') {
		const object = {
			type: 'object',
			additionalProperties: false,
			properties: Object.fromEntries(
				Object.entries(value).map(([key, child]) => [key, schemaOf(child, path ? `${path}.${key}` : key)]),
			),
		};
		// The ledger and the changelog can be turned off.
		return path === 'requirements' || path === 'changelog' ? { oneOf: [object, { const: false }] } : object;
	}
	return { type: typeof value, default: value };
}

const schema = {
	$schema: 'http://json-schema.org/draft-07/schema#',
	title: 'peppeli.config.json',
	description: 'Project settings for peppeli. docs/config.md explains each key.',
	...schemaOf(DEFAULTS, ''),
};
schema.properties.$schema = { type: 'string' };
const text = `${JSON.stringify(schema, null, '\t')}\n`;

if (process.argv[2] === 'check') {
	if (readFileSync(path, 'utf8') !== text) {
		console.log('FAIL schema: peppeli.schema.json is out of date; run node scripts/schema.mjs');
		process.exit(1);
	}
	console.log('schema ok');
} else {
	writeFileSync(path, text);
}
