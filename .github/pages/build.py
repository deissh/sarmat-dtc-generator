"""Build the static catalogue with the mod's Lua 5.1 code."""
import gzip
import io
import json
import math
import shutil
import time
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path
from urllib.request import Request, urlopen

from lupa.lua51 import LuaRuntime, lua_type
from PIL import Image
from pyproj import Proj

HERE = Path(__file__).resolve().parent
MOD = HERE.parents[1] / 'Scripts/SarmatDTC'
APACHE = 'AH-64D_BLK_II'
TYPES = ['F-16C_50', 'FA-18C_hornet', 'F-14BU', APACHE]
# DCS Transverse Mercator parameters from pydcs/dcs/terrain/*/projection.py.
MAPS = {'Syria': ('data', 39, 282801, -3879866),
        'Caucasus': ('k/data', 33, -99517, -4998115)}


def fetch(url):
    request = Request(url, headers={"Accept-Encoding": "gzip"})
    for attempt in range(2):
        try:
            with urlopen(request, timeout=8) as response:
                body = response.read()
                return gzip.decompress(body) if response.headers.get('Content-Encoding') == 'gzip' else body
        except (OSError, EOFError) as exc:
            if attempt:
                raise OSError(str(exc)) from exc
            time.sleep(1)


def unpack(value):
    if lua_type(value) != 'table':
        return value
    if all(isinstance(k, int) and 1 <= k <= len(value) for k in value):
        return [unpack(value[i]) for i in range(1, len(value) + 1)]
    return {str(k): unpack(v) for k, v in value.items()}


class Generator:
    def __init__(self, status, units):
        lua = self.lua = LuaRuntime(unpack_returned_tuples=True)
        self.core = lua.execute((MOD / 'SarmatDTC_core.lua').read_text())
        self.mods = {t: lua.execute((MOD / 'aircraft' / (t + '.lua')).read_text()) for t in TYPES}
        self.options = lua.execute((MOD / 'config.lua').read_text()).OPTIONS
        # Only the side-specific editor tables are static. Never use recorded positions.
        self.definitions = {}
        for side in ('blue', 'red'):
            snapshot = MOD / 'tests/fixtures/expected' / (side + '_nospawn.lua')
            data = {o.type: o.content for o in lua.execute(snapshot.read_text()).values()}
            self.definitions[side] = {
                'F-16C/DTC/MPD/ROE_defs.lua': data['F-16C_50'].MPD.ROE,
                'F-16C/DTC/ELINT/RWR/RWR_defs.lua': data['F-16C_50'].ELINT.RWR,
                'FA-18C/DTC/ALR67/RWR_defs.lua': data['FA-18C_hornet'].ALR67.RWR,
            }
        self.status = lua.table_from(status, recursive=True)
        self.units = lua.table_from(units, recursive=True)
        self.groups = len(self.core.situation(self.status, self.units, 'blue').groups)
        if not self.groups:
            # Keep the front and map objectives only. No inferred threats or patrol areas.
            self.status = lua.table(front=self.status.front, objectives=self.status.objectives)
            self.units = lua.table()

    def build(self, side, env, types=TYPES):
        self.core.readDefs = lambda path, name: self.definitions[side][path]
        modules = self.lua.table_from([self.mods[t] for t in types])
        files, errors, _ = self.core.build(self.status, self.units, side,
                                          self.lua.table_from(env, recursive=True), modules, self.options)
        if len(errors) or len(files) != len(types):
            raise ValueError(unpack(errors))
        return [files[i] for i in range(1, len(files) + 1)]


class Terrain:
    def __init__(self, name):
        _, lon, east, north = MAPS[name]
        self.proj = Proj(proj='tmerc', lon_0=lon, x_0=east, y_0=north, k=0.9996, ellps='WGS84')
        self.tiles = {}

    def coords(self, x, z):
        lon, lat = self.proj(z, x, inverse=True, errcheck=True)
        return lat, lon

    @lru_cache(maxsize=8192)
    def pixel(self, x, z):
        lat, lon = self.coords(x, z)
        u = int((lon + 180) / 360 * 262144)
        v = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) * 131072)
        return (u // 256, v // 256), (u % 256, v % 256)

    def height(self, x, z):
        key, pos = self.pixel(x, z)
        if key not in self.tiles:
            self.tiles[key] = None
        tile = self.tiles[key]
        if tile is None:
            return 0
        r, g, b = tile.getpixel(pos)
        return max(0, r * 256 + g + b / 256 - 32768)

    def load(self, key):
        x, y = key
        path = Path('tiles') / f'{x}-{y}.png'
        try:
            data = path.read_bytes() if path.exists() else fetch(
                f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/10/{x}/{y}.png')
            self.tiles[key] = Image.open(io.BytesIO(data)).convert('RGB')
            if not path.exists():
                path.parent.mkdir(exist_ok=True)
                path.write_bytes(data)
        except OSError as exc:
            print('Missing terrain tile', key, exc)


def generate(name, status, units, dest):
    stamp = status['syncedAt']
    if not isinstance(units, dict) or not isinstance(units.get('groups'), list) or not isinstance(
            units.get('syncedAt'), (int, float)) or not -300 <= time.time() - units['syncedAt'] <= 10800:
        units = {}
    if status['theatre'] != name or not -300 <= time.time() - stamp <= 10800:
        raise ValueError('Wrong theatre or stale snapshot')
    if len(status['front']) < 2 or not status['objectives']:
        raise ValueError('Incomplete snapshot')
    generator = Generator(status, units)
    terrain = Terrain(name)
    env = dict(terrain=name, getHeight=terrain.height, toLatLon=terrain.coords)
    if generator.groups:
        stamp = min(stamp, units['syncedAt'])
    info = dict(time=stamp, files=[], groups=generator.groups)
    jobs = []
    for side in ['blue', 'red']:
        jobs.append((side, None, TYPES))
        for base in sorted(status['objectives'], key=lambda o: o['name']):
            if base['owner'] == side and base['kind'] in ('Airfield', 'FARP', 'FOB'):
                jobs.append((side, base, [APACHE]))

    # Collect exactly the tiles queried by the modules, then fill elevations.
    for side, base, types in jobs:
        generator.build(side, dict(env, spawn=base), types)
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(terrain.load, list(terrain.tiles)))
    info['missing'] = sum(tile is None for tile in terrain.tiles.values())
    for i, (side, base, types) in enumerate(jobs):
        for entry in generator.build(side, dict(env, spawn=base), types):
            path = Path(name, str(stamp), str(i), entry.file)
            (dest / path).parent.mkdir(parents=True, exist_ok=True)
            dtc = dict(data=unpack(entry.content), name='', type=entry.type)
            (dest / path).write_text(json.dumps(dtc, allow_nan=False, indent=2))
            label = base['kind'] + ' · ' + base['name'] if base else ''
            info['files'].append(dict(side=side, type=entry.type, base=label, path=path.as_posix(),
                                      stats=unpack(entry.stats)))
    return info


def main():
    dest = Path('public')
    shutil.copytree(HERE / 'site', dest)
    catalogue = {}
    # Fetch all four feeds concurrently. Keep generation sequential to bound tile traffic.
    with ThreadPoolExecutor(4) as pool:
        feeds = {}
        for name, (folder, *_) in MAPS.items():
            url = f'https://baikalprimestudio.com/{folder}/'
            feeds[name] = (pool.submit(fetch, url + 'status.json'), pool.submit(fetch, url + 'units.json'))
        for name, (status_job, units_job) in feeds.items():
            try:
                status = json.loads(status_job.result())
                try:
                    units = json.loads(units_job.result())
                except (OSError, ValueError) as exc:
                    print(f'::warning::{name} using front and objectives only: {exc}')
                    units = {}
                catalogue[name] = generate(name, status, units, dest)
                print(name, len(catalogue[name]['files']), 'files')
            except (OSError, ValueError, KeyError, TypeError) as exc:
                print(f'::warning::{name} unavailable: {exc}')
    if not catalogue:
        raise RuntimeError('No maps available')
    (dest / 'catalogue.json').write_text(json.dumps(catalogue))


if __name__ == '__main__':
    main()
