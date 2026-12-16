import {parseMhtml} from './mhtml';
self.onmessage = ({data}: MessageEvent<ArrayBuffer>) => {
  try {
    const archive = parseMhtml(new Uint8Array(data));
    self.postMessage({archive}, {transfer: archive.parts.map(part => part.bytes.buffer)});
  } catch (error) {
    self.postMessage({error: (error as Error).message});
  }
};