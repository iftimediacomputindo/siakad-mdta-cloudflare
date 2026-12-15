import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { transform } from 'esbuild';
import postcss from 'postcss';
import subsetFont from 'subset-font';
import tailwind from 'tailwindcss';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../', import.meta.url));
const source = join(root, 'site');
const digest = (content) => createHash('sha256').update(content).digest('hex').slice(0, 16);

async function iconAssets(html, addAsset, iconDirectory) {
  const icons = new Set(html.match(/\bph-[a-z][a-z0-9-]+\b/g));
  const styles = [];
  for (const [weight, family, selector] of [['regular', 'Phosphor', 'ph'], ['fill', 'Phosphor-Fill', 'ph-fill']]) {
    const directory = join(iconDirectory, 'src', weight);
    const css = await readFile(join(directory, 'style.css'), 'utf8');
    const glyphRules = [...css.matchAll(/(ph-[a-z0-9-]+):before\s*\{\s*content:\s*"\\([0-9a-f]+)";\s*\}/g)]
      .filter(([, name]) => icons.has(name));
    const glyphs = glyphRules.map(([, , code]) => String.fromCodePoint(parseInt(code, 16))).join('');
    const subset = await subsetFont(await readFile(join(directory, `${family}.woff2`)), glyphs, { targetFormat: 'woff2' });
    const asset = addAsset(`phosphor-${weight}.woff2`, subset);
    const baseRule = css.match(new RegExp(`\\.${selector}\\s*\\{[^}]+\\}`))[0];
    styles.push(`@font-face{font-family:"${family}";src:url("${asset}") format("woff2");font-display:swap}`,
      baseRule, ...glyphRules.map(([rule]) => `.${selector}.${rule}`));
  }
  return styles.join('\n');
}

export async function createSite() {
  const files = new Map();
  const addAsset = (filename, content) => {
    const dot = filename.lastIndexOf('.');
    const path = `assets/${filename.slice(0, dot)}.${digest(content)}${filename.slice(dot)}`;
    files.set(path, content);
    return `/${path}`;
  };
  const template = await readFile(join(source, 'index.html'), 'utf8');
  const scripts = new Map();
  const styles = [];
  let html = template.replace(/\s*<script data-entry="([a-z]+)">([\s\S]*?)<\/script>/g, (match, entry, code) => {
    if (!scripts.has(entry)) scripts.set(entry, []);
    scripts.get(entry).push(code);
    return '';
  }).replace(/\s*<style data-entry="app">([\s\S]*?)<\/style>/g, (match, css) => {
    styles.push(css);
    return '';
  });

  const scriptUrls = {};
  for (const [entry, blocks] of scripts) {
    const { code } = await transform(blocks.join('\n;\n'), { loader: 'js', minify: true, target: 'es2022' });
    scriptUrls[entry] = addAsset(`${entry}.js`, code);
  }
  const { core, ...routes } = scriptUrls;

  const fontDirectory = dirname(require.resolve('@fontsource-variable/plus-jakarta-sans/package.json'));
  const iconDirectory = resolve(dirname(require.resolve('@phosphor-icons/web/regular')), '../..');
  const fontSource = await readFile(join(fontDirectory, 'wght.css'), 'utf8');
  const fontCss = await Promise.all([...fontSource.matchAll(/@font-face\s*\{[^}]+\}/g)].map(async ([rule]) => {
    const [, filename] = rule.match(/url\(\.\/files\/([^\)]+)\)/);
    const fontUrl = addAsset(filename, await readFile(join(fontDirectory, 'files', filename)));
    return rule.replace(`./files/${filename}`, fontUrl).replace('Plus Jakarta Sans Variable', 'Plus Jakarta Sans');
  }));
  const icons = await iconAssets(template, addAsset, iconDirectory);
  const utilities = await postcss([tailwind({
    content: [{ raw: template, extension: 'html' }],
    darkMode: 'class',
    theme: { extend: { colors: { emerald: { 950: '#022c22' } } } }
  })]).process('@tailwind base; @tailwind components; @tailwind utilities;', { from: undefined });
  const cssSource = [...fontCss, icons, utilities.css, ...styles].join('\n');
  const { code: css } = await transform(cssSource, { loader: 'css', minify: true, target: ['chrome107', 'safari16'] });
  const stylesheet = addAsset('app.css', css);

  html = html.replace('</head>', `  <link rel="stylesheet" href="${stylesheet}">\n  <script id="route-assets" type="application/json">${JSON.stringify(routes)}</script>\n  <script src="${core}" defer></script>\n</head>`);
  files.set('index.html', html);
  for (const filename of ['manifest.json', 'icons/icon.svg']) files.set(filename, await readFile(join(source, filename)));
  files.set('third-party-licenses.txt', (await Promise.all([fontDirectory, iconDirectory].map((directory) => readFile(join(directory, 'LICENSE'), 'utf8')))).join('\n\n'));

  const precache = ['/index.html', '/manifest.json', '/icons/icon.svg', core, stylesheet,
    ...[...files.keys()].filter((path) => /(?:phosphor-|plus-jakarta-sans-latin-wght)/.test(path)).map((path) => `/${path}`)];
  const worker = await readFile(join(source, 'sw.js'), 'utf8');
  files.set('sw.js', worker.replace("'__APP_VERSION__'", JSON.stringify(digest(worker + html)))
    .replace("['__APP_SHELL__']", JSON.stringify(precache)));
  return files;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const files = await createSite();
  const output = join(root, 'dist');
  await rm(output, { recursive: true, force: true });
  for (const [filename, content] of files) {
    const target = join(output, filename);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  // Only API and dynamic manifest requests should invoke Pages Functions.
  await writeFile(join(output, '_routes.json'), JSON.stringify({ version: 1, include: ['/api', '/manifest'], exclude: [] }, null, 2));
}
