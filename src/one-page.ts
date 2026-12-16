import type {NativePage} from './one-content';
import {preparePage} from './prepare';

export type {NativePage};

export function renderNativePage(page:NativePage) {
  return {...preparePage(page.archive,page.title), nativeOne:true};
}

export async function readNativeSection(file:File, signal:AbortSignal):Promise<NativePage[]> {
  const bytes=await file.arrayBuffer();
  signal.throwIfAborted();
  const worker=new Worker(new URL('./one-worker.ts',import.meta.url),{type:'module'});
  let abort:()=>void=()=>{};
  try {
    return await new Promise<NativePage[]>((resolve,reject)=>{
      abort=()=>reject(signal.reason);
      signal.addEventListener('abort',abort,{once:true});
      worker.onmessage=({data})=>data.error?reject(new Error(data.error)):resolve(data.pages);
      worker.onerror=()=>reject(new Error('No se pudo leer la sección .one.'));
      worker.postMessage({bytes,name:file.name},[bytes]);
    });
  } finally {
    signal.removeEventListener('abort',abort);
    worker.terminate();
  }
}
