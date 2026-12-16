export interface MimePart {
  type: string;
  charset?: string;
  location?: string;
  base?: string;
  id?: string;
  bytes: Uint8Array;
}
export interface Archive { root: MimePart; parts: MimePart[]; warnings: string[] }

export function decodeText(bytes: Uint8Array, charset = 'utf-8'): string {
  return new TextDecoder(charset).decode(bytes);
}

function bytesFromBinary(input: string) {
  return Uint8Array.from(input, char => char.charCodeAt(0));
}
function transfer(body: string, encoding: string): Uint8Array {
  switch (encoding.toLowerCase().trim()) {
    case 'base64': return bytesFromBinary(atob(body.replace(/\s/g, '')));
    case 'quoted-printable': return bytesFromBinary(body.replace(/=\r?\n/g, '')
      .replace(/=([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))));
    case '7bit': case '8bit': case 'binary': case '': return bytesFromBinary(body);
    default: throw new Error('Codificación MIME desconocida (' + encoding + ')');
  }
}
function parameter(header: string, name: string) {
  const match = header.match(new RegExp(';\\s*' + name + '\\s*=\\s*(?:"((?:[^"\\\\]|\\\\.)*)"|([^;\\s]+))', 'i'));
  return match?.[1]?.replace(/\\(.)/g, '$1') ?? match?.[2];
}
function mimeId(value?: string) { return value?.trim().replace(/^<|>$/g, '') }

export function parseMhtml(bytes: Uint8Array): Archive {
  // A byte-preserving string keeps MIME parsing independent of document charsets.
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 32768) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 32768)));
  }
  const warnings: string[] = [];
  const parts: MimePart[] = [];

  function visit(entity: string, depth: number, inheritedBase?: string): MimePart | undefined {
    if (depth > 32) throw new Error('La estructura MIME supera el máximo de niveles.');
    const separator = /\r?\n\r?\n/.exec(entity);
    if (!separator) throw new Error('Faltan las cabeceras MIME.');
    const headers = new Map<string, string>();
    for (const line of entity.slice(0, separator.index).replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
      const colon = line.indexOf(':');
      if (colon > 0) headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
    }
    const body = entity.slice(separator.index + separator[0].length);
    const contentType = headers.get('content-type') ?? 'text/plain';
    const type = contentType.split(';', 1)[0].trim().toLowerCase();
    const location = headers.get('content-location');
    const base = headers.get('content-base') ?? inheritedBase;
    const id = mimeId(headers.get('content-id'));
    if (!type.startsWith('multipart/')) {
      const part = {type, location, base, id, charset: parameter(contentType, 'charset'),
        bytes: transfer(body, headers.get('content-transfer-encoding') ?? '')};
      parts.push(part);
      return /^(text\/html|application\/xhtml\+xml)$/.test(type) ? part : undefined;
    }
    const boundary = parameter(contentType, 'boundary');
    if (!boundary) throw new Error('Falta el delimitador MIME.');
    const escaped = boundary.replace(/[.*+?^\x24{}()|[\]\\]/g, '\\$&');
    const marker = new RegExp('(?:^|\\r?\\n)--' + escaped + '(--)?[ \\t]*(?:\\r?\\n|$)', 'g');
    const candidates: MimePart[] = [];
    let start = -1;
    let closed = false;
    for (const match of body.matchAll(marker)) {
      if (start >= 0) {
        try {
          const candidate = visit(body.slice(start, match.index), depth + 1, base ?? location);
          if (candidate) candidates.push(candidate);
        } catch (error) {
          warnings.push('Parte MIME no recuperada. ' + (error as Error).message);
        }
      }
      if (match[1]) { closed = true; break }
      start = match.index! + match[0].length;
      marker.lastIndex = start;
    }
    if (start < 0 && !closed) throw new Error('No se encontró el delimitador MIME.');
    if (!closed) {
      warnings.push('El archivo MIME está incompleto.');
      try {
        const candidate = visit(body.slice(start), depth + 1, base ?? location);
        if (candidate) candidates.push(candidate);
      } catch (error) { warnings.push((error as Error).message) }
    }
    const rootId = mimeId(parameter(contentType, 'start'));
    const selected = rootId && candidates.find(part => part.id === rootId);
    if (rootId && !selected) warnings.push('La parte HTML indicada como principal no está disponible.');
    return selected || (type === 'multipart/alternative' ? candidates.at(-1) : candidates[0]);
  }
  const root = visit(chunks.join('').replace(/^\xEF\xBB\xBF/, ''), 0);
  if (!root) throw new Error('El archivo no contiene una página HTML que se pueda abrir.');
  return {root, parts, warnings};
}
