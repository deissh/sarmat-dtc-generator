import type { Values, Sections } from './settings.ts';
import type { Point } from '../geometry.ts';
import type { Situation } from '../map.ts';

type Layer =
    'objectives' | 'threats' | 'sectors' | 'tanker' | 'awacs' | 'friendlyGPS' | 'friendlyPoints' | 'units';
export type Options = Partial<Record<Layer, boolean>> & {
    advanced?: boolean;
    waypoints?: boolean;
    settings?: Values;
};
type Toggle = { label: string; needsGroups?: boolean; requires?: Layer };

export interface Preset {
    name: string;
    model: string;
    options: Partial<Record<Layer, Toggle>>;
    app: string;
    json?: boolean;
    firstWaypoint?: number;
    waypointSource?: (s: Situation, settings: Values) => (Point & { name: string })[];
    settings: Sections;
    description?: string;
    omit?: Layer[];
    base?: boolean;
    build: (
        s: Situation,
        options: Options,
        spawn?: Point,
    ) => {
        data: object;
        route?: (Point & { name: string })[];
        // Standalone points exclude line vertices, which may be shared between lines.
        summary: { points: number; lines: number; details: Record<string, number> };
        stats: Record<string, number>;
    };
}

export const threats = { label: 'Позиции ПВО', needsGroups: true };
export const sectors = { label: 'Границы секторов', needsGroups: true };

// Filter before applying module limits. Preserve all groups for objective scoring.
export function selectLayers(s: Situation, options: Options) {
    return {
        ...s,
        objectives: options.objectives === false ? [] : s.objectives,
        farps: options.objectives === false ? [] : s.farps,
        red: options.sectors === false ? undefined : s.red,
        blue: options.sectors === false ? undefined : s.blue,
        tanker: options.tanker === false ? undefined : s.tanker,
        awacs: options.awacs === false ? undefined : s.awacs,
        airDefence: options.threats === false ? [] : s.airDefence,
        sites: options.threats === false ? [] : s.sites,
    };
}
