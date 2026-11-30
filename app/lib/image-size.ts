/** Read image dimensions from a bounded file prefix, without decoding image data. */
export function imageSize(bytes:Uint8Array):{width:number,height:number}|null{
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),n=bytes.length;
 const result=(width:number,height:number,orientation=1)=>width>0&&height>0&&width<=100000&&height<=100000?orientation>=5&&orientation<=8?{width:height,height:width}:{width,height}:null;
 const ascii=(at:number,s:string)=>at+s.length<=n&&[...s].every((c,i)=>bytes[at+i]===c.charCodeAt(0));
 if(n>=24&&bytes[0]===137&&ascii(1,'PNG\r\n\x1a\n')&&ascii(12,'IHDR'))return result(v.getUint32(16),v.getUint32(20));
 if(n>=10&&(ascii(0,'GIF87a')||ascii(0,'GIF89a')))return result(v.getUint16(6,true),v.getUint16(8,true));
 if(n>=30&&ascii(0,'RIFF')&&ascii(8,'WEBP')){
  if(ascii(12,'VP8X'))return result(1+bytes[24]+(bytes[25]<<8)+(bytes[26]<<16),1+bytes[27]+(bytes[28]<<8)+(bytes[29]<<16));
  if(ascii(12,'VP8 ')&&n>=30&&bytes[23]===157&&bytes[24]===1&&bytes[25]===42)return result(v.getUint16(26,true)&0x3fff,v.getUint16(28,true)&0x3fff);
  if(ascii(12,'VP8L')&&n>=25&&bytes[20]===47){const b=v.getUint32(21,true);return result((b&0x3fff)+1,((b>>14)&0x3fff)+1)}
 }
 if(n>=4&&bytes[0]===255&&bytes[1]===216){let pos=2,orientation=1;
  while(pos+4<=n){if(bytes[pos]!==255){pos++;continue}while(pos<n&&bytes[pos]===255)pos++;const marker=bytes[pos++];if(marker===217||marker===218)break;if(marker===1||(marker>=208&&marker<=215))continue;if(pos+2>n)break;const length=v.getUint16(pos);if(length<2||pos+length>n)break;
   if(marker===225&&length>=16&&ascii(pos+2,'Exif\0\0')){const t=pos+8,little=ascii(t,'II');if((little||ascii(t,'MM'))&&t+8<=pos+length){const u16=(i:number)=>v.getUint16(i,little),u32=(i:number)=>v.getUint32(i,little);const ifd=t+u32(t+4);if(ifd>=t&&ifd+2<=pos+length){const count=Math.min(u16(ifd),128);for(let i=0;i<count;i++){const e=ifd+2+12*i;if(e+12>pos+length)break;if(u16(e)===274&&u16(e+2)===3&&u32(e+4)>=1){orientation=u16(e+8);break}}}}}
   if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)&&length>=7)return result(v.getUint16(pos+5),v.getUint16(pos+3),orientation);
   pos+=length;
  }
 }
 return null;
}
