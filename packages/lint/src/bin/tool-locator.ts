// Presence-check provider for non-npm binaries (shellcheck, ...) — a small
// interface so `check` logic can be tested against an in-memory fake instead
// of depending on what happens to be installed on the test machine.
export type ToolInfo = { path: string; version: string | null };

export type ToolLocator = {
	find(tool: string): ToolInfo | null;
};

const probe_version = (tool: string): string | null => {
	const proc = Bun.spawnSync([tool, "--version"]);
	if (proc.exitCode !== 0) return null;
	const [first_line] = proc.stdout.toString("utf8").trim().split("\n");
	return first_line ?? null;
};

export const bun_which_locator: ToolLocator = {
	find: (tool) => {
		const path = Bun.which(tool);
		return path === null ? null : { path, version: probe_version(tool) };
	},
};

export const in_memory_locator = (tools: Record<string, ToolInfo>): ToolLocator => ({
	find: (tool) => tools[tool] ?? null,
});
