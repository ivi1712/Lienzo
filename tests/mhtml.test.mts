import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decodeText, parseMhtml} from '../src/mhtml.ts';

const parse = (input: string) => parseMhtml(Uint8Array.from(input, c => c.charCodeAt(0)));
test('decodes quoted-printable soft breaks, legacy bytes and case-insensitive headers', () => {
  const result = parse('content-TYPE: text/html; charset=windows-1252\r\nContent-Transfer-Encoding: Quoted-Printable\r\n\r\n<p>Caf=E9 =\r\n=80</p>');
  assert.equal(decodeText(result.root.bytes,result.root.charset),'<p>Café €</p>');
});
test('uses the folded start parameter and recovers a nested image by CID', () => {
  const result = parse('Content-Type: multipart/related;\r\n boundary="outer.+*"; start="<chosen>"\r\n\r\npreamble\r\n' +
    '--outer.+*\r\nContent-Type: text/html\r\n\r\nfirst\r\n--outer.+*\r\nContent-Type: multipart/alternative; boundary=inner\r\n\r\n' +
    '--inner\r\nContent-Type: text/html\r\nContent-ID: <chosen>\r\n\r\nchosen\r\n' +
    '--inner\r\nContent-Type: image/png\r\nContent-ID: <asset>\r\nContent-Transfer-Encoding: base64\r\n\r\nAAEC /w==\r\n--inner--\r\n--outer.+*--\r\nepilogue');
  assert.equal(decodeText(result.root.bytes),'chosen');
  assert.deepEqual(result.parts.find(part=>part.id==='asset')?.bytes,Uint8Array.of(0,1,2,255));
});
test('selects the most faithful HTML alternative and ignores boundary prefixes in content', () => {
  const result=parse('Content-Type: multipart/alternative; boundary=x\n\n--x\nContent-Type: text/html\n\nsimple\n' +
    '--x\nContent-Type: text/html\n\nadvanced\n--xtra\n--x--');
  assert.equal(decodeText(result.root.bytes),'advanced\n--xtra');
});
test('recovers complete parts from a truncated message and reports corrupt resources', () => {
  const result=parse('Content-Type: multipart/related; boundary=x\n\n--x\nContent-Type: image/png\n' +
    'Content-Transfer-Encoding: base64\n\n%%%\n--x\nContent-Type: text/html\n\n<p>texto</p>');
  assert.equal(decodeText(result.root.bytes),'<p>texto</p>');
  assert.equal(result.warnings.length,2);
});
test('rejects invalid archives and archives without HTML', () => {
  assert.throws(()=>parse('not mime'),/cabeceras/);
  assert.throws(()=>parse('Content-Type: multipart/related\n\nbody'),/delimitador/);
  assert.throws(()=>parse('Content-Type: text/plain\n\nbody'),/HTML/);
});
test('opens the bundled example and preserves the resource metadata', () => {
  const archive=parseMhtml(readFileSync(new URL('../public/ejemplo.mht',import.meta.url)));
  assert.match(decodeText(archive.root.bytes),/Jardín urbano/);
  assert.equal(archive.parts.find(p=>p.id==='boceto@ejemplo')?.type,'image/svg+xml');
  assert.equal(archive.parts.filter(p=>p.type==='text/css').length,1);
  assert.deepEqual(archive.warnings,[]);
});
