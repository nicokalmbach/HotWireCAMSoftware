// Interaktive Drahtpunkte im bestehenden lokalen Browser-Harness prüfen.
async function checkAccessPlacement(frame) {
    const d = frame.contentDocument, w = frame.contentWindow;
    const form = d.querySelector('#job-form'), canvas = d.querySelector('#preview');
    const check = (condition, message) => {if (!condition) throw new Error(message);};
    const click = id => d.querySelector('#'+id).click();
    const select = (id, value) => {
        d.querySelector('#'+id).value = value;
        d.querySelector('#'+id).dispatchEvent(new w.Event('change', {bubbles:true}));
    };
    function at(x,y) {
        const t = canvas.workspaceTransform, rect = canvas.getBoundingClientRect();
        const spatial = d.querySelector('#view').value === 'wire';
        const plane = d.querySelector('#access-side').value === 'uv' ||
            (d.querySelector('#access-side').value === 'both' && d.querySelector('#view').value === 'uv') ? 'uv' : 'xy';
        const z = plane === 'xy' ? t.block.z0 : t.block.z1;
        return {clientX:rect.left+(105+(x+(spatial?z*.65:0)-t.minX)*t.scale)*rect.width/canvas.width,
                clientY:rect.top+(65+(-y+(spatial?z*.25:0)-t.minY)*t.scale)*rect.height/canvas.height,
                button:0, bubbles:true};
    }
    const point = (x,y) => {
        const position = at(x,y), event = new w.MouseEvent('click', position);
        // MouseEventInit rundet auf ganze CSS-Pixel; die Rückprojektion separat
        // mit exakten Canvaspositionen prüfen, Kantenrasten wird ebenfalls geprüft.
        Object.defineProperties(event, {clientX:{value:position.clientX},clientY:{value:position.clientY}});
        canvas.dispatchEvent(event);
    };
    const snapshot = () => [...d.querySelectorAll('#access-fields input')].map(input => input.value).join('|');
    const value = name => Number(form.elements[name].value);
    const key = (key, shiftKey=false) => canvas.dispatchEvent(new w.KeyboardEvent('keydown', {key,shiftKey,bubbles:true,cancelable:true}));
    let requests = 0, payload, response;
    const fetch = w.fetch.bind(w);
    w.fetch = async (url, options) => {
        if (url === '/api/plan') {requests++; payload = JSON.parse(options.body);}
        const result = await fetch(url, options);
        if (url === '/api/plan' && result.ok) response = await result.clone().json();
        return result;
    };
    try {
        click('demo');
        form.elements.s_max.value = 2000;
        form.elements.controller_confirmed.click();
        form.requestSubmit();
        await waitFor(() => !d.querySelector('#download').disabled);
        check([...d.querySelectorAll('#access-fields input')].every(input => input.type === 'hidden'), 'Koordinatenfelder weiterhin sichtbar');
        const profilePosition = ['xy_x','xy_y','uv_x','uv_y'].map(name => form.elements[name].value).join('|');
        select('view','wire');
        click('pick-entry');
        check(form.elements.access.checked && !form.elements.auto_access.checked && canvas.classList.contains('picking-access'), 'Klickwerkzeug aktiviert manuellen Zugang nicht');
        check(d.querySelector('#pick-entry').getAttribute('aria-pressed') === 'true', 'Aktives Werkzeug nicht markiert');
        const count = requests;
        await sleep(300);
        form.requestSubmit();
        check(requests === count && d.querySelector('#status').textContent.includes('im Modell setzen'), 'Unvollständige Auswahl wird geplant');
        const original = snapshot();
        point(0,0);
        check(snapshot() === original && d.querySelector('#status').textContent.includes('Unterseite') && canvas.classList.contains('picking-access'), 'Gesperrte Unterseite per Klick übernommen');
        canvas.dispatchEvent(new w.MouseEvent('click', at(0,.5/canvas.workspaceTransform.scale)));
        check(snapshot() === original && canvas.classList.contains('picking-access'), 'Pixelrundung umgeht gesperrte Unterkante');
        point(220,60);
        check(snapshot() === original && d.querySelector('#status').textContent.includes('innerhalb'), 'Punkt außerhalb Maschinenraum übernommen');
        canvas.dispatchEvent(new w.PointerEvent('pointermove', at(-150,60)));
        point(-150,60);
        check(value('entry_x') === -150 && value('entry_y') === 60 && value('entry_u') === -150 && value('entry_v') === 60, 'Räumliche Auswahl nicht auf XY-Stirnfläche zurückgerechnet');
        check(!canvas.classList.contains('picking-access') && d.querySelector('#access-point-summary').textContent.includes('XY gesetzt'), 'Auswahl nicht bestätigt');
        await sleep(300);
        check(requests === count && d.querySelector('#download').disabled, 'Fehlende Ausfahrt erlaubt Planung oder alten Export');
        click('pick-exit'); point(-150,60);
        await waitFor(() => !d.querySelector('#download').disabled);
        check(payload.access && !payload.auto_access && payload.entry_x === -150 && payload.entry_u === -150 && payload.exit_v === 60, 'Klickpunkte nicht numerisch an Planner übergeben');
        check(response.sections[0].join() === '-150,60,-150,60' && response.sections.at(-1).join() === '-150,60,-150,60', 'Geprüfter Weg verwendet andere Zugangspunkte');
        select('access-side','uv'); click('pick-entry'); point(-150,80);
        check(value('entry_x') === -150 && value('entry_y') === 60 && value('entry_v') === 80, 'UV-Ebene verändert XY-Punkt oder falsche Tiefe');
        select('access-side','xy'); click('pick-exit'); point(-150,65);
        check(value('exit_y') === 65 && value('exit_v') === 60, 'Einzelne XY-Auswahl verändert UV');
        select('view','uv');
        check(d.querySelector('#access-side').value === 'uv', 'Seitenschnitt und Auswahlseite widersprechen sich');
        click('pick-exit'); point(-150,75);
        check(value('exit_v') === 75 && value('exit_y') === 65, 'UV-Seitenschnitt falsch zurückgerechnet');
        const saved = snapshot();
        click('pick-entry');
        canvas.dispatchEvent(new w.PointerEvent('pointermove', at(-120,100)));
        key('Escape');
        check(snapshot() === saved && !canvas.classList.contains('picking-access'), 'Escape übernimmt Vorschaupunkt');
        click('pick-entry'); key('ArrowUp'); key('ArrowLeft',true); key('Enter');
        check(value('entry_u') === -10 && value('entry_v') === 101 && value('entry_y') === 60, 'Tastaturauswahl fehlt oder verändert Gegenpunkt');
        check(['xy_x','xy_y','uv_x','uv_y'].map(name => form.elements[name].value).join('|') === profilePosition, 'Punktauswahl verschiebt Profile');
        click('demo');
        check([...d.querySelectorAll('#access-fields input')].every(input => input.value === '' && input.disabled), 'Demo behält alte Zugangspunkte');
        click('pick-entry'); click('cancel-access-pick');
        check(!form.elements.access.checked && form.elements.auto_access.checked, 'Abbrechen stellt vorherige Automatik nicht wieder her');
        click('pick-entry');
        form.elements.width.value = '';
        form.elements.width.dispatchEvent(new w.Event('input', {bubbles:true}));
        check(d.querySelector('#pick-entry').disabled && !canvas.classList.contains('picking-access'), 'Ungültige Maße lassen alte Auswahlebene aktiv');
        click('demo');
        frame.style.width = '360px';
        await sleep(60);
        check(d.documentElement.scrollWidth <= d.documentElement.clientWidth, 'Klickwerkzeuge verursachen mobilen Seitenüberlauf');
        frame.style.width = '1280px';
    } finally {w.fetch = fetch;}
}
