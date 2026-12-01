import { variablesSchema, type Variable } from './models';

export function parseEnv(input: string): Variable[] {
  if (new TextEncoder().encode(input).length > 1_048_576)
    throw new Error('Use a file smaller than 1 MB.');
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const rows: Variable[] = [];
  const seen = new Set<string>();
  let offset = 0;
  while (offset < text.length) {
    while (/[ \t\n]/.test(text[offset] ?? '') && offset < text.length) offset++;
    if (offset >= text.length) break;
    if (text[offset] === '#') {
      while (offset < text.length && text[offset] !== '\n') offset++;
      continue;
    }
    const match = /^(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)[ \t]*=[ \t]*/.exec(
      text.slice(offset),
    );
    if (!match)
      throw new Error(
        'Invalid assignment near line ' + text.slice(0, offset).split('\n').length + '.',
      );
    const key = match[1];
    if (seen.has(key)) throw new Error('Duplicate variable name in import.');
    seen.add(key);
    offset += match[0].length;
    let value = '';
    const quote = text[offset];
    if (quote === '"' || quote === "'") {
      offset++;
      let closed = false;
      while (offset < text.length) {
        const char = text[offset++];
        if (char === quote) {
          closed = true;
          break;
        }
        if (char === '\\' && quote === '"') {
          const next = text[offset++];
          if (next === undefined) throw new Error('Unterminated quoted value.');
          const escapes: Record<string, string> = {
            n: '\n',
            r: '\r',
            t: '\t',
            '"': '"',
            '\\': '\\',
          };
          value += escapes[next] ?? '\\' + next;
        } else {
          value += char;
        }
      }
      if (!closed) throw new Error('Unterminated quoted value.');
      while (text[offset] === ' ' || text[offset] === '\t') offset++;
      if (offset < text.length && text[offset] !== '\n' && text[offset] !== '#')
        throw new Error('Unexpected content after quoted value.');
      if (text[offset] === '#') while (offset < text.length && text[offset] !== '\n') offset++;
    } else {
      const start = offset;
      while (offset < text.length && text[offset] !== '\n') offset++;
      value = text.slice(start, offset).split('#', 1)[0].trimEnd();
    }
    rows.push({ id: crypto.randomUUID(), key, value, note: '' });
  }
  return variablesSchema.parse(rows);
}
export function serializeEnv(rows: Variable[]): string {
  return (
    variablesSchema
      .parse(rows)
      .map((row) => {
        const value = row.value
          .replace(/\\/g, '\\\\')
          .replace(/"/g, '\\"')
          .replace(/\n/g, '\\n')
          .replace(/\r/g, '\\r')
          .replace(/\t/g, '\\t');
        return row.key + '="' + value + '"';
      })
      .join('\n') + '\n'
  );
}
export function mergeImport(
  existing: Variable[],
  incoming: Variable[],
  replace: boolean,
): Variable[] {
  const result = new Map(existing.map((v) => [v.key, v]));
  for (const row of incoming) {
    const current = result.get(row.key);
    if (!current || replace)
      result.set(row.key, { ...row, id: current?.id ?? row.id, note: current?.note ?? row.note });
  }
  return variablesSchema.parse([...result.values()]);
}
