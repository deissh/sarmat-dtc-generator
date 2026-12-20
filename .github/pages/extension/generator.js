// Only bundled Lua files are executed. Map data crosses the boundary as tables.
// Firefox uses browser.* for promises. Chromium exposes the same MV3 calls on chrome.*.
const extensionAPI = globalThis.browser ?? globalThis.chrome;
const clean = value => JSON.parse(JSON.stringify(value), (_, item) => item === null ? undefined : item);
const factory = new wasmoon.LuaFactory(extensionAPI.runtime.getURL('glue.wasm'));
const load = async name => {
    const response = await fetch(extensionAPI.runtime.getURL(name));
    if (!response.ok) throw Error(name);
    return response;
};
const terrain = load('terrain.gz').then(async response => {
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
    return new Uint16Array(await new Response(stream).arrayBuffer());
});
const scripts = load('lua.json').then(r => r.json());

async function generate(snapshot, type, spawn) {
    const [heights, source] = await Promise.all([terrain, scripts]);
    const {status, groups, side} = snapshot;
    const [lon, east, north] = status.theatre === 'Syria'
        ? [39, 282801, -3879866] : [33, -99517, -4998115];
    const projection = proj4(`+proj=tmerc +lon_0=${lon} +x_0=${east} +y_0=${north} +k=0.9996 +ellps=WGS84`);
    let missing = false;
    function coordinates(x, z) {
        const [lng, lat] = projection.inverse([z, x]);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw Error('Invalid coordinates');
        const u = Math.floor((lng + 180) / 360 * 65536) - 151 * 256;
        const v = Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) * 32768) - 91 * 256;
        const height = u >= 0 && u < 2816 && v >= 0 ? heights[v * 2816 + u] : undefined;
        if (height === undefined) missing = true;
        return {lat, lng, height: height ?? 0};
    }
    const lua = await factory.createEngine({enableProxy: false});
    try {
        lua.global.set('coordinates', coordinates);
        lua.global.set('map', groups.length ? clean(status) : clean({front: status.front, objectives: status.objectives}));
        lua.global.set('units', {groups: clean(groups)});
        lua.global.set('spawn', spawn || undefined);
        lua.global.set('terrain', status.theatre);
        lua.global.set('side', side);
        lua.global.set('defs', source.defs[side]);
        const entry = lua.doStringSync(`
            math.atan2 = math.atan
            local core = (function()
                ${source.core}
            end)()
            local module = (function()
                ${source[type]}
            end)()
            local config = (function()
                ${source.config}
            end)()
            core.readDefs = function(path) return defs[path] end
            local env = {
                terrain = terrain, spawn = spawn,
                getHeight = function(x, z) return coordinates(x, z).height end,
                toLatLon = function(x, z)
                    local p = coordinates(x, z)
                    return p.lat, p.lng
                end,
            }
            local files, errors = core.build(map, units, side, env, {module}, config.OPTIONS)
            assert(files[1], errors[1])
            return files[1]
        `);
        if (entry.type !== type || entry.content.terrain !== status.theatre) throw Error('Invalid cartridge');
        // Wasmoon maps empty tables to objects. The DCS JSON encoder uses arrays.
        const json = JSON.stringify({data: entry.content, name: '', type}, (_, value) =>
            typeof value === "number" ? Number(value.toPrecision(14)) :
            value && typeof value === 'object' && !Object.keys(value).length ? [] : value, 2);
        return {json, file: entry.file, stats: entry.stats, missing};
    } finally {
        lua.global.close();
    }
}
