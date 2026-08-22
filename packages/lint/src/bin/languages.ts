import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Language } from "../manifest.js";

// Extensible table keyed by the Language union — Cargo.toml/pyproject.toml
// detection rows land with those languages, not now.
const has_tracked_shell_scripts = (cwd: string): boolean => {
	const proc = Bun.spawnSync(["git", "ls-files", "*.sh"], { cwd });
	return proc.exitCode === 0 && proc.stdout.toString("utf8").trim().length > 0;
};

const detectors: { language: Language; detect: (cwd: string) => boolean }[] = [
	{ language: "typescript", detect: (cwd) => existsSync(join(cwd, "package.json")) },
	{ language: "shell", detect: has_tracked_shell_scripts },
];

export const detect_languages = (cwd: string): Language[] =>
	detectors.filter((detector) => detector.detect(cwd)).map((detector) => detector.language);

export const parse_lang_override = (raw: string): Language[] =>
	raw
		.split(",")
		.map((entry) => entry.trim())
		.filter((entry): entry is Language => entry === "typescript" || entry === "shell");

// Non-npm tools required per language, with the install hint printed when
// `check` finds them missing. Languages carried entirely by npm packages
// (typescript: oxlint/eslint) need no entry here.
export type ToolRegistryEntry = { language: Language; tool: string; install_hint: string };

export const tool_registry: ToolRegistryEntry[] = [
	{ language: "shell", tool: "shellcheck", install_hint: "brew install shellcheck" },
];
