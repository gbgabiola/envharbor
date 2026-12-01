import { build } from 'esbuild';
import { dirname } from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
export async function buildReader(path = 'dist/offline-reader.html') {
  const result = await build({
    entryPoints: ['src/reader/main.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2022',
    minify: true,
  });
  const script = result.outputFiles[0].text.trim().replace(/<\/script/gi, '<\\/script');
  const style = (await readFile('src/reader/styles.css', 'utf8')).trim();
  const hash = (text) => createHash('sha256').update(text).digest('base64');
  const template = await readFile('src/reader/template.html', 'utf8');
  // Hash the exact inline content; template formatting must not add whitespace around it.
  const html = template
    .replace('__SCRIPT_HASH__', hash(script))
    .replace('__STYLE_HASH__', hash(style))
    .replace(/<style>\s*__STYLE__\s*<\/style>/, () => '<style>' + style + '</style>')
    .replace(/<script>\s*__SCRIPT__;?\s*<\/script>/, () => '<script>' + script + '</script>');
  if (html.includes('__SCRIPT__') || html.includes('__STYLE__'))
    throw new Error('Invalid reader template.');
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, html);
}
await buildReader(process.argv[2]);
