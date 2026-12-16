import {useEffect,useRef,useState, type RefObject} from 'react';
import {Icon} from './icons';
import type {View,Point} from './geometry';

type Selection = {block:Element; text:HTMLElement|null};
function targets(element:Element, doc:Document):Selection|null {
  if (!doc.body.contains(element) || element===doc.body) return null;
  let positioned:Element|null=null;
  for(let node:Element|null=element;node && node!==doc.body;node=node.parentElement) {
    if (/^(absolute|fixed)$/.test(doc.defaultView!.getComputedStyle(node).position)) {positioned=node;break}
  }
  const block=positioned ?? element.closest('img,svg,math,table,video,li,p,h1,h2,h3,h4,h5,h6,div') ?? element;
  const text=element.closest<HTMLElement>('.one-text,[data-lienzo-note],p,li,h1,h2,h3,h4,h5,h6,td,th,span,div');
  return {block,text:text && text.textContent?.trim() && !element.closest('img,svg,math,video') ? text:null};
}

function replaceText(element:HTMLElement,value:string) {
  const document=element.ownerDocument;
  const walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT,{
    acceptNode:node=>node.parentElement?.closest('style,script,svg,math') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
  });
  const nodes:Text[]=[];
  while(walker.nextNode()) nodes.push(walker.currentNode as Text);
  if (!nodes.length) {
    const node=document.createTextNode(value);
    element.append(node);
    return ()=>node.remove();
  }
  const originals=nodes.map(node=>node.data);
  const before=nodes.map(node=>node.data).join('');
  let first=0, end=before.length, tail=value.length;
  while(first<end && first<tail && before[first]===value[first]) first++;
  while(end>first && tail>first && before[end-1]===value[tail-1]) {end--;tail--}
  let offset=0, inserted=false;
  for(const node of nodes) {
    const next=offset+node.length;
    if(next>=first && offset<=end) {
      const prefix=node.data.slice(0,Math.max(0,first-offset));
      const suffix=node.data.slice(Math.max(0,end-offset));
      node.data=prefix+(inserted?'':value.slice(first,tail))+suffix;
      inserted=true;
    }
    offset=next;
  }
  return ()=>nodes.forEach((node,index)=>{node.data=originals[index]});
}

function editableText(element:HTMLElement) {
  return element.textContent ?? '';
}
function shift(original:string,delta:Point) {
  const [x='0px',y='0px',z]=original==='none'?[]:original.match(/calc\([^)]*\)|[^\s]+/g)??[];
  const move=(axis:string,value:number)=>value ? 'calc('+axis+' + '+Number(value.toFixed(3))+'px)' : axis;
  return move(x,delta.x)+' '+move(y,delta.y)+(z?' '+z:'');
}

export function CanvasEditor({doc, view, stage, changed, close}:{
  doc:Document; view:RefObject<View>; stage:RefObject<HTMLDivElement|null>; changed:()=>void; close:()=>void
}) {
  const [moving,setMoving]=useState(false);
  const [selection,setSelection]=useState<Selection|null>(null);
  const [draft,setDraft]=useState<string|null>(null);
  const actions=useRef<Array<()=>void>>([]);
  const [canUndo,setCanUndo]=useState(false);
  const [box,setBox]=useState<DOMRect>();
  const actionRef=useRef(changed);
  actionRef.current=changed;

  function commit(undo:()=>void) {
    actions.current.push(undo);
    if(actions.current.length>40) actions.current.shift();
    setCanUndo(true);
    actionRef.current();
  }
  function undo() {
    const action=actions.current.pop();
    if(!action) return;
    action();
    setCanUndo(Boolean(actions.current.length));
    setSelection(null);
    setDraft(null);
    actionRef.current();
  }
  useEffect(()=>{
    if(!selection) {setBox(undefined);return}
    let frame=0;
    let previous:DOMRect|undefined;
    const track=()=>{
      const next=selection.block.getBoundingClientRect();
      if(!previous || ['x','y','width','height'].some(name=>next[name as keyof DOMRect]!==previous![name as keyof DOMRect])) {
        previous=next;
        setBox(next);
      }
      frame=requestAnimationFrame(track);
    };
    track();
    return ()=>cancelAnimationFrame(frame);
  },[selection]);

  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    let drag:{id:number; element:HTMLElement|SVGElement; origin:Point; inline:string; computed:string; moved:boolean}|undefined;
    const start=(event:PointerEvent)=>{
      if(event.button!==0) return;
      const selection=targets(event.target as Element,doc);
      if(!selection) {setSelection(null);setDraft(null);return}
      event.preventDefault();
      event.stopImmediatePropagation();
      setSelection(selection);
      setDraft(!moving&&selection.text?editableText(selection.text):null);
      if(!moving) return;
      const element=selection.block as HTMLElement|SVGElement;
      const computed=doc.defaultView!.getComputedStyle(element).translate;
      drag={id:event.pointerId,element,origin:{x:event.clientX,y:event.clientY},inline:element.style.translate,computed,moved:false};
      (event.target as Element).setPointerCapture(event.pointerId);
    };
    const move=(event:PointerEvent)=>{
      if(!drag||drag.id!==event.pointerId) return;
      event.stopImmediatePropagation();
      const dx=event.clientX-drag.origin.x,dy=event.clientY-drag.origin.y;
      if(Math.hypot(dx,dy)>3) drag.moved=true;
      if(drag.moved) drag.element.style.translate=shift(drag.computed,{x:dx/view.current.scale,y:dy/view.current.scale});
    };
    const finish=(event:PointerEvent)=>{
      if(!drag||drag.id!==event.pointerId) return;
      event.stopImmediatePropagation();
      const {element,inline,moved}=drag;
      drag=undefined;
      if(event.type==='pointercancel') element.style.translate=inline;
      else if(moved) commit(()=>{element.style.translate=inline});
    };
    doc.addEventListener('pointerdown',start,{capture:true,signal});
    doc.addEventListener('pointermove',move,{capture:true,signal});
    for(const event of ['pointerup','pointercancel','lostpointercapture'] as const) {
      doc.addEventListener(event,finish,{capture:true,signal});
    }
    doc.addEventListener('keydown',event=>{
      if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z') {
        event.preventDefault();event.stopImmediatePropagation();undo();
      }
    },{capture:true,signal});
    return ()=>{
      if(drag)drag.element.style.translate=drag.inline;
      controller.abort();
    };
  },[doc,moving,view]);

  function apply() {
    const text=selection?.text;
    if(!text || draft===null) return;
    if(draft!==editableText(text)) {
      const whiteSpace=text.style.whiteSpace;
      const undoText=replaceText(text,draft);
      if(draft.includes('\n')) text.style.whiteSpace='pre-wrap';
      commit(()=>{undoText();text.style.whiteSpace=whiteSpace});
    }
    setDraft(null);
  }
  function add() {
    const v=view.current;
    const width=stage.current!.clientWidth,height=stage.current!.clientHeight;
    const note=doc.createElement('p');
    note.dataset.lienzoNote='';
    note.style.cssText='position:absolute;white-space:pre-wrap;margin:0;padding:10px;width:220px;border-radius:6px;background:#fff2b0;color:#28231b';
    note.style.left=(width*.4-v.x)/v.scale+'px';
    note.style.top=(height*.42-v.y)/v.scale+'px';
    note.textContent='Nueva nota';
    doc.body.append(note);
    commit(()=>note.remove());
    setMoving(false);
    setSelection({block:note,text:note});
    setDraft(note.textContent);
  }
  function remove() {
    const element=selection?.block;
    const parent=element?.parentNode;
    if(!element||!parent) return;
    const next=element.nextSibling;
    element.remove();
    commit(()=>parent.insertBefore(element,next?.parentNode===parent?next:null));
    setSelection(null);
    setDraft(null);
  }

  return <>
    {box && <div className="editor-outline" aria-hidden="true" style={{
      left:box.left,top:box.top,width:box.width,height:box.height
    }}/>}
    <section className="editor panel" aria-label="Edición de apuntes">
      <div className="editor-tools">
        <button className="icon-btn" title="Seleccionar y editar texto" aria-label="Seleccionar y editar texto" aria-pressed={!moving}
          onClick={()=>setMoving(false)}><Icon name="edit" size={18}/></button>
        <button className="icon-btn" title="Mover bloques" aria-label="Mover bloques" aria-pressed={moving}
          onClick={()=>{setMoving(true);setDraft(null)}}><Icon name="move" size={18}/></button>
        <button className="icon-btn" title="Añadir nota" aria-label="Añadir nota" onClick={add}><Icon name="plus" size={18}/></button>
        <button className="icon-btn" title="Eliminar bloque seleccionado" aria-label="Eliminar bloque seleccionado"
          disabled={!selection} onClick={remove}><Icon name="trash" size={18}/></button>
        <button className="icon-btn" title="Deshacer edición" aria-label="Deshacer edición" disabled={!canUndo} onClick={undo}><Icon name="undo" size={18}/></button>
        <button className="icon-btn" title="Terminar edición" aria-label="Terminar edición" onClick={()=>{apply();close()}}><Icon name="close" size={18}/></button>
      </div>
      {draft===null ? <p>{moving?'Arrastra un bloque para moverlo.':selection&&!selection.text?'Bloque gráfico seleccionado.':'Pulsa un texto para editarlo.'}</p> :
        <form onSubmit={event=>{event.preventDefault();apply()}}>
          <textarea aria-label="Texto del apunte" value={draft} onChange={event=>setDraft(event.target.value)}
            onBlur={event=>{if(!event.currentTarget.form?.contains(event.relatedTarget))apply()}}/>
          <button type="submit" className="button primary">Aplicar texto</button>
        </form>}
    </section>
  </>;
}
