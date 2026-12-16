import {useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Chrome} from './Chrome';
import {Icon} from './icons';
import {importFile} from './import-file';
import {fetchNoteFile} from './remote-file';
import {readNativeSection, renderNativePage, type NativePage} from './one-page';
import type {Page} from './prepare';
import {exportProject, importProject, listProjects, newProjectId, readProject, saveProject, type Project, type ProjectSummary} from './projects';
import './style.css';

function Preview() {
  return <div className="hero-visual dotted" aria-hidden="true">
    <div className="preview-toolbar"><Icon name="hand" size={14}/><i/><Icon name="grid" size={14}/><Icon name="map" size={14}/></div>
    <div className="paper paper-main">
      <div className="paper-kicker">CUADERNO DE CAMPO</div>
      <div className="paper-title">Jardín urbano</div>
      <div className="paper-rule"/><div className="paper-lines"><i/><i/><i/></div>
      <div className="paper-diagram">
        <svg viewBox="0 0 124 70" fill="none">
          <path d="M62 64C62 46 58 26 70 7M62 52C46 49 37 37 36 27c16 0 23 10 26 25ZM62 45c3-13 13-21 26-21-1 11-11 20-26 21ZM63 31C53 24 52 13 54 7c9 5 12 13 9 24ZM68 16c3-9 11-13 19-11-3 8-11 12-19 11Z" stroke="#aa4150" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
          <path d="M37 64h50m-43 4h35M8 30h23m61-6h23m-23 27h19" stroke="#c9a5a9" strokeDasharray="3 3"/>
        </svg>
      </div>
    </div>
    <div className="paper paper-side"><div>Observaciones</div><i/><i/><i/><i/></div>
    <div className="paper paper-sticky"><div>Ideas</div><i/><i/><i/></div>
    <div className="preview-map"><b/><i/><i/><i/></div>
    <div className="preview-zoom"><Icon name="minus" size={13}/>100%<Icon name="plus" size={13}/></div>
  </div>;
}

type Workspace = Omit<Project,'pages'> & {pages:(Page|NativePage)[]};
const nativeCache=new WeakMap<NativePage,Page>();

function displayPage(item:Page|NativePage):Page {
  if(!('archive' in item)) return item;
  const previous=nativeCache.get(item);
  if(previous)return previous;
  const rendered=renderNativePage(item);
  nativeCache.set(item,rendered);
  return rendered;
}

function App() {
  const [page,setPage]=useState<Page>();
  const [revision,setRevision]=useState(0);
  const [workspace,setWorkspace]=useState<Workspace>();
  const current=useRef<Workspace|undefined>(undefined);
  const pending=useRef<Workspace|undefined>(undefined);
  const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const [saveStatus,setSaveStatus]=useState('');
  const [library,setLibrary]=useState<ProjectSummary[]>();
  const [showLibrary,setShowLibrary]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [over,setOver]=useState(false);
  const input=useRef<HTMLInputElement>(null);
  const request=useRef<AbortController|null>(null);
  const dragDepth=useRef(0);
  const open=()=>input.current?.click();

  const changeWorkspace=(next:Workspace)=>{
    current.current=next;
    setWorkspace(next);
  };
  function display(next:Workspace,status='') {
    const visible=displayPage(next.pages[next.selected]);
    clearTimeout(timer.current);
    pending.current=undefined;
    changeWorkspace(next);
    setPage(visible);
    setSaveStatus(status);
    setShowLibrary(false);
    setRevision(value=>value+1);
  }
  async function persist(project:Workspace) {
    clearTimeout(timer.current);
    if(current.current===project)setSaveStatus('Guardando…');
    try {
      const summary=await saveProject({...project,pages:project.pages.map(displayPage)});
      setLibrary(items=>[summary,...(items??[]).filter(item=>item.id!==summary.id)]);
      if(pending.current===project)pending.current=undefined;
      if(current.current===project)setSaveStatus('Guardado en este navegador');
      return true;
    } catch {
      if(current.current===project)setSaveStatus('No se pudo guardar en este navegador');
      return false;
    }
  }
  function edit(html:string) {
    const work=current.current;
    if(!work)return;
    const source=displayPage(work.pages[work.selected]);
    if(source.html===html)return;
    const pages=[...work.pages];
    pages[work.selected]={...source,html};
    const next={...work,pages,updated:Date.now()};
    pending.current=next;
    changeWorkspace(next);
    setSaveStatus('Cambios sin guardar');
    clearTimeout(timer.current);
    timer.current=setTimeout(()=>void persist(next),600);
  }
  async function flush() {
    while(pending.current) {
      if(!await persist(pending.current)) throw new Error('No se pudieron guardar los cambios. Descarga el proyecto editable antes de abrir otro archivo.');
    }
  }
  async function showProjects() {
    setShowLibrary(true);
    try { setLibrary(await listProjects()) }
    catch { setError('No se pudieron abrir los proyectos guardados en el navegador.') }
  }
  async function openProject(id:string) {
    try {
      await flush();
      const project=await readProject(id);
      if(!project)throw new Error('El proyecto guardado ya no está disponible.');
      request.current?.abort();
      setBusy(false);
      setError('');
      display(project,'Guardado en este navegador');
    } catch(error) { setError((error as Error).message) }
  }
  function downloadProject() {
    const project=current.current;
    if(!project)return;
    try {
      exportProject({...project,pages:project.pages.map(displayPage)});
      if(pending.current===project) {
        setSaveStatus('Proyecto descargado');
        clearTimeout(timer.current);
        pending.current=undefined;
      }
    } catch { setError('No se pudo descargar el proyecto editable.') }
  }
  async function load(getFile: (signal:AbortSignal)=>Promise<File>) {
    request.current?.abort();
    const controller=new AbortController();
    request.current=controller;
    setError('');setBusy(true);
    try {
      const file=await getFile(controller.signal);
      let next:Workspace;
      if (/\.lienzo$/i.test(file.name)) {
        next=await importProject(file);
      } else {
        const pages=/\.one$/i.test(file.name)
          ? await readNativeSection(file,controller.signal)
          : [await importFile(file,controller.signal)];
        next={pages,selected:0,id:newProjectId(),title:pages.length===1 ? pages[0].title : file.name.replace(/\.one$/i,''),updated:Date.now()};
      }
      controller.signal.throwIfAborted();
      await flush();
      controller.signal.throwIfAborted();
      display(next);
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally { if (!controller.signal.aborted) setBusy(false) }
  }
  useEffect(()=>{
    const address=new URLSearchParams(location.search).get('archivo');
    if(address!==null) void load(signal=>fetchNoteFile(address,location.href,signal));
    const enter=(e:DragEvent)=>{
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();dragDepth.current++;setOver(true);
    };
    const leave=()=>{dragDepth.current=Math.max(0,dragDepth.current-1);if(!dragDepth.current)setOver(false)};
    const allow=(e:DragEvent)=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault()};
    const drop=(e:DragEvent)=>{
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();dragDepth.current=0;setOver(false);
      const file=e.dataTransfer.files[0];
      if(file) void load(async()=>file);
    };
    const beforeUnload=(event:BeforeUnloadEvent)=>{
      if(pending.current)event.preventDefault();
    };
    window.addEventListener('beforeunload',beforeUnload);
    window.addEventListener('dragenter',enter);
    window.addEventListener('dragleave',leave);
    window.addEventListener('dragover',allow);
    window.addEventListener('drop',drop);
    return ()=>{
      request.current?.abort();
      clearTimeout(timer.current);
      window.removeEventListener('beforeunload',beforeUnload);
      window.removeEventListener('dragenter',enter);
      window.removeEventListener('dragleave',leave);
      window.removeEventListener('dragover',allow);
      window.removeEventListener('drop',drop);
    };
  },[]);

  const example=()=>void load(async signal=>{
    const response=await fetch(import.meta.env.BASE_URL+'ejemplo.mht',{signal});
    if(!response.ok) throw new Error('No se pudo abrir el archivo de ejemplo.');
    return new File([await response.blob()],'ejemplo.mht');
  });
  function selectPage(selected:number) {
    const work=current.current;
    if (!work || work.selected===selected) return;
    try {
      const next={...work,selected};
      setPage(displayPage(next.pages[selected]));
      changeWorkspace(next);
      if(pending.current || saveStatus) {
        pending.current=next;
        clearTimeout(timer.current);
        timer.current=setTimeout(()=>void persist(next),600);
      }
      setError('');
      setRevision(value=>value+1);
    } catch (error) { setError((error as Error).message) }
  }
  const exportHtml=async()=>{
    const work=current.current;
    if(!work) return;
    try { (await import('./export-page')).exportPage(displayPage(work.pages[work.selected])) }
    catch { setError('No se pudo generar la página web.') }
  };
  return <>
    <input ref={input} hidden type="file" accept=".mht,.mhtml,.one,.lienzo" onChange={e=>{
      const file=e.currentTarget.files?.[0];e.currentTarget.value='';
      if (file) void load(async()=>file);
    }}/>
    <Chrome page={page} revision={revision} open={open} exportHtml={exportHtml} onFile={file=>void load(async()=>file)}
      section={workspace && {titles:workspace.pages.map((item,index)=>item.title || `Página ${index+1}`),selected:workspace.selected,onSelect:selectPage}}
      projects={{open:()=>{if(showLibrary)setShowLibrary(false);else void showProjects()},edit,download:downloadProject,status:saveStatus,
        save:()=>{if(current.current)void persist(current.current)}}}>
      {!page && <main className="welcome">
        <section className="intro">
          <div className="intro-copy">
            <div className="eyebrow"><span/> VISOR DE APUNTES</div>
            <h1>Tus apuntes <br/>= tu lienzo infinito<span>.</span></h1>
            {/* <p>Abre tus exportaciones de OneNote, recorre el lienzo y encuentra cualquier apunte en su lugar original.</p> */}
            <div className={'drop-zone '+(over?'drop-active':'')}>
              <div className="upload-icon"><Icon name="upload" size={23}/></div>
              <strong>Arrastra tu archivo aquí</strong>
              <span>Formatos compatibles · .mht, .mhtml, .one y .lienzo</span>
              <button className="button primary" onClick={open}><Icon name="folder" size={18}/> Seleccionar archivo</button>
            </div>
            <button className="example-button" onClick={example}><Icon name="file" size={18}/> Abrir archivo de ejemplo <Icon name="arrow" size={16}/></button>
          </div>
          <Preview/>
        </section>
        <footer className="welcome-footer">
          <span className="welcome-privacy"><Icon name="shield" size={17}/><span>Tus archivos se procesan solo en este dispositivo. Nada es subido a nuestros servidores.</span></span>
          <span className="welcome-copyright">
            <Icon name="copyright" size={17}/>
            <a href="https://github.com/ivi1712" target="_blank" rel="noopener noreferrer">ivi1712</a>
          </span>
        </footer>
      </main>}
      {showLibrary && <section className="library panel" aria-label="Proyectos guardados">
        <header><strong>Proyectos guardados</strong><button className="icon-btn" aria-label="Cerrar proyectos" onClick={()=>setShowLibrary(false)}><Icon name="close" size={17}/></button></header>
        {library?.length ? <ul>{library.map(item=><li key={item.id}><button onClick={()=>void openProject(item.id)}>
          <strong>{item.title}</strong><span>{item.count===1?'1 página':item.count+' páginas'} · {new Date(item.updated).toLocaleDateString('es')}</span>
        </button></li>)}</ul> : <p>{library?'Todavía no hay proyectos guardados.':'Cargando proyectos…'}</p>}
      </section>}
      {page && over && <div className="drop-overlay" aria-hidden="true"><Icon name="upload" size={32}/> Suelta el archivo para abrirlo</div>}
      {busy && <div className="toast panel" role="status"><span className="spinner"/> Abriendo los apuntes…</div>}
      {error && <div className="toast panel toast-error" role="alert"><Icon name="warn" size={19}/>{error}<button className="icon-btn" aria-label="Cerrar error" onClick={()=>setError('')}><Icon name="close" size={17}/></button></div>}
    </Chrome>
  </>;
}

createRoot(document.getElementById('root')!).render(<App/>);
