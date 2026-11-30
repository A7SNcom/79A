let sequence=0;
/** Animation snapshots own their SVG definitions instead of borrowing live IDs. */
export function cloneVisualElement<T extends HTMLElement>(node:T):T{
 const clone=node.cloneNode(true) as T;
 const ids=new Map<string,string>(),suffix=`-snapshot-${++sequence}`;
 clone.querySelectorAll<SVGElement>('svg [id]').forEach(el=>{const old=el.id,next=old+suffix;ids.set(old,next);el.id=next});
 if(!ids.size)return clone;
 clone.querySelectorAll('svg *').forEach(el=>{
  for(const attr of Array.from(el.attributes)){
   let value=attr.value.replace(/url\(#([^)]*)\)/g,(match,id:string)=>ids.has(id)?`url(#${ids.get(id)})`:match);
   if(value.startsWith('#')&&ids.has(value.slice(1)))value=`#${ids.get(value.slice(1))}`;
   if(value!==attr.value)el.setAttribute(attr.name,value);
  }
 });
 return clone;
}
