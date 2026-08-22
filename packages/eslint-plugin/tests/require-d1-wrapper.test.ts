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
			name: "non-D1 drizzle-orm driver is not this rule's concern — raw, unwrapped bun-sqlite call",
			code: `import { drizzle } from "drizzle-orm/bun-sqlite";
const db = drizzle(sqlite);`,
		},
		{
			name: "wrapper's own definition — arrow function assigned to a const (devpad shape)",
			code: `import { drizzle } from "drizzle-orm/d1";
export const createD1Database = (d1: D1Database): Database => drizzle(d1, { schema: fullSchema });`,
		},
		{
			name: "wrapper's own definition — overloaded function declaration (chamber shape)",
			code: `import { drizzle } from "drizzle-orm/d1";
function createD1Database(d1: D1Database): AnyD1Database;
function createD1Database<TSchema extends Record<string, unknown>>(d1: D1Database, options: { schema: TSchema }): DrizzleD1Database<TSchema>;
function createD1Database<TSchema>(d1: D1Database, options?: { schema: TSchema }): AnyD1Database {
	return options ? drizzle(d1, options) : drizzle(d1);
}`,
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
		{
			name: "raw drizzle(d1) inside a DIFFERENTLY-named function is still flagged — exemption is name-scoped, not location-scoped",
			code: `import { drizzle } from "drizzle-orm/d1";
function makeDatabase(d1: D1Database) {
	return drizzle(d1);
}`,
			errors: [{ messageId: "raw_d1_binding" }],
		},
	],
});
