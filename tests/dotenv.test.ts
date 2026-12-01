import { describe, expect, it } from 'vitest';
import { parseEnv, serializeEnv, mergeImport } from '../src/lib/dotenv';
describe('local dotenv parsing', () => {
  it('supports comments, export prefixes, quotes and multiline literals without expansion', () => {
    const rows = parseEnv(
      '# comment\nexport APP_URL = https://example.invalid # end\nEMPTY=\nMULTI="line one\nline two"\nLITERAL=\'$(echo nope) $HOME\'\nESC="a\\n\\t\\"b"',
    );
    expect(rows.map((r) => [r.key, r.value])).toEqual([
      ['APP_URL', 'https://example.invalid'],
      ['EMPTY', ''],
      ['MULTI', 'line one\nline two'],
      ['LITERAL', '$(echo nope) $HOME'],
      ['ESC', 'a\n\t"b'],
    ]);
  });
  it.each(['A=x\nA=y', '9A=x', 'A="unterminated', 'A="value" trailing', 'just words', 'export X'])(
    'rejects malformed input atomically: %s',
    (text) => {
      expect(() => parseEnv(text)).toThrow();
    },
  );
  it('round-trips special characters, Unicode, empty values, and whitespace', () => {
    const values = [
      '',
      'a#b',
      ' quote " and slash \\ ',
      '\n\r\t',
      '🍵 α',
      "'single'",
      '${KEEP_LITERAL}',
      '$(no execution)',
    ];
    const rows = values.map((value, index) => ({
      id: crypto.randomUUID(),
      key: 'KEY_' + index,
      value,
      note: '',
    }));
    expect(parseEnv(serializeEnv(rows)).map((r) => r.value)).toEqual(values);
  });
  it('keeps existing values by default and preserves ids and notes on replacement', () => {
    const existing = parseEnv('A=old'),
      incoming = parseEnv('A=new\nB=added');
    existing[0].note = 'keep note';
    expect(mergeImport(existing, incoming, false)[0].value).toBe('old');
    expect(mergeImport(existing, incoming, true)[0]).toEqual({ ...existing[0], value: 'new' });
  });
});
