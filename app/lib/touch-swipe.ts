export type SwipeStart={x:number,y:number,time:number};
export type SwipePoint={x:number,y:number,time:number};

// These elements own horizontal gestures, text editing, media, or direct controls.
// Cards and their titles deliberately remain available for a quick back swipe.
const interactiveSwipeTarget='.breadcrumbs,.detail-tools,.calendar-viewport,.add-panel,.attachment-meta,.attachment-remove,.task-dates,.quick-add,input,textarea,select,video,audio,iframe,a:not(.image-preview),.check,[role="dialog"],[contenteditable]:not([contenteditable="false"])';
export function blocksBackSwipe(target:Element|null){return !!target?.closest(interactiveSwipeTarget)}
export function verticalScrollIntent(start:SwipeStart,point:{x:number,y:number}){
 const dx=Math.abs(point.x-start.x),dy=Math.abs(point.y-start.y);
 return dy>18&&dy>dx*1.5;
}
export function swipeDirection(start:SwipeStart|null,end:SwipePoint,minimum=64):'left'|'right'|null{
 if(!start)return null;
 const dx=end.x-start.x,dy=end.y-start.y,duration=end.time-start.time;
 if(duration<0||duration>1400||Math.abs(dx)<minimum||Math.abs(dx)<Math.abs(dy)*1.3)return null;
 return dx<0?'left':'right';
}

type TouchPoint={clientX:number,clientY:number,identifier:number};
type BackSwipeStart=SwipeStart&{identifier:number,scene:string};
/** Keeps touch identity and scrolling/dragging separate from navigation. */
export class BackSwipeTracker{
 private start:BackSwipeStart|null=null;
 private horizontal=false;
 begin(touch:TouchPoint|undefined,count:number,target:Element|null,scene:string,canGoBack:boolean,dragging:boolean,now:number){
  this.horizontal=false;
  this.start=touch&&count===1&&canGoBack&&!dragging&&!blocksBackSwipe(target)
   ?{x:touch.clientX,y:touch.clientY,time:now,identifier:touch.identifier,scene}:null;
 }
 move(touch:TouchPoint|undefined,count:number,dragging:boolean){
  const start=this.start;if(!start)return;
  if(dragging||count!==1||!touch||touch.identifier!==start.identifier||(!this.horizontal&&verticalScrollIntent(start,{x:touch.clientX,y:touch.clientY}))){this.cancel();return}
  const dx=touch.clientX-start.x,dy=touch.clientY-start.y;
  if(Math.abs(dx)>12&&Math.abs(dx)>Math.abs(dy)*1.3)this.horizontal=true;
  return this.horizontal?dx:0;
 }
 finish(changed:ArrayLike<TouchPoint>,remaining:number,dragging:boolean,scene:string,now:number){
  return this.finishDirection(changed,remaining,dragging,scene,now)==='left';
 }
 finishDirection(changed:ArrayLike<TouchPoint>,remaining:number,dragging:boolean,scene:string,now:number){
  const start=this.start;this.cancel();
  if(!start||dragging||remaining!==0||start.scene!==scene)return null;
  const touch=Array.from(changed).find(item=>item.identifier===start.identifier);
  return touch?swipeDirection(start,{x:touch.clientX,y:touch.clientY,time:now}):null;
 }
 cancel(){this.start=null;this.horizontal=false}
}
