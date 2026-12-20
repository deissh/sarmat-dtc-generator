// Exercise the shipped popup and download in both engines with offline map responses.
import { chromium, firefox } from 'playwright';
import { unzipSync } from 'fflate';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const archive = unzipSync(readFileSync('site/SarmatDTC.zip'));
const manifest = JSON.parse(Buffer.from(archive['manifest.json']));
assert.deepEqual(manifest.permissions, ['activeTab', 'scripting']);
assert(!Object.keys(archive).some((name) => /wasmoon|\.wasm|lua/i.test(name)));
const fixture = (name) => JSON.parse(readFileSync('tests/fixtures/' + name + '.json'));
const status = fixture('status');
status.syncedAt = Date.now() / 1000;
const { groups } = fixture('units');
const mime = {
    html: 'text/html',
    js: 'text/javascript',
    css: 'text/css',
    png: 'image/png',
    svg: 'image/svg+xml',
    woff: 'font/woff',
};
for (const engine of [chromium, firefox]) {
    const browser = await engine.launch({
        executablePath: process.env[engine.name().toUpperCase() + '_PATH'],
    });
    try {
        const page = await browser.newPage({ viewport: { width: 720, height: 600 } });
        await page.route('**/*', (route) => {
            const { origin, pathname } = new URL(route.request().url());
            if (origin === 'https://baikalprimestudio.com')
                return route.fulfill({ contentType: 'text/html', body: '<html></html>' });
            const name = pathname.slice(1);
            if (origin !== 'https://extension.test' || !archive[name]) return route.abort();
            return route.fulfill({
                body: Buffer.from(archive[name]),
                contentType: mime[name.split('.').pop()] ?? 'application/octet-stream',
                headers: { 'Content-Security-Policy': manifest.content_security_policy.extension_pages },
            });
        });
        await page.addInitScript(
            (namespace) => {
                const api = (window[namespace] ??= {});
                api.runtime = { getURL: (name) => location.origin + '/' + name };
                api.tabs = { query: async () => [{ id: 7, url: 'https://baikalprimestudio.com/map.html' }] };
                api.scripting = {
                    executeScript: async ({ target, world, func }) => {
                        if (world !== 'MAIN' || target.tabId !== 7 || func.name !== 'readMap') throw Error();
                        return [{ result: window.fixture ?? { error: 'Sign in' } }];
                    },
                };
            },
            engine === firefox ? 'browser' : 'chrome',
        );
        await page.goto('https://extension.test/popup.html');
        assert(await page.isDisabled('#download'));
        const tabs = page.getByRole('tab');
        assert.equal(await tabs.count(), 4);
        assert.equal(await tabs.locator('img').count(), 0);
        await tabs.first().press('ArrowLeft');
        assert.equal(await page.getByRole('tab', { selected: true }).innerText(), 'AH-64D Apache');
        await tabs.last().press('ArrowRight');
        assert.equal(await page.getByRole('tabpanel').getAttribute('aria-labelledby'), 'tab-F-16C_50');
        await tabs.first().press('End');
        await tabs.last().press('Home');
        assert(await tabs.first().evaluate(tab => tab === document.activeElement));
        for (const side of ['blue', 'red']) {
            await page.evaluate(
                (data) => {
                    window.fixture = data;
                    return refresh();
                },
                { status, groups, side },
            );
            assert.equal(await page.innerText('#code'), side.toUpperCase());
            await page.click('[role=tab][value="AH-64D_BLK_II"]');
            assert(await page.isVisible('#base'));
            await page.waitForSelector('#download:enabled');
            assert(await page.evaluate(() => document.body.offsetHeight <= 600));
            await page.click('[role=tab][value="F-16C_50"]');
            assert(await page.isHidden('#base'));
            await page.waitForSelector('#download:enabled');
            for (const [type, ref] of Object.entries(fixture(side + '_nospawn'))) {
                const result = await page.evaluate((type) => generate(snapshot, type, null), type);
                assert.equal(result.file, ref.file);
                assert.deepEqual(result.stats, ref.stats);
                assert.equal(result.missing, false);
                const { data } = JSON.parse(result.json);
                assert.equal(data.type, type);
                assert.equal(data.terrain, 'Syria');
                if (type === 'F-14BU') {
                    const p = data.NAV[0].lines[0].points[0];
                    assert(p.lat > 30 && p.lat < 40 && p.lon > 30 && p.lon < 45);
                }
            }
        }
        // Exercise saved overrides, dependencies and the actual downloaded files.
        async function downloadData() {
            const [file] = await Promise.all([page.waitForEvent('download'), page.click('#download')]);
            return JSON.parse(readFileSync(await file.path())).data;
        }
        await page.uncheck('[name=threats]');
        const viper = (await downloadData()).MPD;
        assert.deepEqual(viper.THREAT_PTS, []);
        const counters = page.locator('#stats dd');
        assert.equal(await counters.first().innerText(), String(viper.DEST.length));
        assert.equal(await counters.nth(2).innerText(), String(viper.GEO_LINES.length));
        await page.click('[role=tab][value="FA-18C_hornet"]');
        assert(await page.isChecked('[name=threats]'));
        await page.uncheck('[name=objectives]');
        assert(await page.isDisabled('[name=friendlyGPS]'));
        assert.deepEqual((await downloadData()).GPS_WYPT, []);
        await page.click('[role=tab][value="F-14BU"]');
        await page.uncheck('[name=sectors]');
        assert.equal((await downloadData()).NAV[0].lines.length, 1);
        assert.equal(await counters.nth(1).innerText(), '1');
        await page.click('[role=tab][value="AH-64D_BLK_II"]');
        await page.selectOption('#base', { index: 1 });
        await page.uncheck('[name=units]');
        await page.uncheck('[name=objectives]');
        assert.deepEqual((await downloadData()).NAV.Mission_1.Points.CTRLM.POINTS, []);
        await page.click('#reset');
        assert.equal(await page.inputValue('#base'), '');
        await page.reload();
        assert.equal(await counters.count(), 0);
        assert(await page.isVisible('[role=tab][aria-selected=true][value="AH-64D_BLK_II"]'));
        assert(await page.isDisabled('#download'));
        await page.click('[role=tab][value="F-16C_50"]');
        assert(!(await page.isChecked('[name=threats]')));
        await page.click('#reset');
        assert(await page.isChecked('[name=threats]'));
        await page.evaluate(
            (data) => {
                window.fixture = data;
                return refresh();
            },
            { status, groups: [], side: 'blue' },
        );
        assert(await page.isDisabled('[name=threats]'));
        assert(await page.isEnabled('[name=objectives]'));
        const [download] = await Promise.all([page.waitForEvent('download'), page.click('#download')]);
        const { data } = JSON.parse(readFileSync(await download.path()));
        assert.deepEqual(data.MPD.THREAT_PTS, []);
        assert(data.MPD.GEO_LINES.length && data.MPD.DEST.length);

        // Use the actual injected function against both map paths.
        const script = await page.evaluate(() => readMap.toString());
        for (const [prefix, theatre] of [
            ['', 'Syria'],
            ['/k', 'Caucasus'],
        ]) {
            await page.goto('https://baikalprimestudio.com' + prefix + '/map.html');
            await page.evaluate('window.readMap = ' + script);
            await page.evaluate(
                ({ prefix, theatre }) => {
                    window.fetch = async (path) =>
                        Response.json(
                            { theatre, syncedAt: Date.now() / 1000, front: [{}, {}], objectives: [{}] },
                            { status: path === prefix + '/data/status.json' ? 200 : 404 },
                        );
                    window.PilotSession = { request: async () => new Response('', { status: 401 }) };
                },
                { prefix, theatre },
            );
            assert((await page.evaluate(() => readMap())).error);
            const result = await page.evaluate((prefix) => {
                const unit = { cat: 'ground', x: 1, z: 2, side: 'red' };
                window.PilotSession.request = async (path) =>
                    Response.json(
                        {
                            ok: true,
                            side: 'blue',
                            units: [unit, { ...unit, foe: true }, { ...unit, side: 'blue' }],
                        },
                        { status: path === prefix + '/api/side_data' ? 200 : 404 },
                    );
                return readMap();
            }, prefix);
            assert.equal(result.groups.length, 2);
            assert.equal(result.side, 'blue');
        }
        console.log(engine.name(), browser.version(), 'passed');
    } finally {
        await browser.close();
    }
}
