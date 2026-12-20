"""Package the offline extension. No pilot data or mission snapshots in the archive."""
import gzip
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen
from zipfile import ZIP_DEFLATED, ZipFile

from lupa.lua51 import LuaRuntime, lua_type
from PIL import Image

HERE = Path(__file__).resolve().parent
MOD = HERE.parents[1] / 'Scripts/SarmatDTC'
TYPES = ['F-16C_50', 'FA-18C_hornet', 'F-14BU', 'AH-64D_BLK_II']


def unpack(value):
    if lua_type(value) != 'table':
        return value
    if all(isinstance(k, int) and 1 <= k <= len(value) for k in value):
        return [unpack(value[i]) for i in range(1, len(value) + 1)]
    return {str(k): unpack(v) for k, v in value.items()}


def source():
    lua = LuaRuntime()
    defs = {}
    for side in ['red', 'blue']:
        snapshot = MOD / 'tests/fixtures/expected' / (side + '_nospawn.lua')
        data = {o.type: o.content for o in lua.execute(snapshot.read_text()).values()}
        defs[side] = {
            'F-16C/DTC/MPD/ROE_defs.lua': unpack(data['F-16C_50'].MPD.ROE),
            'F-16C/DTC/ELINT/RWR/RWR_defs.lua': unpack(data['F-16C_50'].ELINT.RWR),
            'FA-18C/DTC/ALR67/RWR_defs.lua': unpack(data['FA-18C_hornet'].ALR67.RWR),
        }
    files = {t: (MOD / 'aircraft' / (t + '.lua')).read_text() for t in TYPES}
    return json.dumps(dict(files, defs=defs, core=(MOD / 'SarmatDTC_core.lua').read_text(),
                           config=(MOD / 'config.lua').read_text()))


def tile(key):
    x, y = key
    path = HERE / 'tiles' / f'{x}-{y}.png'
    if not path.exists():
        url = f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/8/{x}/{y}.png'
        with urlopen(url, timeout=25) as response:
            path.write_bytes(response.read())
    with Image.open(path) as image:
        return key, image.convert('RGB')


def terrain():
    # Mapzen Terrarium z8. Match the tile origin in generator.js.
    (HERE / 'tiles').mkdir(exist_ok=True)
    grid = Image.new('RGB', (11 * 256, 16 * 256))
    keys = [(x, y) for x in range(151, 162) for y in range(91, 107)]
    with ThreadPoolExecutor(8) as pool:
        for (x, y), image in pool.map(tile, keys):
            grid.paste(image, ((x - 151) * 256, (y - 91) * 256))
    # Round to metres above sea level, little endian.
    import numpy as np
    pixels = np.asarray(grid).astype('int32')
    metres = pixels[:, :, 0] * 256 + pixels[:, :, 1] - 32768 + (pixels[:, :, 2] >= 128)
    return gzip.compress(metres.clip(min=0).astype('<u2').tobytes(), compresslevel=5, mtime=0)


if __name__ == '__main__':
    (HERE / 'site').mkdir(exist_ok=True)
    with ZipFile(HERE / 'site/SarmatDTC.zip', 'w', ZIP_DEFLATED) as archive:
        for path in sorted((HERE / 'extension').iterdir()):
            archive.write(path, path.name)
        for package, file in [('wasmoon', 'dist/index.js'), ('wasmoon', 'dist/glue.wasm'),
                              ('wasmoon', 'LICENSE'), ('proj4', 'dist/proj4.js'), ('proj4', 'LICENSE.md')]:
            name = Path(file).name
            if name.startswith('LICENSE'):
                name += '-' + package
            archive.write(HERE / 'node_modules' / package / file, 'wasmoon.js' if name == 'index.js' else name)
        archive.writestr('lua.json', source())
        archive.writestr('terrain.gz', terrain())
