import {useEffect,useState} from 'react';
import {Icon} from './icons';
import {Tool,Viewer} from './Viewer';
import type {Page} from './prepare';

export function Chrome({page, open, exportHtml, onFile, revision, section, projects, children}: {
  page?: Page; open?:()=>void; exportHtml?:()=>void; onFile?:(file:File)=>void; revision?:number;
  section?:{titles:string[]; selected:number; onSelect:(index:number)=>void}; children?:React.ReactNode;
  projects?:{open:()=>void; save:()=>void; download:()=>void; edit:(html:string)=>void; status:string}
}) {
  const [dark,setDark] = useState(()=>{
    try { return localStorage.getItem('lienzo-theme')==='dark' } catch { return false }
  });
  const [warnings,setWarnings] = useState(false);
  const [compact,setCompact] = useState(false);
  useEffect(()=>{
    document.documentElement.dataset.theme=dark?'dark':'light';
    try { localStorage.setItem('lienzo-theme',dark?'dark':'light') } catch { /* local file storage is optional */ }
  },[dark]);
  useEffect(()=>{
    document.title=page ? page.title+' · Lienzo' : 'Lienzo · Visor OneNote';
    setWarnings(false);
  },[page]);
  return <div className={compact ? "app is-compact" : "app"}>
    <header className="topbar" id="lienzo-toolbar">
      <div className="brand"><div className="brand-icon"><Icon name="logo" size={23}/></div>
        <div><strong>Lienzo</strong><small>Visor OneNote</small></div>
      </div>
      {page && <div className="document-name" title={page.title}><Icon name="file" size={17}/>{section && section.titles.length > 1 ? <select aria-label="Página de la sección" value={section.selected}
        onChange={event=>section.onSelect(Number(event.target.value))}>
        {section.titles.map((title,index)=><option key={index} value={index}>{title}</option>)}
      </select> : <span>{page.title}</span>}</div>}
      <div className="top-actions">
        {!!page?.warnings.length && <button className="button warning-button" aria-label="Avisos de importación" aria-expanded={warnings} title="Avisos de importación" onClick={()=>setWarnings(!warnings)}><Icon name="warn" size={17}/>{page.warnings.length}</button>}
        <Tool icon={dark?'sun':'moon'} label={dark?'Activar modo claro':'Activar modo oscuro'} onClick={()=>setDark(!dark)}/>
        {open && <button className="button secondary open-button" onClick={open} aria-label="Abrir otro archivo" title="Abrir archivo"><Icon name="folder" size={18}/><span>Abrir archivo</span></button>}
        {projects && <Tool icon="library" label="Proyectos guardados" onClick={projects.open}/>}
        {page && projects && <>
          <button className="button secondary save-button" aria-label="Guardar proyecto" title="Guardar proyecto" onClick={projects.save}><Icon name="save" size={17}/><span>Guardar</span></button>
          <Tool icon="project" label="Descargar proyecto editable" onClick={projects.download}/>
        </>}
        {page && exportHtml && <button className="button primary export-button" onClick={exportHtml} aria-label="Exportar página web" title="Exportar página web"><Icon name="upload" size={17}/><span>Exportar página web</span></button>}
        <button className="icon-btn toolbar-toggle" type="button" aria-controls="lienzo-toolbar" aria-expanded={!compact}
          aria-label={compact?'Ampliar barra superior':'Compactar barra superior'}
          title={compact?'Ampliar barra superior':'Compactar barra superior'} onClick={()=>setCompact(!compact)}>
          <Icon name={compact?'expand-bar':'collapse-bar'} size={18}/>
        </button>
      </div>
    </header>
    {page ? <Viewer key={revision} page={page} dark={dark} onFile={onFile} onEdit={projects?.edit}/> : children}
    {page && projects?.status && <div className="save-status" role="status">{projects.status}</div>}
    {warnings && page && <aside className="warnings panel" aria-label="Avisos de importación">
      <div className="warning-heading"><strong>Avisos de importación</strong><Tool icon="close" label="Cerrar avisos" onClick={()=>setWarnings(false)}/></div>
      <ul>{page.warnings.map(warning=><li key={warning}>{warning}</li>)}</ul>
    </aside>}
    {page && children}
  </div>;
}
