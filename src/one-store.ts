// File structures: Microsoft [MS-ONESTORE] and [MS-ONE].
export type ObjectId = string;
type Chunk = {offset:number; size:number};
type Node = {kind:number; ref?:Chunk; data:Reader};
type Value = boolean | Uint8Array | ObjectId[] | null;
export type Properties = Map<number,Value>;
export type NoteObject = {type:number; props:Properties; file?:string; extension?:string};
type Declaration = {type:number; ref?:Chunk; ids:Map<number,string>; file?:string; extension?:string};
type Revision = {base:ObjectId; ids:Map<number,string>; changes:Map<ObjectId,Declaration>; roots:Map<number,ObjectId>};
const zeroGuid = '00000000000000000000000000000000';
const defaultContext = zeroGuid+':0';
const utf16 = new TextDecoder('utf-16le');
const invalid = () => new Error('La sección .one está incompleta o usa una estructura incompatible.');

class Reader {
  readonly view: DataView<ArrayBufferLike>;
  readonly bytes: Uint8Array;
  readonly end: number;
  pos: number;
  constructor(bytes:Uint8Array, pos=0, end=bytes.length) {
    this.bytes=bytes;
    this.pos=pos;
    this.end=end;
    if (pos<0 || end>bytes.length || pos>end) throw invalid();
    this.view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  }
  skip(length:number) {
    const start=this.pos;
    this.pos+=length;
    if (length<0 || this.pos>this.end || !Number.isSafeInteger(this.pos)) throw invalid();
    return start;
  }
  u8() {return this.view.getUint8(this.skip(1))}
  u16() {return this.view.getUint16(this.skip(2),true)}
  u32() {return this.view.getUint32(this.skip(4),true)}
  u64() {return this.view.getBigUint64(this.skip(8),true)}
  take(length:number) {const start=this.skip(length);return this.bytes.subarray(start,this.pos)}
  guid() {return Array.from(this.take(16),byte=>byte.toString(16).padStart(2,'0')).join('')}
  objectId() {return this.guid()+':'+this.u32()}
  chunk() {return {offset:Number(this.u64()),size:this.u32()}}
  string() {return utf16.decode(this.take(this.u32()*2))}
}
function compact(value:number, table:Map<number,string>) {
  if (value===0) return defaultContext;
  const guid=table.get(value>>>8);
  return guid ? guid+':'+(value&255) : '';
}

export class OneStore {
  readonly assets=new Map<string,Uint8Array>();
  readonly warnings=new Set<string>();
  readonly spaces=new Map<ObjectId,{objects:Map<ObjectId,NoteObject>; roots:Map<number,ObjectId>}>();
  readonly root:ObjectId;
  private committed=new Map<number,number>();
  readonly bytes:Uint8Array;

  constructor(bytes:Uint8Array) {
    this.bytes=bytes;
    const header=new Reader(bytes);
    if(bytes.length<1024 || header.guid()!=='e4525c7b8cd8a74daeb15378d02996d3') throw new Error('El archivo no es una sección de OneNote .one.');
    header.pos=96;
    const transactions=header.u32();
    header.pos=160;
    this.transactions(header.chunk(),transactions);
    const nodes=this.nodes(header.chunk());
    const root=nodes.find(node=>node.kind===4);
    if(!root) throw invalid();
    this.root=root.data.objectId();
    for(const node of nodes) {
      if(node.kind===0x90 && node.ref) this.readAssets(node.ref);
      if(node.kind===8 && node.ref) this.readSpace(node.data.objectId(),node.ref);
    }
  }

  private at(chunk:Chunk) {
    return new Reader(this.bytes,chunk.offset,chunk.offset+chunk.size);
  }

  private transactions(start:Chunk,count:number) {
    const visited=new Set<number>();
    let chunk=start;
    let finished=0;
    while(chunk.size && finished<count) {
      if(visited.has(chunk.offset) || chunk.size<12) throw invalid();
      visited.add(chunk.offset);
      const reader=this.at(chunk);
      const entries=Math.floor((chunk.size-12)/8);
      for(let i=0;i<entries && finished<count;i++) {
        const list=reader.u32(), nodes=reader.u32();
        if(list===1) finished++;
        else this.committed.set(list,nodes);
      }
      reader.pos=chunk.offset+8*entries;
      chunk=reader.chunk();
    }
  }

  private nodes(start:Chunk):Node[] {
    const collection:Node[]=[];
    const visited=new Set<number>();
    let chunk=start;
    let listId:number|undefined;
    while(chunk.size) {
      if(visited.has(chunk.offset) || chunk.size<32) throw invalid();
      visited.add(chunk.offset);
      const reader=this.at(chunk);
      const magic=reader.u64();
      const long=magic===0xa4567ab1f5f7f4c4n;
      if(!long && magic!==0x6d814fd0a242b102n) throw invalid();
      const id=reader.u32();
      if(listId!=null && listId!==id) throw invalid();
      listId=id;
      const limit=this.committed.get(id) ?? Infinity;
      reader.skip(4);
      const end=reader.end-(long?20:16);
      while(reader.pos+4<=end && collection.length<limit) {
        const bits=reader.u32();
        const kind=bits&1023;
        if(!kind || kind===255) break;
        const size=(bits>>>10)&8191;
        if(size<4 || reader.pos+size-4>end) throw invalid();
        const data=new Reader(this.bytes,reader.pos,reader.pos+size-4);
        reader.skip(size-4);
        const base=(bits>>>27)&15;
        let ref:Chunk|undefined;
        if(base===1 || base===2) {
          const offset=(bits>>>23)&3;
          const size=(bits>>>25)&3;
          const offsets=[()=>Number(data.u64()),()=>data.u32(),()=>data.u16()*8,()=>data.u32()*8];
          const lengths=[()=>data.u32(),()=>Number(data.u64()),()=>data.u8()*8,()=>data.u16()*8];
          ref={offset:offsets[offset](),size:lengths[size]()};
        }
        collection.push({kind,data,ref});
      }
      if(collection.length>=limit) break;
      reader.pos=end;
      chunk=long ? reader.chunk() : {offset:reader.u32(),size:reader.u32()};
    }
    return collection;
  }

  private readAssets(ref:Chunk) {
    for(const node of this.nodes(ref)) {
      if(node.kind!==0x94 || !node.ref) continue;
      const reader=this.at(node.ref);
      if(reader.guid()!=='e716e3bd65261145a4c48d4d0b7a9eac') continue;
      const size=Number(reader.u64());
      reader.skip(12);
      this.assets.set(node.data.guid(),reader.take(size));
    }
  }

  private readSpace(id:ObjectId,manifest:Chunk) {
    const manifestNode=this.nodes(manifest).filter(node=>node.kind===0x10).at(-1);
    if(!manifestNode?.ref) return;
    const revisions=new Map<ObjectId,Revision>();
    let latest:ObjectId|undefined, fallback:ObjectId|undefined;
    let revision:Revision|undefined;
    let encrypted=false;
    for(const node of this.nodes(manifestNode.ref)) {
      const {kind,data,ref}=node;
      if(kind===0x1b || kind===0x1e || kind===0x1f) {
        const key=data.objectId();
        revision={base:data.objectId(),ids:new Map(),changes:new Map(),roots:new Map()};
        revisions.set(key,revision);
        if(kind===0x1b) data.skip(8);
        const role=data.u32();
        data.skip(2);
        const context=kind===0x1f ? data.objectId() : defaultContext;
        if(role===1 && context===defaultContext) latest=key;
        if(context===defaultContext) fallback=key;
      } else if (kind===0x1c) {
        revision=undefined;
      } else if (kind===0x5c || kind===0x5d) {
        const key=data.objectId(), role=data.u32();
        if(role===1 && (kind===0x5c || data.objectId()===defaultContext)) latest=key;
      } else if (kind===0x7c) {
        encrypted=true;
      } else if (revision) {
        const previous=revisions.get(revision.base)?.ids;
        if(kind===0xb0 && ref) {
          const ids=new Map<number,string>();
          for(const item of this.nodes(ref)) {
            this.readTable(item,ids,revision.ids);
            this.recordObject(item,revision,ids);
          }
        } else if(kind===0x5a) {
          const root=data.objectId();
          revision.roots.set(data.u32(),root);
        } else if(kind===0x59) {
          const root=compact(data.u32(),revision.ids);
          revision.roots.set(data.u32(),root);
        } else {
          this.readTable(node,revision.ids,previous);
          this.recordObject(node,revision,revision.ids);
        }
      }
    }
    if(encrypted && id===this.root) throw new Error('La sección .one está protegida con contraseña.');
    if(encrypted) {this.warnings.add('Se omitió contenido protegido con contraseña.');return}
    const chain:Revision[]=[];
    const visited=new Set<ObjectId>();
    let key=latest && revisions.has(latest) ? latest : fallback ?? '';
    while(revisions.has(key) && !visited.has(key)) {
      visited.add(key);
      const current=revisions.get(key)!;
      chain.push(current);
      key=current.base;
    }
    const declarations=new Map<ObjectId,Declaration>(), roots=new Map<number,ObjectId>();
    for(const current of chain.reverse()) {
      for(const [role,id] of current.roots) roots.set(role,id);
      for(const [id,entry] of current.changes) {
        const type=entry.type || declarations.get(id)?.type;
        if(type) declarations.set(id,{...entry,type});
      }
    }
    const objects=new Map<ObjectId,NoteObject>();
    for(const [id,entry] of declarations) {
      try { objects.set(id,this.parse(entry)) }
      catch {this.warnings.add('No se pudieron leer todos los objetos de la sección .one.')}
    }
    this.spaces.set(id,{objects,roots});
  }

  private readTable(node:Node,table:Map<number,string>,previous?:Map<number,string>) {
    const {kind,data}=node;
    if(kind===0x24) table.set(data.u32(),data.guid());
    if(kind===0x25) {
      const guid=previous?.get(data.u32()), index=data.u32();
      if(guid) table.set(index,guid);
    }
    if(kind===0x26) {
      const start=data.u32(), count=data.u32(), dest=data.u32();
      if(count>200000) throw invalid();
      for(let i=0;i<count;i++) {
        const guid=previous?.get(start+i);
        if(guid) table.set(dest+i,guid);
      }
    }
  }

  private recordObject(node:Node,revision:Revision,ids:Map<number,string>) {
    const {kind,data,ref}=node;
    if(![0xa4,0xa5,0xc4,0xc5,0x72,0x73,0x2d,0x2e,0x41,0x42].includes(kind)) return;
    const id=compact(data.u32(),ids);
    if(!id) return;
    const isAsset=kind===0x72 || kind===0x73;
    const legacy=kind===0x2d || kind===0x2e;
    const update=kind===0x41 || kind===0x42;
    const type=update ? 0 : legacy ? (data.u16()&1023)|0x20000 : data.u32();
    const entry:Declaration={type,ref,ids};
    if(isAsset) {
      data.skip(kind===0x72?1:4);
      entry.file=data.string();
      entry.extension=data.string();
    }
    revision.changes.set(id,entry);
  }

  private parse(entry:Declaration):NoteObject {
    const props=entry.ref && (entry.type&0x20000) ? this.properties(this.at(entry.ref),entry.ids) : new Map<number,Value>();
    return {type:entry.type,props,file:entry.file,extension:entry.extension};
  }

  private properties(reader:Reader,table:Map<number,string>) {
    const first=reader.u32();
    const readIds=(header:number)=> {
      const count=header&0xffffff;
      if(count>(reader.end-reader.pos)/4) throw invalid();
      return Array.from({length:count},()=>compact(reader.u32(),table));
    };
    const streams=[readIds(first),first&0x80000000?[]:readIds(reader.u32()),first&0x40000000?readIds(reader.u32()):[]];
    const indexes=[0,0,0];
    const props=new Map<number,Value>();
    const decode=(depth:number,target?:Properties)=>{
      if(depth>32) throw invalid();
      const count=reader.u16();
      if(count>(reader.end-reader.pos)/4) throw invalid();
      const keys=Array.from({length:count},()=>reader.u32());
      for(const key of keys) {
        const type=(key>>>26)&31;
        let value:Value=null;
        if(type===2) value=Boolean(key&0x80000000);
        else if(type>=3 && type<=6) value=reader.take(2**(type-3));
        else if(type===7) value=reader.take(reader.u32());
        else if(type>=8 && type<=13) {
          const stream=(type-8)>>1, length=type%2===1?reader.u32():1;
          const from=indexes[stream];
          if(length>streams[stream].length-from) throw invalid();
          value=streams[stream].slice(from,from+length);
          indexes[stream]+=length;
        } else if(type===0x10) {
          const length=reader.u32();
          if(length>(reader.end-reader.pos)/2) throw invalid();
          if(length) reader.skip(4);
          for(let index=0;index<length;index++) decode(depth+1);
        } else if(type===0x11) decode(depth+1);
        else if(type!==1) throw invalid();
        target?.set(key&0x3ffffff,value);
      }
    };
    decode(0,props);
    return props;
  }
}
