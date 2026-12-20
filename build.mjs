import { build } from 'esbuild';
import { zipSync } from 'fflate';
import { readFile, readdir, writeFile } from 'node:fs/promises';

const { outputFiles } = await build({
    entryPoints: ['src/index.ts'],
    target: ['chrome109', 'firefox128'],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'DTC',
});
const files = {};
// Ship the same offline theme in the extension and on Pages.
const theme = 'node_modules/98.css/';
const assets = {
    '98.css': 'dist/98.css',
    'checkmark.svg': 'icon/checkmark.svg',
    'LICENSE-98.txt': 'LICENSE',
};
for (const file of (await readdir(theme + 'dist')).sort()) {
    if (/^ms_sans_serif(_bold)?\.woff2?$/.test(file)) assets[file] = 'dist/' + file;
}
for (const [name, source] of Object.entries(assets)) {
    const path = 'win95/' + name;
    files[path] = await readFile(theme + source);
    await writeFile('site/' + path, files[path]);
}
for (const name of (await readdir('extension')).sort()) {
    files[name] = await readFile('extension/' + name);
}
for (const name of ['disk.svg', 'ui.css']) {
    files['win95/' + name] = await readFile('site/win95/' + name);
}
files['dtc.js'] = outputFiles[0].contents;
files['config-parser.js'] = await readFile('node_modules/luaparse/luaparse.js');
files['LICENSE-config-parser.txt'] = await readFile('node_modules/luaparse/LICENSE');
files['proj4.js'] = await readFile('node_modules/proj4/dist/proj4.js');
files['LICENSE-proj4.md'] = await readFile('node_modules/proj4/LICENSE.md');
files['terrain.gz'] = [await readFile('assets/terrain.gz'), { level: 0 }];
const archive = zipSync(files, { level: 6, mtime: new Date(2000, 0, 1) });
await writeFile('site/SarmatDTC.zip', archive);
console.log('Packaged SARMAT DTC', JSON.parse(files['manifest.json']).version, archive.length, 'bytes');
