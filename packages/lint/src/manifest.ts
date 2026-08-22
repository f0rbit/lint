import { z } from "zod";

// Literal union, not `string` — adding a language is a compile-visible change
// everywhere the union is matched exhaustively (bin/languages.ts, bin/check.ts).
export const language_schema = z.enum(["typescript", "shell"]);
export type Language = z.infer<typeof language_schema>;

const byte_copy_schema = z.object({
	file: z.string(),
	canonical_source: z.string(),
	mode: z.literal("byte-copy"),
});

const must_contain_schema = z.object({
	file: z.string(),
	mode: z.literal("must-contain"),
	contains: z.string(),
});

// Discriminated union on `mode` — an exhaustive switch over it with a `never`
// default means a third mode that isn't handled everywhere fails to compile.
export const managed_file_schema = z.discriminatedUnion("mode", [byte_copy_schema, must_contain_schema]);
export type ManagedFile = z.infer<typeof managed_file_schema>;

export const manifest_schema = z.object({
	version: z.literal(1),
	languages: z.array(language_schema),
	managed_files: z.array(managed_file_schema),
});
export type Manifest = z.infer<typeof manifest_schema>;

export const manifest_file_name = ".f0rbit-lint.json";

export const parse_manifest = (raw: unknown) => manifest_schema.safeParse(raw);
