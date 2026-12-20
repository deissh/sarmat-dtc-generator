import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { build } from '../src/index.ts';

const fixture = (name) => JSON.parse(readFileSync(new URL('./fixtures/' + name + '.json', import.meta.url)));
const status = fixture('status');
const { groups } = fixture('units');
const coords = (x, z) => ({ lat: 35 + x / 111000, lng: 39 + z / 91000, height: 123.4 });
for (const [name, spawn] of Object.entries({
    blue_nospawn: null,
    red_nospawn: null,
    blue_taftanaz: { x: 103379, z: 83165 },
    red_hama: { x: 8419, z: 75521 },
})) {
    const side = name.split('_')[0];
    for (const [type, ref] of Object.entries(fixture(name))) {
        test(name + ' ' + type, () => {
            const result = build({ status, groups, side }, type, coords, spawn);
            assert.equal(result.file, ref.file);
            assert.deepEqual(result.stats, ref.stats);
            assert.deepEqual(JSON.parse(result.json), { name: '', type, data: ref.content });
        });
    }
}

const ground = { cat: 'ground', type: 'BMP-2', count: 3, x: 100, z: 100, side: 'blue' };
const minimal = {
    theatre: 'Caucasus',
    front: [
        { x: 0, z: 0 },
        { x: 0, z: 2000 },
    ],
    objectives: [{ x: 400, z: 300, kind: 'FARP', owner: 'red', name: '1-1' }],
    strong: [{ x: 200, z: 400, kind: 'SAM', side: 'red', name: 'SAM Buk' }],
    live: { flights: [{ x: 500, z: 1600, side: 'blue', what: 'Tanker', name: 'Texaco' }] },
};
function generate(type, groups, status = minimal) {
    const result = build({ side: 'blue', status, groups }, type, coords);
    return { stats: result.stats, data: JSON.parse(result.json).data };
}
test('Without usable ground positions only the front and objective points remain', () => {
    for (const type of Object.keys(fixture('blue_nospawn'))) {
        const { stats, data } = generate(type, [
            { ...ground, x: null },
            { ...ground, cat: 'ship' },
        ]);
        assert.equal(data.terrain, 'Caucasus');
        assert.equal(stats.threats ?? stats.tgt ?? 0, 0);
        assert.equal(stats.dest ?? stats.gps ?? stats.ctrlm ?? stats.points, 1);
        assert.equal(
            stats.front ?? stats.corridor ?? stats.linePoints ?? stats.lines,
            type === 'AH-64D_BLK_II' ? 1 : 2,
        );
        assert.equal(stats.cap ?? stats.tanker ?? 0, 0);
    }
});
test('Visible threats and support flights use aircraft-specific layers and units', () => {
    const jet = generate('F-16C_50', [ground]);
    assert.equal(jet.stats.tanker, 5);
    assert.equal(jet.data.MPD.DEST[0].text, 'TNK');
    assert.equal(jet.data.MPD.THREAT_PTS[0].radius, 50000);
    const hornet = generate('FA-18C_hornet', [ground]);
    assert.equal(hornet.data.SA.CAP_PTS[0].course, 90);
    assert.equal(hornet.data.SA.MEZ_THRTS[0].threat_ring_radius, 27);
    const hidden = { ...minimal, strong: [{ ...minimal.strong[0], fog: 'blue' }] };
    assert.equal(generate('F-16C_50', [ground], hidden).stats.threats, 0);
});
test('Apache merges nearby groups and labels a single target for a covered site', () => {
    const enemy = { ...ground, side: 'red', type: 'Buk', count: 1 };
    const { data, stats } = generate('AH-64D_BLK_II', [ground, { ...ground, z: 101 }, enemy]);
    assert.equal(stats.tgt, 1);
    assert.equal(stats.merged, 1);
    assert.equal(data.NAV.Mission_1.Points.TGT.POINTS[0].text, 'T01');
    assert(data.NAV.Mission_1.Points.CTRLM.POINTS.some((p) => p.text === '6'));
});
test('Invalid aircraft, coalition and incomplete front are rejected', () => {
    assert.throws(() => generate('unknown', []));
    assert.throws(() => build({ side: 'invalid', status, groups }, 'F-14BU', coords));
    assert.throws(() => generate('F-14BU', [], { ...minimal, front: [] }));
});
