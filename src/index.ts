import { type Point } from './geometry.ts';
import { type Coordinates, type Snapshot, situation } from './map.ts';
import { tomcat, viper, hornet } from './jets.ts';
import { apache } from './apache.ts';

const builders = { 'F-16C_50': viper, 'FA-18C_hornet': hornet, 'F-14BU': tomcat, 'AH-64D_BLK_II': apache };

export function build(snapshot: Snapshot, type: keyof typeof builders, coords: Coordinates, spawn?: Point) {
    if (!Object.hasOwn(builders, type)) throw Error('Unsupported aircraft');
    const s = situation(snapshot, coords);
    const { data, stats } = builders[type](s, spawn);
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
    return { file: 'SARMAT_' + type + '.dtc', json, stats };
}
