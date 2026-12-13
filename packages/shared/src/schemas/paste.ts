import { z } from "zod";

/** Max paste body, measured in UTF-8 bytes (not JS string length). */
export const MAX_PASTE_BYTES = 512 * 1024;

export const Visibility = z.enum(["public", "unlisted", "private"]);
export type Visibility = z.infer<typeof Visibility>;

export const Language = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^[a-z0-9+#.-]+$/, "Invalid language id");

export const PasteId = z.string().regex(/^[A-Za-z0-9_-]{10}$/, "Invalid paste id");

export const EXPIRY_OPTIONS = {
  "10m": 10 * 60_000,
  "1h": 60 * 60_000,
  "1d": 24 * 60 * 60_000,
  "1w": 7 * 24 * 60 * 60_000,
  never: null,
} as const;
export const ExpiresIn = z.enum(["10m", "1h", "1d", "1w", "never"]);
export type ExpiresIn = z.infer<typeof ExpiresIn>;

/** Shiki language ids offered in the editor. The server accepts any id matching Language. */
export const LANGUAGES = {
  plaintext: "Plain text",
  bash: "Bash",
  c: "C",
  cpp: "C++",
  csharp: "C#",
  css: "CSS",
  diff: "Diff",
  dockerfile: "Dockerfile",
  go: "Go",
  html: "HTML",
  java: "Java",
  javascript: "JavaScript",
  json: "JSON",
  jsx: "JSX",
  kotlin: "Kotlin",
  lua: "Lua",
  markdown: "Markdown",
  php: "PHP",
  python: "Python",
  ruby: "Ruby",
  rust: "Rust",
  sql: "SQL",
  swift: "Swift",
  toml: "TOML",
  tsx: "TSX",
  typescript: "TypeScript",
  yaml: "YAML",
  zig: "Zig",
} as const;

export const CreatePasteRequest = z.object({
  title: z.string().trim().max(200).optional(),
  content: z
    .string()
    .min(1, "Paste is empty")
    .refine((s) => new TextEncoder().encode(s).byteLength <= MAX_PASTE_BYTES, {
      message: `Paste is larger than ${MAX_PASTE_BYTES / 1024} KB`,
    }),
  language: Language.default("plaintext"),
  visibility: Visibility.default("unlisted"),
  expiresIn: ExpiresIn.default("never"),
  burnAfterRead: z.boolean().default(false),
});
export type CreatePasteRequest = z.input<typeof CreatePasteRequest>;

/** Listing shape: everything but the content. */
export const PasteSummary = z.object({
  id: z.string(),
  title: z.string().nullable(),
  language: z.string(),
  visibility: Visibility,
  burnAfterRead: z.boolean(),
  encrypted: z.boolean(),
  views: z.number(),
  createdAt: z.string(),
  expiresAt: z.string().nullable(),
});
export type PasteSummary = z.infer<typeof PasteSummary>;

export const PasteResponse = PasteSummary.extend({
  /**
   * null when the paste burns after reading and this viewer hasn't opened it:
   * POST /api/pastes/:id/open reveals (and destroys) it.
   */
  content: z.string().nullable(),
  /** True when the signed-in viewer owns the paste. */
  isOwner: z.boolean(),
});
export type PasteResponse = z.infer<typeof PasteResponse>;

export const MyPastesResponse = z.object({ pastes: z.array(PasteSummary) });
export type MyPastesResponse = z.infer<typeof MyPastesResponse>;
