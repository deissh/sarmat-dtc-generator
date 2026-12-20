export interface Point {
    x: number;
    z: number;
}
export const valid = (p: Point) => Number.isFinite(p?.x) && Number.isFinite(p?.z);
export const equal = (a: Point, b: Point) => a.x === b.x && a.z === b.z;
export const distance = (a: Point, b: Point) => Math.sqrt((a.x - b.x) ** 2 + (a.z - b.z) ** 2);
export const close = (ring: Point[]) => [...ring, ring[0]];
export const xy = (p: Point) => ({ x: Math.round(p.x / 0.1) / 10, y: Math.round(p.z / 0.1) / 10 });

export function ranked<T>(list: T[], score: (p: T) => number) {
    return list
        .map((p) => ({ p, score: score(p) }))
        .sort((a, b) => a.score - b.score)
        .map((e) => e.p);
}

export function segment(p: Point, a: Point, b: Point) {
    const dx = b.x - a.x,
        dz = b.z - a.z;
    const length2 = dx * dx + dz * dz;
    if (!length2) return distance(p, a);
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / length2));
    return distance(p, { x: a.x + t * dx, z: a.z + t * dz });
}

export function toLine(p: Point, line: Point[]) {
    if (line.length < 2) return line.length ? distance(p, line[0]) : 0;
    let d = Infinity;
    for (let i = 1; i < line.length; i++) d = Math.min(d, segment(p, line[i - 1], line[i]));
    return d;
}

export function inside(p: Point, ring: Point[]) {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i],
            b = ring[j];
        if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) hit = !hit;
    }
    return hit;
}

// Split the segment with the greatest remaining error until the DTC point budget is full.
export function simplify(line: Point[], limit: number) {
    if (line.length <= limit) return line;
    const indices = [0, line.length - 1];
    while (indices.length < limit) {
        let error = -1,
            index = 0,
            insert = 0;
        for (let j = 1; j < indices.length; j++) {
            const a = indices[j - 1],
                b = indices[j];
            for (let i = a + 1; i < b; i++) {
                const d = segment(line[i], line[a], line[b]);
                if (d > error) {
                    error = d;
                    index = i;
                    insert = j;
                }
            }
        }
        indices.splice(insert, 0, index);
    }
    return indices.map((i) => line[i]);
}
