import {parseOneSection} from './one-content';

self.onmessage = ({data}:MessageEvent<{bytes:ArrayBuffer; name:string}>) => {
  try {
    const pages = parseOneSection(new Uint8Array(data.bytes),data.name);
    const buffers = new Set(pages.flatMap(page=>page.archive.parts.map(part=>part.bytes.buffer)));
    self.postMessage({pages},{transfer:[...buffers]});
  } catch (error) {
    self.postMessage({error:(error as Error).message});
  }
};
