import { afterAll, describe, expect, it } from "bun:test";
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { manifest_schema, type Manifest } from "../src/manifest.js";

const bin_path = join(import.meta.dirname, "..", "src", "bin", "index.ts");
const canonical_oxfmtrc = readFileSync(join(import.meta.dirname, "..", "..", "oxfmt-config", "oxfmtrc.json"), "utf8");
const canonical_shellcheckrc = readFileSync(
	join(import.meta.dirname, "..", "..", "shellcheck-config", "shellcheckrc"),
	"utf8",
);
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

const add_shell_script = (dir: string): void => {
	writeFileSync(join(dir, "deploy.sh"), "#!/usr/bin/env bash\necho hi\n");
	execSync("git add deploy.sh", { cwd: dir });
};

const run_bin = async (cwd: string, args: string[]): Promise<{ exit_code: number; stdout: string; stderr: string }> => {
	const proc = Bun.spawn(["bun", bin_path, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	const exit_code = await proc.exited;
	return { exit_code, stdout, stderr };
};

const read_manifest = (dir: string): Manifest =>
	manifest_schema.parse(JSON.parse(readFileSync(join(dir, ".f0rbit-lint.json"), "utf8")));

describe("f0rbit-lint init", () => {
	it("writes the stubs, a typescript-only manifest, and merges scripts without clobbering", async () => {
		const dir = make_consumer("init-basic");
		const { exit_code } = await run_bin(dir, ["init"]);
		expect(exit_code).toBe(0);
		const stub = readFileSync(join(dir, ".oxlintrc.json"), "utf8");
		expect(stub).toContain("./node_modules/@f0rbit/oxlint-config/oxlintrc.json");
		expect(readFileSync(join(dir, ".oxfmtrc.json"), "utf8")).toBe(canonical_oxfmtrc);
		expect(readFileSync(join(dir, "eslint.config.ts"), "utf8")).toContain("define_lint_config");
		// snake_case is the org-wide default preset (0.4.0 alignment) — camelCase remains a valid option.
		expect(readFileSync(join(dir, "eslint.config.ts"), "utf8")).toContain('naming: "snake_case"');
		const manifest = read_manifest(dir);
		expect(manifest.languages).toEqual(["typescript"]);
		const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { scripts: Record<string, string> };
		expect(pkg.scripts["test"]).toBe("bun test");
		expect(pkg.scripts["lint"]).toBe("oxlint . && eslint .");
		expect(pkg.scripts["fmt:check"]).toBe("oxfmt --check .");
		expect(pkg.scripts["lint:sh"]).toBeUndefined();
	});

	it("detects a tracked shell script and adds shell to the manifest + writes .shellcheckrc + lint:sh", async () => {
		const dir = make_consumer("init-shell-detect");
		add_shell_script(dir);
		const { exit_code } = await run_bin(dir, ["init"]);
		expect(exit_code).toBe(0);
		expect(read_manifest(dir).languages).toEqual(["typescript", "shell"]);
		expect(readFileSync(join(dir, ".shellcheckrc"), "utf8")).toBe(canonical_shellcheckrc);
		const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { scripts: Record<string, string> };
		expect(pkg.scripts["lint:sh"]).toBeDefined();
	});

	it("--lang override forces the declared language set regardless of detection", async () => {
		const dir = make_consumer("init-lang-override");
		const { exit_code } = await run_bin(dir, ["init", "--lang", "shell"]);
		expect(exit_code).toBe(0);
		expect(read_manifest(dir).languages).toEqual(["shell"]);
		expect(readFileSync(join(dir, ".shellcheckrc"), "utf8")).toBe(canonical_shellcheckrc);
	});

	it("a re-init merges a newly-detected language into the existing manifest rather than overwriting it", async () => {
		const dir = make_consumer("init-manifest-merge");
		await run_bin(dir, ["init"]);
		expect(read_manifest(dir).languages).toEqual(["typescript"]);
		add_shell_script(dir);
		await run_bin(dir, ["init"]);
		expect(read_manifest(dir).languages).toEqual(["typescript", "shell"]);
	});

	it("writes stubs that already pass fmt:check", async () => {
		const dir = make_consumer("init-oxfmt-clean");
		await run_bin(dir, ["init"]);
		const proc = Bun.spawn(
			["bunx", "oxfmt", "--check", ".oxlintrc.json", ".oxfmtrc.json", "eslint.config.ts", "package.json"],
			{
				cwd: dir,
				stdout: "pipe",
				stderr: "pipe",
			},
		);
		expect(await proc.exited).toBe(0);
	});

	it("is idempotent — a second run changes nothing and exits 0", async () => {
		const dir = make_consumer("init-idempotent");
		await run_bin(dir, ["init"]);
		const files = [".oxlintrc.json", ".oxfmtrc.json", "eslint.config.ts", "package.json", ".f0rbit-lint.json"];
		const snapshot = files.map((file) => readFileSync(join(dir, file), "utf8"));
		const second = await run_bin(dir, ["init"]);
		expect(second.exit_code).toBe(0);
		const after = files.map((file) => readFileSync(join(dir, file), "utf8"));
		expect(after).toEqual(snapshot);
	});

	it("refuses to overwrite an edited eslint.config.ts without --force", async () => {
		const dir = make_consumer("init-no-clobber");
		await run_bin(dir, ["init"]);
		const edited = "// consumer edits\nexport default [];\n";
		writeFileSync(join(dir, "eslint.config.ts"), edited);
		const rerun = await run_bin(dir, ["init"]);
		expect(rerun.exit_code).toBe(1);
		expect(readFileSync(join(dir, "eslint.config.ts"), "utf8")).toBe(edited);
		const forced = await run_bin(dir, ["init", "--force"]);
		expect(forced.exit_code).toBe(0);
		expect(readFileSync(join(dir, "eslint.config.ts"), "utf8")).toContain("define_lint_config");
	});
});
