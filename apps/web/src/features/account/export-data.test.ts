import { describe, expect, it } from 'vitest';
import { cell, toTable } from './export-data';

describe('the spreadsheet', () => {
  it('quotes what would break a row', () => {
    expect(cell('a "b", c')).toBe('"a ""b"", c"');
    expect(cell('two\nlines')).toBe('"two\nlines"');
    expect(cell('plain')).toBe('plain');
  });

  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\tx'])('never lets %j run as a formula', (text) => {
    expect(cell(text).replace(/^"/, '').startsWith("'")).toBe(true);
  });

  it('is a table with a header, also when there is nothing in it', () => {
    const table = toTable({ sentFiles: [], sentToInboxes: [], received: [] });
    expect(table).toContain('Direction,Name,Date');
  });
});
