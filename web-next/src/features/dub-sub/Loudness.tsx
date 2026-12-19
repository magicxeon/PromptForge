import { useTranslation } from "react-i18next";
import { apiMediaBlob } from "../../lib/canonical";
import { levelSpeech, measureSpeech, shouldLevel, type Loudness } from "../../../../server/domain/voice-studio/speechLoudness.js";

type Take = {id:string; audioUrl:string};
export type LevelProps = {loudness?:Loudness; changeLevel?:(value:Loudness)=>void};

export function LevelControl({loudness, changeLevel, takeId, review}:LevelProps & {takeId?:string; review?:boolean}) {
  const {t}=useTranslation("dubVoice");
  if (!changeLevel || (takeId && !loudness?.enabled)) return null;
  const skipped=loudness?.skipped ?? [];
  const checked=takeId ? skipped.includes(takeId) : !!loudness?.enabled;
  return <div style={{minWidth:0}}>
    <label style={{display:"flex",alignItems:"center",gap:8,whiteSpace:"normal",minHeight:32}}>
      <input type="checkbox" style={{width:"auto",flexShrink:0}} checked={checked}
        onChange={e=>changeLevel(takeId ? {enabled:true,skipped:e.target.checked ?
          [...skipped,takeId] : skipped.filter(id=>id!==takeId)} : {enabled:e.target.checked,skipped})}/>
      {t(takeId ? "skipLevel" : "levelSpeech")}
    </label>
    {review && !checked && <small role="status">{t("reviewLevel")}</small>}
  </div>;
}

// Only keep scalar readings for immutable actor-owned takes, never audio bytes.
export function reading(scope:string,take:Take) {
  return {
    queryKey:["speech-level",scope,take.id,take.audioUrl],
    staleTime:Infinity, gcTime:300000, retry:false,
    queryFn:async ({signal}:{signal:AbortSignal})=>{
      const blob=await apiMediaBlob(take.audioUrl,signal);
      const {gain,review}=measureSpeech(new Uint8Array(await blob.arrayBuffer()));
      return {gain,review};
    }
  };
}

export async function takeBlob(take:Take, settings?:Loudness, manual=1, warn?:()=>void) {
  const blob=await apiMediaBlob(take.audioUrl);
  if (!settings?.enabled) return blob;
  const skip=!shouldLevel(settings,take.id);
  if (skip && manual===1) return blob;
  const bytes=new Uint8Array(await blob.arrayBuffer());
  const output=levelSpeech(bytes,manual,skip);
  if (output===bytes) { warn?.(); return blob; }
  return new Blob([output],{type:"audio/wav"});
}
