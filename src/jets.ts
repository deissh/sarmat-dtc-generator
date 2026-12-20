import { type Point, xy, equal, close, ranked, simplify, distance } from './geometry.ts';
import { type Sector, type Situation, rings, upper } from './map.ts';
import editor from './editor.json' with { type: 'json' };
import catalog from './catalog.json' with { type: 'json' };

// The Viper has one shared pool of 25 points for all four line layers.
// Start both rings at their common edge so the shared vertices occupy one slot.
function sectorPath(red?: Sector, blue?: Sector) {
    const layer = (ring: Point[], mask: number) => ring.map((p) => ({ p, mask }));
    if (red && blue) {
        const r = red.ring,
            b = blue.ring;
        for (let i = 0; i < r.length; i++) {
            const j = b.findIndex((p) => equal(p, r[i]));
            if (j < 0) continue;
            const next = r[(i + 1) % r.length];
            const step = equal(next, b[(j + 1) % b.length])
                ? 1
                : equal(next, b[(j + b.length - 1) % b.length])
                  ? -1
                  : 0;
            if (!step) continue;
            const rest = (ring: Point[], start: number, direction: number) =>
                ring.map((_, k) => ring[(start + k * direction + ring.length) % ring.length]).slice(2);
            return [
                ...layer([r[i], next], 6),
                ...layer(rest(r, i, 1), 2),
                ...layer(rest(b, j, step), 4),
                ...layer([r[i]], 6),
            ];
        }
    }
    return [...layer(red ? close(red.ring) : [], 2), ...layer(blue ? close(blue.ring) : [], 4)];
}

export function viper(s: Situation) {
    const { roe, elint } = editor[s.side];
    let sectors = sectorPath(s.red, s.blue);
    let tanker = s.tanker ? close(s.tanker.corners) : [];
    if (tanker.length + sectors.length > 23) tanker = [];
    if (sectors.length > 23) sectors = [];
    const front = simplify(s.front, 25 - tanker.length - sectors.length);
    const geo = (p: Point, mask: number, note: string) => ({
        ...xy(p),
        alt: s.height(p),
        note,
        L1: !!(mask & 1),
        L2: !!(mask & 2),
        L3: !!(mask & 4),
        L4: !!(mask & 8),
    });
    const lines = [
        ...front.map((p) => geo(p, 1, 'FRONT')),
        ...sectors.map(({ p, mask }) =>
            geo(
                p,
                mask,
                mask === 6
                    ? 'SECTOR EDGE'
                    : mask === 2
                      ? 'RED SECTOR ' + s.red?.name
                      : 'BLUE SECTOR ' + s.blue?.name,
            ),
        ),
        ...tanker.map((p) => geo(p, 8, 'TANKER PATROL')),
    ].map((p, i) => ({ ...p, id: 'GEO_LINES' + (31 + i), number: i + 1 }));

    const destinations = new Map<Point, { text: string; note: string }>();
    function add(p: Point, text: string, note: string) {
        if (destinations.size < 19 && !destinations.has(p)) destinations.set(p, { text, note: upper(note) });
    }
    if (s.awacs) add(s.awacs, 'AWC', 'OWN AWACS ' + s.awacs.name);
    if (s.tanker) add(s.tanker, 'TNK', 'TANKER PATROL ' + s.tanker.name);
    const objects = ranked(s.objectives, s.depth);
    for (const o of objects) if (!o.friendly && o.main) add(o, o.code, 'ENEMY MAIN AF ' + o.name);
    for (const o of objects) if (!o.friendly && s.depth(o) <= 70000) add(o, o.code, 'ENEMY ' + o.label);
    for (const o of objects) {
        if (o.friendly && s.groups.some((g) => !g.friendly && distance(g, o) <= 10000))
            add(o, o.code, 'OWN ' + o.label);
    }
    const dest = [...destinations].map(([p, label], i) => ({
        ...xy(p),
        ...label,
        alt: s.height(p),
        id: 'DEST' + (82 + i),
        number: i + 1,
    }));
    const { list, threats, ownThreats } = rings(s, 15, 5);
    const ids: Record<string, number> = catalog.viperIds;
    const points = list.map((t, i) => ({
        ...xy(t),
        id: 'THREAT_PTS' + (56 + i),
        number: i + 1,
        threatName: t.name,
        def_num: ids[t.name] ?? 1,
        radius: t.range,
        alt: t.alt,
        elev: s.height(t),
        text: t.text,
        ring: true,
    }));
    const MPD = {
        terrain: s.terrain,
        mirror_GEO_LINES: false,
        GEO_LINES: lines,
        ROE: roe,
        ...(dest.length && { mirror_DEST: false, DEST: dest }),
        mirror_THREAT_PTS: false,
        THREAT_PTS: points,
    };
    const COLR = {
        HSDHAD_GeographicLine1: 1,
        HSDHAD_GeographicLine2: 2,
        HSDHAD_GeographicLine3: 7,
        HSDHAD_GeographicLine4: 3,
    };
    return {
        data: { MPD, COLR, ELINT: elint },
        stats: {
            points: lines.length,
            front: front.length,
            sectors: sectors.length,
            tanker: tanker.length,
            dest: dest.length,
            threats,
            ownThreats,
            roe: 1,
            rwr: 1,
        },
    };
}

const layerOne = new Set(['PATRIOT', 'HAWK', 'NASAMS', 'IRIS-T', 'SA-10', 'SA-11', 'SA-6', 'PANTSIR', 'SA-15']);
export function hornet(s: Situation) {
    const line = (id: string, note: string, pts: Point[]) => ({
        id,
        note,
        num: 1,
        points: pts.map((p, i) => ({ ...xy(p), id: id + '_PT_' + (i + 1) })),
    });
    const corridor = line('CORR_1', 'FRONT', simplify(s.front, 14));
    const FLOT = s.blue ? [line('FLOT_1', 'BLUE SECTOR ' + s.blue.name, simplify(close(s.blue.ring), 7))] : [];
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
    const gps = ranked(s.objectives, (o) => s.depth(o) + (o.friendly ? 1e9 : 0))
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

export function tomcat(s: Situation) {
    function point(p: Point) {
        const { lat, lng, height } = s.coords(p.x, p.z);
        return { ...xy(p), lat, lon: lng, elev: Math.round(Math.round(height) * 3.28084) };
    }
    const sectors = [s.red, s.blue].flatMap((sec) =>
        sec ? [{ closed: true, points: simplify(sec.ring, 8).map(point) }] : [],
    );
    const refs = sectors.reduce((n, l) => n + l.points.length, 0);
    const front = simplify(s.front, Math.min(9, 20 - refs)).map(point);
    const lines = [{ closed: false, points: front }, ...sectors];
    const linePoints = refs + front.length;
    const candidates = [...s.objectives.map((o) => ({ ...o, key: o.code })), ...rings(s, 100, 50, 50).list];
    const chosen = ranked(candidates, (p) => s.depth(p) * (p.friendly ? 3 : 1)).slice(0, 50 - linePoints);
    const additional_points = chosen.map((p) => ({ ...point(p), name: upper(p.key, 8) }));
    const NAV = [{ name: 'SARMAT', waypoints: [], lines, additional_points, route_as_line: false }];
    return {
        data: { cartridge_name: 'SARMAT', NAV },
        stats: {
            lines: lines.length,
            linePoints,
            points: chosen.length,
            enemy: chosen.filter((p) => !p.friendly).length,
            bullseye: 0,
        },
    };
}
