"""Offline browser checks for the actual packaged popup. No access to a live pilot session."""
import json
import shutil
import time
import unittest
from zipfile import ZipFile

from playwright.sync_api import sync_playwright
from build import HERE, MOD, LuaRuntime, unpack


class Extension(unittest.TestCase):
    def test_chromium(self):
        self.check_popup('chromium')

    def test_firefox(self):
        self.check_popup('firefox')

    def check_popup(self, engine):
        fixtures = MOD / 'tests/fixtures'
        status = json.loads((fixtures / 'status.json').read_text())
        status['syncedAt'] = time.time()
        groups = json.loads((fixtures / 'units.json').read_text())['groups']
        with ZipFile(HERE / 'site/SarmatDTC.zip') as archive, sync_playwright() as pw:
            self.assertIsNone(archive.testzip())
            for path in (HERE / 'extension').iterdir():
                self.assertEqual(archive.read(path.name), path.read_bytes())
            manifest = json.loads(archive.read('manifest.json'))
            self.assertEqual(manifest['permissions'], ['activeTab', 'scripting'])
            browser = (pw.chromium.launch(executable_path=shutil.which('chromium'))
                       if engine == 'chromium' else pw.firefox.launch())
            page = browser.new_page(viewport={'width': 720, 'height': 600})
            mime = {'js': 'text/javascript', 'html': 'text/html', 'css': 'text/css', 'wasm': 'application/wasm'}

            def serve(route):
                url = route.request.url
                if url.startswith('https://extension.test/'):
                    name = url.split('/')[-1]
                    route.fulfill(body=archive.read(name), content_type=mime.get(name.split('.')[-1], 'application/octet-stream'),
                                  headers={'Content-Security-Policy': manifest['content_security_policy']['extension_pages']})
                elif url.startswith('https://baikalprimestudio.com/'):
                    route.fulfill(content_type='text/html', body='<html></html>')
                else:
                    route.abort()

            page.route('**/*', serve)
            namespace = 'browser' if engine == 'firefox' else 'chrome'
            page.add_init_script(f'window.{namespace} ??= {{}}; const api = window.{namespace};' + """
                api.runtime = {getURL: n => location.origin + '/' + n};
                api.tabs = {query: async () => [{id: 7, url: 'https://baikalprimestudio.com/map.html'}]};
                api.scripting = {executeScript: async ({target, world, func}) => {
                    if (target.tabId !== 7 || world !== 'MAIN' || func.name !== 'readMap') throw Error();
                    return [{result: window.fixture || {error: 'Sign in'}}];
                }};""")
            page.goto('https://extension.test/popup.html')
            self.assertTrue(page.is_disabled('#download'))
            for side in ['red', 'blue']:
                expected = LuaRuntime().execute((fixtures / 'expected' / (side + '_nospawn.lua')).read_text())
                page.evaluate('data => {window.fixture = data; return refresh()}', dict(side=side, groups=groups, status=status))
                self.assertEqual(page.inner_text('#code'), side.upper())
                self.assertTrue(page.is_enabled('#download'), page.inner_text('#status'))
                for ref in expected.values():
                    if not ref.content:
                        continue
                    result = page.evaluate('async type => generate(snapshot, type, null)', ref.type)
                    self.assertEqual(result['file'], ref.file)
                    self.assertEqual(result['stats'], unpack(ref.stats))
                    data = json.loads(result['json'])
                    self.assertEqual(data['type'], ref.type)
                    self.assertEqual(data['data']['terrain'], 'Syria')
                    self.assertFalse(result['missing'])
                    if ref.type == 'F-14BU':
                        point = data['data']['NAV'][0]['lines'][0]['points'][0]
                        self.assertTrue(30 < point['lat'] < 40 and 30 < point['lon'] < 45)
            page.evaluate('snapshot.groups = []; render()')
            with page.expect_download() as download:
                page.click('#download')
            dtc = json.loads(download.value.path().read_text())
            self.assertEqual(dtc['data']['MPD']['THREAT_PTS'], [])
            self.assertTrue(dtc['data']['MPD']['GEO_LINES'])
            self.assertTrue(dtc['data']['MPD']['DEST'])
            # Exercise the exact function injected into the official map, with mocked responses.
            script = page.evaluate('readMap.toString()')
            for prefix, name in [('', 'Syria'), ('/k', 'Caucasus')]:
                page.goto('https://baikalprimestudio.com' + prefix + '/map.html')
                page.evaluate('window.readMap = ' + script)
                page.evaluate("""([prefix, theatre]) => {
                    window.fetch = async path => new Response(JSON.stringify({
                        theatre, syncedAt: Date.now()/1000, front: [{},{}], objectives:[{}]
                    }), {status: path === prefix + '/data/status.json' ? 200 : 404});
                    window.PilotSession = {request: async () => new Response('', {status:401})};
                }""", [prefix, name])
                self.assertIn('error', page.evaluate('readMap()'))
                page.evaluate("""prefix => {
                    const unit = {cat:'ground',x:1,z:2,side:'red'};
                    window.PilotSession.request = async path => new Response(JSON.stringify({
                        ok:true, side:'blue', units:[unit, {...unit,foe:true}, {...unit,side:'blue'}]
                    }), {status: path === prefix + '/api/side_data' ? 200 : 404});
                }""", prefix)
                result = page.evaluate('readMap()')
                self.assertEqual(len(result['groups']), 2)
                self.assertEqual(result['side'], 'blue')
            browser.close()
