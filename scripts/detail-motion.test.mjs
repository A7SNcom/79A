import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
let reduce=false,clock=0,serial=0;
const frames=new Map(),observers=[];
class Node{
 constructor(height=100){this.height=height;this.style={opacity:'1'};this.calls=[];this.textContent=''}
 getBoundingClientRect(){return {height:this.height}}
 animate(keys,options){let resolve,reject;const a={keys,options,finished:new Promise((yes,no)=>{resolve=yes;reject=no}),finish:()=>resolve(),cancel:()=>reject(new Error('cancelled'))};this.calls.push(a);return a}
}
class Runner{
 constructor(component,root){this.component=component;this.root=root;this.hooks=[];this.effects=[];this.props={}}
 render(props){this.props=props;this.index=0;this.effects=[];Runner.active=this;const tree=this.component(props);this.bind(tree,this.root);this.effects.forEach(fn=>fn());return tree}
 bind(tree,node){if(!tree||typeof tree!=='object')return;if(tree.props?.ref){tree.props.ref.current=node;if(typeof tree.props.children==='string')node.textContent=tree.props.children}const children=tree.props?.children;if(Array.isArray(children))children.forEach(child=>this.bind(child,node.inner||node));else this.bind(children,node.inner||node)}
 ref(value){const i=this.index++;return this.hooks[i]??(this.hooks[i]={current:value})}
 effect(fn,deps){const i=this.index++,old=this.hooks[i];if(!old||!deps||deps.some((dep,n)=>!Object.is(dep,old.deps[n]))){this.effects.push(()=>{old?.cleanup?.();this.hooks[i]={deps,cleanup:fn()}})}}
 unmount(){this.hooks.forEach(hook=>hook?.cleanup?.())}
}
class Observer{constructor(fn){this.fn=fn;this.disconnected=false;observers.push(this)}observe(node){this.node=node}disconnect(){this.disconnected=true}}
const react={useRef:value=>Runner.active.ref(value),useLayoutEffect:(fn,deps)=>Runner.active.effect(fn,deps)};
const testModule={exports:{}};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('app/components/detail-motion.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText,{module:testModule,exports:testModule.exports,require:name=>name==='react'?react:name.includes('jsx-runtime')?{jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})}:{easeOut:'ease-out',reducedMotion:()=>reduce},ResizeObserver:Observer,getComputedStyle:node=>node.style,performance:{now:()=>clock},requestAnimationFrame:fn=>{frames.set(++serial,fn);return serial},cancelAnimationFrame:id=>frames.delete(id)});
const {AutoHeight,SoftChange,ProgressValue}=testModule.exports;
let checks=0;
{
 const root=new Node();root.inner=new Node(120);const r=new Runner(AutoHeight,root);
 r.render({children:'loading'});assert.equal(root.style.height,'120px');assert.equal(root.style.transition,'none','first render must never collapse and reappear');checks++;
 root.inner.height=240;observers.at(-1).fn();assert.equal(root.style.height,'240px');assert.ok(root.style.transition.includes('320ms'));checks++;
 root.inner.height=90;observers.at(-1).fn();assert.equal(root.style.height,'90px','shrinking is measured from natural content, not the old larger box');checks++;
 reduce=true;root.inner.height=150;observers.at(-1).fn();assert.equal(root.style.transition,'none');checks++;reduce=false;
 r.unmount();assert.equal(observers.at(-1).disconnected,true);checks++;
}
{
 const node=new Node(),r=new Runner(SoftChange,node);
 r.render({children:'one',changeKey:'one'});r.render({children:'one updated',changeKey:'one'});assert.equal(node.calls.length,0);checks++;
 r.render({children:'two',changeKey:'two'});assert.equal(node.calls.length,1);assert.equal(node.calls[0].keys[0].opacity,'.55');checks++;
 node.style.opacity='.7';r.render({children:'three',changeKey:'three'});assert.equal(node.calls[1].keys[0].opacity,'.7','interruption starts from current opacity');checks++;
 node.calls[1].finish();await Promise.resolve();await Promise.resolve();r.render({children:'four',changeKey:'four'});assert.equal(node.calls[2].keys[0].opacity,'.55','a later update must not reuse a finished animation');checks++;
 r.unmount();await Promise.resolve();
}
function tick(now){clock=now;const queued=[...frames.values()];frames.clear();queued.forEach(fn=>fn(now))}
{
 const node=new Node(),r=new Runner(ProgressValue,node);
 r.render({value:0});assert.equal(frames.size,0);checks++;
 r.render({value:100});assert.equal(node.textContent,'0%');tick(80);assert.ok(Number.parseInt(node.textContent)>0&&Number.parseInt(node.textContent)<100);checks++;
 const from=node.textContent;r.render({value:50});assert.equal(node.textContent,from,'a new progress target keeps the current number');tick(400);assert.equal(node.textContent,'50%');checks++;
 reduce=true;r.render({value:25});assert.equal(node.textContent,'25%');assert.equal(frames.size,0);checks++;reduce=false;r.unmount();
}
console.log(`PASS: ${checks} natural height, interrupted feedback, animated progress and reduced-motion checks`);
