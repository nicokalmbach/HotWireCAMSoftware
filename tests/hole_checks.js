// Reale Import-/Planungsanfragen und verschiebbare Schlitzverbindungen prüfen.
async function checkHoles(frame) {
    const d = frame.contentDocument, w = frame.contentWindow;
    const form = d.querySelector('#job-form'), canvas = d.querySelector('#preview');
    const check = (condition,message) => {if (!condition) throw new Error('Lochschnitt: '+message);};
    const change = (element,value) => {element.value=value; element.dispatchEvent(new w.Event('input',{bubbles:true}));};
    const select = (id,value) => {d.querySelector('#'+id).value=value; d.querySelector('#'+id).dispatchEvent(new w.Event('change',{bubbles:true}));};
    let response, payload, requests=0;
    const fetch = w.fetch.bind(w), capture = canvas.setPointerCapture;
    w.fetch = async (url,options) => {
        if (url === '/api/plan') {requests++; payload=JSON.parse(options.body);}
        const result = await fetch(url,options);
        if (url === '/api/plan' && result.ok) response=await result.clone().json();
        return result;
    };
    async function upload(svg,name) {
        const transfer = new w.DataTransfer();
        transfer.items.add(new w.File([svg],name,{type:'image/svg+xml'}));
        d.querySelector('#insert-side').value='xy';
        d.querySelector('#profile-file').files=transfer.files;
        d.querySelector('#profile-file').dispatchEvent(new w.Event('change',{bubbles:true}));
        await waitFor(() => d.querySelector('#info-xy').textContent.includes(name));
    }
    function eventAt(screen, extra={}) {
        const rect=canvas.getBoundingClientRect();
        return {clientX:rect.left+screen[0]*rect.width/canvas.width,
            clientY:rect.top+screen[1]*rect.height/canvas.height, pointerId:41, button:0, bubbles:true, ...extra};
    }
    function drag(end,percentage,finish='pointerup',side='uv') {
        const handle=canvas.bridgeHandles.find(item => item.end===end && item.side===side);
        check(handle,'Verschiebegriff fehlt');
        const bridge=response.bridges.find(item => item.id===handle.id);
        const guide=response.route_contours.find(item => item.id===(end==='parent'?bridge.parent_id:bridge.id));
        const point=w.bridgeAt(guide,percentage), offset=side==='xy'?0:2;
        const transform=canvas.workspaceTransform;
        const target=transform.project(point[offset],point[offset+1],side==='xy'?transform.block.z0:transform.block.z1);
        canvas.dispatchEvent(new w.PointerEvent('pointerdown',eventAt(handle.screen)));
        canvas.dispatchEvent(new w.PointerEvent('pointermove',eventAt(target)));
        if (finish==='escape') d.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
        else canvas.dispatchEvent(new w.PointerEvent(finish,eventAt(target)));
    }
    const ready = () => !d.querySelector('#download').disabled;
    try {
        d.querySelector('#demo').click();
        change(form.elements.block_height,260);
        if (!d.querySelector('#same-profile').checked) d.querySelector('#same-profile').click();
        change(form.elements.s_max,1000);
        if (!form.elements.controller_confirmed.checked) form.elements.controller_confirmed.click();
        const svg=await (await fetch('/_ui_ring.svg')).text();
        await upload(svg,'ring.svg');
        form.requestSubmit();
        await waitFor(() => ready() && response?.contour_count===2 && response.route_contours[0].path.length>200);
        check(form.elements.include_holes.checked,'Innenkonturen nicht standardmäßig aktiviert');
        check(!d.querySelector('#bridge-tools').hidden && d.querySelector('#bridge-select').options.length===1,'Lochwerkzeuge fehlen');
        check(form.elements.xy_contour.options[1].textContent.includes('Loch'),'Locherkennung fehlt in der Auswahl');
        check(response.bridges[0].path.length===2 && response.program.checked,'Verbindung oder geprüftes Programm fehlt');
        const positions=()=>['xy_x','xy_y','uv_x','uv_y'].map(name=>form.elements[name].value).join('|');
        const initialPositions=positions();
        change(d.querySelector('#bridge-parent'),25); change(d.querySelector('#bridge-child'),25);
        check(!ready(),'Manueller Übergang verwirft Export nicht sofort');
        await waitFor(() => ready() && response.bridges[0].manual && response.bridges[0].parent===25 && response.bridges[0].child===25);
        check(payload.bridges.length===1 && payload.bridges[0].parent===25 && payload.bridges[0].child===25,'Reglerwerte fehlen in API-Anfrage');
        check(positions()===initialPositions,'Lochverbindung verschiebt Profil');
        const [a,b]=response.bridges[0].path, segments=response.sections.slice(1).map((p,i)=>JSON.stringify([response.sections[i],p]));
        check(segments.includes(JSON.stringify([a,b])) && segments.includes(JSON.stringify([b,a])),'Hin-/Rückweg nicht identisch');
        change(d.querySelector('#bridge-child'),75);
        await waitFor(() => d.querySelector('#placement-feedback').textContent.includes('Manuelle Lochverbindung'));
        check(!ready() && !d.querySelector('#bridge-child').disabled,'Ungültiger Übergang exportierbar oder nicht mehr bearbeitbar');
        change(d.querySelector('#bridge-child'),25);
        await waitFor(ready);
        d.querySelector('#reset-bridges').click();
        await waitFor(() => ready() && !response.bridges[0].manual);
        check(payload.bridges.length===0,'Automatik behält manuelle Vorgaben');
        select('view','wire'); canvas.setPointerCapture=()=>{};
        drag('parent',25); drag('child',25);
        await waitFor(() => ready() && response.bridges[0].manual && Math.abs(response.bridges[0].parent-25)<.2 && Math.abs(response.bridges[0].child-25)<.2);
        check(positions()===initialPositions,'Räumliches Ziehen verschiebt Profil');
        const original=JSON.stringify(payload.bridges);
        drag('parent',30,'pointercancel');
        await waitFor(ready);
        check(JSON.stringify(payload.bridges)===original,'Pointerabbruch stellt Übergang nicht wieder her');
        drag('child',30,'escape');
        await waitFor(ready);
        check(JSON.stringify(payload.bridges)===original,'Escape stellt Übergang nicht wieder her');
        select('view','xy');
        drag('parent',30,'pointerup','xy'); drag('child',30,'pointerup','xy');
        await waitFor(() => ready() && Math.abs(response.bridges[0].parent-30)<.2 && Math.abs(response.bridges[0].child-30)<.2);
        change(form.elements.xy_x,Number(form.elements.xy_x.value)+1);
        await waitFor(ready);
        check(response.bridges[0].manual && Math.abs(response.bridges[0].parent-30)<.2,'Platzierung verliert manuelle Verbindung');
        form.elements.include_holes.click();
        await waitFor(() => ready() && response.contour_count===1);
        check(d.querySelector('#bridge-tools').hidden && canvas.bridgeHandles.length===0,'Abgewählte Löcher bleiben im Modell');
        form.elements.include_holes.click();
        await waitFor(() => ready() && response.contour_count===2 && !response.bridges[0].manual);
        // Innerer Teilpfad zuerst: größte umschließende Kontur automatisch auswählen.
        await upload('<svg width="180mm" height="180mm" viewBox="0 0 180 180"><rect x="20" y="30" width="20" height="25"/><rect width="180" height="180"/><rect x="130" y="100" width="20" height="25"/></svg>','mehrere.svg');
        await waitFor(() => ready() && response.contour_count===3);
        check(form.elements.xy_contour.value==='1' && form.elements.uv_contour.value==='1','Innere Erstkontur als Außenkontur ausgewählt');
        check(d.querySelector('#bridge-select').options.length===2,'Mehrere Löcher nicht auswählbar');
        const second=d.querySelector('#bridge-select').options[1].value;
        select('bridge-select',second);
        check(canvas.bridgeHandles.every(handle => handle.id===second),'Auswahl zeigt falsche Übergangsgriffe');
        frame.style.width='360px'; await sleep(60);
        check(d.documentElement.scrollWidth<=d.documentElement.clientWidth,'Lochwerkzeuge verursachen mobilen Seitenüberlauf');
        frame.style.width='1280px';
        check(requests>8,'Planungsablauf nicht tatsächlich geprüft');
    } finally {w.fetch=fetch; canvas.setPointerCapture=capture; frame.style.width='1280px';}
}
