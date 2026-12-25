import { z } from './zod-config.ts';
import { sealed, shareId, token } from './fields.ts';
import { acceptedLegal } from './legal.ts';
import { shareState } from './shares.ts';

export const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const code = z.string().regex(/^\d{8}$/);

const passwordSettings = z.object({
  salt: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  memory: z.number().int().min(65536).max(1048576),
  iterations: z.number().int().min(3).max(16),
});
export type PasswordSettings = z.infer<typeof passwordSettings>;

/** Asks for an emailed code. The reply is the same whether or not the address has an account. */
export const sendCodeRequest = z.strictObject({
  email,
  /** The page that the button in the email opens. Without one, the email has only the code. */
  page: z.enum(['sign-up', 'recover']).optional(),
});
export type CodePage = z.infer<typeof sendCodeRequest>['page'];
export const verifyCodeRequest = z.strictObject({ email, code });
export const verifyCodeResponse = z.object({ hasAccount: z.boolean() });
/** The address that this browser confirmed, for going on after a reload or in another tab. */
export const confirmedResponse = z.object({ email: z.string(), hasAccount: z.boolean() });

/** The new password's login value, its settings and the vault key sealed by it. */
export const newPassword = z.strictObject({
  authSecret: token,
  settings: passwordSettings,
  sealedByPassword: sealed(61),
});

export type NewPassword = z.infer<typeof newPassword>;

/**
 * A code from an authenticator app, or a backup code. Spaces, hyphens and capitals do not matter, and
 * letters that look like digits are read as those digits.
 */
export const secondFactor = z
  .string()
  .max(40)
  .transform((text) =>
    text.toLowerCase().replaceAll(/[\s-]/g, '').replaceAll('o', '0').replaceAll(/[il]/g, '1'),
  )
  .pipe(z.string().regex(/^(\d{6}|[0-9a-hjkmnp-tv-z]{10})$/));

/** Sensitive changes ask for the password again, and for a code when the account uses one. */
const confirmed = { currentAuthSecret: token, secondFactor: secondFactor.optional() };

/** Name and country, sealed by the browser. */
const sealedProfile = sealed(29, 2048);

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
  sealedProfile: sealedProfile.optional(),
});
export type CreateAccountRequest = z.infer<typeof createAccountRequest>;

export const signInSettingsRequest = z.strictObject({ email });
export const signInSettingsResponse = passwordSettings;

export const signInRequest = z.strictObject({
  email,
  authSecret: token,
  secondFactor: secondFactor.optional(),
});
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
export const resetPasswordRequest = z.strictObject({
  recoveryToken: token,
  password: newPassword,
  secondFactor: secondFactor.optional(),
});

export const changePasswordRequest = z.strictObject({
  ...confirmed,
  password: newPassword,
});
export const changeRecoveryKeyRequest = z.strictObject({
  ...confirmed,
  sealedByRecovery: sealed(61),
  recoveryToken: token,
});
export const deleteAccountRequest = z.strictObject(confirmed);
/** The code proves that the new address is theirs. */
export const changeEmailRequest = z.strictObject({ ...confirmed, email, code });

/** Used for setting up, turning off and replacing the backup codes. */
export const authenticatorRequest = z.strictObject(confirmed);
export const authenticatorSetup = z.object({ secret: z.string(), uri: z.string() });
export type AuthenticatorSetup = z.infer<typeof authenticatorSetup>;
export const confirmAuthenticatorRequest = z.strictObject({
  currentAuthSecret: token,
  code: z.string().regex(/^\d{6}$/),
});
/** Shown once. We keep only keyed hashes. */
export const backupCodesResponse = z.object({ codes: z.array(z.string()) });

export const accountResponse = z.object({
  email: z.string(),
  sealedProfile: z.string().nullable(),
  authenticator: z.boolean(),
  backupCodesLeft: z.number(),
});
export type AccountResponse = z.infer<typeof accountResponse>;
export const saveProfileRequest = z.strictObject({ sealedProfile });

export const overviewResponse = z.object({
  activeLinks: z.number(),
  openedThisWeek: z.number(),
  inboxWaiting: z.number(),
  usedBytes: z.number(),
  maxBytes: z.number(),
  hasInbox: z.boolean(),
});
export type OverviewResponse = z.infer<typeof overviewResponse>;

export const listSharesResponse = z.object({
  shares: z.array(
    z.object({
      id: z.string(),
      state: shareState,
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
