import { AST_NODE_TYPES, ESLintUtils, TSESLint, type TSESTree } from "@typescript-eslint/utils";
import type { Scope } from "@typescript-eslint/utils/ts-eslint";
import { imported_from, resolve_reference } from "./shared/scope.js";

type RuleDocs = { requiresTypeChecking: boolean };

const create_rule = ESLintUtils.RuleCreator<RuleDocs>(
	(name) => `https://github.com/f0rbit/lint/tree/main/packages/eslint-plugin#${name}`,
);

const DRIZZLE_ORM = "drizzle-orm";
const WRAPPER_NAME = "createD1Database";

const is_drizzle_orm_source = (source: string): boolean =>
	source === DRIZZLE_ORM || source.startsWith(`${DRIZZLE_ORM}/`);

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
				const source = imported_from(variable, is_drizzle_orm_source);
				if (source !== "drizzle") return;

				const first_arg = node.arguments[0];
				if (!first_arg || first_arg.type === AST_NODE_TYPES.SpreadElement) return;
				if (is_wrapper_call(scope, first_arg) || is_wrapper_via_variable(scope, first_arg)) return;
				context.report({ node, messageId: "raw_d1_binding" });
			},
		};
	},
});
