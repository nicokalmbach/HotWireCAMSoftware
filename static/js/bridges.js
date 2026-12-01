"use strict";

let bridgeOverrides = [], bridgePreview = null, bridgeDrag = null;

function bridgeAt(guide, percentage) {
    const phase = percentage/100, parameters = guide.parameters, points = guide.path;
    let i = 0;
    while (i < points.length-2 && parameters[i+1] <= phase) i++;
    const fraction = (phase-parameters[i])/(parameters[i+1]-parameters[i]);
    return points[i].map((p,k) => p+(points[i+1][k]-p)*fraction);
}
function bridgeScene() {
    if (!bridgePreview || !form.elements.include_holes.checked) return [];
    return bridgePreview.bridges.map(proposal => {
        const override = bridgeOverrides.find(item => `${item.xy_contour}:${item.uv_contour}` === proposal.id);
        const bridge = {...proposal, ...override, manual:Boolean(override)};
        const parent = bridgePreview.contours.find(item => item.id === bridge.parent_id);
        const child = bridgePreview.contours.find(item => item.id === bridge.id);
        return {...bridge, path:[bridgeAt(parent,bridge.parent),bridgeAt(child,bridge.child)]};
    });
}
function updateBridgeControls() {
    const tools = document.querySelector('#bridge-tools'), select = document.querySelector('#bridge-select');
    const bridges = bridgeScene();
    tools.hidden = !form.elements.include_holes.checked || (!bridges.length && !bridgeOverrides.length);
    const ids = bridges.map(item => item.id).join('|');
    if (select.dataset.ids !== ids) {
        const selected = select.value;
        select.replaceChildren(...bridges.map(item => {
            const option = document.createElement('option'); option.value = item.id;
            option.textContent = `Innenkontur XY ${item.xy_contour+1} / UV ${item.uv_contour+1}`;
            return option;
        }));
        if (bridges.some(item => item.id === selected)) select.value = selected;
        select.dataset.ids = ids;
    }
    const bridge = bridges.find(item => item.id === select.value);
    select.disabled = !bridge;
    for (const end of ['parent','child']) {
        const input = document.querySelector('#bridge-'+end);
        input.disabled = !bridge;
        if (bridge) input.value = bridge[end];
        document.querySelector('#bridge-'+end+'-value').textContent = bridge ? `${bridge[end].toFixed(1)} %` : '';
    }
    document.querySelector('#reset-bridges').disabled = !bridgeOverrides.length;
    document.querySelector('#bridge-help').textContent = !bridge
        ? 'Lochverbindungen passen nicht mehr zum Profil. Mit „Lochverbindungen automatisch“ neue Übergänge berechnen.'
        : `${bridge.manual ? 'Manuell angepasst' : 'Automatisch gewählt'}: Rosa Griffe entlang der Konturen ziehen oder die Regler verwenden. XY und UV bleiben einander zugeordnet. Jede Verbindung wird als Schlitz hin und auf demselben Weg zurück geschnitten. Escape bricht das Ziehen ab.`;
}
function editBridge(bridge, changes) {
    const value = {xy_contour:bridge.xy_contour, uv_contour:bridge.uv_contour,
        parent:bridge.parent, child:bridge.child, ...changes};
    bridgeOverrides = bridgeOverrides.filter(item => `${item.xy_contour}:${item.uv_contour}` !== bridge.id);
    bridgeOverrides.push(value);
    invalidate(true);
}
function clearBridgeEdits() {
    if (bridgeDrag) finishBridgeDrag(null,true);
    bridgeOverrides = []; bridgePreview = null;
}
function rememberBridges(response) {
    bridgePreview = {bridges:response.bridges || [], contours:response.route_contours || []};
}
function hitBridgeHandle(event) {
    const point = canvasPoint(event), rect = canvas.getBoundingClientRect();
    const radius = 13*canvas.width/Math.max(1,rect.width);
    return (canvas.bridgeHandles || []).map(handle => ({handle, distance:Math.hypot(handle.screen[0]-point[0],handle.screen[1]-point[1])}))
        .filter(hit => hit.distance <= radius).sort((a,b) => a.distance-b.distance)[0]?.handle;
}
function beginBridgeDrag(event) {
    if (event.button !== 0 || accessPick || accessDrag || dragging || bridgeDrag) return false;
    const handle = hitBridgeHandle(event);
    if (!handle) return false;
    document.querySelector('#bridge-select').value = handle.id;
    bridgeDrag = {...handle, pointerId:event.pointerId, pointer:canvasPoint(event),
        original:bridgeOverrides.map(item => ({...item})), preview:bridgePreview,
        transform:canvas.workspaceTransform, changed:false};
    stopPlayback(); canvas.focus({preventScroll:true});
    canvas.setPointerCapture(event.pointerId); canvas.classList.add('moving'); event.preventDefault(); draw();
    return true;
}
function moveBridgeDrag(event) {
    const drag = bridgeDrag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const screen = canvasPoint(event);
    if (!drag.changed && Math.hypot(...screen.map((v,i) => v-drag.pointer[i]))*canvas.getBoundingClientRect().width/canvas.width < 3) return;
    const bridge = bridgeScene().find(item => item.id === drag.id);
    if (!bridge) return;
    const guide = bridgePreview.contours.find(item => item.id === (drag.end === 'parent' ? bridge.parent_id : bridge.id));
    const point = drag.transform.unproject(...screen, drag.side === 'xy' ? drag.transform.block.z0 : drag.transform.block.z1);
    const side = drag.side === 'xy' ? 0 : 2;
    let distance = Infinity, phase = 0;
    for (let i=0; i<guide.path.length-1; i++) {
        const a = guide.path[i].slice(side,side+2), b = guide.path[i+1].slice(side,side+2);
        const delta = b.map((v,k) => v-a[k]), length = delta.reduce((sum,v) => sum+v*v,0);
        const fraction = length ? Math.max(0,Math.min(1,delta.reduce((sum,v,k) => sum+(point[k]-a[k])*v,0)/length)) : 0;
        const d = Math.hypot(...a.map((v,k) => point[k]-v-fraction*delta[k]));
        if (d < distance) {
            distance = d; phase = guide.parameters[i]+fraction*(guide.parameters[i+1]-guide.parameters[i]);
        }
    }
    drag.changed = true;
    editBridge(bridge,{[drag.end]:phase*100});
}
function finishBridgeDrag(event, cancel=false) {
    const drag = bridgeDrag;
    if (!drag || (event && drag.pointerId !== event.pointerId)) return;
    bridgeDrag = null;
    canvas.classList.remove('moving','can-move-access');
    if (canvas.hasPointerCapture(drag.pointerId)) canvas.releasePointerCapture(drag.pointerId);
    if (cancel && drag.changed) {bridgeOverrides = drag.original; bridgePreview = drag.preview; invalidate(true);}
    else draw();
}
function initializeBridges() {
    document.querySelector('#bridge-select').addEventListener('change',draw);
    for (const end of ['parent','child']) document.querySelector('#bridge-'+end).addEventListener('input',event => {
        const bridge = bridgeScene().find(item => item.id === document.querySelector('#bridge-select').value);
        if (bridge) editBridge(bridge,{[end]:Number(event.target.value)});
    });
    document.querySelector('#reset-bridges').addEventListener('click',() => {
        if (bridgeDrag) finishBridgeDrag(null,true);
        bridgeOverrides = []; invalidate(true);
    });
    document.addEventListener('keydown',event => {
        if (event.key === 'Escape' && bridgeDrag) {event.preventDefault(); finishBridgeDrag(null,true);}
    });
}
