import {useCallback, useEffect, useId, useRef, useState} from 'react';
import {fit, home, measure, openingView, zoomAt, type Box, type Mark, type Point, type View} from './geometry';
import {indexText, search, type TextIndex} from './search';
import {Icon} from './icons';
import {CanvasEditor} from './CanvasEditor';
import type {Page} from './prepare';

export function Tool({icon, label, onClick, active, disabled}: {
  icon:string; label:string; onClick:()=>void; active?:boolean; disabled?:boolean
}) {
  return <button className="icon-btn" type="button" title={label} aria-label={label}
    aria-pressed={active} disabled={disabled} onClick={onClick}><Icon name={icon} size={18}/></button>;
}

const emptyBounds = {x:0,y:0,w:640,h:400};
const mapWidth = 192, mapHeight = 112;
const gap = 8;
function Minimap({bounds, marks, view, size, move}: {
  bounds:Box; marks:Mark[]; view:View; size:Point; move:(p:Point)=>void
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const ratio = Math.min((mapWidth-2*gap)/bounds.w, (mapHeight-2*gap)/bounds.h);
  const x = (mapWidth - bounds.w*ratio)/2;
  const y = (mapHeight - bounds.h*ratio)/2;
  useEffect(() => {
    const canvas = ref.current!;
    const density = Math.min(devicePixelRatio || 1, 3);
    canvas.width = mapWidth*density; canvas.height = mapHeight*density;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(density,density);
    for (const mark of marks) {
      const px = x+(mark.x-bounds.x)*ratio, py = y+(mark.y-bounds.y)*ratio;
      const w = Math.max(.6,mark.w*ratio), h = Math.max(.6,mark.h*ratio);
      ctx.fillStyle = mark.color;
      if (mark.image?.complete && mark.image.naturalWidth) ctx.drawImage(mark.image,px,py,w,h);
      else ctx.fillRect(px,py,w,h);
    }
  }, [marks,bounds,ratio,x,y]);
  const vx = x + (-view.x/view.scale-bounds.x)*ratio;
  const vy = y + (-view.y/view.scale-bounds.y)*ratio;
  const vw = size.x/view.scale*ratio;
  const vh = size.y/view.scale*ratio;
  return <section className="minimap" aria-label="Minimapa">
    <div className="map-title"><Icon name="map" size={15}/> Minimapa</div>
    <button className="map-surface" title="Centrar en el minimapa"
      aria-label="Centrar en el minimapa" onClick={e => {
        if (!e.detail) { move({x:bounds.x+bounds.w/2,y:bounds.y+bounds.h/2}); return }
        const rect=e.currentTarget.getBoundingClientRect();
        move({x:bounds.x+((e.clientX-rect.left)*mapWidth/rect.width-x)/ratio,
          y:bounds.y+((e.clientY-rect.top)*mapHeight/rect.height-y)/ratio});
      }}>
      <canvas ref={ref}/>
      <span className="map-viewport" style={{left:vx,top:vy,width:vw,height:vh}}/>
      {(vx+vw<0 || vy+vh<0 || vx>mapWidth || vy>mapHeight) &&
        <span className="map-offscreen" style={{left:Math.max(3,Math.min(mapWidth-3,vx+vw/2)),top:Math.max(3,Math.min(mapHeight-3,vy+vh/2))}}/>}
    </button>
  </section>;
}

function setInteraction(root:HTMLElement, select:boolean) {
  root.style.touchAction = select ? 'auto' : 'none';
  root.style.cursor = select ? 'text' : 'grab';
}

export function Viewer({page, dark, onFile, onEdit}: {page:Page; dark:boolean; onFile?:(file:File)=>void; onEdit?:(html:string)=>void}) {
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const doc = useRef<Document | null>(null);
  const viewRef = useRef<View>(home);
  const initial = useRef<View>(home);
  const sizeRef = useRef<Point>({x:0,y:0});
  const selectRef = useRef(false);
  const modeName = useId();
  const index = useRef<TextIndex | null>(null);
  const teardown = useRef<()=>void>(()=>{});
  const raf = useRef(0);
  const [view,setView] = useState(home);
  const [size,setSize] = useState(sizeRef.current);
  const [layout,setLayout] = useState<{bounds:Box; marks:Mark[]}>({bounds:emptyBounds,marks:[]});
  const [ready,setReady] = useState(false);
  const [paper,setPaper] = useState(false);
  const [grid,setGrid] = useState(true);
  const [showMap,setShowMap] = useState(true);
  const [select,setSelect] = useState(false);
  const [editing,setEditing] = useState(false);
  const refreshLayout = useRef<()=>void>(()=>{});
  const documentPrefix=useRef('');
  const [full,setFull] = useState(false);
  const [fullError,setFullError] = useState('');
  const [broken,setBroken] = useState(false);
  const [showBroken,setShowBroken] = useState(true);
  const [query,setQuery] = useState('');
  const [matches,setMatches] = useState<Range[]>([]);
  const [current,setCurrent] = useState(0);
  const [fallback,setFallback] = useState<Box[][]>([]);
  const input = useRef<HTMLInputElement>(null);

  const update = useCallback((next: View) => {
    viewRef.current = next;
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      const v = viewRef.current;
      doc.current?.documentElement.style.setProperty('transform', 'translate('+v.x+'px,'+v.y+'px) scale('+v.scale+')','important');
      setView(v);
    });
  }, []);
  const world = (rect: DOMRect): Box => {
    const root = doc.current!.documentElement;
    const origin = root.getBoundingClientRect();
    const scale = origin.width / root.offsetWidth || viewRef.current.scale;
    return {x:(rect.left-origin.left)/scale,y:(rect.top-origin.top)/scale,w:rect.width/scale,h:rect.height/scale};
  };
  const zoom = (factor:number) => {
    const v = viewRef.current;
    update(zoomAt(v,{x:sizeRef.current.x/2,y:sizeRef.current.y/2},v.scale*factor));
  };
  const go = useCallback((point:Point, scale = viewRef.current.scale) => {
    const {x,y} = sizeRef.current;
    update({x:x/2-point.x*scale,y:y/2-point.y*scale,scale});
  },[update]);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      sizeRef.current = {x:entry.contentRect.width,y:entry.contentRect.height};
      setSize(sizeRef.current);
    });
    observer.observe(stage.current!);
    const changed = () => setFull(Boolean(document.fullscreenElement));
    const find = (e:KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault(); input.current?.focus(); input.current?.select();
      }
    };
    document.addEventListener('keydown',find);
    document.addEventListener('fullscreenchange',changed);
    return () => {
      observer.disconnect();
      teardown.current();
      cancelAnimationFrame(raf.current);
      raf.current = 0;
      document.removeEventListener('keydown',find);
      document.removeEventListener('fullscreenchange',changed);
    };
  },[]);

  useEffect(() => {
    if (page.nativeOne && doc.current) doc.current.documentElement.dataset.theme = dark ? 'dark' : 'light';
  },[dark,page.nativeOne]);

  function loaded() {
    const d = frame.current?.contentDocument;
    if (!d?.body) return;
    teardown.current();
    doc.current = d;
    const root = d.documentElement;
    documentPrefix.current='<!doctype html>'+(root.cloneNode(false) as HTMLElement).outerHTML.slice(0,-7)+d.head.outerHTML;
    if (page.nativeOne) {
      root.dataset.theme = dark ? 'dark' : 'light';
    } else if (page.oneNote) {
      const transparent = [root,d.body].every(element => {
        const style = d.defaultView!.getComputedStyle(element);
        return style.backgroundColor === 'rgba(0, 0, 0, 0)' && style.backgroundImage === 'none';
      });
      setPaper(transparent);
    }
    // Keep a stable layout viewport while the camera changes.
    const width = Math.max(1000, stage.current!.clientWidth);
    for (const [name,value] of Object.entries({
      'transform-origin':'0 0','transform':'none','width':width+'px','min-width':width+'px',
      'position':'absolute','top':'0','left':'0','overflow':'visible',
    })) root.style.setProperty(name,value,'important');
    setInteraction(root, selectRef.current);
    const overlayStyle = d.createElement('style');
    overlayStyle.textContent = '::highlight(lienzo-matches){background:#ffe27c;color:#252000}::highlight(lienzo-current){background:#ff9852;color:#250f00}';
    d.head.append(overlayStyle);
    viewRef.current = {x:0,y:0,scale:1};
    let first = true;
    const refresh = () => {
      const actual = root.getBoundingClientRect();
      const transform = d.defaultView!.getComputedStyle(root).transform;
      const matrix = new DOMMatrixReadOnly(transform === 'none' ? undefined : transform);
      const measured = measure(d,rect=>({x:(rect.left-actual.left)/matrix.a,
        y:(rect.top-actual.top)/matrix.a,w:rect.width/matrix.a,h:rect.height/matrix.a}));
      setLayout(measured);
      index.current = null;
      if (first) {
        first = false;
        const {x,y} = sizeRef.current;
        initial.current = openingView(measured.bounds,x || stage.current!.clientWidth,y || stage.current!.clientHeight);
        update(initial.current);
        setReady(true);
      }
    };
    let refreshFrame = 0;
    const schedule = () => {
      cancelAnimationFrame(refreshFrame);
      refreshFrame = requestAnimationFrame(refresh);
    };
    const controller = new AbortController();
    const signal = controller.signal;
    refreshLayout.current = schedule;
    refresh();
    const observer = new ResizeObserver(schedule);
    observer.observe(d.body);
    d.fonts?.ready.then(() => { if (!controller.signal.aborted) schedule() });
    const checkImages = () => {
      if (Array.from(d.images).some(image=>image.hasAttribute('src') && image.complete && !image.naturalWidth)) setBroken(true);
    };
    checkImages();
    d.addEventListener('error',checkImages,{capture:true,signal});
    d.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault()},{signal});
    d.addEventListener('drop',e=>{
      if(!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      const file=e.dataTransfer.files[0];
      if(file) onFile?.(file);
    },{signal});
    d.addEventListener('load',schedule,{capture:true,signal});
    d.addEventListener('click',e => {
      if ((e.target as Element).closest('a,area,button,input,select,textarea')) e.preventDefault();
    },{signal});
    d.addEventListener('submit',e=>e.preventDefault(),{signal});
    d.addEventListener('dragstart',e=>e.preventDefault(),{signal});
    const pointers = new Map<number,Point>();
    const grip = (e:PointerEvent) => {
      if (selectRef.current || e.button !== 0 || pointers.size >= 2) return;
      e.preventDefault();
      (e.target as Element).setPointerCapture(e.pointerId);
      pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
      root.style.cursor = 'grabbing';
    };
    const drag = (e:PointerEvent) => {
      const prior = pointers.get(e.pointerId);
      if (!prior || selectRef.current) return;
      const next = {x:e.clientX,y:e.clientY};
      const current = viewRef.current;
      const other = [...pointers].find(([id])=>id!==e.pointerId)?.[1];
      if (other) {
        const before = {x:(prior.x+other.x)/2,y:(prior.y+other.y)/2};
        const after = {x:(next.x+other.x)/2,y:(next.y+other.y)/2};
        const delta = Math.hypot(next.x-other.x,next.y-other.y)/Math.max(1,Math.hypot(prior.x-other.x,prior.y-other.y));
        update(zoomAt(current,after,current.scale*delta,before));
      } else {
        update({...current,x:current.x+next.x-prior.x,y:current.y+next.y-prior.y});
      }
      pointers.set(e.pointerId,next);
    };
    const release = (e:PointerEvent) => {
      pointers.delete(e.pointerId);
      if (!pointers.size) root.style.cursor = selectRef.current ? 'text' : 'grab';
    };
    d.addEventListener('pointerdown',grip,{signal});
    d.addEventListener('pointermove',drag,{signal});
    for (const name of ['pointerup','pointercancel','lostpointercapture'] as const) d.addEventListener(name,release,{signal});
    d.addEventListener('wheel',e=>{
      e.preventDefault();
      const delta = e.deltaY*(e.deltaMode===1 ? 16 : e.deltaMode===2 ? sizeRef.current.y : 1);
      const v = viewRef.current;
      update(zoomAt(v,{x:e.clientX,y:e.clientY},v.scale*Math.exp(-Math.max(-500,Math.min(500,delta))*.002)));
    },{passive:false,signal});
    d.addEventListener('keydown',e=>{
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='f') {
        e.preventDefault(); input.current?.focus();
      } else if (!selectRef.current && ['ArrowLeft','ArrowUp','ArrowRight','ArrowDown'].includes(e.key)) {
        e.preventDefault();
        const v=viewRef.current;
        update({...v,x:v.x+({ArrowLeft:60,ArrowRight:-60}[e.key] ?? 0),
          y:v.y+({ArrowUp:60,ArrowDown:-60}[e.key] ?? 0)});
      }
    },{signal});
    teardown.current = () => { controller.abort(); observer.disconnect(); cancelAnimationFrame(refreshFrame) };
  }

  useEffect(()=>{
    const d=doc.current;
    if (!ready || !d) return;
    const timer=setTimeout(()=>{
      if (!query.trim()) { setMatches([]); setCurrent(0); return }
      index.current ??= indexText(d);
      setMatches(search(d,index.current,query));
      setCurrent(0);
    },100);
    return ()=>clearTimeout(timer);
  },[query,ready,layout]);

  useEffect(()=>{
    const d=doc.current;
    if (!d) return;
    const realm=d.defaultView as (Window & typeof globalThis) | null;
    if (realm?.CSS?.highlights && realm.Highlight) {
      const all = new realm.Highlight();
      for (const match of matches) all.add(match);
      realm.CSS.highlights.set('lienzo-matches',all);
      const active = matches[current];
      realm.CSS.highlights.set('lienzo-current',active ? new realm.Highlight(active) : new realm.Highlight());
    } else {
      setFallback(matches.map(match=>Array.from(match.getClientRects(),world)));
    }
    const match=matches[current];
    if (match) {
      const box=world(match.getBoundingClientRect());
      go({x:box.x+box.w/2,y:box.y+box.h/2},Math.max(viewRef.current.scale,Math.min(1.25, sizeRef.current.x/Math.max(1,box.w+32))));
    }
  },[matches,current,go]);

  function step(direction:number) {
    if (matches.length) setCurrent(i=>(i+direction+matches.length)%matches.length);
  }
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
      else setFullError('Este navegador no permite activar la pantalla completa.');
    } catch { setFullError('No se pudo activar la pantalla completa.') }
  }

  function changeInteraction(next:boolean) {
    selectRef.current = next;
    setSelect(next);
    if (doc.current) setInteraction(doc.current.documentElement,next);
  }

  return <main className={'stage '+(grid?'dotted':'')} ref={stage}>
    {ready && !page.nativeOne && <div className={'note-backdrop'+(paper?' note-backdrop-white':'')} aria-hidden="true" style={{
      left:view.x+(layout.bounds.x-16)*view.scale,top:view.y+(layout.bounds.y-16)*view.scale,
      width:(layout.bounds.w+32)*view.scale,height:(layout.bounds.h+32)*view.scale
    }}/>}
    <iframe ref={frame} title="Apuntes de OneNote" sandbox="allow-same-origin"
      referrerPolicy="no-referrer" scrolling="no" srcDoc={page.html} onLoad={loaded}/>
    {!ready && <div className="stage-loading" role="status">Preparando el lienzo…</div>}
    <div className="search-marks" aria-hidden="true" style={{transform:'translate('+view.x+'px,'+view.y+'px) scale('+view.scale+')'}}>
      {fallback.map((boxes,i)=>boxes.map((b,j)=><span key={i+'-'+j} className={i===current?'selected':''}
        style={{left:b.x,top:b.y,width:b.w,height:b.h}}/>))}
    </div>
    <div className="searchbar panel">
      <Icon name="search" size={19}/>
      <input ref={input} value={query} onChange={e=>setQuery(e.target.value)}
        placeholder="Buscar en los apuntes" aria-label="Buscar en los apuntes"
        onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();step(e.shiftKey?-1:1)} if(e.key==='Escape')setQuery('')}}/>
      {query.trim() && <>
        <span className="count" aria-live="polite">{matches.length ? (current+1)+' de '+matches.length : '0 resultados'}</span>
        <Tool icon="prev" label="Resultado anterior" disabled={!matches.length} onClick={()=>step(-1)}/>
        <Tool icon="next" label="Resultado siguiente" disabled={!matches.length} onClick={()=>step(1)}/>
        <Tool icon="close" label="Borrar búsqueda" onClick={()=>{setQuery('');input.current?.focus()}}/>
      </>}
    </div>
    <div className="canvas-tools panel">
      <fieldset className="canvas-mode">
        <legend className="visually-hidden">Modo del lienzo</legend>
        <label title="Arrastra para moverte por el lienzo">
          <input type="radio" name={modeName} checked={!select} onChange={()=>changeInteraction(false)}/>
          <span><Icon name="hand" size={16}/> Mover lienzo</span>
        </label>
        <label title="Marca texto para copiarlo">
          <input type="radio" name={modeName} checked={select} onChange={()=>changeInteraction(true)}/>
          <span><Icon name="text" size={16}/> Seleccionar texto</span>
        </label>
      </fieldset>
      <div className="canvas-actions">
        {onEdit && <Tool icon="edit" label="Editar apuntes" active={editing} onClick={()=>setEditing(!editing)}/>}
        <Tool icon="grid" label="Cuadrícula de puntos" active={grid} onClick={()=>setGrid(!grid)}/>
        <Tool icon="map" label="Mostrar u ocultar minimapa" active={showMap} onClick={()=>setShowMap(!showMap)}/>
      </div>
    </div>
    <div className="zoom-controls panel">
      <Tool icon="minus" label="Reducir zoom" onClick={()=>zoom(1/1.25)}/>
      <output aria-label="Nivel de zoom">{view.scale>=.1?Math.round(view.scale*100):Number((view.scale*100).toPrecision(2))}%</output>
      <Tool icon="plus" label="Aumentar zoom" onClick={()=>zoom(1.25)}/>
      <span className="divider"/>
      <Tool icon="fit" label="Ajustar a la pantalla" onClick={()=>update(fit(layout.bounds,size.x,size.y))}/>
      <Tool icon="home" label="Volver a la posición inicial" onClick={()=>update(initial.current)}/>
      <Tool icon="full" label={full?'Salir de pantalla completa':'Pantalla completa'} onClick={fullscreen}/>
    </div>
    {broken && showBroken && <div className="canvas-error panel" role="status">No se pudo mostrar alguna imagen incrustada.<Tool icon="close" label="Cerrar aviso de imagen" onClick={()=>setShowBroken(false)}/></div>}
    {fullError && <div className="canvas-error panel" role="status">{fullError}<Tool icon="close" label="Cerrar aviso" onClick={()=>setFullError('')}/></div>}
    {showMap && <Minimap {...layout} view={view} size={size} move={go}/>}
    {editing && ready && doc.current && onEdit && <CanvasEditor doc={doc.current} stage={stage} view={viewRef}
      close={()=>setEditing(false)} changed={()=>{
        onEdit(documentPrefix.current+doc.current!.body.outerHTML+'</html>');
        refreshLayout.current();
      }}/>}
  </main>;
}
