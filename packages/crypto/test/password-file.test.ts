import { describe, expect, it } from 'vitest';
import {
  createLink,
  encryptBytes,
  LOCK_HEADER_BYTES,
  lockedWith,
  lockWithPassword,
  unlockWithPassword,
} from '../src/index.ts';
import { bigRandom, collect, streamOf } from './helpers.ts';

const password = 'plum kettle river';

describe('files locked with a password', () => {
  it('open with the password and nothing else', async () => {
    const plain = bigRandom(200_000);
    const locked = await collect(await lockWithPassword(streamOf(plain), password));
    expect(lockedWith(locked.slice(0, LOCK_HEADER_BYTES))).toBe('password');
    const opened = await collect(await unlockWithPassword(streamOf(locked), password));
    expect(Buffer.from(opened).equals(plain)).toBe(true);
    await expect(unlockWithPassword(streamOf(locked), 'wrong')).rejects.toMatchObject({
      code: 'wrong_key',
    });
  });

  it.each(['cut short', 'altered'])('fail when %s', async (damage) => {
    const locked = await collect(await lockWithPassword(streamOf(bigRandom(200_000)), password));
    const bad = damage === 'altered' ? locked.slice() : locked.slice(0, 131_000);
    if (damage === 'altered') bad[150_000] = (bad[150_000] ?? 0) ^ 1;
    const stream = await unlockWithPassword(streamOf(bad), password);
    await expect(collect(stream)).rejects.toMatchObject({ code: 'corrupt' });
  });

  it('are told apart from other files', async () => {
    const { keys } = await createLink();
    const start = (bytes: Uint8Array) => lockedWith(bytes.slice(0, LOCK_HEADER_BYTES));
    expect(start(await encryptBytes(new Uint8Array(3), keys.recipient))).toBe('key');
    expect(start(bigRandom(500))).toBe('not_age');
    expect(start(new Uint8Array(0))).toBe('not_age');
  });

  it('cannot be made with an empty password', async () => {
    await expect(lockWithPassword(streamOf(bigRandom(1)), '')).rejects.toMatchObject({
      code: 'invalid_input',
    });
  });
});
