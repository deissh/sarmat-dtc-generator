import json
import unittest

from build import Generator, MOD, Terrain, unpack


class Regression(unittest.TestCase):
    def test_snapshots(self):
        fixtures = MOD / 'tests/fixtures'
        generator = Generator(*(json.loads((fixtures / file).read_text())
                                for file in ['status.json', 'units.json']))
        for case, spawn in [('blue_nospawn', None), ('red_nospawn', None),
                            ('blue_taftanaz', dict(x=103379, z=83165, name='Taftanaz')),
                            ('red_hama', dict(x=8419, z=75521, name='Hama'))]:
            env = dict(terrain='Syria', spawn=spawn, getHeight=lambda x, z: 123.4,
                       toLatLon=lambda x, z: (35 + x / 111000, 39 + z / 91000))
            expected = generator.lua.execute((fixtures / 'expected' / (case + '.lua')).read_text())
            files = generator.build(case.split('_')[0], env)
            for entry in files:
                with self.subTest(case=case, aircraft=entry.type):
                    ref = next(o for o in expected.values() if o.type == entry.type)
                    self.assertEqual(entry.file, ref.file)
                    self.assertEqual(generator.core.toLua(entry.content), generator.core.toLua(ref.content))
                    self.assertEqual(unpack(entry.stats), unpack(ref.stats))

    def test_projection(self):
        for name, x, z, lat, lon in [('Syria', 103379, 83165, 35.97, 36.78),
                                     ('Caucasus', -355000, 618000, 41.61, 41.60)]:
            a, b = Terrain(name).coords(x, z)
            self.assertAlmostEqual(a, lat, delta=.04)
            self.assertAlmostEqual(b, lon, delta=.04)
