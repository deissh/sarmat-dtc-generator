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

    def test_front_and_objectives_only(self):
        status = json.loads((MOD / 'tests/fixtures/status.json').read_text())
        for groups in [[], [dict(cat='ground', side='red', count=3)]]:
            generator = Generator(status, dict(groups=groups))
            self.assertEqual(generator.groups, 0)
            for side in ['red', 'blue']:
                with self.subTest(groups=groups, side=side):
                    files = generator.build(side, dict(terrain='Syria'))
                    stats = {o.type: unpack(o.stats) for o in files}
                    viper = stats['F-16C_50']
                    self.assertGreater(viper['front'], 1)
                    self.assertEqual(viper['points'], viper['front'])
                    self.assertGreater(viper['dest'], 0)
                    hornet = stats['FA-18C_hornet']
                    self.assertGreater(hornet['corridor'], 1)
                    self.assertGreater(hornet['gps'], 0)
                    self.assertEqual(hornet['flot'] + hornet['faor'] + hornet['cap'], 0)
                    for jet in [viper, hornet]:
                        self.assertEqual(jet['threats'] + jet['ownThreats'], 0)
                    self.assertEqual(stats['F-14BU']['lines'], 1)
                    self.assertGreater(stats['F-14BU']['points'], 0)
                    apache = stats['AH-64D_BLK_II']
                    self.assertGreater(apache['lines'], 0)
                    self.assertGreater(apache['ctrlm'], 0)
                    self.assertEqual(apache['tgt'], 0)
