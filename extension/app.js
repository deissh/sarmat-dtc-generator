const $ = (id) => document.getElementById(id);

// Store only the selected module and explicit overrides. Map data stays in memory.
function readPreferences() {
    try {
        const saved = JSON.parse(localStorage.getItem('export'));
        if (saved && Object.hasOwn(DTC.presets, saved.type)) return saved;
    } catch {
        // Private windows may block local storage.
    }
    return { type: Object.keys(DTC.presets)[0] };
}
const preferences = readPreferences();
function savePreferences() {
    try {
        localStorage.setItem('export', JSON.stringify(preferences));
    } catch {
        // The current popup can still use in-memory preferences.
    }
}

function initPlanes() {
    for (const [type, preset] of Object.entries(DTC.presets)) {
        const label = document.createElement('label');
        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = 'plane';
        radio.value = type;
        radio.checked = type === preferences.type;
        const model = document.createElement('small');
        model.textContent = preset.model;
        label.append(radio, preset.name, model);
        $('planes').append(label);
    }
    $('planes').onchange = (event) => {
        preferences.type = event.target.value;
        savePreferences();
        showOptions();
        render();
    };
}

function showOptions() {
    const type = preferences.type;
    const preset = DTC.presets[type];
    $('airframe').src = './win95/' + preset.image + '.svg';
    $('airframe').alt = preset.name;
    $('spawn').hidden = !preset.base || !snapshot;
    $('options').replaceChildren();
    for (const [key, { label: text }] of Object.entries(preset.options)) {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.name = key;
        label.append(input, text);
        $('options').append(label);
    }
    updateAvailability();
}

function updateAvailability() {
    const options = preferences[preferences.type] ?? {};
    for (const input of $('options').querySelectorAll('input')) {
        const { needsGroups, requires } = DTC.presets[preferences.type].options[input.name];
        input.disabled = Boolean(
            (requires && options[requires] === false) || (needsGroups && snapshot?.groups.length === 0),
        );
        input.checked = !input.disabled && options[input.name] !== false;
    }
}
$('options').onchange = (event) => {
    const options = (preferences[preferences.type] ??= {});
    options[event.target.name] = event.target.checked;
    savePreferences();
    updateAvailability();
    render();
};
$('reset').onclick = () => {
    delete preferences[preferences.type];
    if (DTC.presets[preferences.type].base) $('base').value = '';
    savePreferences();
    updateAvailability();
    render();
};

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
    const type = preferences.type;
    const { stats, base } = DTC.presets[type];
    if (!snapshot) return;
    if (expired()) return message('Данные старше трёх часов. Обновите снимок.', true);
    const spawn = base ? snapshot.status.objectives[$('base').value] : undefined;
    try {
        const result = await generate(snapshot, type, spawn, preferences[type]);
        if (id !== revision) return;
        cartridge = result;
        $('filename').textContent = result.file;
        for (const [key, label] of Object.entries(stats)) {
            const item = document.createElement('div');
            const number = document.createElement('b');
            number.textContent = result.stats[key] ?? '—';
            item.append(number, label);
            $('stats').append(item);
        }
        if (result.missing) $('notice').textContent = 'Для точек вне модели рельефа указана высота 0 м.';
        const time = new Date(snapshot.status.syncedAt * 1000).toLocaleTimeString('ru-RU');
        const count = snapshot.groups.length;
        message(
            time +
                ' · ' +
                (count
                    ? 'Наземных групп на карте — ' + count
                    : 'Нет групп. Доступны фронт и точки объектов.'),
        );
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
    updateAvailability();
    $('base').replaceChildren(new Option('Без привязки к базе', ''));
    message('Загрузка данных карты…');
    try {
        const [tab] = await extensionAPI.tabs.query({ active: true, currentWindow: true });
        if (!/^https:\/\/baikalprimestudio\.com\/(k\/)?map\.html([?#]|$)/.test(tab?.url)) {
            return message('Откройте карту по ссылке выше и нажмите значок расширения на её вкладке.', true);
        }
        const [{ result }] = await extensionAPI.scripting.executeScript({
            target: { tabId: tab.id },
            world: 'MAIN',
            func: readMap,
        });
        if (result?.error) return message(result.error, true);
        if (!result) throw Error();
        const blue = result.side === 'blue';
        $('map').textContent =
            (result.status.theatre === 'Syria' ? 'Сирия' : 'Кавказ') + (blue ? ' · Синие' : ' · Красные');
        $('code').textContent = result.side.toUpperCase();
        $('code').style.color = blue ? '#000080' : '#900000';
        result.status.objectives.forEach((o, index) => {
            if (o.owner === result.side && ['Airfield', 'FARP', 'FOB'].includes(o.kind)) {
                $('base').add(new Option(o.kind + ' · ' + o.name, index));
            }
        });
        snapshot = result;
        showOptions();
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
    link.href = URL.createObjectURL(new Blob([cartridge.json], { type: 'application/octet-stream' }));
    link.download = cartridge.file;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
};
$('refresh').onclick = refresh;
initPlanes();
showOptions();
$('base').onchange = render;
refresh();
$('help').onclick = () => {
    const details = document.querySelector('details');
    details.open = !details.open;
    if (details.open) details.scrollIntoView();
};
