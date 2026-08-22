import { afterAll, describe, expect, it } from "bun:test";
import { execSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "../src/bin/check.js";
import { init } from "../src/bin/init.js";
import { in_memory_locator } from "../src/bin/tool-locator.js";

const bin_path = join(import.meta.dirname, "..", "src", "bin", "index.ts");
const tmp_root = join(import.meta.dirname, ".tmp");

afterAll(() => {
	rmSync(tmp_root, { recursive: true, force: true });
});

const make_consumer = (name: string): string => {
	const dir = join(tmp_root, name);
	rmSync(dir, { recursive: true, force: true });
	mkdirSync(dir, { recursive: true });
	writeFileSync(
		join(dir, "package.json"),
		`${JSON.stringify({ name: "consumer", private: true, scripts: { test: "bun test" } }, null, "\t")}\n`,
	);
	execSync("git init -q", { cwd: dir });
	return dir;
};

const run_bin = async (cwd: string, args: string[]): Promise<{ exit_code: number; stdout: string; stderr: string }> => {
	const proc = Bun.spawn(["bun", bin_path, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	const exit_code = await proc.exited;
	return { exit_code, stdout, stderr };
};

describe("f0rbit-lint check — manifest-driven", () => {
	it("passes on a pristine init", async () => {
		const dir = make_consumer("check-clean");
		await run_bin(dir, ["init"]);
		const { exit_code } = await run_bin(dir, ["check"]);
		expect(exit_code).toBe(0);
	});

	it("fails when .oxfmtrc.json drifts from the canonical copy (byte-copy mode)", async () => {
		const dir = make_consumer("check-drift");
		await run_bin(dir, ["init"]);
		writeFileSync(join(dir, ".oxfmtrc.json"), `${JSON.stringify({ useTabs: false }, null, "\t")}\n`);
		const { exit_code, stderr } = await run_bin(dir, ["check"]);
		expect(exit_code).toBe(1);
		expect(stderr).toContain("drifted");
	});

	it("fails when the oxlint stub stops extending the shared config (must-contain mode)", async () => {
		const dir = make_consumer("check-extends");
		await run_bin(dir, ["init"]);
		writeFileSync(join(dir, ".oxlintrc.json"), "{}\n");
		const { exit_code } = await run_bin(dir, ["check"]);
		expect(exit_code).toBe(1);
	});

	it("fails when a manifest-declared file is missing entirely", async () => {
		const dir = make_consumer("check-missing-file");
		await run_bin(dir, ["init"]);
		rmSync(join(dir, ".oxfmtrc.json"));
		const { exit_code, stderr } = await run_bin(dir, ["check"]);
		expect(exit_code).toBe(1);
		expect(stderr).toContain("missing");
	});

	it("rejects unknown commands with usage", async () => {
		const dir = make_consumer("usage");
		const { exit_code, stderr } = await run_bin(dir, ["frobnicate"]);
		expect(exit_code).toBe(1);
		expect(stderr).toContain("usage");
	});
});

describe("f0rbit-lint check — legacy fallback (no manifest)", () => {
	it("passes when the two hardcoded configs are present and correct, with no manifest", () => {
		const dir = make_consumer("legacy-clean");
		init(dir, []);
		rmSync(join(dir, ".f0rbit-lint.json"));
		expect(check(dir)).toBe(0);
	});

	it("still fails on oxfmtrc drift under the legacy path", () => {
		const dir = make_consumer("legacy-drift");
		init(dir, []);
		rmSync(join(dir, ".f0rbit-lint.json"));
		writeFileSync(join(dir, ".oxfmtrc.json"), `${JSON.stringify({ useTabs: false }, null, "\t")}\n`);
		expect(check(dir)).toBe(1);
	});
});

describe("f0rbit-lint check — non-npm tool presence", () => {
	it("fails with an install hint when a declared language's tool is missing from PATH", () => {
		const dir = make_consumer("check-tool-missing");
		init(dir, ["--lang", "shell"]);
		const exit_code = check(dir, in_memory_locator({}));
		expect(exit_code).toBe(1);
	});

	it("passes when the in-memory locator reports the tool present", () => {
		const dir = make_consumer("check-tool-found");
		init(dir, ["--lang", "shell"]);
		const exit_code = check(dir, in_memory_locator({ shellcheck: { path: "/usr/bin/shellcheck", version: "0.9.0" } }));
		expect(exit_code).toBe(0);
	});

	it("does not probe for shellcheck when shell is not a declared language", () => {
		const dir = make_consumer("check-tool-not-declared");
		init(dir, []);
		const exit_code = check(dir, in_memory_locator({}));
		expect(exit_code).toBe(0);
	});
});

describe("f0rbit-lint check — invalid manifest", () => {
	it("fails with a parse error when .f0rbit-lint.json is not valid", () => {
		const dir = make_consumer("check-invalid-manifest");
		init(dir, []);
		writeFileSync(join(dir, ".f0rbit-lint.json"), JSON.stringify({ version: 2 }));
		expect(check(dir)).toBe(1);
	});
});
