const $ = id => document.getElementById(id);
const aircraft = {
    'F-16C_50': ['viper', 'F-16C', {points: 'Точки линий', dest: 'Цели DEST', threats: 'Угрозы'}],
    'FA-18C_hornet': ['hornet', 'F/A-18C', {gps: 'Точки GPS', corridor: 'Точки фронта', threats: 'Угрозы'}],
    'F-14BU': ['tomcat', 'F-14B(U)', {lines: 'Линии', linePoints: 'Точки линий', points: 'Доп. точки'}],
    'AH-64D_BLK_II': ['apache', 'AH-64D', {ctrlm: 'Метки', tgt: 'Цели', lines: 'Линии'}],
};

// Executed in the active map tab. The site's own session helper handles login.
async function readMap() {
    if (location.origin !== 'https://baikalprimestudio.com' || !['/map.html', '/k/map.html'].includes(location.pathname)) {
        return {error: 'Откройте карту Сирии или Кавказа и нажмите на значок расширения.'};
    }
    if (!window.PilotSession?.request) return {error: 'Дождитесь загрузки карты и нажмите «Обновить».'};
    const prefix = location.pathname.startsWith('/k/') ? '/k' : '';
    const options = {cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000)};
    try {
        const [map, response] = await Promise.all([
            fetch(prefix + '/data/status.json', options),
            window.PilotSession.request(prefix + '/api/side_data', options),
        ]);
        if (response.status === 401 || response.status === 403) {
            return {error: 'Войдите на карте по коду из DCS, затем снова откройте расширение.'};
        }
        if (!map.ok || !response.ok) throw Error();
        const {ok, side, units, seeAll} = await response.json();
        if (!ok || !['blue', 'red'].includes(side)) return {error: 'Проверьте вход на карте и выбор коалиции в DCS.'};
        if (!Array.isArray(units)) throw Error();
        const {theatre, front, objectives, geo, strong, live, syncedAt} = await map.json();
        if (theatre !== (prefix ? 'Caucasus' : 'Syria') || !Array.isArray(front) || front.length < 2 ||
            !Array.isArray(objectives) || !Number.isFinite(syncedAt)) throw Error();
        // Same visibility rule as the official map. Never return the session or pilot profile.
        const groups = units.filter(g => g?.cat === 'ground' && ['blue', 'red'].includes(g.side) &&
            (seeAll === true || g.side === side || g.foe) && Number.isFinite(g.x) && Number.isFinite(g.z))
            .map(({x, z, side, type, types, count, cat}) => ({x, z, side, type, types, count, cat}));
        return {side, groups, status: {theatre, front, objectives, geo, strong, syncedAt, live: {flights: live?.flights || []}}};
    } catch {
        return {error: 'Не удалось получить снимок. Проверьте вход на карте и повторите попытку.'};
    }
}

let snapshot, cartridge;
let revision = 0;
function message(text, warning = false) {
    $('status').textContent = text;
    $('status').classList.toggle('warn', warning);
}
function clear() {
    cartridge = null;
    $('download').disabled = true;
    $('filename').textContent = $('notice').textContent = '';
    $('stats').replaceChildren();
}
function expired() {
    return !snapshot || Date.now() / 1000 - snapshot.status.syncedAt > 10800;
}
async function render() {
    const id = ++revision;
    clear();
    const type = $('plane').value;
    const [shape, name, stats] = aircraft[type];
    $('model').textContent = name;
    for (const key of ['half', 'mirror']) $(key).setAttribute('href', '#' + shape);
    $('rotor').toggleAttribute('hidden', shape !== 'apache');
    $('spawn').hidden = shape !== 'apache' || !snapshot;
    if (!snapshot) return;
    if (expired()) return message('Данные старше трёх часов. Обновите снимок.', true);
    const spawn = snapshot.status.objectives[$('base').value];
    try {
        const result = await generate(snapshot, type, spawn && shape === 'apache' ? {x: spawn.x, z: spawn.z} : null);
        if (id !== revision) return;
        cartridge = result;
        $('filename').textContent = result.file;
        for (const [key, label] of Object.entries(stats)) {
            if (!snapshot.groups.length && ['threats', 'tgt'].includes(key)) continue;
            const item = document.createElement('div');
            const number = document.createElement('b');
            number.textContent = result.stats[key] ?? '—';
            item.append(number, label);
            $('stats').append(item);
        }
        if (result.missing) $('notice').textContent = 'Для точек вне модели рельефа указана высота 0 м.';
        const time = new Date(snapshot.status.syncedAt * 1000).toLocaleTimeString('ru-RU');
        const count = snapshot.groups.length;
        message(time + ' · ' + (count ? 'Наземных групп на карте — ' + count : 'Только фронт и точки объектов'));
        $('download').disabled = false;
    } catch (error) {
        if (id === revision) message('Не удалось собрать DTC. Обновите данные карты.', true);
        console.error(error.message);
    }
}

async function refresh() {
    ++revision;
    snapshot = null;
    clear();
    $('refresh').disabled = true;
    $('code').textContent = '';
    $('map').textContent = 'Карта SARMAT';
    $('spawn').hidden = true;
    $('base').replaceChildren(new Option('Без привязки к базе', ''));
    message('Загрузка данных карты…');
    try {
        const [tab] = await extensionAPI.tabs.query({active: true, currentWindow: true});
        if (!/^https:\/\/baikalprimestudio\.com\/(k\/)?map\.html([?#]|$)/.test(tab?.url)) {
            return message('Откройте карту по ссылке выше и нажмите значок расширения на её вкладке.', true);
        }
        const [{result}] = await extensionAPI.scripting.executeScript({
            target: {tabId: tab.id}, world: 'MAIN', func: readMap,
        });
        if (result?.error) return message(result.error, true);
        if (!result) throw Error();
        const blue = result.side === 'blue';
        $('map').textContent = (result.status.theatre === 'Syria' ? 'Сирия' : 'Кавказ') + (blue ? ' · Синие' : ' · Красные');
        $('code').textContent = result.side.toUpperCase();
        $('code').style.color = blue ? '#78baff' : '#fb8683';
        result.status.objectives.forEach((o, index) => {
            if (o.owner === result.side && ['Airfield', 'FARP', 'FOB'].includes(o.kind)) {
                $('base').add(new Option(o.kind + ' · ' + o.name, index));
            }
        });
        snapshot = result;
        await render();
    } catch {
        message('Откройте расширение на вкладке карты после входа.', true);
    } finally {
        $('refresh').disabled = false;
    }
}
$('download').onclick = () => {
    if (!cartridge || expired()) {
        clear();
        return message('Обновите снимок карты.', true);
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([cartridge.json], {type: 'application/octet-stream'}));
    link.download = cartridge.file;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
};
$('refresh').onclick = refresh;
$('plane').onchange = $('base').onchange = render;
refresh();
