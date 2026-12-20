import { type Preset, sectors, threats, type Options } from './common.ts';
import { type Point, xy, close, ranked, simplify } from '../geometry.ts';
import { type Situation, rings, upper } from '../map.ts';
import editor from '../editor.json' with { type: 'json' };

const layerOne = new Set([
    'PATRIOT',
    'HAWK',
    'NASAMS',
    'IRIS-T',
    'SA-10',
    'SA-11',
    'SA-6',
    'PANTSIR',
    'SA-15',
]);
function hornet(s: Situation, options: Options) {
    const line = (id: string, note: string, pts: Point[]) => ({
        id,
        note,
        num: 1,
        points: pts.map((p, i) => ({ ...xy(p), id: id + '_PT_' + (i + 1) })),
    });
    const corridor = line('CORR_1', 'FRONT', simplify(s.front, 14));
    const FLOT = s.blue
        ? [line('FLOT_1', 'BLUE SECTOR ' + s.blue.name, simplify(close(s.blue.ring), 7))]
        : [];
    const FAOR = s.red ? [line('FAOR_1', 'RED SECTOR ' + s.red.name, simplify(close(s.red.ring), 7))] : [];
    const { list, threats, ownThreats } = rings(s, 40, 10);
    const mez = list.map((t, i) => ({
        ...xy(t),
        num: i + 1,
        id: 'MEZ_THRTS_' + (i + 1),
        text: t.text,
        threat_type: t.name,
        threat_ring_radius: Math.round(t.range / 1852 / 0.01) / 100,
        threat_level: layerOne.has(t.key) ? 1 : 2,
    }));
    const z = s.tanker;
    const SA = {
        CORRIDORS: [corridor],
        Default_CORRIDORS_Point: 1,
        FAOR_FLOT: { FLOT, FAOR },
        ...(s.red && { Default_FAOR_Line: 1 }),
        ...(s.blue && { Default_FLOT_Line: 1 }),
        ...(z && {
            Default_CAP_Point: 1,
            CAP_PTS: [
                {
                    id: 'CAP_PTS_1',
                    num: 1,
                    ...xy(z),
                    note: upper('TANKER ' + z.name),
                    course: z.course,
                    length: z.length,
                    diameter: z.width,
                    turn_direction: 'Left',
                },
            ],
        }),
        mirror_MEZ_THRTS: false,
        MEZ_THRTS: mez,
        Default_MEZ_THRTS_Level: 1,
    };
    const objectives = s.objectives.filter((o) => !o.friendly || options.friendlyGPS !== false);
    const gps = ranked(objectives, (o) => s.depth(o) + (o.friendly ? 1e9 : 0))
        .slice(0, 200)
        .map((o, i) => ({
            ...xy(o),
            id: 'GPS_WYPT' + (i + 1),
            wypt_num: i + 1,
            alt: s.height(o),
            text: o.owner[0].toUpperCase() + ' ' + o.code,
            note: upper(o.owner + ' ' + o.label),
        }));
    const { alr67, friends } = editor[s.side];
    return {
        data: { SA, GPS_WYPT: gps, ALR67: alr67 },
        summary: {
            points: gps.length + mez.length + Number(!!z),
            lines: SA.CORRIDORS.length + FLOT.length + FAOR.length,
            details: {
                'Точки линий': [...SA.CORRIDORS, ...FLOT, ...FAOR].reduce(
                    (sum, line) => sum + line.points.length,
                    0,
                ),
                'Точки GPS': gps.length,
                'Позиции ПВО': mez.length,
                'Заправщик (CAP)': Number(!!z),
            },
        },
        stats: {
            corridor: corridor.points.length,
            flot: FLOT.length,
            faor: FAOR.length,
            cap: Number(!!z),
            threats,
            ownThreats,
            layer1: mez.filter((m) => m.threat_level === 1).length,
            gps: gps.length,
            rwrFriends: friends,
        },
    };
}

export const f18: Preset = {
    name: 'F/A-18C',
    model: 'Hornet',
    options: {
        objectives: { label: 'Точки GPS' },
        friendlyGPS: { label: 'Свои точки GPS', requires: 'objectives' },
        threats,
        sectors,
        tanker: { label: 'Орбита заправщика (CAP)', needsGroups: true },
    },
    build: hornet,
};
