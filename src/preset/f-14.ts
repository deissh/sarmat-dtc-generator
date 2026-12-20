import { type Preset, sectors, threats, type Options } from './common.ts';
import { type Point, xy, ranked, simplify } from '../geometry.ts';
import { type Situation, rings, upper } from '../map.ts';

function tomcat(s: Situation, options: Options) {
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
    const visible = candidates.filter((p) => !p.friendly || options.friendlyPoints !== false);
    const chosen = ranked(visible, (p) => s.depth(p) * (p.friendly ? 3 : 1)).slice(0, 50 - linePoints);
    const additional_points = chosen.map((p) => ({ ...point(p), name: upper(p.key, 8) }));
    const enemy = chosen.filter((p) => !p.friendly).length;
    const NAV = [{ name: 'SARMAT', waypoints: [], lines, additional_points, route_as_line: false }];
    return {
        data: { cartridge_name: 'SARMAT', NAV },
        summary: {
            points: additional_points.length,
            lines: lines.length,
            details: {
                'Точки линий': linePoints,
                Секторы: sectors.length,
                'Точки противника': enemy,
                'Свои точки': chosen.length - enemy,
            },
        },
        stats: {
            lines: lines.length,
            linePoints,
            points: chosen.length,
            enemy,
            bullseye: 0,
        },
    };
}

export const f14: Preset = {
    name: 'F-14B(U)',
    model: 'Tomcat',
    options: {
        objectives: { label: 'Точки объектов' },
        threats,
        sectors,
        friendlyPoints: { label: 'Свои доп. точки' },
    },
    build: tomcat,
};
