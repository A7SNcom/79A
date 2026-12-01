// Current native-animation engine: matching, completion, cancellation and flights.
import assert from 'node:assert/strict';
import {spring} from 'motion';
import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';
let reduced=false,serial=0;const animations=[],timers=new Map(),listeners=new Map();
class Node{
 constructor(key,x=0,y=0,w=300,h=70){this.dataset=key?{sharedKey:key}:{};this.rect={left:x,top:y,width:w,height:h,right:x+w,bottom:y+h};this.children=[];this.style={backgroundColor:'#202428',borderColor:'transparent',borderRadius:'0px',boxShadow:'none',color:'#f2f4f5',fontFamily:'Arial',fontSize:'16px',fontWeight:'500',lineHeight:'24px',getPropertyValue:()=>'',setProperty(){}};this.attributes=new Map();this.nodes=[];this.className='';this.classList={contains:()=>false,add(){}};this.textContent='title';this.calls=[];}
 getBoundingClientRect(){return this.rect}
 getAnimations(){return []}
 querySelector(selector){if(selector.includes('surface'))return this.surface||null;if(selector.includes('crumb-text')||selector.includes('task-title'))return this.label||null;if(selector.includes('task-main'))return this.content||null;return null}
 querySelectorAll(selector){if(selector==='[data-shared-key]')return this.nodes;return []}
 cloneNode(){const copy=new Node(undefined,this.rect.left,this.rect.top,this.rect.width,this.rect.height);copy.surface=this.surface;copy.label=this.label;copy.content=this.content;return copy}
 removeAttribute(name){this.attributes.delete(name)}
 setAttribute(name,value){this.attributes.set(name,value)}
 appendChild(child){this.children.push(child);child.parentElement=this;return child}
 remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(n=>n!==this);this.removed=true}
 animate(frames,options){let resolve;const a={frames,options,effect:{getComputedTiming:()=>({duration:options.duration})},finished:new Promise(r=>resolve=r),finish:()=>resolve(),pause(){},play(){},cancel(){this.cancelled=true;resolve()}};this.calls.push(a);animations.push(a);return a}
}
const body=new Node(),document={body,createElement:()=>new Node(),timeline:{currentTime:100}};
const cache=new Map();
function load(path){if(cache.has(path))return cache.get(path);const testModule={exports:{}};cache.set(path,testModule.exports);const source=fs.readFileSync(path,'utf8');const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;vm.runInNewContext(code,{module:testModule,exports:testModule.exports,require:name=>name==='motion'?{spring}:name==='react'?{useRef(){}}:name==='./motion'?{reducedMotion:()=>reduced}:load(new URL(name+'.ts',new URL('file://'+process.cwd()+'/'+path)).pathname.slice(process.cwd().length+1)),document,performance,window:{innerHeight:900,addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)},getComputedStyle:node=>node.style,requestAnimationFrame:fn=>{fn();return 1},cancelAnimationFrame(){},setTimeout:fn=>{timers.set(++serial,fn);return serial},clearTimeout:id=>timers.delete(id)});cache.set(path,testModule.exports);return testModule.exports}
const {reconcileSlots,startSharedNavigation,matchDuration}=load('app/components/shared-navigation.ts');
const {startCardFlight}=load('app/components/proposal-navigation.ts');
let checks=0,slot=0;const allocate=()=>`slot-${slot++}`;
const initial=reconcileSlots([],['a','b'],true,allocate);
assert.deepEqual(Array.from(reconcileSlots(initial,['b','a'],true,allocate),x=>x.key),[initial[1].key,initial[0].key]);checks++;
assert.deepEqual(Array.from(reconcileSlots(initial,['c','d'],false,allocate),x=>x.key),initial.map(x=>x.key));checks++;
assert.equal(new Set(reconcileSlots(initial,['b','c'],false,allocate).map(x=>x.key)).size,2);checks++;
function card(key,x,y){const node=new Node(key,x,y);node.surface=new Node(undefined,x,y);node.label=new Node(undefined,x+30,y+15,200,24);node.content=new Node(undefined,x+30,y+15,200,24);return node}
const root=new Node(),live=card('card:a',0,100),gone=card('card:gone',0,180);root.nodes=[live,gone];
let applied=0;const move=startSharedNavigation(root,()=>{applied++;live.rect={...live.rect,top:20,bottom:90};root.nodes=[live]});
assert.equal(applied,1);assert.equal(live.calls[0].frames[0].transform,'translate(0px,80px)');assert.equal(live.calls[0].options.duration,matchDuration);checks++;
assert.equal(body.children.length,1);assert.equal(body.children[0].children.length,1);checks++;
animations.forEach(a=>a.finish());await move.finished;assert.equal(body.children.length,0);assert.equal(timers.size,0);checks++;
const pending=startSharedNavigation(root,()=>{live.rect={...live.rect,left:40,right:340}});pending.cancel();await pending.finished;assert.equal(body.children.length,0);assert.equal(listeners.size,0);checks++;
const interactive=startSharedNavigation(root,()=>{live.rect={...live.rect,left:80,right:380}},{interactive:true});interactive.seek(.5);assert.equal(live.calls.at(-1).currentTime,matchDuration/2);interactive.cancel();await interactive.finished;assert.equal(body.children.length,0);checks++;
const bounded=startSharedNavigation(root,()=>{live.rect={...live.rect,left:0,right:300}});for(const fn of [...timers.values()])fn();await bounded.finished;assert.equal(body.children.length,0);checks++;
reduced=true;const count=animations.length;await startSharedNavigation(root,()=>applied++).finished;assert.equal(animations.length,count);checks++;reduced=false;
const from=card('task',20,150),to=card('crumb',160,10),layer=new Node();body.appendChild(layer);
from.dataset.motionId='task';to.rect={left:160,top:10,width:110,height:36,right:270,bottom:46};to.surface.rect=to.rect;to.label.rect={left:170,top:17,width:85,height:22,right:255,bottom:39};
const outline='polygon(0% 10%,5% 0%,95% 0%,100% 10%,100% 90%,95% 100%,5% 100%,0% 90%)';
const snapshot=node=>({node,isTaskCard:!!node.dataset.motionId,clone:node.cloneNode(),rect:node.rect,ink:'#fff',surface:{rect:node.surface.rect,background:'#202428',radius:'0px',border:'transparent',shadow:'none',outline},labelRect:node.label.rect,titleStyle:{fontFamily:'Arial',fontSize:'16px',fontWeight:'500',lineHeight:'24px',color:'#fff'}});
const flight=startCardFlight(snapshot(from),snapshot(to),layer,'direct');
const moving=layer.children[0],skin=moving.children[0],title=moving.children[1];
assert.equal(moving.className,'card-flight');assert.equal(skin.style.clipPath,outline);assert.equal(to.style.opacity,'0');checks++;
assert.equal(skin.calls[0].options.duration,800);assert.equal(skin.calls[0].options.easing,'cubic-bezier(.3,0,.2,1)');checks++;
assert(!title.calls[0].frames.some(frame=>String(frame.transform).includes('scale')));assert.equal(skin.calls[0].frames.at(-1).clipPath,outline);checks++;
animations.forEach(a=>a.finish());await flight.finished;assert.equal(to.style.opacity,undefined);assert.equal(layer.children.length,0);checks++;
const interrupted=startCardFlight(snapshot(from),snapshot(to),layer,'direct');interrupted.cancel();await interrupted.finished;assert.equal(layer.children.length,0);assert.equal(timers.size,0);checks++;
console.log(`PASS: ${checks} identity, FLIP, cleanup, reduced-motion, polygon flight and bounded-cancellation checks`);
