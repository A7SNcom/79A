// Deterministic lifecycle regression checks; no browser or production data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
let reduce=false;
const listeners=new Map();
const windowMock={matchMedia:()=>({matches:reduce}),addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:(name)=>listeners.delete(name)};
class Node{
 constructor(){this.style={opacity:'1',transform:'none'};this.calls=[];this.scrollHeight=200;this.offsetLeft=0;this.offsetTop=0;this.dataset={};this.inert=false;this.nodes=[]}
 getBoundingClientRect(){return {height:200}}
 querySelector(selector){return selector.includes('dialog')?this.dialog:selector.includes('overlay')?this.overlay:null}
 querySelectorAll(){return this.nodes}
 animate(frames,options){let resolve,reject;const a={frames,options,finished:new Promise((yes,no)=>{resolve=yes;reject=no}),cancel(){reject(new Error('cancelled'))},finish(){resolve()}};this.calls.push(a);return a}
}
class Runner{
 constructor(component,root){this.component=component;this.root=root;this.hooks=[];this.effects=[];this.props={};this.dirty=false}
 render(props=this.props){this.props=props;let passes=0;do{this.dirty=false;this.index=0;this.effects=[];Runner.active=this;this.output=this.component(props);if(this.output?.props?.ref)this.output.props.ref.current=this.root;for(const effect of this.effects)effect();assert.ok(++passes<10)}while(this.dirty);return this.output}
 ref(initial){const i=this.index++;return this.hooks[i]??(this.hooks[i]={current:initial})}
 state(initial){const i=this.index++;if(!this.hooks[i])this.hooks[i]={value:initial};return [this.hooks[i].value,value=>{if(this.hooks[i].value!==value){this.hooks[i].value=value;this.dirty=true}}]}
 effect(callback,deps){const i=this.index++,old=this.hooks[i];if(!old||!deps||deps.some((d,n)=>!Object.is(old.deps[n],d))){this.effects.push(()=>{old?.cleanup?.();this.hooks[i]={deps,cleanup:callback()}})}}
 unmount(){for(const hook of this.hooks)hook?.cleanup?.()}
}
const react={useRef:v=>Runner.active.ref(v),useState:v=>Runner.active.state(v),useLayoutEffect:(fn,deps)=>Runner.active.effect(fn,deps)};
const testModule={exports:{}};
const source=fs.readFileSync(new URL('../app/components/motion.tsx',import.meta.url),'utf8');
vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText,{module:testModule,exports:testModule.exports,require:name=>name==='react'?react:{jsx:(type,props)=>({type,props})},window:windowMock,getComputedStyle:node=>node.style,DOMMatrixReadOnly:class{m41=0;m42=0}});
const {MotionPresence,useTaskLayout}=testModule.exports;
const tick=async()=>{await Promise.resolve();await Promise.resolve();await Promise.resolve()};
const surface=()=>{const root=new Node();root.overlay=new Node();root.dialog=new Node();return root};
let checks=0;
{
 const root=surface(),r=new Runner(MotionPresence,root),child={title:'dialog'};
 r.render({children:child});assert.equal(root.dialog.calls.length,1);
 r.render({children:{title:'updated content'}});assert.equal(root.dialog.calls.length,1,'content updates must not replay entrance');checks++;
 root.overlay.calls[0].finish();root.dialog.calls[0].finish();await tick();
 r.render({children:false});assert.ok(r.output,'exit retains DOM');assert.equal(root.inert,true);assert.equal(root.dialog.calls.length,2);checks++;
 root.overlay.calls[1].finish();root.dialog.calls[1].finish();await tick();r.render();assert.equal(r.output,null,'unmount after exit completes');checks++;
 r.unmount();
}
{
 const root=surface(),r=new Runner(MotionPresence,root);
 r.render({children:'open'});r.render({children:false});root.dialog.style={opacity:'.42',transform:'matrix(1,0,0,1,0,5)'};
 r.render({children:'reopen'});assert.equal(root.dialog.calls.at(-1).frames[0].opacity,'.42','reopen starts at interrupted position');assert.equal(root.inert,false);checks++;
 await tick();assert.ok(r.output);r.unmount();await tick();
}
{
 reduce=true;const root=surface(),r=new Runner(MotionPresence,root);
 r.render({children:'open'});r.render({children:false});assert.equal(r.output,null);assert.equal(root.dialog.calls.length,0);checks++;reduce=false;r.unmount();
}
{
 const root=new Node(),r=new Runner(MotionPresence,root);
 r.render({children:'cards',collapse:true});assert.equal(root.calls.length,0,'initial completed list must not animate inside navigation');checks++;
 r.render({children:false,collapse:true});assert.equal(root.calls[0].frames.at(-1).height,'0px');root.calls[0].finish();await tick();r.render();assert.equal(r.output,null);checks++;
 r.render({children:'cards',collapse:true});assert.equal(root.calls.at(-1).frames.at(-1).height,'200px');checks++;r.unmount();await tick();
}
{
 const root=new Node(),card=new Node();card.dataset.motionId='a';root.nodes=[card];const navigating={current:false};
 const r=new Runner(({scene='home',loading=false}={})=>useTaskLayout({current:root},scene,loading,navigating),root);
 r.render();r.render();assert.equal(card.calls.length,0,'polling unchanged tasks must be motionless');checks++;
 card.offsetTop=60;r.render();assert.equal(card.calls.length,1);assert.equal(card.calls[0].frames[0].transform,'translate(0px,-60px)');checks++;
 navigating.current=true;card.offsetTop=120;r.render({scene:'task'});assert.equal(card.calls.length,1,'navigation must exclusively own page motion');checks++;
 navigating.current=false;r.render({scene:'task'});assert.equal(card.calls.length,1);checks++;
 listeners.get('resize')();card.offsetTop=200;r.render({scene:'task'});assert.equal(card.calls.length,1,'resize must not cause a delayed poll animation');checks++;r.unmount();await tick();
}
console.log(`PASS: ${checks} motion lifecycle and layout regression checks`);
