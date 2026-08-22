import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { z } from "zod";
import type { Language, ManagedFile, Manifest } from "../manifest.js";
import { manifest_file_name, manifest_schema } from "../manifest.js";
import { detect_languages, parse_lang_override } from "./languages.js";

const require_from_here = createRequire(import.meta.url);

// `.loose()` keeps every other package.json field untouched when the merged
// manifest is written back out — this only needs to validate the one field
// it reads and mutates.
const package_json_schema = z.object({ scripts: z.record(z.string(), z.string()).optional() }).loose();

// literal (not JSON.stringify) so the written stub is already oxfmt-canonical —
// init must not produce files that immediately fail the fmt:check script it installs.
// ignorePatterns live in the stub, not only the extended config: oxlint honours
// ignorePatterns from the root config file only — they do not propagate via extends.
const oxlint_stub = `{
	"extends": ["./node_modules/@f0rbit/oxlint-config/oxlintrc.json"],
	"ignorePatterns": ["**/node_modules/**", "**/dist/**", "**/coverage/**"]
}
`;

const eslint_stub = `import { define_lint_config } from "@f0rbit/lint";

export default define_lint_config({
	naming: "snake_case", // org-wide default preset; "camelCase" remains available for consumers that need it
	tsconfig_root_dir: import.meta.dirname,
	overrides: [],
});
`;

const oxlint_extends_marker = "@f0rbit/oxlint-config/oxlintrc.json";

const base_scripts: Record<string, string> = {
	lint: "oxlint . && eslint .",
	"lint:fix": "oxlint --fix . && eslint --fix .",
	fmt: "oxfmt .",
	"fmt:check": "oxfmt --check .",
};

const shell_scripts: Record<string, string> = {
	"lint:sh": 'shellcheck $(git ls-files "*.sh")',
};

const canonical_file = (specifier: string): string => readFileSync(require_from_here.resolve(specifier), "utf8");

const write_stub = (cwd: string, file: string, content: string, force: boolean): string => {
	const path = join(cwd, file);
	if (existsSync(path) && !force) {
		const unchanged = readFileSync(path, "utf8") === content;
		return unchanged
			? `  = ${file} up to date`
			: `  ! ${file} exists and differs — left untouched (use --force to overwrite)`;
	}
	writeFileSync(path, content);
	return `  + ${file} written`;
};

const existing_languages = (cwd: string): Language[] => {
	const path = join(cwd, manifest_file_name);
	if (!existsSync(path)) return [];
	const parsed = manifest_schema.safeParse(JSON.parse(readFileSync(path, "utf8")));
	return parsed.success ? parsed.data.languages : [];
};

// The manifest is tool-owned metadata, not hand-edited config — unlike the
// stubs above it always writes its deterministic content on the resolved
// (merged) language set, rather than requiring --force to update on a
// re-run that adds a language.
const write_manifest = (cwd: string, languages: Language[]): string => {
	const managed_files: ManagedFile[] = [
		{ file: ".oxfmtrc.json", canonical_source: "@f0rbit/oxfmt-config/oxfmtrc.json", mode: "byte-copy" },
		{ file: ".oxlintrc.json", mode: "must-contain", contains: oxlint_extends_marker },
	];
	if (languages.includes("shell"))
		managed_files.push({
			file: ".shellcheckrc",
			canonical_source: "@f0rbit/shellcheck-config/shellcheckrc",
			mode: "byte-copy",
		});
	const manifest: Manifest = { version: 1, languages, managed_files };
	const content = `${JSON.stringify(manifest, null, "\t")}\n`;
	const path = join(cwd, manifest_file_name);
	if (existsSync(path) && readFileSync(path, "utf8") === content) return `  = ${manifest_file_name} up to date`;
	writeFileSync(path, content);
	return `  + ${manifest_file_name} written`;
};

const scripts_for = (languages: Language[]): Record<string, string> => ({
	...base_scripts,
	...(languages.includes("shell") ? shell_scripts : {}),
});

const merge_scripts = (cwd: string, languages: Language[]): string[] => {
	const path = join(cwd, "package.json");
	if (!existsSync(path)) return ["  ! package.json not found — scripts not merged"];
	const raw = readFileSync(path, "utf8");
	const manifest = package_json_schema.parse(JSON.parse(raw));
	const scripts = manifest.scripts ?? {};
	const notes: string[] = [];
	let changed = false;
	for (const [name, command] of Object.entries(scripts_for(languages))) {
		const existing = scripts[name];
		if (existing === command) notes.push(`  = script "${name}" up to date`);
		else if (existing !== undefined) notes.push(`  ! script "${name}" already set to "${existing}" — left untouched`);
		else {
			scripts[name] = command;
			changed = true;
			notes.push(`  + script "${name}" added`);
		}
	}
	if (!changed) return notes;
	manifest.scripts = scripts;
	const indent = raw.includes("\n\t") ? "\t" : "  ";
	writeFileSync(path, `${JSON.stringify(manifest, null, indent)}\n`);
	// oxfmt canonicalises package.json key order — format the file we just
	// modified so init never leaves a file behind that fails its own fmt:check
	const fmt = Bun.spawnSync(["bunx", "oxfmt", "package.json"], { cwd });
	if (fmt.exitCode !== 0) notes.push('  ! could not oxfmt package.json — run "bun run fmt" manually');
	return notes;
};

export const init = (cwd: string, args: string[]): number => {
	const force = args.includes("--force");
	const lang_index = args.indexOf("--lang");
	const detected = lang_index === -1 ? detect_languages(cwd) : parse_lang_override(args[lang_index + 1] ?? "");
	const languages = [...new Set([...existing_languages(cwd), ...detected])];

	const notes = [
		write_stub(cwd, ".oxlintrc.json", oxlint_stub, force),
		write_stub(cwd, ".oxfmtrc.json", canonical_file("@f0rbit/oxfmt-config/oxfmtrc.json"), force),
		write_stub(cwd, "eslint.config.ts", eslint_stub, force),
		...(languages.includes("shell")
			? [write_stub(cwd, ".shellcheckrc", canonical_file("@f0rbit/shellcheck-config/shellcheckrc"), force)]
			: []),
		write_manifest(cwd, languages),
		...merge_scripts(cwd, languages),
	];
	console.log(["f0rbit-lint init:", ...notes].join("\n"));
	return notes.some((note) => note.startsWith("  !")) ? 1 : 0;
};
