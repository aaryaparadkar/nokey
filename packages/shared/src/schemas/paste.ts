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
  content: z.string(),
  /** True when the signed-in viewer owns the paste. */
  isOwner: z.boolean(),
});
export type PasteResponse = z.infer<typeof PasteResponse>;

export const MyPastesResponse = z.object({ pastes: z.array(PasteSummary) });
export type MyPastesResponse = z.infer<typeof MyPastesResponse>;
