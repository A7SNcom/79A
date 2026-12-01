import {spring} from 'motion';

/** Coordinate animations with different durations on one gesture timeline. */
export function interactiveProgress(animations: Animation[]) {
 let progress=0,frame=0,closed=false,settling=false,finish:(()=>void)|undefined,timer:ReturnType<typeof setTimeout>|undefined;
 let lastPosition=0,lastTime=0,velocity=0;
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
  seek(value:number){
   if(closed||settling)return;
   const now=performance.now(),next=Math.min(1,Math.max(0,Number.isFinite(value)?value:0));
   if(Math.abs(next-lastPosition)>.0001){const elapsed=now-lastTime;if(lastTime>0&&elapsed>0&&elapsed<150)velocity=Math.max(-3,Math.min(3,(next-lastPosition)*1000/elapsed));lastPosition=next;lastTime=now}
   apply(next);
  },
  settle(commit:boolean):Promise<void>{
   if(closed||settling)return Promise.resolve();
   settling=true;
   const from=progress,to=commit?1:0,duration=Math.max(90,800*Math.abs(to-from));
   const settleDuration=Math.max(180,duration*1.6);
   const initialVelocity=performance.now()-lastTime<120?velocity:0;
   const curve=spring({keyframes:[from,to],visualDuration:duration/1000,bounce:0,velocity:initialVelocity});
   return new Promise(resolve=>{
    finish=resolve;
    const complete=()=>{if(closed)return;closed=true;cancelAnimationFrame(frame);clearTimeout(timer);apply(to);finish=undefined;resolve()};
    // Animation frames can stop when the tab is hidden; do not keep navigation locked.
    timer=setTimeout(complete,settleDuration+400);
    let start:number|undefined;
    const step=(now:number)=>{
     if(closed){resolve();return}
     start??=now;
     const elapsed=now-start,t=Math.min(1,elapsed/settleDuration);
     apply(curve.next(elapsed).value);
     if(t<1)frame=requestAnimationFrame(step);else complete();
    };
    frame=requestAnimationFrame(step);
   });
  },
  cancel(){closed=true;cancelAnimationFrame(frame);clearTimeout(timer);finish?.();finish=undefined},
 };
}
