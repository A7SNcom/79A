/** Eight positions let native polygon interpolation preserve both endpoints. */
export function surfaceOutline(surface:HTMLElement,rect:DOMRect,style:CSSStyleDeclaration){
 const polygon=surface.querySelector('.stone-fill');
 const points=(surface.dataset.stonePoints||polygon?.getAttribute('points'))?.split(/\s+/).map(point=>point.split(',').map(Number));
 if(points?.length){
  return `polygon(${Array.from({length:8},(_,i)=>{const [x,y]=points[Math.floor(i*points.length/8)];return `${x/4}% ${y/1.1}%`}).join(',')})`;
 }
 const cut=parseFloat(style.getPropertyValue('--ui-cut'))||6;
 const x=Math.min(cut,rect.width*.15)/Math.max(1,rect.width)*100;
 const y=Math.min(cut,rect.height*.15)/Math.max(1,rect.height)*100;
 return `polygon(0% ${y}%,${x}% 0%,${100-x}% 0%,100% ${y}%,100% ${100-y}%,${100-x}% 100%,${x}% 100%,0% ${100-y}%)`;
}
