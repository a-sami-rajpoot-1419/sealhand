import { decryptFile, encryptFile, passwordKeys, randomBytes, readFile } from '@sealhand/crypto';
import { answer, drain } from './job.ts';

/** The functions the site calls, with its hashing and encrypted file details. */
answer(async ({ operation, file, keys }) => {
  if (operation === 'password' || !file) {
    await passwordKeys(keys.password, randomBytes(16));
    return 0;
  }
  if (operation === 'encrypt') {
    const info = { name: 'file.bin', type: '' };
    const sealed = await encryptFile(readFile(file), info, keys.recipient);
    const bytes = await drain(sealed.stream);
    await sealed.metadata;
    return bytes;
  }
  return drain(await decryptFile(readFile(file), keys.identity, keys));
});
