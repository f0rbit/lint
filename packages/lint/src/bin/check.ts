import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { ManagedFile } from "../manifest.js";
import { manifest_file_name, parse_manifest } from "../manifest.js";
import { tool_registry } from "./languages.js";
import { bun_which_locator, type ToolLocator } from "./tool-locator.js";

const require_from_here = createRequire(import.meta.url);

const canonical_file = (specifier: string): string => readFileSync(require_from_here.resolve(specifier), "utf8");

// Legacy fallback — today's (pre-manifest) hardcoded 2-file check, kept
// verbatim so a consumer on an old init doesn't break on upgrade day.
const legacy_check = (cwd: string): number => {
	const failures: string[] = [];
	const oxfmtrc_path = join(cwd, ".oxfmtrc.json");
	if (!existsSync(oxfmtrc_path)) failures.push(".oxfmtrc.json missing — run f0rbit-lint init");
	else if (readFileSync(oxfmtrc_path, "utf8") !== canonical_file("@f0rbit/oxfmt-config/oxfmtrc.json"))
		failures.push(
			".oxfmtrc.json drifted from the canonical @f0rbit/oxfmt-config copy — repo-specific format ignores belong in .prettierignore, not here; run f0rbit-lint init --force to restore",
		);
	const oxlintrc_path = join(cwd, ".oxlintrc.json");
	if (!existsSync(oxlintrc_path)) failures.push(".oxlintrc.json missing — run f0rbit-lint init");
	else if (!readFileSync(oxlintrc_path, "utf8").includes("@f0rbit/oxlint-config/oxlintrc.json"))
		failures.push(".oxlintrc.json no longer extends @f0rbit/oxlint-config — restore the extends entry");
	if (failures.length === 0) {
		console.error(
			`f0rbit-lint check: no ${manifest_file_name} found — falling back to the legacy 2-file check; run f0rbit-lint init to generate a manifest`,
		);
		console.log("f0rbit-lint check: configs match the canonical copies");
		return 0;
	}
	console.error(["f0rbit-lint check failed:", ...failures.map((failure) => `  ✗ ${failure}`)].join("\n"));
	return 1;
};

const check_managed_file = (cwd: string, entry: ManagedFile): string | null => {
	const path = join(cwd, entry.file);
	if (!existsSync(path)) return `${entry.file} missing — run f0rbit-lint init`;
	const content = readFileSync(path, "utf8");
	switch (entry.mode) {
		case "byte-copy":
			return content === canonical_file(entry.canonical_source)
				? null
				: `${entry.file} drifted from the canonical ${entry.canonical_source} copy — run f0rbit-lint init --force to restore`;
		case "must-contain":
			return content.includes(entry.contains) ? null : `${entry.file} no longer contains "${entry.contains}"`;
		default: {
			// unreachable: `entry` is a Zod-validated discriminated union — a
			// `never` return here type-checks without throwing (no-throw-statements
			// applies to production source), and the exhaustiveness check still
			// fails to compile if a third `mode` variant is ever added unhandled.
			const exhaustive: never = entry;
			return exhaustive;
		}
	}
};

const check_tool_presence = (languages: readonly string[], locator: ToolLocator): string[] =>
	tool_registry
		.filter((entry) => languages.includes(entry.language))
		.flatMap((entry) => {
			const found = locator.find(entry.tool);
			if (found !== null) return [];
			return [`${entry.tool} not found on PATH (required for ${entry.language}) — install with: ${entry.install_hint}`];
		});

export const check = (cwd: string, locator: ToolLocator = bun_which_locator): number => {
	const manifest_path = join(cwd, manifest_file_name);
	if (!existsSync(manifest_path)) return legacy_check(cwd);

	const parsed = parse_manifest(JSON.parse(readFileSync(manifest_path, "utf8")));
	if (!parsed.success) {
		console.error(`f0rbit-lint check failed:\n  ✗ ${manifest_file_name} is invalid — ${parsed.error.message}`);
		return 1;
	}

	const failures = [
		...parsed.data.managed_files.map((entry) => check_managed_file(cwd, entry)).filter((failure) => failure !== null),
		...check_tool_presence(parsed.data.languages, locator),
	];
	if (failures.length === 0) {
		console.log("f0rbit-lint check: configs match the canonical copies");
		return 0;
	}
	console.error(["f0rbit-lint check failed:", ...failures.map((failure) => `  ✗ ${failure}`)].join("\n"));
	return 1;
};
