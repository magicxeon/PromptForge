import {useState} from "react";
import {useTranslation} from "react-i18next";
import {ProcessingSpinner} from "../../../lib/canonical";
import {Dialog} from "../../dub-sub/Dialog";
import type {CinematicProject,CinematicScene} from "../../../../../web/src/features/cinematic/schemas/cinematicSchemas";
import {createCinematicManualShot,draftCinematicShot,type SingleShotDraft} from "../../../../../web/src/features/cinematic/api/cinematicSeriesApi";
import type {RunWriting} from "../data/useStoryWorkspace";

export function AddShotDialog({project,scene,skills,run,error,onClose,onSaved}:{
  project:CinematicProject; scene:CinematicScene; skills:string[]; run:RunWriting; error:string;
  onClose:()=>void; onSaved:()=>void;
}) {
  const {t}=useTranslation("story");
  const [version]=useState(project.version);
  const [saveKey]=useState(()=>crypto.randomUUID());
  const [mode,setMode]=useState<"ai"|"manual">("ai");
  const [instruction,setInstruction]=useState("");
  const [busy,setBusy]=useState<"generate"|"save"|null>(null);
  const [draft,setDraft]=useState<SingleShotDraft>({title:"",purpose:"",shotDocument:"",durationMs:5000,
    characterIds:scene.castMode==="none"?[]:scene.castAssignmentIds});
  const editable=mode==="manual" || Boolean(draft.title || draft.shotDocument);
  const valid=draft.title.trim() && draft.shotDocument.trim() && draft.durationMs>=1000 &&
    draft.durationMs<=20000 && draft.durationMs%1000===0;
  async function generate(){
    setBusy("generate");
    try {
      await run(async()=>{
        const result=await draftCinematicShot(project.id,scene.id,version,instruction,skills);
        setDraft(result.draft);
      });
    } finally {setBusy(null);}
  }
  async function save(){
    setBusy("save");
    try {
      await run(async()=>{
        const result=await createCinematicManualShot(project.id,scene.id,version,saveKey,{draft});
        onSaved();
        return result;
      });
    } finally {setBusy(null);}
  }
  return <Dialog label={t("addShot")} onClose={()=>{if(!busy) onClose();}}>
    <section className="story-dialog story-shot-edit">
      <header><h2>{t("addShot")}</h2><p>{scene.title}</p></header>
      <div className="story-actions">
        {(["ai","manual"] as const).map(value=><button key={value} disabled={!!busy} aria-pressed={mode===value}
          onClick={()=>setMode(value)}>{t(`newShot.${value}`)}</button>)}
      </div>
      {mode==="ai" && <section>
        <label>{t("newShot.instruction")}<textarea autoFocus rows={3} value={instruction} maxLength={2000}
          disabled={!!busy} onChange={e=>setInstruction(e.target.value)}/></label>
        <button disabled={!!busy} onClick={()=>void generate()}>{t("newShot.generate")}</button>
      </section>}
      {editable && <>
        <label>{t("newShot.title")}<input value={draft.title} maxLength={120} disabled={!!busy}
          onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
        <label>{t("shotDocument")}<textarea rows={8} value={draft.shotDocument} maxLength={50000} disabled={!!busy}
          onChange={e=>setDraft({...draft,shotDocument:e.target.value})}/></label>
        <label>{t("duration")}<input type="number" min={1} max={20} step={1} disabled={!!busy} value={draft.durationMs/1000 || ""}
          onChange={e=>setDraft({...draft,durationMs:Number(e.target.value)*1000})}/></label>
      </>}
      {busy && <p role="status"><ProcessingSpinner size={16}/> {t(busy==="save"?"savingEdits":"newShot.generating")}</p>}
      {error && <p role="alert">{error}</p>}
      <footer className="story-actions"><button disabled={!!busy} onClick={onClose}>{t("cancel")}</button>
        <button className="primary-button" disabled={!!busy || !valid} onClick={()=>void save()}>{t("saveShot")}</button></footer>
    </section>
  </Dialog>;
}
