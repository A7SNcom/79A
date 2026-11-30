const excludedTags = new Set(['script','style','iframe','object','svg','math','template']);
const blockTags = new Set(['p','div','li','h2','h3','blockquote','ul','ol']);

export function journalText(html:string):string{
 const template=document.createElement('template');
 template.innerHTML=html;
 let text='', blockBreak=false;

 function append(value:string){
  if(blockBreak&&text&&!text.endsWith('\n'))text+='\n';
  blockBreak=false;
  text+=value;
 }

 function visit(node:Node){
  if(node.nodeType===Node.TEXT_NODE){
   append(node.textContent??'');
   return;
  }
  if(node.nodeType!==Node.ELEMENT_NODE)return;
  const tag=(node as Element).localName;
  if(excludedTags.has(tag))return;
  if(tag==='br'){append('\n');return}
  const block=blockTags.has(tag);
  if(block)blockBreak=true;
  node.childNodes.forEach(visit);
  if(block)blockBreak=true;
 }
 template.content.childNodes.forEach(visit);
 return text;
}
