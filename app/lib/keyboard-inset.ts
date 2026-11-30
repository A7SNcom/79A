/** The visual viewport may move during page scroll even when the keyboard is closed. */
export function keyboardInset(focused:boolean,baseline:number,visualHeight:number,layoutHeight:number,offsetTop:number,scale:number){
 if(!focused||scale>1.05||baseline<=0||baseline-visualHeight<150)return 0;
 return Math.max(0,Math.min(baseline-visualHeight,layoutHeight-visualHeight-offsetTop));
}
