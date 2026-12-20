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
    const tabs = $('planes');
    for (const [type, preset] of Object.entries(DTC.presets)) {
        const tab = document.createElement('button');
        tab.id = 'tab-' + type;
        tab.value = type;
        tab.textContent = preset.name + ' ' + preset.model;
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-controls', 'module');
        tab.onclick = () => {
            if (type === preferences.type) return;
            preferences.type = type;
            savePreferences();
            showOptions();
            render();
        };
        tabs.append(tab);
    }
    tabs.onkeydown = (event) => {
        const tab = event.target;
        const next = {
            ArrowLeft: tab.previousElementSibling ?? tabs.lastElementChild,
            ArrowRight: tab.nextElementSibling ?? tabs.firstElementChild,
            Home: tabs.firstElementChild,
            End: tabs.lastElementChild,
        }[event.key];
        if (!next) return;
        event.preventDefault();
        next.focus();
        next.click();
    };
}

function showOptions() {
    const type = preferences.type;
    const preset = DTC.presets[type];
    for (const tab of $('planes').children) {
        const selected = tab.value === type;
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
        if (selected) $('module').setAttribute('aria-labelledby', tab.id);
    }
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
function showSummary({ points, lines, details }) {
    for (const [label, count] of Object.entries({ 'Отдельные точки': points, Линии: lines, ...details })) {
        const row = document.createElement('div');
        const term = document.createElement('dt');
        const value = document.createElement('dd');
        term.textContent = label;
        value.textContent = count;
        row.append(term, value);
        $('stats').append(row);
    }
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
    const { base } = DTC.presets[type];
    if (!snapshot) return;
    if (expired()) return message('Данные старше трёх часов. Обновите снимок.', true);
    const spawn = base ? snapshot.status.objectives[$('base').value] : undefined;
    try {
        const result = await generate(snapshot, type, spawn, preferences[type]);
        if (id !== revision) return;
        cartridge = result;
        $('filename').textContent = result.file;
        showSummary(result.summary);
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
