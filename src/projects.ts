import type {MimePart} from './mhtml';
import {preparePage, type Page} from './prepare';

export interface Project {
  id:string;
  title:string;
  selected:number;
  pages:Page[];
  updated:number;
}
export type ProjectSummary = Omit<Project,'pages'> & {count:number};

export function newProjectId() {
  return crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16)).join('-');
}

let database:Promise<IDBDatabase>|undefined;
function openDatabase() {
  database ??= new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('lienzo-projects',1);
    request.onupgradeneeded=()=>{
      request.result.createObjectStore('documents',{keyPath:'id'});
      request.result.createObjectStore('library',{keyPath:'id'});
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  }).catch(error=>{database=undefined;throw error});
  return database;
}
async function read<T>(store:string,key?:string):Promise<T> {
  const db=await openDatabase();
  return new Promise((resolve,reject)=>{
    const source=db.transaction(store).objectStore(store);
    const request=key===undefined ? source.getAll() : source.get(key);
    request.onsuccess=()=>resolve(request.result as T);
    request.onerror=()=>reject(request.error);
  });
}
export async function listProjects() {
  return (await read<ProjectSummary[]>('library')).sort((a,b)=>b.updated-a.updated);
}
export function readProject(id:string) { return read<Project|undefined>('documents',id) }

export async function saveProject(project:Project) {
  const db=await openDatabase();
  const {id,title,selected,pages,updated}=project;
  return new Promise<ProjectSummary>((resolve,reject)=>{
    const transaction=db.transaction(['documents','library'],'readwrite');
    const summary={id,title,selected,updated,count:pages.length};
    transaction.oncomplete=()=>resolve(summary);
    transaction.onabort=()=>reject(transaction.error);
    transaction.objectStore('documents').put(project);
    transaction.objectStore('library').put(summary);
  });
}
export function download(blob:Blob,title:string,extension:string) {
  const url=URL.createObjectURL(blob);
  const anchor=document.createElement('a');
  anchor.href=url;
  anchor.download=(title.replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').slice(0,100)||'apuntes')+extension;
  anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export function exportProject(project:Project) {
  const {title,selected,pages}=project;
  download(new Blob([JSON.stringify({format:'lienzo',version:1,title,selected,pages})],{type:'application/json'}),
    title,'.lienzo');
}
export async function importProject(file:File):Promise<Project> {
  let payload:unknown;
  try { payload=JSON.parse(await file.text()) }
  catch { throw new Error('El archivo .lienzo no es válido.') }
  if (!payload || typeof payload!=='object' || !('format' in payload) || payload.format!=='lienzo' ||
      !('version' in payload) || payload.version!==1 || !('pages' in payload) || !Array.isArray(payload.pages) ||
      !payload.pages.length) throw new Error('El proyecto .lienzo es incompatible.');
  const pages=payload.pages.map((item:unknown)=>{
    if (!item || typeof item!=='object' || !('title' in item) || typeof item.title!=='string' ||
        !('html' in item) || typeof item.html!=='string') throw new Error('El proyecto contiene una página inválida.');
    const part:MimePart={type:'text/html',charset:'utf-8',bytes:new TextEncoder().encode(item.html)};
    const warnings='warnings' in item && Array.isArray(item.warnings) ?
      item.warnings.filter((warning):warning is string=>typeof warning==='string') : [];
    const page=preparePage({root:part,parts:[part],warnings},item.title);
    return {...page,nativeOne:'nativeOne' in item && item.nativeOne===true};
  });
  const title='title' in payload && typeof payload.title==='string' && payload.title.trim() ? payload.title : pages[0].title;
  const selected='selected' in payload && typeof payload.selected==='number' && Number.isInteger(payload.selected) &&
    payload.selected>=0 && payload.selected<pages.length ? payload.selected:0;
  return {id:newProjectId(),title,selected,pages,updated:Date.now()};
}
