// Which files are tests, for the checks that keep each role to its own files.

/** A path glob in which `*` also matches `/`, like the other globs in the config. */
export function matches(path, glob) {
	const source = glob.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
	return new RegExp(`^${source}$`).test(path);
}

const endsIn = (path, suffixes = []) => suffixes.some((suffix) => path.endsWith(suffix));

export const isFeature = (config, path) => endsIn(path, config.requirements?.featureSuffixes);

/** A feature file, a test, or a file tests are made of (`testFiles`: steps, fixtures). */
export const isTest = (config, path) =>
	isFeature(config, path) ||
	endsIn(path, config.requirements?.testSuffixes) ||
	config.testFiles.some((glob) => matches(path, glob));
