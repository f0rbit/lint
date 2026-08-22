import { describe, expect, it } from "bun:test";
import { manifest_schema, parse_manifest } from "../src/manifest.js";

const valid_manifest = {
	version: 1,
	languages: ["typescript", "shell"],
	managed_files: [
		{ file: ".oxfmtrc.json", canonical_source: "@f0rbit/oxfmt-config/oxfmtrc.json", mode: "byte-copy" },
		{ file: ".oxlintrc.json", mode: "must-contain", contains: "@f0rbit/oxlint-config/oxlintrc.json" },
	],
};

describe("manifest schema", () => {
	it("round-trips a valid manifest", () => {
		const result = parse_manifest(valid_manifest);
		expect(result.success).toBe(true);
	});

	it("rejects an unknown language", () => {
		const result = parse_manifest({ ...valid_manifest, languages: ["rust"] });
		expect(result.success).toBe(false);
	});

	it("rejects an unknown managed-file mode", () => {
		const result = parse_manifest({
			...valid_manifest,
			managed_files: [{ file: "x", mode: "symlink" }],
		});
		expect(result.success).toBe(false);
	});

	it("rejects a byte-copy entry missing canonical_source", () => {
		const result = parse_manifest({
			...valid_manifest,
			managed_files: [{ file: "x", mode: "byte-copy" }],
		});
		expect(result.success).toBe(false);
	});

	it("rejects a must-contain entry missing contains", () => {
		const result = parse_manifest({
			...valid_manifest,
			managed_files: [{ file: "x", mode: "must-contain" }],
		});
		expect(result.success).toBe(false);
	});

	it("rejects a non-1 version", () => {
		const result = manifest_schema.safeParse({ ...valid_manifest, version: 2 });
		expect(result.success).toBe(false);
	});
});
