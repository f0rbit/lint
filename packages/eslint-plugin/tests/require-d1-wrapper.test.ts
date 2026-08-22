import { describe, it } from "bun:test";
import { RuleTester } from "@typescript-eslint/rule-tester";
import { require_d1_wrapper } from "../src/rules/require-d1-wrapper.js";

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = (name, fn) => {
	it.only(name, fn);
};

const rule_tester = new RuleTester({
	languageOptions: {
		ecmaVersion: "latest",
		sourceType: "module",
	},
});

rule_tester.run("require-d1-wrapper", require_d1_wrapper, {
	valid: [
		{
			name: "wrapped direct — createD1Database(...) call passed straight through",
			code: `import { drizzle } from "drizzle-orm/d1";
import { createD1Database } from "./d1-wrapper";
const db = drizzle(createD1Database(env.DB));`,
		},
		{
			name: "wrapped via variable — single-hop identifier initialised from a wrapper call",
			code: `import { drizzle } from "drizzle-orm/d1";
import { createD1Database } from "./d1-wrapper";
const wrapped = createD1Database(env.DB);
const db = drizzle(wrapped);`,
		},
		{
			name: "re-exported createD1Database alias — still recognised via the resolved import name",
			code: `import { drizzle } from "drizzle-orm/d1";
import { createD1Database as makeD1Database } from "./d1-wrapper";
const db = drizzle(makeD1Database(env.DB));`,
		},
		{
			name: "local function named drizzle — never imported from drizzle-orm, not flagged",
			code: `function drizzle(x: unknown) { return x; }
const db = drizzle(env.DB);`,
		},
		{
			name: "drizzle imported from another module — not the drizzle-orm export",
			code: `import { drizzle } from "some-other-package";
const db = drizzle(env.DB);`,
		},
		{
			name: "drizzle-orm import for a non-D1 driver still requires the wrapper — postgres-js wrapped",
			code: `import { drizzle } from "drizzle-orm/postgres-js";
import { createD1Database } from "./d1-wrapper";
const db = drizzle(createD1Database(env.DB));`,
		},
	],
	invalid: [
		{
			name: "drizzle(env.DB) — raw D1 binding with no wrapper",
			code: `import { drizzle } from "drizzle-orm/d1";
const db = drizzle(env.DB);`,
			errors: [{ messageId: "raw_d1_binding" }],
		},
		{
			name: "drizzle(env.ChamberDB, { schema }) — raw binding plus a second options argument",
			code: `import { drizzle } from "drizzle-orm/d1";
const db = drizzle(env.ChamberDB, { schema });`,
			errors: [{ messageId: "raw_d1_binding" }],
		},
		{
			name: "drizzle(db) where db is a raw, un-wrapped variable",
			code: `import { drizzle } from "drizzle-orm/d1";
const raw = env.DB;
const db = drizzle(raw);`,
			errors: [{ messageId: "raw_d1_binding" }],
		},
		{
			name: "aliased drizzle import still flags a raw binding",
			code: `import { drizzle as makeDb } from "drizzle-orm/d1";
const db = makeDb(env.DB);`,
			errors: [{ messageId: "raw_d1_binding" }],
		},
	],
});
