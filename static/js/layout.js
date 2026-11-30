"use strict";

// Nur die Anordnung speichern; vorhandene Formularelemente samt Zustand verschieben.
(() => {
    const grid = document.querySelector('#workspace-panels');
    const launch = document.querySelector('#edit-layout');
    const editor = document.querySelector('#layout-editor');
    const status = document.querySelector('#layout-status');
    const storageKey = 'hotwirecam.workspace-layout.v1';
    const panels = [...grid.children];
    const byId = new Map(panels.map(panel => [panel.dataset.layoutId, panel]));
    const defaults = panels.map(panel => ({id: panel.dataset.layoutId, width: panel.dataset.layoutWidth}));
    const copy = items => items.map(item => ({...item}));
    let layout = copy(defaults), snapshot = null, editing = false, drag = null;

    function announce(message) {
        status.textContent = message;
    }

    function restore() {
        try {
            const raw = localStorage.getItem(storageKey);
            if (raw === null) return;
            const saved = JSON.parse(raw);
            if (saved?.version !== 1 || !Array.isArray(saved.panels)) throw new Error('Layoutformat');
            const seen = new Set();
            layout = [];
            for (const item of saved.panels) {
                if (!item || !byId.has(item.id) || seen.has(item.id)) continue;
                seen.add(item.id);
                const fallback = defaults.find(panel => panel.id === item.id);
                layout.push({id: item.id, width: ['full', 'half'].includes(item.width) ? item.width : fallback.width});
            }
            // Neue Bedienfelder nach Updates ergänzen; fremde/veraltete Kennungen ignorieren.
            layout.push(...copy(defaults.filter(item => !seen.has(item.id))));
        } catch (error) {
            layout = copy(defaults);
            announce(error instanceof SyntaxError || error.message === 'Layoutformat'
                ? 'Gespeichertes Layout unlesbar. Das Standardlayout wurde geladen.'
                : 'Browserspeicher nicht verfügbar. Layoutänderungen gelten nur bis zum Neuladen.');
        }
    }

    function apply() {
        const focused = document.activeElement;
        for (const [index, item] of layout.entries()) {
            const panel = byId.get(item.id);
            if (grid.children[index] !== panel) grid.insertBefore(panel, grid.children[index] || null);
            panel.dataset.layoutWidth = item.width;
            panel.querySelector('.layout-controls').hidden = !editing;
            panel.querySelector('.layout-width').value = item.width;
            panel.querySelector('.layout-earlier').disabled = index === 0;
            panel.querySelector('.layout-later').disabled = index === layout.length - 1;
        }
        if (focused && grid.contains(focused)) {
            const target = focused.disabled ? focused.closest('.workspace-panel').querySelector('.layout-handle') : focused;
            target.focus({preventScroll: true});
        }
        document.dispatchEvent(new Event('workspace-layout-change'));
    }

    function moved(id) {
        const title = byId.get(id).querySelector('h2').textContent;
        announce(`${title}: Position ${layout.findIndex(item => item.id === id) + 1} von ${layout.length}. Noch nicht gespeichert.`);
    }

    function moveTo(id, index) {
        const from = layout.findIndex(item => item.id === id);
        const to = Math.max(0, Math.min(layout.length - 1, index));
        if (from === to) return;
        layout.splice(to, 0, layout.splice(from, 1)[0]);
        apply();
        moved(id);
    }

    function clearTarget() {
        for (const panel of panels) panel.classList.remove('layout-drop-before', 'layout-drop-after');
    }

    function pointAtTarget() {
        clearTarget();
        drag.target = null;
        const bounds = grid.getBoundingClientRect();
        if (drag.x < bounds.left || drag.x > bounds.right || drag.y < bounds.top || drag.y > bounds.bottom) return;
        if (document.elementFromPoint(drag.x, drag.y)?.closest('.workspace-panel') === drag.panel) return;
        let distance = Infinity;
        for (const panel of panels) {
            if (panel === drag.panel) continue;
            const rect = panel.getBoundingClientRect();
            const dx = Math.max(rect.left - drag.x, 0, drag.x - rect.right);
            const dy = Math.max(rect.top - drag.y, 0, drag.y - rect.bottom);
            const candidate = Math.hypot(dx, dy);
            if (candidate < distance) {
                distance = candidate;
                drag.target = panel;
                drag.after = drag.y >= rect.top + rect.height / 2;
            }
        }
        drag.target?.classList.add(drag.after ? 'layout-drop-after' : 'layout-drop-before');
    }

    function scrollWhileDragging() {
        if (!drag?.active) return;
        const margin = 85;
        const top = editor.getBoundingClientRect().bottom + margin;
        const delta = drag.y < top ? -16 : drag.y > window.innerHeight - margin ? 16 : 0;
        if (delta) {
            window.scrollBy(0, delta);
            pointAtTarget();
        }
        drag.frame = requestAnimationFrame(scrollWhileDragging);
    }

    function finishDrag(commit) {
        if (!drag) return;
        const current = drag;
        drag = null;
        cancelAnimationFrame(current.frame);
        current.ghost?.remove();
        current.panel.classList.remove('layout-drag-source');
        document.body.classList.remove('layout-dragging');
        clearTarget();
        if (current.handle.hasPointerCapture(current.pointerId)) current.handle.releasePointerCapture(current.pointerId);
        if (commit && current.active && current.target) {
            const remaining = layout.filter(item => item.id !== current.id);
            const targetIndex = remaining.findIndex(item => item.id === current.target.dataset.layoutId);
            moveTo(current.id, targetIndex + (current.after ? 1 : 0));
        }
        current.handle.focus({preventScroll: true});
    }

    for (const panel of panels) {
        const id = panel.dataset.layoutId;
        const title = panel.querySelector('h2').textContent;
        const controls = document.createElement('div');
        controls.className = 'layout-controls';
        controls.hidden = true;
        controls.innerHTML = '<button type="button" class="button button-muted layout-handle">⠿ Verschieben</button>' +
            '<button type="button" class="button button-muted layout-earlier">Nach vorn</button>' +
            '<button type="button" class="button button-muted layout-later">Nach hinten</button>' +
            '<label>Breite<select class="layout-width"><option value="full">Volle Breite</option><option value="half">Halbe Breite</option></select></label>';
        panel.prepend(controls);
        const handle = controls.querySelector('.layout-handle');
        handle.setAttribute('aria-label', `${title} verschieben`);
        handle.setAttribute('aria-describedby', 'layout-help');
        for (const [selector, action] of [['.layout-earlier', 'Nach vorn'], ['.layout-later', 'Nach hinten'], ['.layout-width', 'Breite']]) {
            controls.querySelector(selector).setAttribute('aria-label', `${title}: ${action}`);
        }
        controls.querySelector('.layout-earlier').addEventListener('click', () => moveTo(id, layout.findIndex(item => item.id === id) - 1));
        controls.querySelector('.layout-later').addEventListener('click', () => moveTo(id, layout.findIndex(item => item.id === id) + 1));
        controls.querySelector('.layout-width').addEventListener('change', event => {
            layout.find(item => item.id === id).width = event.target.value;
            apply();
            announce(`${title}: ${event.target.selectedOptions[0].textContent}. Noch nicht gespeichert.`);
        });
        handle.addEventListener('keydown', event => {
            const index = layout.findIndex(item => item.id === id);
            const positions = {ArrowUp: index - 1, ArrowLeft: index - 1, ArrowDown: index + 1, ArrowRight: index + 1, Home: 0, End: layout.length - 1};
            if (!editing || drag || !Object.hasOwn(positions, event.key)) return;
            event.preventDefault();
            moveTo(id, positions[event.key]);
        });
        handle.addEventListener('pointerdown', event => {
            if (!editing || drag || event.button !== 0 || !event.isPrimary) return;
            event.preventDefault();
            handle.focus({preventScroll: true});
            drag = {id, panel, handle, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY,
                x: event.clientX, y: event.clientY, active: false, target: null};
            handle.setPointerCapture(event.pointerId);
        });
        handle.addEventListener('lostpointercapture', () => finishDrag(false));
    }

    document.addEventListener('pointermove', event => {
        if (!drag || drag.pointerId !== event.pointerId) return;
        drag.x = event.clientX;
        drag.y = event.clientY;
        if (!drag.active && Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < 6) return;
        event.preventDefault();
        if (!drag.active) {
            drag.active = true;
            drag.panel.classList.add('layout-drag-source');
            document.body.classList.add('layout-dragging');
            drag.ghost = document.createElement('div');
            drag.ghost.className = 'layout-drag-label';
            drag.ghost.textContent = drag.panel.querySelector('h2').textContent;
            drag.ghost.setAttribute('aria-hidden', 'true');
            document.body.append(drag.ghost);
            drag.frame = requestAnimationFrame(scrollWhileDragging);
        }
        drag.ghost.style.left = `${Math.max(4, Math.min(drag.x + 14, window.innerWidth - drag.ghost.offsetWidth - 4))}px`;
        drag.ghost.style.top = `${Math.max(4, Math.min(drag.y + 14, window.innerHeight - drag.ghost.offsetHeight - 4))}px`;
        pointAtTarget();
    }, {passive: false});
    document.addEventListener('pointerup', event => {
        if (drag?.pointerId === event.pointerId) finishDrag(true);
    });
    document.addEventListener('pointercancel', event => {
        if (drag?.pointerId === event.pointerId) finishDrag(false);
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && drag) {event.preventDefault(); finishDrag(false);}
    });
    window.addEventListener('blur', () => finishDrag(false));

    function closeEditor() {
        finishDrag(false);
        editing = false;
        editor.hidden = true;
        launch.disabled = false;
        launch.setAttribute('aria-expanded', 'false');
        grid.classList.remove('layout-editing');
        apply();
        launch.focus({preventScroll: true});
    }

    launch.addEventListener('click', () => {
        snapshot = copy(layout);
        editing = true;
        editor.hidden = false;
        launch.disabled = true;
        launch.setAttribute('aria-expanded', 'true');
        grid.classList.add('layout-editing');
        apply();
        announce('Bearbeitungsmodus aktiv. Änderungen sind noch nicht gespeichert.');
        document.querySelector('#layout-title').focus();
    });
    document.querySelector('#save-layout').addEventListener('click', () => {
        try {
            localStorage.setItem(storageKey, JSON.stringify({version: 1, panels: layout}));
            announce('Layout in diesem Browser gespeichert.');
        } catch (error) {
            announce('Layout übernommen. Speichern im Browser nicht möglich; die Anordnung gilt nur bis zum Neuladen.');
        }
        closeEditor();
    });
    document.querySelector('#cancel-layout').addEventListener('click', () => {
        layout = copy(snapshot);
        closeEditor();
        announce('Layoutänderungen verworfen.');
    });
    document.querySelector('#reset-layout').addEventListener('click', () => {
        finishDrag(false);
        layout = copy(defaults);
        apply();
        announce('Standardlayout wiederhergestellt. Zum Übernehmen „Speichern“ wählen.');
    });
    // Ein Demoauftrag setzt nur Auftragsdaten zurück, keine Layoutauswahl.
    document.querySelector('#job-form').addEventListener('reset', () => queueMicrotask(apply));

    restore();
    apply();
    launch.hidden = false;
})();
