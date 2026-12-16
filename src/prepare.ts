import {decodeText, type Archive, type MimePart} from './mhtml';
export interface Page {title: string; html: string; warnings: string[]; oneNote?: boolean; nativeOne?: boolean}

const fallbackBase = 'https://mhtml.invalid/';
const csp = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline' data:; img-src data:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'";
const active = 'script,iframe,frame,frameset,object,embed,applet,portal,fencedframe,template,noscript,meta,base,foreignObject,animate,animateMotion,animateTransform,set,discard';
const imageTypes = new Map(Object.entries({
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  svg: 'image/svg+xml', webp: 'image/webp', woff: 'font/woff', woff2: 'font/woff2',
  ttf: 'font/ttf', otf: 'font/otf'
}));
function absolute(ref: string, base: string) {
  try { return new URL(ref.replace(/^([a-z]):[\\/]/i, 'file:///$1:/'), base).href }
  catch { return ref }
}
function dataUri(type: string, bytes: Uint8Array) {
  const segments: string[] = [];
  for (let i = 0; i < bytes.length; i += 32768) {
    segments.push(String.fromCharCode(...bytes.subarray(i, i + 32768)));
  }
  return 'data:' + type + ';base64,' + btoa(segments.join(''));
}
function cssUnescape(value: string) {
  return value.replace(/\\(?:([0-9a-f]{1,6})\s?|(\r\n|[\s\S]))/gi, (_, hex, char) =>
    hex ? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)) : /[\r\n\f]/.test(char) ? '' : char);
}
function decodePart(part: MimePart, warnings: Set<string>) {
  let charset = part.charset;
  if (!charset) {
    const prefix = decodeText(part.bytes.subarray(0, 2048), 'windows-1252');
    charset = prefix.match(/(?:charset\s*=\s*['"]?|@charset\s+["'])([\w-]+)/i)?.[1];
    if (part.bytes[0] === 255 && part.bytes[1] === 254) charset = 'utf-16le';
    if (part.bytes[0] === 254 && part.bytes[1] === 255) charset = 'utf-16be';
  }
  try {
    const decoded = new TextDecoder(charset ?? 'utf-8', {fatal: true}).decode(part.bytes);
    return decoded;
  } catch {
    warnings.add('Se usó una codificación alternativa en una parte del archivo.');
    try { return decodeText(part.bytes, charset ?? 'windows-1252') }
    catch { return decodeText(part.bytes, 'windows-1252') }
  }
}

export function preparePage(archive: Archive, fileName: string): Page {
  const warnings = new Set(archive.warnings);
  const {root, parts} = archive;
  const source = decodePart(root, warnings);
  // Template contents are inert, including image URLs, before sanitization.
  const doc = document.implementation.createHTMLDocument();
  const template = doc.createElement('template');
  // Fragment parsing drops html/head/body tags. Temporary names preserve their attributes.
  const token = 'mht-shell-' + crypto.getRandomValues(new Uint32Array(2)).join('-');
  const protectedSource = source.replace(/<!--[\s\S]*?(?:-->|$)|<(script|style|title|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>|<(\/?)(html|head|body)(?=[\s>])/gi,
    (match, raw: string | undefined, slash: string | undefined, tag: string | undefined) =>
      tag ? '<' + slash + token + '-' + tag.toLowerCase() : match);
  template.innerHTML = protectedSource;
  const content = template.content;
  for (const tag of ['html', 'head', 'body'] as const) {
    const element = content.querySelector(token + '-' + tag);
    if (!element) continue;
    const target = tag === 'html' ? doc.documentElement : doc[tag];
    for (const attr of Array.from(element.attributes)) target.setAttribute(attr.name, attr.value);
  }
  const oneNote = [...content.querySelectorAll('meta')].some(meta => {
    const name = meta.getAttribute('name') ?? '';
    return /^(generator|progid)$/i.test(name) && /\bonenote\b/i.test(meta.getAttribute('content') ?? '');
  });
  const originalTitle = content.querySelector('title')?.textContent?.trim();
  const title = originalTitle || fileName.replace(/\.(mht|mhtml)$/i, '');
  const rootLocation = absolute(root.location ?? '', absolute(root.base ?? '', fallbackBase));
  const htmlBase = content.querySelector('base[href]')?.getAttribute('href');
  const rootBase = htmlBase ? absolute(htmlBase, rootLocation) : rootLocation;
  const resources = new Map<string, MimePart>();
  const partBase = (part: MimePart) =>
    absolute(part.location ?? '', absolute(part.base ?? '', rootLocation));
  for (const part of parts) {
    if (part.location) {
      resources.set(partBase(part), part);
      resources.set(absolute(part.location, rootBase), part);
    }
    if (part.id) resources.set('cid:' + part.id, part);
  }

  function lookup(ref: string, base: string) {
    if (/^cid:/i.test(ref)) {
      let id = ref.slice(4);
      try { id = decodeURIComponent(id) } catch { /* use literal ID */ }
      return resources.get('cid:' + id.replace(/^<|>$/g, ''));
    }
    return resources.get(absolute(ref, base));
  }
  const data = new Map<MimePart, string>();
  function resolve(value: string, base: string): string {
    const ref = value.trim();
    if (!ref || ref.startsWith('#')) return ref;
    if (/^data:(?:image\/[\w.+-]+|font\/[\w.+-]+|audio\/[\w.+-]+|video\/[\w.+-]+|application\/(?:font-woff|vnd\.ms-fontobject|x-font-ttf));/i.test(ref)) return ref;
    const hash = ref.indexOf('#');
    const fragment = hash < 0 ? '' : ref.slice(hash);
    const part = lookup(hash < 0 ? ref : ref.slice(0, hash), base);
    if (part) {
      let mime = part.type;
      if (mime === 'application/octet-stream') {
        mime = imageTypes.get((part.location ?? ref).split(/[?#]/)[0].split('.').pop()!.toLowerCase()) ?? mime;
      }
      if (/^(image|font|audio|video)\//.test(mime) || /^application\/(?:font-woff|vnd\.ms-fontobject|x-font-ttf)$/.test(mime)) {
        if (!data.has(part)) data.set(part, dataUri(mime, part.bytes));
        return data.get(part)! + fragment;
      }
    }
    if (warnings.size < 60) warnings.add('Recurso no recuperado: ' + ref.slice(0, 160));
    else warnings.add('Hay otros recursos sin recuperar.');
    return '';
  }

  function css(source: string, base: string, stack = new Set<MimePart>()): string {
    const imports: string[] = [];
    const rewritten = source.replace(
      /\/\*[\s\S]*?\*\/|@import\s+(?:url\(\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|((?:\\.|[^)\\])*))\s*\)|"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)')([^;]*);|url\(\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|((?:\\.|[^)\\])*))\s*\)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/gi,
      (match, i1, i2, i3, i4, i5, condition, u1, u2, u3) => {
        if (match.startsWith('/*')) return match;
        if (/^@import/i.test(match)) {
          const ref = cssUnescape((i1 ?? i2 ?? i3 ?? i4 ?? i5).trim());
          if (/^data:text\/css(?:;charset=utf-8)?;base64,[a-z0-9+/]+=*$/i.test(ref)) {
            imports.push('@import url("' + ref + '")' + condition + ';');
            return '';
          }
          const part = lookup(ref, base);
          if (!part || part.type !== 'text/css' || stack.has(part) || stack.size >= 24) {
            warnings.add('Hoja de estilos no recuperada: ' + ref.slice(0, 160));
            return '';
          }
          const nested = css(decodePart(part, warnings), partBase(part), new Set([...stack, part]));
          const uri = dataUri('text/css;charset=utf-8', new TextEncoder().encode(nested));
          imports.push('@import url("' + uri + '")' + condition + ';');
          return '';
        }
        if (!/^url/i.test(match)) return match;
        const resource = resolve(cssUnescape((u1 ?? u2 ?? u3).trim()), base);
        return resource ? 'url("' + resource.replace(/["\\\n\r]/g, '\\$&') + '")' : 'url("data:,")';
      });
    return imports.join('\n') + rewritten;
  }

  if (content.querySelector('meta[http-equiv="refresh" i]') || content.querySelector(active.split(',').filter(tag=>tag!=='meta' && tag!=='base').join(','))) {
    warnings.add('Se eliminaron elementos activos del documento.');
  }
  content.querySelectorAll(active).forEach(el => el.remove());
  if (/<!--\s*\[if/i.test(source)) warnings.add('Parte del marcado condicional de Microsoft puede depender de componentes de Office.');
  for (const original of Array.from(content.querySelectorAll('v\\:imagedata'))) {
    const shape = original.parentElement;
    if (!shape?.tagName.startsWith('V:')) continue;
    const image = doc.createElement('img');
    image.setAttribute('src', original.getAttribute('src') ?? '');
    for (const attr of ['style','class','id','title','width','height']) {
      const value = shape.getAttribute(attr);
      if (value) image.setAttribute(attr, value);
    }
    shape.replaceWith(image);
  }
  if (Array.from(content.querySelectorAll('*')).some(el => /^v:/i.test(el.localName))) {
    warnings.add('Algunos dibujos VML de Office pueden requerir su imagen de respaldo.');
  }

  for (const el of [...Array.from(content.querySelectorAll('*')), doc.documentElement, doc.head, doc.body]) {
    const tag = el.localName;
    if (tag === 'link') {
      const ref = el.getAttribute('href') ?? '';
      if (el.getAttribute('rel')?.toLowerCase().split(/\s+/).includes('stylesheet')) {
        const part = lookup(ref, rootBase);
        if (part?.type === 'text/css') {
          const style = doc.createElement('style');
          const media = el.getAttribute('media');
          if (media) style.setAttribute('media', media);
          style.textContent = css(decodePart(part, warnings), partBase(part), new Set([part])).replace(/<\/style/gi, '<\\/style');
          el.replaceWith(style);
          continue;
        }
        warnings.add('Hoja de estilos no recuperada: ' + ref.slice(0, 160));
      }
      el.remove();
      continue;
    }
    if (tag === 'style') el.textContent = css(el.textContent ?? '', rootBase).replace(/<\/style/gi, '<\\/style');
    for (const {name, value} of Array.from(el.attributes)) {
      if (/^(on|ping$|action$|formaction$|srcdoc$|autoplay$|autofocus$|target$|download$|attributionsrc$|manifest$|xml:base$|is$)/i.test(name)) {
        el.removeAttribute(name);
      } else if (name === 'srcset' || name === 'imagesrcset') {
        const candidates = [];
        for (const match of value.matchAll(/(?:^|[\s,])((?:data:\S+|[^,\s]+))(?:[ \t]+([\d.]+[wx]))?/gi)) {
          const ref = resolve(match[1].replace(/,+$/, ''), rootBase);
          if (ref) candidates.push(ref + (match[2] ? ' '+match[2] : ''));
        }
        if (candidates.length) el.setAttribute(name,candidates.join(', '));
        else el.removeAttribute(name);
      } else if (name === 'style') {
        el.setAttribute(name, css(value, rootBase));
      } else if (/^(src|background|poster|href|xlink:href|longdesc|dynsrc|lowsrc|data|codebase|cite)$/i.test(name)) {
        const link = tag === 'a' || tag === 'area';
        const ref = link ? (value.startsWith('#') ? value : '') : resolve(value, rootBase);
        if (ref) el.setAttribute(name, ref);
        else el.removeAttribute(name);
      } else if (el.namespaceURI === 'http://www.w3.org/2000/svg' && /url\(/i.test(value)) {
        el.setAttribute(name, css(value, rootBase));
      }
    }
  }

  const policy = doc.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = csp;
  const charset = doc.createElement('meta');
  charset.setAttribute('charset', 'utf-8');
  doc.head.prepend(policy, charset);
  const head = content.querySelector(token + '-head');
  if (head) doc.head.append(...head.childNodes);
  const body = content.querySelector(token + '-body');
  if (body) doc.body.append(...body.childNodes);
  else {
    content.querySelectorAll(token + '-head').forEach(el => el.remove());
    const html = content.querySelector(token + '-html');
    doc.body.append(...(html ?? content).childNodes);
  }
  return {title, html: '<!doctype html>' + doc.documentElement.outerHTML, warnings: [...warnings], oneNote};
}
