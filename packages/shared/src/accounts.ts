import { z } from './zod-config.ts';
import { sealed, shareId, token } from './fields.ts';
import { acceptedLegal } from './legal.ts';

export const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const code = z.string().regex(/^\d{8}$/);

const passwordSettings = z.object({
  salt: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  memory: z.number().int().min(65536).max(1048576),
  iterations: z.number().int().min(3).max(16),
});
export type PasswordSettings = z.infer<typeof passwordSettings>;

/** Asks for an emailed code. The reply is the same whether or not the address has an account. */
export const sendCodeRequest = z.strictObject({ email });
export const verifyCodeRequest = z.strictObject({ email, code });
export const verifyCodeResponse = z.object({ hasAccount: z.boolean() });

/** The new password's login value, its settings and the vault key sealed by it. */
export const newPassword = z.strictObject({
  authSecret: token,
  settings: passwordSettings,
  sealedByPassword: sealed(61),
});

export type NewPassword = z.infer<typeof newPassword>;

export const createAccountRequest = z.strictObject({
  email,
  accountRef: shareId,
  password: newPassword,
  sealedByRecovery: sealed(61),
  recoveryToken: token,
  sealedIdentity: sealed(106),
  sealedSigningKey: sealed(61),
  recipient: z
    .string()
    .length(1959)
    .regex(/^age1pq1[a-z0-9]+$/),
  signingPublicKey: sealed(32),
  accepted: acceptedLegal,
});
export type CreateAccountRequest = z.infer<typeof createAccountRequest>;

export const signInSettingsRequest = z.strictObject({ email });
export const signInSettingsResponse = passwordSettings;

export const signInRequest = z.strictObject({ email, authSecret: token });
export const vaultResponse = z.object({
  accountRef: z.string(),
  /** Sealed by the password or by the recovery key, whichever was used. */
  sealedVaultKey: z.string(),
  sealedIdentity: z.string(),
  sealedSigningKey: z.string(),
  recipient: z.string(),
  signingPublicKey: z.string(),
  plan: z.string(),
});
export type VaultResponse = z.infer<typeof vaultResponse>;

export const recoverRequest = z.strictObject({ recoveryToken: token });
export const resetPasswordRequest = z.strictObject({ recoveryToken: token, password: newPassword });

export const changePasswordRequest = z.strictObject({
  currentAuthSecret: token,
  password: newPassword,
});
export const changeRecoveryKeyRequest = z.strictObject({
  currentAuthSecret: token,
  sealedByRecovery: sealed(61),
  recoveryToken: token,
});
export const deleteAccountRequest = z.strictObject({ currentAuthSecret: token });

export const accountResponse = z.object({ email: z.string() });

export const listSharesResponse = z.object({
  shares: z.array(
    z.object({
      id: z.string(),
      state: z.enum(['uploading', 'ready', 'consumed', 'revoked', 'expired', 'removed']),
      sealedLabel: z.string().nullable(),
      size: z.number(),
      opens: z.number(),
      maxOpens: z.number().nullable(),
      hasPassword: z.boolean(),
      createdAt: z.iso.datetime(),
      expiresAt: z.iso.datetime(),
    }),
  ),
  /** Pass back as `before` to get the next page. */
  next: z.iso.datetime().nullable(),
});
export type ListSharesResponse = z.infer<typeof listSharesResponse>;
