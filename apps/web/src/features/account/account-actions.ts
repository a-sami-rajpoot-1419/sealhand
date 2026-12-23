/** Account operations: keys are made and opened here, and only sealed values are sent. */
import {
  type Bytes,
  createVault,
  fromBase64Url,
  generateRecoveryKey,
  newSalt,
  openVault,
  PASSWORD_PARAMS,
  randomBytes,
  recoveryKeys,
  rewrapVault,
  toBase64Url,
  type Vault,
} from '@sealhand/crypto';
import { CURRENT_AGREEMENTS, type NewPassword, type VaultResponse } from '@sealhand/shared';
import { api } from '@/lib/api';
import { runCrypto } from '@/lib/crypto-client';

/** An opened account. Kept in memory only, so closing or reloading the page locks it again. */
export interface OpenAccount {
  readonly accountRef: string;
  readonly vault: Vault;
}

async function openWith(
  reply: VaultResponse,
  by: 'password' | 'recovery',
  wrapKey: Bytes,
): Promise<OpenAccount> {
  const sealedKey = fromBase64Url(reply.sealedVaultKey);
  const sealed = {
    byPassword: sealedKey,
    byRecovery: sealedKey,
    identity: fromBase64Url(reply.sealedIdentity),
    signingKey: fromBase64Url(reply.sealedSigningKey),
  };
  const vault = await openVault(reply.accountRef, sealed, by, wrapKey);
  return { accountRef: reply.accountRef, vault };
}

/** The login value for a password already in use. */
async function currentKeys(email: string, password: string) {
  const { salt, memory, iterations } = await api.signInSettings(email);
  const params = { memory, iterations, parallelism: PASSWORD_PARAMS.parallelism };
  return runCrypto('passwordKeys', { password, salt: fromBase64Url(salt), params });
}

async function prepareNewPassword(
  password: string,
  sealVaultKey: (wrapKey: Bytes) => Promise<Bytes>,
): Promise<NewPassword> {
  const salt = newSalt();
  const { authSecret, wrapKey } = await runCrypto('passwordKeys', { password, salt });
  return {
    authSecret,
    settings: {
      salt: toBase64Url(salt),
      memory: PASSWORD_PARAMS.memory,
      iterations: PASSWORD_PARAMS.iterations,
    },
    sealedByPassword: toBase64Url(await sealVaultKey(wrapKey)),
  };
}

export async function signIn(email: string, password: string): Promise<OpenAccount> {
  const { authSecret, wrapKey } = await currentKeys(email, password);
  return openWith(await api.signIn(email, authSecret), 'password', wrapKey);
}

export async function createAccount(
  email: string,
  password: string,
): Promise<{ account: OpenAccount; recoveryKey: string }> {
  const accountRef = toBase64Url(randomBytes(16));
  const recoveryKey = await generateRecoveryKey();
  const recovery = await recoveryKeys(recoveryKey);
  const created = Promise.withResolvers<Awaited<ReturnType<typeof createVault>>>();
  const newPassword = await prepareNewPassword(password, async (wrapKey) => {
    const result = await createVault(accountRef, wrapKey, recovery.wrapKey);
    created.resolve(result);
    return result.sealed.byPassword;
  });
  const { vault, sealed } = await created.promise;
  await api.createAccount({
    email,
    accountRef,
    password: newPassword,
    sealedByRecovery: toBase64Url(sealed.byRecovery),
    recoveryToken: recovery.recoveryToken,
    sealedIdentity: toBase64Url(sealed.identity),
    sealedSigningKey: toBase64Url(sealed.signingKey),
    recipient: vault.keys.recipient,
    signingPublicKey: toBase64Url(vault.signing.publicKey),
    accepted: CURRENT_AGREEMENTS,
  });
  return { account: { accountRef, vault }, recoveryKey };
}

export async function recoverAccount(recoveryKey: string, password: string): Promise<OpenAccount> {
  const { recoveryToken, wrapKey } = await recoveryKeys(recoveryKey);
  const account = await openWith(await api.recover(recoveryToken), 'recovery', wrapKey);
  const next = await prepareNewPassword(password, (key) =>
    rewrapVault(account.accountRef, account.vault, 'password', key),
  );
  await api.resetPassword(recoveryToken, next);
  return account;
}

export async function changePassword(
  email: string,
  account: OpenAccount,
  current: string,
  password: string,
): Promise<void> {
  const { authSecret } = await currentKeys(email, current);
  const next = await prepareNewPassword(password, (key) =>
    rewrapVault(account.accountRef, account.vault, 'password', key),
  );
  await api.changePassword(authSecret, next);
}

/** The old recovery key stops working as soon as this succeeds. */
export async function replaceRecoveryKey(
  email: string,
  account: OpenAccount,
  password: string,
): Promise<string> {
  const { authSecret } = await currentKeys(email, password);
  const recoveryKey = await generateRecoveryKey();
  const { recoveryToken, wrapKey } = await recoveryKeys(recoveryKey);
  const sealed = await rewrapVault(account.accountRef, account.vault, 'recovery', wrapKey);
  await api.changeRecoveryKey({
    currentAuthSecret: authSecret,
    sealedByRecovery: toBase64Url(sealed),
    recoveryToken,
  });
  return recoveryKey;
}

export async function deleteAccount(email: string, password: string): Promise<void> {
  const { authSecret } = await currentKeys(email, password);
  await api.deleteAccount(authSecret);
}
