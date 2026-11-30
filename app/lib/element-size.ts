type Listener=(width:number,height:number)=>void;
const listeners=new Map<Element,Listener>();
let observer:ResizeObserver|null=null;
/** One observer for decorative surfaces, with no scroll/animation listeners. */
export function observeElementSize(element:HTMLElement,listener:Listener){
 if(!observer)observer=new ResizeObserver(entries=>{
  for(const entry of entries){
   const size=entry.borderBoxSize?.[0];
   const target=entry.target as HTMLElement;
   listeners.get(target)?.(size?.inlineSize??target.offsetWidth,size?.blockSize??target.offsetHeight);
  }
 });
 listeners.set(element,listener);observer.observe(element);
 return()=>{listeners.delete(element);observer?.unobserve(element);if(!listeners.size){observer?.disconnect();observer=null}};
}

const visibilityListeners=new Map<Element,(visible:boolean)=>void>();
let visibilityObserver:IntersectionObserver|null=null;
/** Only the faint decorative shadows near the viewport need SVG paint. */
export function observeElementVisibility(element:HTMLElement,listener:(visible:boolean)=>void){
 if(!visibilityObserver)visibilityObserver=new IntersectionObserver(entries=>{
  entries.forEach(entry=>visibilityListeners.get(entry.target)?.(entry.isIntersecting));
 },{rootMargin:'240px'});
 visibilityListeners.set(element,listener);visibilityObserver.observe(element);
 return()=>{visibilityListeners.delete(element);visibilityObserver?.unobserve(element);if(!visibilityListeners.size){visibilityObserver?.disconnect();visibilityObserver=null}};
}
