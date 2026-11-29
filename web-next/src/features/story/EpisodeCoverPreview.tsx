import {useEffect,useRef,useState} from "react";
import {useTranslation} from "react-i18next";
import {apiMediaBlob} from "../../lib/canonical";

export function EpisodeCoverPreview({image,title}:{image:string;title:string}) {
  const {t}=useTranslation("storyPrompt");
  const ref=useRef<HTMLCanvasElement>(null);
  const [ready,setReady]=useState(false);
  const [error,setError]=useState("");
  useEffect(()=>{
    let cancelled=false;
    setReady(false);setError("");
    async function render(){
      const bitmap=await createImageBitmap(await apiMediaBlob(image));
      try {
        if(cancelled)return;
        const canvas=ref.current!;
        const ctx=canvas.getContext("2d");
        if(!ctx)throw new Error(t("publication.imageError"));
        const w=canvas.width,h=canvas.height,scale=Math.max(w/bitmap.width,h/bitmap.height);
        ctx.drawImage(bitmap,(w-bitmap.width*scale)/2,(h-bitmap.height*scale)/2,bitmap.width*scale,bitmap.height*scale);
        const gradient=ctx.createLinearGradient(0,h*.55,0,h);
        gradient.addColorStop(0,"transparent");gradient.addColorStop(1,"rgba(0,0,0,.9)");
        ctx.fillStyle=gradient;ctx.fillRect(0,h*.55,w,h*.45);
        ctx.font="bold 62px system-ui";ctx.fillStyle="white";
        const lines:string[]=[];let line="";
        for(const {segment} of new Intl.Segmenter(undefined,{granularity:"grapheme"}).segment(title)){
          if(line && ctx.measureText(line+segment).width>w-136){lines.push(line);line="";}
          line+=segment;
        }
        if(line)lines.push(line);
        lines.forEach((text,i)=>ctx.fillText(text,68,h-150-(lines.length-1-i)*88,w-136));
        setReady(true);
      } finally{bitmap.close();}
    }
    void render().catch(()=>{if(!cancelled)setError(t("publication.imageError"));});
    return ()=>{cancelled=true;};
  },[image,title,t]);
  function download(){ref.current?.toBlob(blob=>{
    if(!blob){setError(t("publication.imageError"));return;}
    const url=URL.createObjectURL(blob),link=document.createElement("a");
    link.href=url;link.download=title.replace(/[<>:"/\\|?*]/g,"-")+".png";link.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  },"image/png");}
  return <figure className="story-cover-result"><canvas ref={ref} width={1080} height={1920} aria-label={title}/>
    {error && <p role="alert">{error}</p>}
    <button type="button" disabled={!ready} onClick={download}>{t("publication.download")}</button></figure>;
}
