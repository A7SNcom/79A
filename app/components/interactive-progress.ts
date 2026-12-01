/** Coordinate animations with different durations on one gesture timeline. */
export function interactiveProgress(animations: Animation[]) {
 let progress=0,frame=0,closed=false,settling=false,finish:(()=>void)|undefined,timer:ReturnType<typeof setTimeout>|undefined;
 const durations=animations.map(animation=>{
  const duration=animation.effect?.getComputedTiming().duration;
  return typeof duration==='number'&&Number.isFinite(duration)?Math.max(0,duration):0;
 });
 const apply=(value:number)=>{
  progress=Math.min(1,Math.max(0,Number.isFinite(value)?value:0));
  animations.forEach((animation,index)=>{animation.currentTime=durations[index]*progress});
 };
 animations.forEach(animation=>animation.pause());
 apply(0);
 return {
  seek(value:number){if(!closed&&!settling)apply(value)},
  settle(commit:boolean):Promise<void>{
   if(closed||settling)return Promise.resolve();
   settling=true;
   const from=progress,to=commit?1:0,duration=Math.max(90,300*Math.abs(to-from));
   return new Promise(resolve=>{
    finish=resolve;
    const complete=()=>{if(closed)return;closed=true;cancelAnimationFrame(frame);clearTimeout(timer);apply(to);finish=undefined;resolve()};
    // Animation frames can stop when the tab is hidden; do not keep navigation locked.
    timer=setTimeout(complete,duration+400);
    let start:number|undefined;
    const step=(now:number)=>{
     if(closed){resolve();return}
     start??=now;
     const t=Math.min(1,(now-start)/duration),eased=1-Math.pow(1-t,3);
     apply(from+(to-from)*eased);
     if(t<1)frame=requestAnimationFrame(step);else complete();
    };
    frame=requestAnimationFrame(step);
   });
  },
  cancel(){closed=true;cancelAnimationFrame(frame);clearTimeout(timer);finish?.();finish=undefined},
 };
}
