const get = id => document.getElementById(id);
const aircraft = [
    ['viper', 'F-16C VIPER'],
    ['hornet', 'F/A-18C HORNET'],
    ['tomcat', 'F-14B(U) TOMCAT'],
    ['apache', 'AH-64D APACHE'],
    ['eagle', 'F-15E STRIKE EAGLE'],
];
let index = 0;
function switchPlane(step) {
    index = (index + step + aircraft.length) % aircraft.length;
    const [shape, name] = aircraft[index];
    get('airframe').src = 'win95/' + shape + '.svg';
    get('model').textContent = name;
}
get('prev').onclick = () => switchPlane(-1);
get('next').onclick = () => switchPlane(1);

const buttons = document.querySelectorAll('.browsers button');
const address = get('copy').querySelector('code');
const feedback = get('copy').querySelector('span');
const prepare = get('prepare').textContent;
const load = get('load').cloneNode(true);
let timer;
function select(button) {
    buttons.forEach(b => b.setAttribute('aria-pressed', b === button));
    const browser = button.textContent.toLowerCase();
    const firefox = browser === 'firefox';
    address.textContent = firefox ? 'about:debugging#/runtime/this-firefox' : browser + '://extensions';
    feedback.textContent = 'Копировать';
    get('tip').hidden = !firefox;
    get('prepare').textContent = firefox ? 'Скачайте ZIP для Firefox 128 или новее. Не распаковывайте архив.' : prepare;
    if (firefox) get('load').textContent = 'Нажмите «Загрузить временное дополнение» и выберите скачанный ZIP.';
    else get('load').replaceWith(load.cloneNode(true));
}
buttons.forEach(button => button.onclick = () => select(button));
select(buttons[/Firefox\//.test(navigator.userAgent) ? 2 : /Edg\//.test(navigator.userAgent) ? 1 : 0]);
get('copy').onclick = async () => {
    try {
        await navigator.clipboard.writeText(address.textContent);
        feedback.textContent = 'Скопировано';
    } catch {
        const range = document.createRange();
        range.selectNodeContents(address);
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
        feedback.textContent = 'Ctrl+C';
    }
    clearTimeout(timer);
    timer = setTimeout(() => feedback.textContent = 'Копировать', 2400);
};

const wizard = document.querySelector('main');
const help = document.querySelector('dialog');
function showWizard(visible, closed = false) {
    wizard.hidden = !visible;
    wizard.style.translate = "";
    get('task').hidden = closed;
    get('task').setAttribute('aria-pressed', visible);
    if (visible) window.scrollTo(0, 0);
}
get('min').onclick = () => showWizard(false);
get('close').onclick = () => showWizard(false, true);
get('task').onclick = () => showWizard(wizard.hidden);
get('open').onclick = get('launch').onclick = () => showWizard(true);
document.querySelectorAll('[data-help]').forEach(button => button.onclick = () => help.showModal());
help.querySelector('button').onclick = () => help.close();
function menu(open) {
    get('menu').hidden = !open;
    get('start').setAttribute('aria-expanded', open);
}
document.addEventListener('click', event => menu(get('start').contains(event.target) && get('menu').hidden));
document.addEventListener('keydown', event => {
    if (event.key === 'Escape') menu(false);
});
function clock() {
    document.querySelector('time').textContent = new Date().toLocaleTimeString('ru-RU', {hour: '2-digit', minute: '2-digit'});
}
clock();
setInterval(clock, 10000);
showWizard(true);

const titleBar = wizard.querySelector('.title');
titleBar.onpointerdown = event => {
    if (event.button || event.target.closest('button') || innerWidth <= 1120) return;
    const rect = wizard.getBoundingClientRect();
    const dx = event.clientX - rect.x;
    const dy = event.clientY - rect.y;
    titleBar.setPointerCapture(event.pointerId);
    titleBar.onpointermove = move => {
        const x = Math.min(innerWidth - rect.width, Math.max(0, move.clientX - dx));
        const y = Math.max(0, Math.min(innerHeight - rect.height - 45, move.clientY - dy));
        wizard.style.translate = (x - wizard.offsetLeft) + 'px ' + (y + scrollY - wizard.offsetTop) + 'px';
    };
};
titleBar.onlostpointercapture = () => titleBar.onpointermove = null;
window.addEventListener('resize', () => wizard.style.translate = '');
