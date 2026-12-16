import type {Archive} from './mhtml';
import {preparePage} from './prepare';

export async function importFile(file: File, signal: AbortSignal) {
  if (!/\.(mht|mhtml)$/i.test(file.name)) throw new Error('Selecciona un archivo .mht, .mhtml, .one o .lienzo.');
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  const worker = new Worker(new URL('./mime-worker.ts', import.meta.url), {type: 'module'});
  const abort = () => worker.terminate();
  try {
    const archive = await new Promise<Archive>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), {once: true});
      worker.onmessage = ({data}) => data.error ? reject(new Error(data.error)) : resolve(data.archive);
      worker.onerror = () => reject(new Error('No se pudo analizar el archivo.'));
      worker.postMessage(bytes, [bytes]);
    });
    signal.throwIfAborted();
    return preparePage(archive, file.name);
  } finally { abort() }
}