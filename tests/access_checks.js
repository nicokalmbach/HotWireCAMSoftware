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
        const proposedExit = [...'xyuv'].map(axis => value('exit_'+axis));
        select('view','wire');
        click('pick-entry');
        check(!form.elements.access.checked && form.elements.auto_access.checked && canvas.classList.contains('picking-access'), 'Bearbeitung schaltet Automatik vor der Änderung aus');
        check(d.querySelector('#pick-entry').getAttribute('aria-pressed') === 'true', 'Aktives Werkzeug nicht markiert');
        const count = requests;
        check(!d.querySelector('#download').disabled, 'Auswählen verwirft unveränderten Export');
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
        check([... 'xyuv'].every((axis,i) => value('exit_'+axis) === proposedExit[i]), 'Automatische Ausfahrt beim Ändern der Einfahrt verloren');
        check(d.querySelector('#download').disabled, 'Änderung verwirft alten Export nicht');
        await waitFor(() => requests > count && !d.querySelector('#download').disabled);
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
        const previousPoint = [value('entry_u'), value('entry_v')];
        click('pick-entry'); key('ArrowUp'); key('ArrowLeft',true); key('Enter');
        check(value('entry_u') === previousPoint[0]-10 && value('entry_v') === previousPoint[1]+1 && value('entry_y') === 60, 'Tastaturauswahl startet nicht am vorhandenen Punkt');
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

async function checkAutomaticAccess(frame) {
    const d=frame.contentDocument,w=frame.contentWindow,form=d.querySelector('#job-form'),canvas=d.querySelector('#preview');
    const check=(ok,message)=>{if(!ok)throw new Error(message);};
    const click=id=>d.querySelector('#'+id).click();
    const values=phase=>[...'xyuv'].map(axis=>Number(form.elements[phase+'_'+axis].value));
    const near=(a,b)=>a.every((v,i)=>Math.abs(v-b[i])<1e-4);
    const side=value=>{d.querySelector('#access-side').value=value;d.querySelector('#access-side').dispatchEvent(new w.Event('change',{bubbles:true}));};
    const position=point=>{const r=canvas.getBoundingClientRect();return {clientX:r.left+point[0]*r.width/canvas.width,clientY:r.top+point[1]*r.height/canvas.height};};
    function event(type,p) {
        const init={...p,button:0,bubbles:true,pointerId:82,isPrimary:true,cancelable:true};
        const e=type==='click'?new w.MouseEvent(type,init):new w.PointerEvent(type,init);
        Object.defineProperties(e,{clientX:{value:p.clientX},clientY:{value:p.clientY}});canvas.dispatchEvent(e);
    }
    function grab(phase,name,dy) {
        const h=canvas.accessHandles.find(h=>h.phase===phase && h.side===name);check(h,'Automatischer Griff fehlt');
        const start=position(h.screen),end=position([h.screen[0],h.screen[1]-dy*canvas.workspaceTransform.scale]);
        event('pointerdown',start);if(dy)event('pointermove',end);return end;
    }
    function release(end,cancel=false) {event(cancel?'pointercancel':'pointerup',end);event('click',end);}
    const capture=canvas.setPointerCapture;canvas.setPointerCapture=()=>{};
    const ready=()=>!d.querySelector('#download').disabled;
    async function automatic() {click('reset-access');await waitFor(ready);check(form.elements.auto_access.checked && !form.elements.access.checked,'Automatik nicht wiederhergestellt');}
    try {
        click('demo');form.elements.s_max.value=2000;form.elements.controller_confirmed.click();form.requestSubmit();await waitFor(ready);
        check(form.elements.auto_access.checked && !form.elements.access.checked && canvas.accessHandles.length===4,'Automatische Ausgangspunkte fehlen');
        const entry=values('entry'),exit=values('exit');
        const a=canvas.accessHandles.find(h=>h.phase==='entry' && h.side==='xy'),b=canvas.accessHandles.find(h=>h.phase==='exit' && h.side==='xy');
        check(Math.hypot(a.screen[0]-b.screen[0],a.screen[1]-b.screen[1])>20,'Zusammenliegende Punkte nicht getrennt greifbar');
        const profile=['xy_x','xy_y','uv_x','uv_y'].map(name=>form.elements[name].value).join('|');
        let end=grab('entry','xy',10);
        check(near(values('entry'),entry.map((v,i)=>v+(i%2?10:0))) && near(values('exit'),exit),'Ziehen springt oder verliert automatischen Gegenpunkt');
        check(!ready(),'Ziehen verwirft Export nicht');release(end);await waitFor(ready);
        await automatic();end=grab('entry','xy',12);release(end,true);await waitFor(ready);
        check(form.elements.auto_access.checked && near(values('entry'),entry),'Pointerabbruch übernimmt Änderung');
        end=grab('exit','uv',8);canvas.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));release(end);await waitFor(ready);
        check(form.elements.auto_access.checked && near(values('exit'),exit),'Escape verliert Automatik oder Ausfahrt');
        side('uv');end=grab('entry','uv',8);release(end);
        check(near(values('entry'),entry.map((v,i)=>v+(i===3?8:0))) && near(values('exit'),exit),'UV-Griff verändert XY oder Ausfahrt');
        side('both');const tilted=values('entry');end=grab('entry','xy',5);release(end);
        check(near(values('entry'),tilted.map((v,i)=>v+(i%2?5:0))),'Gemeinsames Ziehen verliert Drahtneigung');
        side('uv');const oldExit=values('exit');end=grab('exit','uv',0);release(end);
        check(near(values('exit'),oldExit) && d.querySelector('#pick-exit').getAttribute('aria-pressed')==='true','Griffklick startet keine Auswahl');
        click('cancel-access-pick');
        check(['xy_x','xy_y','uv_x','uv_y'].map(name=>form.elements[name].value).join('|')===profile,'Zugangspunkte verschieben Profile');
        await automatic();
        const oldY=values('entry')[1];form.elements.xy_y.value=Number(form.elements.xy_y.value)+10;form.elements.xy_y.dispatchEvent(new w.Event('input',{bubbles:true}));
        check(!canvas.accessHandles.length && form.elements.entry_y.value==='','Veraltete Automatikpunkte bleiben greifbar');await waitFor(ready);
        check(Math.abs(values('entry')[1]-oldY-10)<1e-4,'Automatik folgt Profiländerung nicht');
        side('both');const unchangedEntry=values('entry'),chosenUV=grab('exit','uv',0);release(chosenUV);
        check(d.querySelector('#access-pick-help').textContent.includes('UV-Ebene'),'UV-Griff mit gemeinsamer Bearbeitung wählt falsche Ebene');
        const t=canvas.workspaceTransform,z=t.block.z1;
        const target=position([105+(-150+z*.65-t.minX)*t.scale,65+(-90+z*.25-t.minY)*t.scale]);
        event('pointerdown',target);event('pointerup',target);event('click',target);
        check(near(values('exit'),[-150,90,-150,90]) && near(values('entry'),unchangedEntry),'Griffklick und neuer Punkt verlieren Einfahrt');
        d.querySelector('#view').value='xy';d.querySelector('#view').dispatchEvent(new w.Event('change',{bubbles:true}));
        const before2D=values('entry'),drag2D=grab('entry','xy',5);release(drag2D);
        check(near(values('entry'),before2D.map((v,i)=>v+(i%2?5:0))),'Zugangsgriff im Seitenschnitt springt');
    } finally {canvas.setPointerCapture=capture;}
}

async function checkShortStart(frame) {
    const d=frame.contentDocument,w=frame.contentWindow,form=d.querySelector('#job-form'),canvas=d.querySelector('#preview');
    const check=(ok,message)=>{if(!ok)throw new Error('Kurze Anfahrt: '+message);};
    const ready=()=>!d.querySelector('#download').disabled;
    let response,payload;
    const originalFetch=w.fetch;
    w.fetch=async (url,options)=>{
        if(url==='/api/plan')payload=JSON.parse(options.body);
        const result=await originalFetch.call(w,url,options);
        if(url==='/api/plan' && result.ok)response=await result.clone().json();
        return result;
    };
    try {
        d.querySelector('#demo').click();
        const values={width:500,height:400,span:700,block_width:300,block_height:300,block_span:300,s_max:1000};
        for(const [name,value] of Object.entries(values))form.elements[name].value=value;
        if(!d.querySelector('#same-profile').checked)d.querySelector('#same-profile').click();
        form.elements.controller_confirmed.click();
        check(form.elements.auto_start.checked,'Startwahl nicht standardmäßig aktiv');
        const transfer=new w.DataTransfer();
        transfer.items.add(new w.File(['<svg width="200mm" height="200mm" viewBox="0 0 200 200"><rect width="200" height="200"/></svg>'],'quadrat.svg',{type:'image/svg+xml'}));
        d.querySelector('#profile-file').files=transfer.files;
        d.querySelector('#profile-file').dispatchEvent(new w.Event('change',{bubbles:true}));
        await waitFor(()=>d.querySelector('#info-xy').textContent.includes('quadrat.svg'));
        form.requestSubmit();await waitFor(ready);
        check(response.sections[1][0]>100 && response.sections[1][1]>250 && response.approach.length===2,'Quadrat beginnt nicht rechts oben mit direkter Kaltanfahrt');
        check(JSON.stringify(response.start)===JSON.stringify(response.end),'Ein-/Ausfahrt verwenden verschiedene Schlitze');
        form.elements.auto_start.click();await waitFor(ready);
        check(response.sections[1][0]<0 && response.contour_phase===null,'Fester SVG-Start wird nicht wiederhergestellt');
        form.elements.auto_start.click();await waitFor(ready);
        const phase=response.contour_phase, contour=response.sections.slice(1,-1);
        d.querySelector('#pick-entry').click();
        for(const key of ['ArrowUp','Enter'])canvas.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
        await waitFor(ready);
        check(form.elements.access.checked && form.elements.auto_start.disabled,'Manueller Zugang nicht übernommen');
        check(payload.contour_phase===phase && JSON.stringify(response.sections.slice(1,-1))===JSON.stringify(contour),'Manuelle Korrektur verliert optimierten Konturstart');
        form.elements.xy_start.value=50;form.elements.xy_end.value=50;
        form.elements.uv_start.value=50;form.elements.uv_end.value=50;
        form.elements.xy_start.dispatchEvent(new w.Event('input',{bubbles:true}));await waitFor(ready);
        check(!('contour_phase' in payload) && response.contour_phase===null,'Neue Startvorgabe behält alte Startwahl');
    } finally {w.fetch=originalFetch;}
}
