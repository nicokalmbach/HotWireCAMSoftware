// Wird vom bestehenden Edge-/Chrome-Harness im selben Browser ausgeführt.
async function checkLayout(frame) {
    const key = 'hotwirecam.workspace-layout.v1';
    let d = frame.contentDocument, w = frame.contentWindow;
    const failures = [];
    const bind = () => {
        d = frame.contentDocument; w = frame.contentWindow;
        w.addEventListener('error', event => failures.push(event.message));
    };
    bind();
    const check = (condition, message) => {if (!condition) throw new Error(message);};
    const ids = () => [...d.querySelector('#workspace-panels').children].map(panel => panel.dataset.layoutId);
    const panel = id => d.querySelector('[data-layout-id="' + id + '"]');
    const click = id => d.querySelector('#' + id).click();
    const width = (id, value) => {
        const select = panel(id).querySelector('.layout-width');
        select.value = value;
        select.dispatchEvent(new w.Event('input', {bubbles: true}));
        select.dispatchEvent(new w.Event('change', {bubbles: true}));
    };
    const keyboard = (id, key) => panel(id).querySelector('.layout-handle').dispatchEvent(new w.KeyboardEvent('keydown', {key, bubbles: true}));
    async function reload(html) {
        await new Promise(resolve => {
            frame.addEventListener('load', resolve, {once: true});
            if (html) frame.srcdoc = html;
            else {
                frame.src = '/?layout-check=' + Math.random();
                frame.removeAttribute('srcdoc');
            }
        });
        bind();
        check(!d.querySelector('#edit-layout').hidden, 'Layoutskript nach Neuladen fehlt');
    }
    const defaults = ids();
    check(defaults.length === 10 && new Set(defaults).size === 10, 'Bedienfelder fehlen oder sind doppelt');
    check([...d.querySelectorAll('#job-form input, #job-form select')].every(input => input.form === d.querySelector('#job-form')), 'Formularzuordnung fehlt');
    check(d.querySelector('#layout-editor').hidden, 'Layoutmodus unerwartet aktiv');
    check([...d.querySelectorAll('.layout-controls')].every(control => control.hidden), 'Layoutwerkzeuge im Normalbetrieb sichtbar');
    const input = d.querySelector('input[name="width"]');
    input.value = '432';
    const fileInput = d.querySelector('#profile-file'), transfer = new w.DataTransfer();
    transfer.items.add(new w.File(['<svg><rect width="10mm" height="5mm"/></svg>'], 'layout.svg', {type: 'image/svg+xml'}));
    fileInput.files = transfer.files;
    fileInput.dispatchEvent(new w.Event('change', {bubbles: true}));
    await waitFor(() => d.querySelector('#info-xy').textContent.includes('Kontur(en)'));
    const selectedFile = fileInput.files[0];
    click('edit-layout');
    check(d.querySelector('#edit-layout').getAttribute('aria-expanded') === 'true', 'Layoutmodus nicht geöffnet');
    keyboard('preview', 'Home');
    check(ids()[0] === 'preview', 'Tastaturverschiebung fehlt');
    width('preview', 'half');
    check(input === d.querySelector('input[name="width"]') && input.value === '432', 'Layoutänderung verwirft Eingaben');
    keyboard('profile-xy', 'Home');
    check(fileInput === d.querySelector('#profile-file') && fileInput.files[0] === selectedFile, 'Verschieben verliert Dateiauswahl');
    keyboard('preview', 'Home');
    check(w.localStorage.getItem(key) === null, 'Entwurf vor Speichern persistiert');
    const custom = ids();
    click('save-layout');
    const saved = w.localStorage.getItem(key);
    check(JSON.parse(saved).panels[0].width === 'half', 'Breite nicht gespeichert');
    await reload();
    check(JSON.stringify(ids()) === JSON.stringify(custom) && panel('preview').dataset.layoutWidth === 'half', 'Layout nach Neuladen verloren');
    check(d.querySelector('input[name="width"]').value === '', 'Auftragsdaten mit Layout gespeichert');
    check(panel('preview').getBoundingClientRect().width < d.querySelector('#workspace-panels').getBoundingClientRect().width * .6, 'Halbe Breite am Desktop unwirksam');
    click('edit-layout');
    keyboard('preview', 'End');
    width('preview', 'full');
    click('cancel-layout');
    check(ids()[0] === 'preview' && panel('preview').dataset.layoutWidth === 'half', 'Abbrechen stellt Layout nicht wieder her');
    check(w.localStorage.getItem(key) === saved, 'Abbrechen überschreibt gespeichertes Layout');
    click('edit-layout');
    click('reset-layout');
    check(JSON.stringify(ids()) === JSON.stringify(defaults), 'Standardlayout nicht wiederhergestellt');
    click('cancel-layout');
    check(ids()[0] === 'preview', 'Abbrechen nach Standardlayout verändert Layout');
    click('edit-layout');
    d.querySelector('#demo').click();
    await sleep(0);
    check(panel('preview').querySelector('.layout-width').value === 'half', 'Demo setzt Layoutbreite zurück');
    click('reset-layout');
    click('save-layout');
    await reload();
    check(JSON.stringify(ids()) === JSON.stringify(defaults) && panel('preview').dataset.layoutWidth === 'full', 'Standardlayout nicht dauerhaft gespeichert');

    // Vorwärts-/Rückwärtsknöpfe und Pointer-Zielberechnung prüfen.
    click('edit-layout');
    panel('block').querySelector('.layout-earlier').click();
    check(ids()[0] === 'block', 'Schaltfläche Nach vorn fehlt');
    panel('block').querySelector('.layout-later').click();
    check(ids()[1] === 'block', 'Schaltfläche Nach hinten fehlt');
    const handle = panel('block').querySelector('.layout-handle');
    // Synthetische Ereignisse besitzen keine native Capture-ID.
    const capture = handle.setPointerCapture;
    handle.setPointerCapture = () => {};
    panel('block').scrollIntoView({block: 'center', behavior: 'instant'});
    const source = handle.getBoundingClientRect();
    handle.dispatchEvent(new w.PointerEvent('pointerdown', {pointerId: 42, isPrimary: true, button: 0, clientX: source.left + 10, clientY: source.top + 10, bubbles: true}));
    panel('cutting').scrollIntoView({block: 'center', behavior: 'instant'});
    const target = panel('cutting').getBoundingClientRect();
    const targetX = target.left + target.width / 2, targetY = target.bottom - 8;
    handle.dispatchEvent(new w.PointerEvent('pointermove', {pointerId: 42, isPrimary: true, clientX: targetX, clientY: targetY, bubbles: true}));
    check(panel('cutting').classList.contains('layout-drop-after'), 'Ziehziel nicht markiert');
    handle.dispatchEvent(new w.PointerEvent('pointerup', {pointerId: 42, isPrimary: true, bubbles: true}));
    check(ids().indexOf('block') === ids().indexOf('cutting') + 1, 'Pointerverschiebung fehlt');
    const dragged = JSON.stringify(ids());
    handle.dispatchEvent(new w.PointerEvent('pointerdown', {pointerId: 43, isPrimary: true, button: 0, bubbles: true}));
    handle.dispatchEvent(new w.PointerEvent('pointermove', {pointerId: 43, isPrimary: true, clientX: targetX, clientY: targetY, bubbles: true}));
    handle.dispatchEvent(new w.PointerEvent('pointercancel', {pointerId: 43, bubbles: true}));
    check(JSON.stringify(ids()) === dragged && !d.querySelector('.layout-drag-label'), 'Abgebrochener Pointer verändert Layout');
    handle.setPointerCapture = capture;
    click('cancel-layout');

    w.localStorage.setItem(key, '{defekt');
    await reload();
    check(JSON.stringify(ids()) === JSON.stringify(defaults) && d.querySelector('#layout-status').textContent.includes('unlesbar'), 'Defekter Speicher blockiert Oberfläche');
    w.localStorage.setItem(key, JSON.stringify({version: 1, panels: [{id: 'export', width: 'half'}, {id: 'export', width: 'full'}, null, {id: 'fremd', width: 'full'}, {id: 'machine', width: 'ungültig'}]}));
    await reload();
    check(ids()[0] === 'export' && ids().length === defaults.length && new Set(ids()).size === defaults.length, 'Fehlende/neue/doppelte Felder falsch behandelt');
    check(panel('machine').dataset.layoutWidth === 'full', 'Ungültige Breite nicht korrigiert');
    w.localStorage.setItem(key, JSON.stringify({version: 99, panels: []}));
    await reload();
    check(JSON.stringify(ids()) === JSON.stringify(defaults), 'Unbekannte Schemaversion nicht abgefangen');

    // Gesperrter Browser-Speicher: Bedienung bleibt auch ohne Persistenz möglich.
    const html = await w.fetch('/').then(response => response.text());
    await reload(html.replace('<head>', '<head><script>Object.defineProperty(window,"localStorage",{get(){throw new DOMException("Gesperrt","SecurityError");}});</' + 'script>'));
    check(d.querySelector('#layout-status').textContent.includes('nicht verfügbar'), 'Gesperrter Speicher beim Laden nicht gemeldet');
    click('edit-layout');
    keyboard('preview', 'Home');
    click('save-layout');
    check(ids()[0] === 'preview' && d.querySelector('#layout-status').textContent.includes('nur bis zum Neuladen'), 'Speicherfehler verliert Sitzungslayout');
    await reload();
    click('edit-layout');
    keyboard('export', 'Home');
    width('machine', 'half');
    click('save-layout');
    await reload();
    // Bestehende CAM-Prüfung anschließend mit umgeordnetem Layout ausführen.
    frame.style.width = '360px';
    await sleep(60);
    check(d.documentElement.scrollWidth <= d.documentElement.clientWidth, 'Layout verursacht mobilen Seitenüberlauf');
    click('edit-layout');
    check(panel('machine').getBoundingClientRect().width === d.querySelector('#workspace-panels').getBoundingClientRect().width, 'Halbe Breite mobil nicht gestapelt');
    check(d.documentElement.scrollWidth <= d.documentElement.clientWidth, 'Layoutwerkzeuge verursachen mobilen Seitenüberlauf');
    click('cancel-layout');
    frame.style.width = '1280px';
    await sleep(60);
    // Export ist nach oben verschoben: am Seitenende muss die Navigation
    // weiterhin dem räumlich letzten Linkziel folgen.
    w.scrollTo({top: d.documentElement.scrollHeight, behavior: 'instant'});
    w.dispatchEvent(new w.Event('scroll'));
    check(d.querySelector('.nav-link.active').hash === '#profilimport', 'Navigation folgt alter statt tatsächlicher Reihenfolge');
    w.scrollTo({top: 0, behavior: 'instant'});
    check(!failures.length, failures.join('; '));
}
