import { describe, expect, it } from 'vitest';
import {
  encryptBytes,
  generateKeyPair,
  isText,
  MAX_TEXT_BYTES,
  openReportKey,
  readText,
  sealReportKey,
  TEXT_TYPE,
  utf8,
} from '../src/index.ts';

describe('a key shared in a report', () => {
  it('reaches the operator, for that file only', async () => {
    const [operator, file, stranger] = await Promise.all([
      generateKeyPair(),
      generateKeyPair(),
      generateKeyPair(),
    ]);
    const sealed = await sealReportKey('file-a', file.identity, operator.recipient);
    expect(await openReportKey(sealed, 'file-a', operator.identity)).toBe(file.identity);
    await expect(openReportKey(sealed, 'file-b', operator.identity)).rejects.toMatchObject({
      code: 'corrupt',
    });
    await expect(openReportKey(sealed, 'file-a', stranger.identity)).rejects.toMatchObject({
      code: 'wrong_key',
    });
  });

  it('is refused when it is something else', async () => {
    const operator = await generateKeyPair();
    for (const text of ['', 'null', '{"v":2}']) {
      const sealed = await encryptBytes(utf8(text), operator.recipient);
      await expect(openReportKey(sealed, 'file', operator.identity)).rejects.toMatchObject({
        code: 'corrupt',
      });
    }
  });
});

describe('text', () => {
  it('is shown only when it is marked as text and small enough', () => {
    expect(isText({ type: TEXT_TYPE, size: MAX_TEXT_BYTES })).toBe(true);
    expect(isText({ type: TEXT_TYPE, size: MAX_TEXT_BYTES + 1 })).toBe(false);
    expect(isText({ type: 'text/html', size: 5 })).toBe(false);
  });

  it('is read exactly, and never guessed from other bytes', () => {
    expect(readText(utf8('<b>你好</b>\n  end '))).toBe('<b>你好</b>\n  end ');
    expect(readText(new Uint8Array([0xff, 0xfe, 0x00]))).toBeNull();
  });
});
