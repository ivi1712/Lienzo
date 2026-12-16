const supported = /\.(mht|mhtml|one|lienzo)$/i;
const nativeHeader = 'e4525c7b8cd8a74daeb15378d02996d3';

function decodeName(value: string) {
  try { return decodeURIComponent(value) }
  catch { return value }
}
function leaf(value: string) {
  return value.split(/[\\/]/).at(-1)?.replace(/[\x00-\x1f]/g, '').trim() ?? '';
}
function headerName(disposition: string) {
  const extended = /(?:^|;)\s*filename\*\s*=\s*UTF-8'[^']*'([^;]+)/i.exec(disposition)?.[1];
  if (extended) return leaf(decodeName(extended.trim()));
  const name = /(?:^|;)\s*filename\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^;]+))/i.exec(disposition);
  return leaf(name?.[1]?.replace(/\\(.)/g, '$1') ?? name?.[2] ?? '');
}
function pathName(url: URL) {
  return leaf(decodeName(url.pathname.split('/').at(-1) ?? ''));
}
function inferExtension(bytes: Uint8Array, mime: string) {
  const magic = Array.from(bytes.subarray(0, 16), byte => byte.toString(16).padStart(2, '0')).join('');
  if (magic === nativeHeader || mime === 'application/onenote') return '.one';
  const start = new TextDecoder().decode(bytes).trimStart();
  if (/^\{/.test(start) && /"format"\s*:\s*"lienzo"/.test(start)) return '.lienzo';
  if (/^(message\/rfc822|multipart\/related|application\/(?:mhtml|x-mimearchive))$/.test(mime) ||
      /^(?:mime-version|content-type):/im.test(start.split(/\r?\n\r?\n/, 1)[0])) return '.mht';
  return '';
}

export async function fetchNoteFile(address: string, base: string, signal: AbortSignal) {
  let url: URL;
  if (!address.trim()) throw new Error('Introduce una dirección de archivo en el parámetro archivo.');
  try { url = new URL(address, base) }
  catch { throw new Error('La dirección del archivo no es válida.') }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) {
    throw new Error('Usa un enlace HTTP o HTTPS al archivo. Para archivos del disco, usa «Seleccionar archivo».');
  }

  const downloadError = () => {
    signal.throwIfAborted();
    throw new Error('No se pudo descargar el archivo. Comprueba el enlace y, si está en otro sitio, que permita la descarga desde Lienzo (CORS).');
  };
  const response = await fetch(url, {signal, credentials:'omit', referrerPolicy:'no-referrer'}).catch(downloadError);
  if (!response.ok) throw new Error('El servidor devolvió un error HTTP ' + response.status + ' al abrir el archivo.');
  const blob = await response.blob().catch(downloadError);

  const mime = blob.type.split(';', 1)[0];
  const finalUrl = response.url ? new URL(response.url) : url;
  const names = [headerName(response.headers.get('Content-Disposition') ?? ''), pathName(finalUrl), pathName(url)];
  let name = names.find(candidate => supported.test(candidate));
  if (!name || mime === 'text/html') {
    const prefix = new Uint8Array(await blob.slice(0, 2048).arrayBuffer());
    if (/^\s*(?:<!doctype\s+html\b|<html\b|<head\b)/i.test(new TextDecoder().decode(prefix))) {
      throw new Error('El enlace devuelve una página web. Usa el enlace directo de descarga del archivo.');
    }
    if (!name) {
      const extension = inferExtension(prefix, mime);
      if (!extension) throw new Error('El enlace debe apuntar a un archivo .mht, .mhtml, .one o .lienzo.');
      name = (names.find(Boolean) || 'apuntes') + extension;
    }
  }
  signal.throwIfAborted();
  return new File([blob], name, {type: blob.type});
}
