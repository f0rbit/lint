import { AST_NODE_TYPES, ESLintUtils, TSESLint, type TSESTree } from "@typescript-eslint/utils";
import type { Scope } from "@typescript-eslint/utils/ts-eslint";
import { imported_from, resolve_reference } from "./shared/scope.js";

type RuleDocs = { requiresTypeChecking: boolean };

const create_rule = ESLintUtils.RuleCreator<RuleDocs>(
	(name) => `https://github.com/f0rbit/lint/tree/main/packages/eslint-plugin#${name}`,
);

const DRIZZLE_D1_SOURCE = "drizzle-orm/d1";
const WRAPPER_NAME = "createD1Database";

// Exact match only — NOT the whole `drizzle-orm/*` family. Earlier versions
// matched any drizzle-orm-prefixed specifier, which flagged `drizzle-orm/bun-sqlite`
// (a local/test SQLite driver, not D1 at all) and `drizzle-orm/sqlite-proxy` (an
// HTTP-based remote-D1 driver, distinct from the binding-based `drizzle-orm/d1`
// driver this rule exists to guard). Hit corpus, pulse, and devpad identically in
// the 0.4.0 rollout, each forced into a files-scoped `eslint.config.ts` override
// rather than a real fix. `drizzle(...)` calls from any other drizzle-orm entry
// point are simply not this rule's concern — they are not checked either way.
const is_drizzle_d1_source = (source: string): boolean => source === DRIZZLE_D1_SOURCE;

// The resolved declaration name behind an identifier reference: the original
// (pre-alias) specifier name for an import binding — so a re-exported alias
// (`import { createD1Database as makeDb } from "..."`) is still recognised —
// or the identifier's own text for a local declaration (a local decl has no
// separate "declared vs usage" name to diverge).
const resolved_name = (scope: Scope.Scope, node: TSESTree.Identifier): string => {
	const variable = resolve_reference(scope, node);
	const def = variable?.defs[0];
	if (def?.type === TSESLint.Scope.DefinitionType.ImportBinding && def.node.type === AST_NODE_TYPES.ImportSpecifier) {
		const imported = def.node.imported;
		return imported.type === AST_NODE_TYPES.Identifier ? imported.name : imported.value;
	}
	return node.name;
};

const is_wrapper_call = (scope: Scope.Scope, node: TSESTree.Expression): boolean =>
	node.type === AST_NODE_TYPES.CallExpression &&
	node.callee.type === AST_NODE_TYPES.Identifier &&
	resolved_name(scope, node.callee) === WRAPPER_NAME;

// Single-hop only: an identifier whose variable has exactly one declarator
// initialised directly with a wrapper call. A re-assignment through a second
// identifier, or a raw D1 binding stored then re-exported, is a known,
// documented evasion — see the README section for this rule.
const is_wrapper_via_variable = (scope: Scope.Scope, node: TSESTree.Expression): boolean => {
	if (node.type !== AST_NODE_TYPES.Identifier) return false;
	const variable = resolve_reference(scope, node);
	const def = variable?.defs[0];
	if (!def || def.type !== TSESLint.Scope.DefinitionType.Variable) return false;
	const declarator = def.node;
	return declarator.init !== null && is_wrapper_call(scope, declarator.init);
};

// The name a function-like node is declared under, for matching against
// WRAPPER_NAME: a FunctionDeclaration's own `id`, or — for a FunctionExpression/
// ArrowFunctionExpression — the identifier of the VariableDeclarator it's
// assigned to (`const createD1Database = (d1) => drizzle(d1, ...)`). Anything
// else (a callback argument, an IIFE, a class-method value) has no such name
// and returns undefined.
const declared_function_name = (node: TSESTree.Node, parent: TSESTree.Node | undefined): string | undefined => {
	if (node.type === AST_NODE_TYPES.FunctionDeclaration) return node.id?.name;
	if (node.type !== AST_NODE_TYPES.FunctionExpression && node.type !== AST_NODE_TYPES.ArrowFunctionExpression) {
		return undefined;
	}
	if (parent?.type !== AST_NODE_TYPES.VariableDeclarator || parent.id.type !== AST_NODE_TYPES.Identifier) {
		return undefined;
	}
	return parent.id.name;
};

// Exempts the wrapper's own definition site: devpad's and chamber's
// `createD1Database` implementations both call the raw `drizzle(d1, ...)`
// directly — that IS the sanctioned wrapper, not a bypass of it. Walk up from
// the CallExpression to the nearest enclosing function-like node (a single
// hop is enough for both real shapes — an arrow assigned to a const, and a
// function declaration, including chamber's overloaded-signature form — no
// need to handle deeply nested IIFEs) and compare its declared name against
// WRAPPER_NAME. A `drizzle(...)` call inside a DIFFERENTLY-named function is
// still a bypass and stays flagged — the exemption is name-scoped, not
// location-scoped.
const is_inside_wrapper_definition = (
	context: Readonly<TSESLint.RuleContext<string, []>>,
	node: TSESTree.Node,
): boolean => {
	const ancestors = context.sourceCode.getAncestors(node);
	for (let i = ancestors.length - 1; i >= 0; i--) {
		const ancestor = ancestors[i];
		if (!ancestor) continue;
		if (
			ancestor.type !== AST_NODE_TYPES.FunctionDeclaration &&
			ancestor.type !== AST_NODE_TYPES.FunctionExpression &&
			ancestor.type !== AST_NODE_TYPES.ArrowFunctionExpression
		) {
			continue;
		}
		return declared_function_name(ancestor, ancestors[i - 1]) === WRAPPER_NAME;
	}
	return false;
};

export const require_d1_wrapper = create_rule({
	name: "require-d1-wrapper",
	meta: {
		type: "problem",
		docs: {
			description:
				"Require drizzle-orm's D1 driver to receive a createD1Database(...)-wrapped binding, not a raw D1Database",
			requiresTypeChecking: false,
		},
		messages: {
			raw_d1_binding:
				"drizzle() called with a raw D1 binding — wrap it with createD1Database(...) first so the connection goes through the sanctioned D1 wrapper.",
		},
		schema: [],
	},
	defaultOptions: [],
	create(context) {
		return {
			CallExpression(node): void {
				if (node.callee.type !== AST_NODE_TYPES.Identifier) return;
				const scope = context.sourceCode.getScope(node.callee);
				const variable = resolve_reference(scope, node.callee);
				const source = imported_from(variable, is_drizzle_d1_source);
				if (source !== "drizzle") return;

				const first_arg = node.arguments[0];
				if (!first_arg || first_arg.type === AST_NODE_TYPES.SpreadElement) return;
				if (is_wrapper_call(scope, first_arg) || is_wrapper_via_variable(scope, first_arg)) return;
				if (is_inside_wrapper_definition(context, node)) return;
				context.report({ node, messageId: "raw_d1_binding" });
			},
		};
	},
});
