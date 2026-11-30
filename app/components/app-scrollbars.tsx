'use client';
import {useEffect} from 'react';
import {OverlayScrollbars} from 'overlayscrollbars';
import 'overlayscrollbars/overlayscrollbars.css';
export default function AppScrollbars(){
 useEffect(()=>{
  if('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js?v=hasa3',{updateViaCache:'none'}).then(registration=>registration.update()).catch(()=>{});
  // Touch devices keep the browser's native momentum and elastic edge scrolling.
  if(window.matchMedia('(pointer:coarse)').matches)return;
  const instance=OverlayScrollbars({target:document.body,elements:{viewport:document.body}},{overflow:{x:'hidden',y:'scroll'},scrollbars:{theme:'os-theme-khutwa',autoHide:'scroll',autoHideDelay:650,dragScroll:true,clickScroll:false}});
  return()=>instance.destroy();
 },[]);
 return null;
}
