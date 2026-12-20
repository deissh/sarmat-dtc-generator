const $ = id => document.getElementById(id);
const aircraft = {
    'F-16C_50': ['viper', 'F-16C', {points: 'Точки линий', dest: 'Цели DEST', threats: 'Угрозы'}],
    'FA-18C_hornet': ['hornet', 'F/A-18C', {gps: 'Точки GPS', corridor: 'Точки фронта', threats: 'Угрозы'}],
    'F-14BU': ['tomcat', 'F-14B(U)', {lines: 'Линии', linePoints: 'Точки линий', points: 'Доп. точки'}],
    'AH-64D_BLK_II': ['apache', 'AH-64D', {ctrlm: 'Метки', tgt: 'Цели', lines: 'Линии'}],
};
let catalogue = {};
let selected;
let loading = false;
let failed = false;
const interval = 3 * 3600;
const maxAge = interval + 30 * 60; // Allow for delays in the Actions queue.
const current = () => catalogue[$('map').value];
const age = () => Date.now() / 1000 - current()?.time;

function status() {
    const message = $('status');
    const stale = age() > maxAge;
    message.classList.toggle('warn', failed || stale || !current() || age() > interval);
    $('download').disabled = loading || !selected || stale || failed;
    if (loading) message.textContent = 'Загрузка данных карты…';
    else if (failed) message.textContent = 'Не удалось загрузить каталог. Повторите обновление.';
    else if (!selected) message.textContent = 'Данные этой карты недоступны. Выберите другую карту.';
    else {
        const time = new Date(current().time * 1000).toLocaleString('ru-RU');
        message.textContent = 'Снимок карты от ' + time + (stale ? ' · Старше 3 ч 30 мин, скачивание приостановлено'
            : age() > interval ? ' · Старше 3 часов, ожидается обновление' : '');
    }
}

function render() {
    const type = $('plane').value;
    const [shape, name, stats] = aircraft[type];
    const side = document.querySelector('input:checked').value;
    const map = current();
    const files = map?.files.filter(file => file.type === type && file.side === side) || [];
    const previous = $('base').value;
    $('base').replaceChildren(...files.map(file => new Option(file.base || 'Без привязки к базе', file.base)));
    if (files.some(file => file.base === previous)) $('base').value = previous;
    $('spawn').hidden = shape !== 'apache';
    selected = files.find(file => file.base === $('base').value);
    $('model').textContent = name;
    $('code').textContent = side.toUpperCase();
    $('code').style.color = side === 'blue' ? '#78baff' : '#fb8683';
    for (const id of ['half', 'mirror']) $(id).setAttribute('href', '#' + shape);
    $('rotor').toggleAttribute('hidden', shape !== 'apache');
    $('filename').textContent = selected?.path.split('/').pop() || '';
    $('stats').replaceChildren();
    for (const [key, label] of Object.entries(stats)) {
        if (map && !map.groups && ['threats', 'tgt'].includes(key)) continue;
        const item = document.createElement('div');
        const number = document.createElement('b');
        number.textContent = selected?.stats[key] ?? '—';
        item.append(number, label);
        $('stats').append(item);
    }
    const notes = [];
    if (map?.missing) notes.push('Для части точек нет данных рельефа. Их высота указана как 0 м.');
    if (map?.groups && shape === 'tomcat') notes.push('Bullseye миссии недоступен.');
    $('notice').textContent = notes.join(' ');
    status();
}

async function refresh() {
    loading = $('refresh').disabled = true;
    status();
    try {
        const response = await fetch('./catalogue.json', {cache: 'no-store', signal: AbortSignal.timeout(15000)});
        if (!response.ok) throw Error(response.status);
        catalogue = await response.json();
        failed = false;
    } catch {
        catalogue = {};
        failed = true;
    } finally {
        loading = $('refresh').disabled = false;
        render();
    }
}

$('download').onclick = async () => {
    status();
    if ($('download').disabled) return;
    const file = selected;
    $('download').disabled = true;
    try {
        const response = await fetch(file.path, {signal: AbortSignal.timeout(20000)});
        if (!response.ok) throw Error(response.status);
        const blob = await response.blob();
        const dtc = JSON.parse(await blob.text());
        if (dtc.type !== file.type || dtc.data.type !== file.type || dtc.data.terrain !== $('map').value) {
            throw Error('Unexpected DTC');
        }
        if (file !== selected || age() > maxAge) return;
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = file.path.split('/').pop();
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch {
        if (file === selected) $('notice').textContent = 'Файл недоступен. Обновите каталог и повторите скачивание.';
    } finally {
        status();
    }
};
$('refresh').onclick = refresh;
document.querySelector('.controls').onchange = render;
setInterval(status, 30000);
refresh();
