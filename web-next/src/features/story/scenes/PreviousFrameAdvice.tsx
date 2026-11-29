import {useState} from "react";
import {useTranslation} from "react-i18next";
import {previousStoryShot,continuityFrameDetail} from "../../../../../server/domain/cinematic/StoryContinuityFrame.js";
import type {CinematicProject,CinematicScene,CinematicShot} from "../../../../../web/src/features/cinematic/schemas/cinematicSchemas";
import {updateCinematicShotDocument} from "../../../../../web/src/features/cinematic/api/cinematicSeriesApi";
import type {RunWriting} from "../data/useStoryWorkspace";
import {uploadStoryReference} from "./uploadStorySceneImage";
import settings from "./staging-config.json";

export function previousFrameSuggestions(project:CinematicProject,scene:CinematicScene,shots:CinematicShot[]) {
  return shots.flatMap(shot=>{
    const detail=continuityFrameDetail(shot);
    const prior=detail && previousStoryShot(project,scene,shot);
    return prior && !shots.some(item=>item.id===prior.shot.id) ? [{shot,detail,prior}]:[];
  });
}

export function PreviousFrameAdvice({project,scene,suggestions,disabled,run,onSaved}:{
  project:CinematicProject;scene:CinematicScene;suggestions:ReturnType<typeof previousFrameSuggestions>;
  disabled:boolean;run:RunWriting;onSaved:(version:number)=>void;
}) {
  const {t}=useTranslation("storyPrompt");
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  async function save(shot:CinematicShot,sourceShotId:string,file:File|null) {
    setSaving(true);
    setError("");
    try {
      await run(async()=>{
        try {
          const frame=file && await uploadStoryReference(file,t("frameFileError"));
          const result=await updateCinematicShotDocument(project.id,scene.id,shot.id,{
            expectedVersion:project.version,expectedShotVersion:shot.version,
            continuityFrame:frame ? {sourceShotId,referenceAssetId:frame.referenceId}:null
          });
          onSaved(result.project.version);
          return result;
        } catch (cause) {
          setError(t("frameFileError"));
          throw cause;
        }
      });
    } catch {setError(t("frameFileError"));} finally {setSaving(false);}
  }
  return <>{suggestions.map(({shot,prior,detail})=>{
    const attached=shot.storyContinuityFrame?.sourceShotId===prior.shot.id;
    return <details className="story-continuity-advice" key={shot.id}>
      <summary>{t("frameAdvice")} · {prior.shot.title}</summary>
      <small>{prior.scene.title} › {prior.shot.title}</small>
      <p>{detail}</p>
      <label>{t(attached?"replaceContinuity":"attachContinuity")}
        <input type="file" accept={settings.imageTypes.join(",")} disabled={disabled||saving} onChange={e=>{
          const file=e.currentTarget.files?.[0];e.currentTarget.value="";
          if(file) void save(shot,prior.shot.id,file);
        }}/>
      </label>
      {attached && <button disabled={disabled||saving} onClick={()=>void save(shot,prior.shot.id,null)}>{t("removeContinuity")}</button>}
      {saving && <p role="status">{t("loadingRefs")}</p>}
      {error && <p role="alert">{error}</p>}
    </details>;
  })}</>;
}
