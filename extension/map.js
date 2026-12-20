// Executed in the active map tab. The site's own session helper handles login.
async function readMap() {
    if (
        location.origin !== 'https://baikalprimestudio.com' ||
        !['/map.html', '/k/map.html'].includes(location.pathname)
    ) {
        return { error: 'Откройте карту Сирии или Кавказа и нажмите на значок расширения.' };
    }
    if (!window.PilotSession?.request) return { error: 'Дождитесь загрузки карты и нажмите «Обновить».' };
    const prefix = location.pathname.startsWith('/k/') ? '/k' : '';
    const options = { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000) };
    async function request(send) {
        try {
            const response = await send();
            if (response.status < 500) return response;
        } catch (error) {
            if (options.signal.aborted) throw error;
        }
        return send();
    }
    async function read(response) {
        const limit = 16 * 1024 * 1024;
        if (Number(response.headers.get('content-length')) > limit) throw Error();
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let text = '',
            size = 0;
        while (true) {
            const { value, done } = await reader.read();
            if (done) return JSON.parse(text + decoder.decode());
            size += value.byteLength;
            if (size > limit) {
                await reader.cancel();
                throw Error();
            }
            text += decoder.decode(value, { stream: true });
        }
    }
    try {
        const [map, response] = await Promise.all([
            request(() => fetch(prefix + '/data/status.json', options)),
            request(() => window.PilotSession.request(prefix + '/api/side_data', options)),
        ]);
        if (response.status === 401 || response.status === 403) {
            return { error: 'Войдите на карте по коду из DCS, затем снова откройте расширение.' };
        }
        if (!map.ok || !response.ok) throw Error();
        const { ok, side, units, seeAll } = await read(response);
        if (!ok || !['blue', 'red'].includes(side))
            return { error: 'Проверьте вход на карте и выбор коалиции в DCS.' };
        if (!Array.isArray(units)) throw Error();
        const { theatre, front, objectives, geo, strong, depots3, live, syncedAt } = await read(map);
        if (
            theatre !== (prefix ? 'Caucasus' : 'Syria') ||
            !Array.isArray(front) ||
            front.length < 2 ||
            !Array.isArray(objectives) ||
            !Number.isFinite(syncedAt)
        )
            throw Error();
        // Same visibility rule as the official map. Never return the session or pilot profile.
        const groups = units
            .filter(
                (g) =>
                    g?.cat === 'ground' &&
                    ['blue', 'red'].includes(g.side) &&
                    (seeAll === true || g.side === side || g.foe === true) &&
                    Number.isFinite(g.x) &&
                    Number.isFinite(g.z),
            )
            .map(({ x, z, side, type, types, count, cat }) => ({ x, z, side, type, types, count, cat }));
        return {
            side,
            groups,
            status: {
                theatre,
                front,
                objectives,
                geo,
                strong,
                depots3,
                syncedAt,
                live: { flights: live?.flights || [] },
            },
        };
    } catch {
        return { error: 'Не удалось получить снимок. Проверьте вход на карте и повторите попытку.' };
    }
}
