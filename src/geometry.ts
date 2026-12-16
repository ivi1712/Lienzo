export interface Point {x:number; y:number}
export interface View extends Point {scale:number}
export interface Box extends Point {w:number; h:number}
export type Mark = Box & {color:string; image?: HTMLImageElement};

export const home: View = {x: 40, y: 40, scale: 1};
export function zoomAt(view: View, point: Point, requested: number, anchor = point): View {
  const scale = Math.min(20, Math.max(0.00001, requested));
  const ratio = scale / view.scale;
  return {x: point.x - (anchor.x - view.x) * ratio, y: point.y - (anchor.y - view.y) * ratio, scale};
}
export function fit(box: Box, width: number, height: number): View {
  const margin = Math.min(64, width / 8, height / 8);
  const bottom = Math.max(margin, Math.min(162, height*.27));
  const usableHeight = height - margin - bottom;
  const scale = Math.max(0.00001, Math.min(2, (width - 2*margin)/box.w, usableHeight/box.h));
  return {scale, x:(width - box.w*scale)/2 - box.x*scale, y:margin+(usableHeight-box.h*scale)/2 - box.y*scale};
}
export function openingView(box: Box, width: number, height: number): View {
  const overview = fit(box, width, height);
  if (overview.scale >= .6) return overview;

  const margin = Math.min(42, width / 10);
  const scale = Math.max(.7, Math.min(1, (width - 2*margin)/box.w));
  return {
    scale,
    x: Math.max(margin, (width - box.w*scale)/2) - box.x*scale,
    y: 62 - box.y*scale,
  };
}

export function measure(doc: Document, world: (rect: DOMRect) => Box) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  const marks: Mark[] = [];
  const add = (box: Box, color: string, image?: HTMLImageElement) => {
    if (box.w <= 0 || box.h <= 0) return;
    left = Math.min(left, box.x);
    top = Math.min(top, box.y);
    right = Math.max(right, box.x + box.w);
    bottom = Math.max(bottom, box.y + box.h);
    marks.push({...box, color, image});
  };
  if (doc.body) {
    for (const element of doc.body.querySelectorAll('*')) {
      const tag = element.localName;
      if (/^(script|style|title|meta|link)$/.test(tag)) continue;
      const style = doc.defaultView!.getComputedStyle(element);
      if (style.display === 'none' || style.visibility !== 'visible') continue;
      const box = world(element.getBoundingClientRect());
      const image = tag === 'img' ? element as HTMLImageElement : undefined;
      const colored = style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent';
      const hasText = Array.from(element.childNodes).some(node => node.nodeType === 3 && node.textContent?.trim());
      if (image || /^(svg|math|table|hr|video|canvas|input|textarea)$/.test(tag) || colored || style.position === 'absolute' || style.position === 'fixed') {
        add(box, colored ? style.backgroundColor : '#9aaca4', image);
      }
      if (hasText) {
        const range = doc.createRange();
        for (const node of element.childNodes) {
          if (node.nodeType !== 3 || !node.textContent?.trim()) continue;
          range.selectNodeContents(node);
          for (const rect of range.getClientRects()) add(world(rect), style.color);
        }
      }
    }
    for (const node of doc.body.childNodes) {
      if (node.nodeType !== 3 || !node.textContent?.trim()) continue;
      const range = doc.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) add(world(rect), '#48564e');
    }
  }
  return {bounds: Number.isFinite(left)
    ? {x:left, y:top, w:Math.max(1, right-left), h:Math.max(1,bottom-top)}
    : {x:0,y:0,w:640,h:400}, marks};
}
