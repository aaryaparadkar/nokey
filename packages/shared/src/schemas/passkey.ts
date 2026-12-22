import { z } from "zod";
import { RegistrationResponseJSON } from "./auth";

export const Passkey = z.object({
  id: z.string(),
  nickname: z.string().nullable(),
  /** Best guess at where it lives (iCloud Keychain, 1Password...), from the AAGUID. */
  provider: z.string().nullable(),
  deviceType: z.enum(["singleDevice", "multiDevice"]),
  /** Synced to a cloud account, so it survives losing the device. */
  backedUp: z.boolean(),
  transports: z.array(z.string()),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
});
export type Passkey = z.infer<typeof Passkey>;

export const PasskeysResponse = z.object({ passkeys: z.array(Passkey) });
export type PasskeysResponse = z.infer<typeof PasskeysResponse>;

export const PasskeyNickname = z.string().trim().min(1).max(64);

export const RenamePasskeyRequest = z.object({ nickname: PasskeyNickname.nullable() });
export type RenamePasskeyRequest = z.infer<typeof RenamePasskeyRequest>;

export const AddPasskeyVerifyRequest = z.object({
  response: RegistrationResponseJSON,
  nickname: PasskeyNickname.optional(),
});
export type AddPasskeyVerifyRequest = z.infer<typeof AddPasskeyVerifyRequest>;

export const PasskeyResponse = z.object({ passkey: Passkey });
export type PasskeyResponse = z.infer<typeof PasskeyResponse>;
