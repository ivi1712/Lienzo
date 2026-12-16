import test from 'node:test';
import assert from 'node:assert/strict';
import {parseOneSection} from '../src/one-content.ts';
import {decodeText} from '../src/mhtml.ts';

const fmt=Buffer.from('e4525c7b8cd8a74daeb15378d02996d3','hex');
const u16=(value:number)=>{const b=Buffer.alloc(2);b.writeUInt16LE(value);return b};
const u32=(value:number)=>{const b=Buffer.alloc(4);b.writeUInt32LE(value);return b};
const u64=(value:bigint)=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(value);return b};
const gid=(n:number)=>Buffer.alloc(16,n);
const id=(n:number,k=1)=>Buffer.concat([gid(n),u32(k)]);
const oid=(n:number)=>u32(0x100+n);
const fn=(type:number,parts:Buffer[],base=0)=>{
  const body=Buffer.concat(parts);
  return Buffer.concat([u32(type|((body.length+4)<<10)|(base<<27)),body]);
};
const pt=(value:number)=>{const b=Buffer.alloc(4);b.writeFloatLE(value);return b};

function section() {
  const header=Buffer.alloc(1024);
  fmt.copy(header);
  const chunks=[header];
  let length=header.length;
  const put=(data:Buffer)=>{
    const ref=Buffer.concat([u64(BigInt(length)),u32(data.length)]);
    chunks.push(data);
    length+=data.length;
    return ref;
  };
  let listId=10;
  const list=(nodes:Buffer[])=>put(Buffer.concat([
    u64(0xa4567ab1f5f7f4c4n),u32(listId++),u32(0),...nodes,Buffer.alloc(12),u64(0x8bc215c38233ba4bn)
  ]));
  const object=(key:number,type:number,properties:Buffer)=>fn(0xa4,[put(properties),oid(key),u32(type),Buffer.alloc(2)],1);
  const props=(references:number[],keys:number[],values:Buffer[]=[])=>Buffer.concat([
    u32((0x80000000+references.length)>>>0),...references.map(oid),
    u16(keys.length),...keys.map(u32),...values
  ]);
  const content=Buffer.from('Texto nativo','utf16le');
  const group=list([
    fn(0x24,[u32(1),gid(9)]),
    object(1,0x6000b,props([2],[0x24001c20],[u32(1)])),
    object(2,0x6000c,props([3],[0x14001c14,0x14001c15,0x24001c20],[pt(1),pt(2),u32(1)])),
    object(3,0x6000e,props([],[0x1c001c22],[u32(content.length),content])),
  ]);
  const revisions=list([
    fn(0x1e,[id(11),id(0,0),u32(1),u16(0)]),
    fn(0xb0,[group,id(8)],2),
    fn(0x5a,[id(9),u32(1)]),
    fn(0x1c,[]),
  ]);
  const page=list([fn(0x10,[revisions,id(2)],2)]);
  const root=list([fn(4,[id(1)]),fn(8,[page,id(2)],2)]);
  root.copy(header,172);
  return Buffer.concat(chunks);
}

test('reads text and absolute coordinates from a native revision store',()=>{
  const [page]=parseOneSection(section(),'Ejemplo.one');
  const html=decodeText(page.archive.root.bytes);
  assert.match(html,/left:96px;top:192px;/);
  assert.match(html,/Texto nativo/);
  assert.deepEqual(page.archive.warnings,[]);
});

test('rejects invalid signatures and truncated native fragments',()=>{
  assert.throws(()=>parseOneSection(Buffer.alloc(1024),'invalido.one'),/no es una sección/);
  const broken=section().subarray(0,-8);
  assert.throws(()=>parseOneSection(broken,'incompleto.one'),/incompleta/);
});
