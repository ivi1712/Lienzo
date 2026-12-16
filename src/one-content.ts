import type {Archive, MimePart} from './mhtml.ts';
import {OneStore, type NoteObject} from './one-store.ts';

export interface NativePage {title:string; archive:Archive}
type Context={objects:Map<string,NoteObject>; store:OneStore; assets:Map<string,MimePart>; warnings:Set<string>};
const inches=96;
const inkUnits=96/2540;
const utf16=new TextDecoder('utf-16le');
const ansi=new TextDecoder('windows-1252');
const encoder=new TextEncoder();
const knownImages:Record<string,string>={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',bmp:'image/bmp',webp:'image/webp',svg:'image/svg+xml'};
const pad=(n:number)=>n.toString(16).padStart(2,'0');
const escape=(s:string)=>s.replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]!));
const at=(n:number)=>Number(n.toFixed(3));
const bytes=(o:NoteObject|undefined,id:number)=> {
  const b=o?.props.get(id);
  return b instanceof Uint8Array?b:undefined;
};
const refs=(o:NoteObject|undefined,id:number)=>{
  const v=o?.props.get(id);
  return Array.isArray(v)?v:[];
};
const view=(b:Uint8Array)=>new DataView(b.buffer,b.byteOffset,b.byteLength);
const number=(o:NoteObject|undefined,id:number)=>{
  const b=bytes(o,id);
  if(!b) return undefined;
  if(b.length===1)return b[0];
  if(b.length===2)return view(b).getUint16(0,true);
  if(b.length===4)return view(b).getUint32(0,true);
};
const float=(o:NoteObject|undefined,id:number)=>{
  const b=bytes(o,id);
  if(b?.length!==4)return undefined;
  const n=view(b).getFloat32(0,true);
  return Number.isFinite(n) && Math.abs(n)<100000 ? n:undefined;
};
const string=(o:NoteObject|undefined,id:number)=>{
  const b=bytes(o,id);
  return b?utf16.decode(b).replace(/\0+$/,''):'';
};
const color=(o:NoteObject|undefined,id:number)=>{
  const b=bytes(o,id);
  return b?.length===4&&b[3]===0 ? '#'+pad(b[0])+pad(b[1])+pad(b[2]):'';
};
function foreground(col:string) {
  if (!col) return 'var(--one-foreground)';
  const r=parseInt(col.slice(1,3),16), g=parseInt(col.slice(3,5),16), b=parseInt(col.slice(5,7),16);
  const low=Math.min(r,g,b), high=Math.max(r,g,b);
  return high-low<=16 && (high<=70 || low>=225) ? 'var(--one-foreground)' : col;
}
function surfaceColor(col:string) {
  const r=parseInt(col.slice(1,3),16), g=parseInt(col.slice(3,5),16), b=parseInt(col.slice(5,7),16);
  const luminance=0.2126*r+0.7152*g+0.0722*b;
  return '--one-foreground:'+(luminance<135?'#f7f4ec':'#262421')+';color:var(--one-foreground);background-color:'+col+';';
}
function guid(text:string) {
  const match=text.match(/\{([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})\}/i);
  if(!match) return '';
  const reverse=(s:string)=>s.match(/../g)!.reverse().join('');
  return (reverse(match[1])+reverse(match[2])+reverse(match[3])+match[4]+match[5]).toLowerCase();
}
function text(o:NoteObject) {
  const plain=bytes(o,0x3498);
  return string(o,0x1c22)||(plain?ansi.decode(plain).replace(/\0+$/,''):'');
}
function textStyle(o:NoteObject|undefined) {
  if(!o)return '';
  const size=number(o,0x1c0b);
  const family=string(o,0x1c0a).replace(/[^ \p{L}\d_.-]/gu,'');
  const fontColor=color(o,0x1c0c), highlight=color(o,0x1c0d);
  const underline=o.props.get(0x1c06), strike=o.props.get(0x1c07);
  return (size&&size<512?'font-size:'+size+'pt;':'')+(family?'font-family:'+family+';':'')+
    (highlight?surfaceColor(highlight):'')+(fontColor?'color:'+foreground(fontColor)+';':'')+
    (o.props.get(0x1c04)?'font-weight:bold;':'')+(o.props.get(0x1c05)?'font-style:italic;':'')+
    (underline||strike?'text-decoration:'+(underline?'underline ':'')+(strike?'line-through':'')+';':'')+
    (o.props.get(0x1c08)?'vertical-align:super;':o.props.get(0x1c09)?'vertical-align:sub;':'');
}
function coords(o:NoteObject) {
  return [(float(o,0x1c14)??0)*inches,(float(o,0x1c15)??0)*inches];
}
function size(o:NoteObject) {
  return [(float(o,0x1c1b)??0)*inches,(float(o,0x1c1c)??0)*inches];
}
function place(x:number,y:number) {
  return 'position:absolute;left:'+at(x)+'px;top:'+at(y)+'px;';
}
function contentRefs(o:NoteObject) {
  return [...new Set([...refs(o,0x1c1f),...refs(o,0x1c20),...refs(o,0x1d5f)])];
}

function richText(o:NoteObject,ctx:Context) {
  const body=text(o);
  if(!body) return '';
  const runs=refs(o,0x1e13);
  const base=ctx.objects.get(refs(o,0x342c)[0]);
  const index=bytes(o,0x1e12);
  const starts=[0];
  if(index) {
    for(let offset=0;offset+4<=index.length;offset+=4) {
      const start=view(index).getUint32(offset,true);
      if(start>starts.at(-1)! && start<body.length) starts.push(start);
    }
  }
  const styles=starts.map((start,idx)=>{
    const style=ctx.objects.get(runs[idx]);
    const end=starts[idx+1]??body.length;
    return '<span style="'+textStyle(style)+'">'+escape(body.slice(start,end))+'</span>';
  });
  const align=number(o,0x3477);
  const alignment=align===1?'center':align===2?'right':align===3?'justify':'left';
  return '<div class="one-text" style="'+textStyle(base)+'text-align:'+alignment+'">'+styles.join('')+'</div>';
}

function image(o:NoteObject,ctx:Context,top:boolean) {
  const file=ctx.objects.get(refs(o,0x1c3f)[0]??refs(o,0x34c8)[0]);
  const guidKey=guid(file?.file??'');
  const raster=ctx.store.assets.get(guidKey);
  const mime=knownImages[file?.extension?.replace(/^\./,'').toLowerCase()??''];
  if(!raster || !mime) {
    ctx.warnings.add('Alguna imagen de la sección .one no estaba disponible o usa un formato incompatible.');
    return '';
  }
  if(!ctx.assets.has(guidKey)) ctx.assets.set(guidKey,{id:guidKey,type:mime,bytes:raster});
  const [x,y]=coords(o), [w,h]=size(o);
  const style=(top?place(x,y):'')+(w>0?'width:'+at(w)+'px;':'')+(h>0?'height:'+at(h)+'px;':'')+
    (o.props.get(0x1d13)?'z-index:-1;':'');
  return '<img style="'+style+'" src="cid:'+guidKey+'" alt="'+escape(string(o,0x1e58))+'">';
}

const xDimension='8f6a8a59c052a04b93afaf357411a561';
const yDimension='759f3fb5e0049844a7eec30dbb5a9011';
function inkPoints(path:Uint8Array,dimensions:Uint8Array) {
  let index=0;
  const read=()=>{
    let value=0;
    for(let offset=0;offset<35;offset+=7) {
      if(index>=path.length)throw Error();
      const b=path[index++];
      value+=(b&127)*2**offset;
      if(b<128)return value;
    }
    throw Error();
  };
  const n=Math.floor(read()/2), dims=dimensions.length/32;
  if(dims%1 || !dims || n>path.length || n%dims)throw Error();
  const values=Array.from({length:n},()=>{
    const value=read();
    return Math.floor(value/2)*(value%2?-1:1);
  });
  const channels=new Map<string,number[]>();
  const points=n/dims;
  for(let i=0;i<dims;i++) {
    const guid=Array.from(dimensions.subarray(i*32,i*32+16),pad).join('');
    if(guid!==xDimension && guid!==yDimension)continue;
    let last=0;
    channels.set(guid,values.slice(i*points,(i+1)*points).map(delta=>(last+=delta)));
  }
  const x=channels.get(xDimension),y=channels.get(yDimension);
  if(!x||!y||!x.length)throw Error();
  return {x,y};
}

function ink(o:NoteObject,ctx:Context,top:boolean) {
  const root=ctx.objects.get(refs(o,0x3415)[0]);
  const paths:string[]=[];
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  const scaleX=inkUnits*(float(o,0x1c46)||1);
  const scaleY=inkUnits*(float(o,0x1c47)||1);
  for(const id of refs(root,0x3416)) {
    const stroke=ctx.objects.get(id);
    const props=ctx.objects.get(refs(stroke,0x3409)[0]);
    const path=bytes(stroke,0x340b),dimensions=bytes(props,0x340a);
    if(!path||!dimensions)continue;
    try {
      const {x,y}=inkPoints(path,dimensions);
      const width=Math.max(.35,(float(props,0x340d)||24)*(Math.abs(scaleX)+Math.abs(scaleY))/2);
      const pixels=x.map((px,i)=>{
        const u=px*scaleX,v=y[i]*scaleY;
        minX=Math.min(minX,u-width);minY=Math.min(minY,v-width);
        maxX=Math.max(maxX,u+width);maxY=Math.max(maxY,v+width);
        return at(u)+','+at(v);
      });
      if(pixels.length===1)pixels.push(pixels[0]);
      const alpha=1-(number(props,0x3414)??0)/255;
      const pen=foreground(color(props,0x340f));
      paths.push('<polyline points="'+pixels.join(' ')+'" stroke="'+pen+'" stroke-width="'+at(width)+'" stroke-opacity="'+at(alpha)+'"/>');
    }catch{ctx.warnings.add('No se pudieron leer todos los trazos de tinta.')}
  }
  if(!paths.length) {
    if(root)ctx.warnings.add('Algún dibujo de tinta no se pudo representar.');
    return '';
  }
  const [x,y]=coords(o);
  const w=Math.max(.5,maxX-minX),h=Math.max(.5,maxY-minY);
  return '<svg aria-label="Tinta manuscrita" xmlns="http://www.w3.org/2000/svg" width="'+at(w)+'" height="'+at(h)+
    '" viewBox="'+[minX,minY,w,h].map(at).join(' ')+'" style="'+(top?place(x+minX,y+minY):'')+
    '" fill="none" stroke-linecap="round" stroke-linejoin="round">'+paths.join('')+'</svg>';
}

function render(id:string,ctx:Context,top=false,depth=0):string {
  const o=ctx.objects.get(id);
  if(!o || depth>40) {ctx.warnings.add('Alguna referencia de la página no se pudo recuperar.');return ''}
  const children=()=>contentRefs(o).map(ref=>render(ref,ctx,false,depth+1)).join('');
  const [x,y]=coords(o);
  switch(o.type) {
    case 0x6000c: case 0x60019: case 0x6002c: {
      const [width]=size(o);
      const geometry=(top?place(x,y):'')+(width>0?'width:'+at(width)+'px;':'');
      return '<div class="'+(o.type===0x6002c?'one-title':'one-outline')+'" style="'+geometry+'">'+children()+'</div>';
    }
    case 0x6000d: {
      const nested=refs(o,0x1c20);
      const normal=contentRefs(o).filter(id=>!nested.includes(id));
      return '<div class="one-item">'+normal.map(id=>render(id,ctx,false,depth+1)).join('')+
        (nested.length?'<div class="one-indent">'+nested.map(id=>render(id,ctx,false,depth+1)).join('')+'</div>':'')+'</div>';
    }
    case 0x6000e:return richText(o,ctx);
    case 0x60011:return image(o,ctx,top);
    case 0x60014: {
      if(!refs(o,0x3415).length) {
        const [x,y]=coords(o);
        return '<div style="'+(top?place(x,y):'')+'">'+contentRefs(o).map(ref=>render(ref,ctx,true,depth+1)).join('')+'</div>';
      }
      return ink(o,ctx,top);
    }
    case 0x60022: {
      const widths=bytes(o,0x1d66);
      let columns='';
      if(widths) for(let offset=1;offset+4<=widths.length;offset+=4) {
        const width=view(widths).getFloat32(offset,true)*inches;
        columns+='<col'+(Number.isFinite(width)&&width>0?' style="width:'+at(width)+'px"':'')+'>';
      }
      const border=o.props.get(0x1d5e)?' one-bordered':'';
      return '<table class="one-table'+border+'" style="'+(top?place(x,y):'')+'"><colgroup>'+columns+'</colgroup><tbody>'+children()+'</tbody></table>';
    }
    case 0x60023:return '<tr>'+children()+'</tr>';
    case 0x60024: {
      const fill=color(o,0x1e26);
      return '<td style="'+(fill?surfaceColor(fill):'')+'">'+children()+'</td>';
    }
    case 0x60035: case 0x60050:
      ctx.warnings.add('La página contiene adjuntos o fórmulas nativas que podrían necesitar OneNote.');
      return children() || '<span style="'+(top?place(x,y):'')+'">[Objeto de OneNote]</span>';
    default:
      ctx.warnings.add('La página contiene algún objeto de OneNote sin representación completa.');
      return children();
  }
}

export function parseOneSection(bytes:Uint8Array,fileName:string):NativePage[] {
  const store=new OneStore(bytes);
  const section=store.spaces.get(store.root);
  const root=section?.objects.get(section.roots.get(1)??'');
  const order=refs(root,0x1c20).flatMap(id=>refs(section?.objects.get(id),0x1d63));
  const pages:NativePage[]=[];
  for(const spaceId of new Set(order.length ? order : store.spaces.keys())) {
    if(spaceId===store.root) continue;
    const space=store.spaces.get(spaceId);
    if(!space) {store.warnings.add('Alguna página de la sección no se pudo recuperar.');continue}
    const manifest=space.objects.get(space.roots.get(1)??'');
    const page=manifest?.type===0x6000b ? manifest : refs(manifest,0x1c1f).map(id=>space.objects.get(id)).find(o=>o?.type===0x6000b);
    if(!page) {store.warnings.add('Alguna página de la sección no se pudo recuperar.');continue}
    const titleId=refs(page,0x1d5f)[0];
    const titleNode=space.objects.get(titleId);
    const titleItem=titleNode && space.objects.get(contentRefs(titleNode)[0]);
    const titleText=titleItem && space.objects.get(contentRefs(titleItem)[0]);
    const title=string(page,0x1cf3)||string(page,0x1d3c)||(titleText?text(titleText):'')||fileName.replace(/\.one$/i,'');
    const ctx:Context={store,objects:space.objects,assets:new Map(),warnings:new Set(store.warnings)};
    const body=contentRefs(page).map(id=>render(id,ctx,true)).join('');
    const html='<!doctype html><html><head><title>'+escape(title)+'</title><meta name="Generator" content="Microsoft OneNote">'+
      '<style>html{--one-foreground:#262421;background:transparent} html[data-theme=dark]{--one-foreground:#eeeae2} body{margin:0;background:transparent;color:var(--one-foreground);font:11pt Calibri,"Segoe UI",sans-serif} .one-text{white-space:pre-wrap;overflow-wrap:anywhere} .one-item{min-height:.8em} .one-indent{padding-left:18pt} .one-table{table-layout:fixed;border-collapse:collapse} .one-table td{padding:2pt 4pt;vertical-align:top} .one-bordered td{border:1px solid #bbb} .one-title{font-size:20pt} img{vertical-align:middle}</style></head>'+
      '<body>'+body+'</body></html>';
    const htmlPart={type:'text/html',charset:'utf-8',bytes:encoder.encode(html)};
    pages.push({title,archive:{root:htmlPart,parts:[htmlPart,...ctx.assets.values()],warnings:[...ctx.warnings]}});
  }
  if(!pages.length)throw new Error('No se encontraron páginas legibles en esta sección .one.');
  for(const page of pages) page.archive.warnings=[...new Set([...page.archive.warnings,...store.warnings])];
  return pages;
}
