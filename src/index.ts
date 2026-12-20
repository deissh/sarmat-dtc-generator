import { type Point } from './geometry.ts';
import { type Coordinates, type Snapshot, situation } from './map.ts';
import { selectLayers, type Options } from './preset/common.ts';
import { f16 } from './preset/f-16.ts';
import { f18 } from './preset/f-18.ts';
import { f14 } from './preset/f-14.ts';
import { ah64 } from './preset/ah-64.ts';

export const presets = { 'F-16C_50': f16, 'FA-18C_hornet': f18, 'F-14BU': f14, 'AH-64D_BLK_II': ah64 };

export function build(
    snapshot: Snapshot,
    type: keyof typeof presets,
    coords: Coordinates,
    spawn?: Point,
    options: Options = {},
) {
    if (!Object.hasOwn(presets, type)) throw Error('Unsupported aircraft');
    const s = selectLayers(situation(snapshot, coords), options);
    const { data, stats, summary } = presets[type].build(s, options, spawn);
    const content = { type, name: 'SARMAT', terrain: s.terrain, ...data };
    const json = JSON.stringify(
        { data: content, name: '', type },
        (_, v) => {
            if (typeof v !== 'number') return v;
            if (!Number.isFinite(v)) throw Error('Invalid DTC number');
            return Number(v.toPrecision(14));
        },
        2,
    );
    return { file: 'SARMAT_' + type + '.dtc', json, stats, summary };
}
