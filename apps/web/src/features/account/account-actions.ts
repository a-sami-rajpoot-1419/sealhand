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
import { api, type Proven } from '@/lib/api';
import { runCrypto } from '@/lib/crypto-client';
import { type Profile, sealProfile } from './profile';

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

/** What someone types to show that it is them. */
export interface Proof {
  password: string;
  /** From an authenticator app, or a backup code. */
  secondFactor?: string | undefined;
}

/** The login value for a password already in use. */
async function currentKeys(email: string, password: string) {
  const { salt, memory, iterations } = await api.signInSettings(email);
  const params = { memory, iterations, parallelism: PASSWORD_PARAMS.parallelism };
  return runCrypto('passwordKeys', { password, salt: fromBase64Url(salt), params });
}

async function prove(email: string, { password, secondFactor }: Proof): Promise<Proven> {
  const { authSecret } = await currentKeys(email, password);
  return { currentAuthSecret: authSecret, ...(secondFactor && { secondFactor }) };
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

export async function signIn(
  email: string,
  { password, secondFactor }: Proof,
): Promise<OpenAccount> {
  const { authSecret, wrapKey } = await currentKeys(email, password);
  const proof = { currentAuthSecret: authSecret, ...(secondFactor && { secondFactor }) };
  return openWith(await api.signIn(email, proof), 'password', wrapKey);
}

export async function createAccount(
  email: string,
  password: string,
  profile: Profile,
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
  const account = { accountRef, vault };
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
    sealedProfile: await sealProfile(account, profile),
  });
  return { account, recoveryKey };
}

export async function recoverAccount(
  recoveryKey: string,
  password: string,
  secondFactor?: string,
): Promise<OpenAccount> {
  const { recoveryToken, wrapKey } = await recoveryKeys(recoveryKey);
  const account = await openWith(await api.recover(recoveryToken), 'recovery', wrapKey);
  const next = await prepareNewPassword(password, (key) =>
    rewrapVault(account.accountRef, account.vault, 'password', key),
  );
  await api.resetPassword(recoveryToken, next, secondFactor);
  return account;
}

export async function changePassword(
  email: string,
  account: OpenAccount,
  current: Proof,
  password: string,
): Promise<void> {
  const proof = await prove(email, current);
  const next = await prepareNewPassword(password, (key) =>
    rewrapVault(account.accountRef, account.vault, 'password', key),
  );
  await api.changePassword(proof, next);
}

/** The old recovery key stops working as soon as this succeeds. */
export async function replaceRecoveryKey(
  email: string,
  account: OpenAccount,
  current: Proof,
): Promise<string> {
  const proof = await prove(email, current);
  const recoveryKey = await generateRecoveryKey();
  const { recoveryToken, wrapKey } = await recoveryKeys(recoveryKey);
  const sealed = await rewrapVault(account.accountRef, account.vault, 'recovery', wrapKey);
  await api.changeRecoveryKey(proof, {
    sealedByRecovery: toBase64Url(sealed),
    recoveryToken,
  });
  return recoveryKey;
}

export async function deleteAccount(email: string, current: Proof): Promise<void> {
  await api.deleteAccount(await prove(email, current));
}

/** `code` was sent to the new address and shows that it is theirs. */
export async function changeEmail(
  email: string,
  current: Proof,
  next: string,
  code: string,
): Promise<void> {
  await api.changeEmail(await prove(email, current), next, code);
}

/** The new authenticator counts only after one of its codes was entered with `confirm`. */
export async function setUpAuthenticator(email: string, current: Proof) {
  const proof = await prove(email, current);
  const setup = await api.setUpAuthenticator(proof);
  const confirm = async (code: string): Promise<string[]> =>
    (await api.confirmAuthenticator(proof.currentAuthSecret, code)).codes;
  return { ...setup, confirm };
}

export async function newBackupCodes(email: string, current: Proof): Promise<string[]> {
  return (await api.newBackupCodes(await prove(email, current))).codes;
}

export async function removeAuthenticator(email: string, current: Proof): Promise<void> {
  await api.removeAuthenticator(await prove(email, current));
}
