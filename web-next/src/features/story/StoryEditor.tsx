import {useRef, useState} from "react";
import {Link,useNavigate,useParams,useSearchParams} from "react-router-dom";
import {useTranslation} from "react-i18next";
import {ProcessingSpinner,useActor} from "../../lib/canonical";
import * as series from "../../../../web/src/features/cinematic/api/cinematicSeriesApi";
import type {CinematicProject} from "../../../../web/src/features/cinematic/schemas/cinematicSchemas";
import {useStoryWorkspace} from "./data/useStoryWorkspace";
import {ScriptPanel} from "./ScriptPanel";
import {EpisodePublicationDialog} from "./EpisodePublicationDialog";
import {episodeLabel} from "./data/episodeLabel";
import {StoryRunSkillContext, StoryRunSkillPicker} from "./StoryRunSkills";
import {ChapterContinuityReview} from "./ChapterContinuityReview";
import {isSceneComplete, ScenePanel} from "./scenes/ScenePanel";
import {ProductionMarks} from "./scenes/StoryProductionPlan";
import {ProposalReview} from "./ProposalReview";
import {FullStoryPlan} from "./FullStoryPlan";
import type {ChapterDraftProgress} from "../../../../web/src/features/cinematic/api/cinematicApi";
import {WritingSettings} from "./WritingSettings";
import {BookOpen,Check,Clapperboard,Layers,NotebookPen,ChevronRight,Plus,PenLine,MapPin,Download} from "lucide-react";
import "./scenes/stagingTranslations";
import {Dialog} from "../dub-sub/Dialog";
import {StoryCharacters} from "./characters/StoryCharacters";
import {selectStorySkills} from "../../../../server/config/cinematic/selectStorySkills.js";

export default function StoryEditor() {
  const {id=""}=useParams();
  const {identityScope}=useActor();
  return <ProjectWorkspace key={JSON.stringify([identityScope,id])} id={id}/>;
}
function ProjectWorkspace({id}:{id:string}) {
  const {identityScope}=useActor();
  const {t,i18n}=useTranslation("story");
  const navigate=useNavigate();
  const [params,setParams]=useSearchParams();
  const [drawer,setDrawer]=useState(false);
  const [publication,setPublication]=useState(false);
  const [draftProgress,setDraftProgress]=useState<ChapterDraftProgress|null>(null);
  const [overrides,setOverrides]=useState<Record<string,string[]|undefined>>({});
  const overrideFor=(task:string)=>overrides[task]?.filter(id=>owner?.writingSettings?.skillIds.includes(id));
  const takeSkills=(task:string)=>{
    const ids=overrideFor(task);
    if(ids)setOverrides(previous=>({...previous,[task]:undefined}));
    return ids;
  };
  const lastScene=useRef("");
  const [review,setReview]=useState<"scene"|"shot"|null>(null);
  const {query,chapters,manifest,storyRoot,fullStoryOwner,busy,activity,error,setError,run}=useStoryWorkspace(id);
  const project=query.data;
  const owner=fullStoryOwner===id?project:storyRoot.data;
  function selectScene(sceneId?:string, stage = "staging") {
    if(sceneId)lastScene.current=sceneId;
    setParams(sceneId?{scene:sceneId,step:stage}:{});
    setDrawer(false);setReview(null);setError("");
  }
  if(!project)return <main className="story-workspace"><Link to="/story">{t("projects")}</Link>
    {query.error?<p role="alert">{query.error.message} <button onClick={()=>void query.refetch()}>{t("retry")}</button></p>:<ProcessingSpinner/>}</main>;
  const scenes=[...project.scenes].sort((a,b)=>a.orderKey-b.orderKey);
  const scene=scenes.find(s=>s.id===params.get("scene"));
  const selectedStep = params.get("step");
  const defaultStep=project.chapterOrigin || (project.activeChapterVersionId && !project.activeFullStoryVersionId) ? "episode" : "script";
  const step=scene?(selectedStep==="shots"?"shots":"staging"):["scenes","chapters","characters","episode","script"].includes(selectedStep??"")?selectedStep!:defaultStep;
  const full=step==="script";
  const isSeries = owner?.writingSettings?.direction?.format === "series" ||
    (!owner?.writingSettings?.direction?.format && !!project.seriesMembership);
  const episodeNumber = isSeries ? project.seriesMembership?.chapterNumber ??
    chapters.data?.chapters.find(chapter=>chapter.projectId===id)?.order : undefined;
  function exportEpisodeScenes() {
    if (!project) return;
    const number = episodeNumber ?? project.seriesMembership?.chapterNumber ?? null;
    const title = project.chapterTitle || project.title;
    const castIds = new Set(scenes.flatMap(scene => [
      ...scene.castAssignmentIds, ...scene.shots.flatMap(shot => shot.castAssignmentIds),
    ]));
    const snapshot = {
      schemaVersion: 1,
      episode: { projectId: project.id, number, title, version: project.version,
        script: project.chapterStory, revisionId: project.activeChapterVersionId, outline: project.chapterOutline },
      sceneCount: scenes.length,
      castAssignments: project.castAssignments.filter(character => castIds.has(character.id)),
      scenes,
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {type: "application/json;charset=utf-8"});
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = episodeLabel(number ?? undefined, title).replace(/[<>:"/\\|?*\x00-\x1f]/g, "-").slice(0, 110) + "-scenes.json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function goStage(stage:string) {
    if(scene)lastScene.current=scene.id;
    if(stage==="shots"||stage==="staging"){selectScene(scenes.find(s=>s.id===lastScene.current)?.id||scenes[0]?.id,stage);return;}
    setParams({step:stage});
    setReview(null);setDrawer(false);setError("");
  }
  const sceneProposal=project.sceneProposals.filter(x=>x.status==="pending_review").at(-1);
  const shotProposal=project.shotProposals.filter(x=>x.status==="pending_review"&&x.sceneId===scene?.id).at(-1);
  async function requestScenes(source: CinematicProject, afterSave=false){
    if(source.sceneProposals.some(p=>p.status==="pending_review" && (!afterSave || p.sourceChapterRevisionId===source.activeChapterVersionId))){
      setReview("scene");return;
    }
    setDraftProgress(null);
    try {
      await run(async()=>{const r=await series.proposeCinematicScenes(id,source.version,takeSkills("scenes"),setDraftProgress);setReview("scene");return r;}, "scenes");
    } finally {setDraftProgress(null);}
  }
  async function requestShots(targetShotId?:string,instruction?:string){
    if(!scene)return false;
    if(shotProposal && !targetShotId){setError("");setReview("shot");return true;}
    let opened=false;
    await run(async()=>{
      const r=await series.proposeCinematicShots(id,scene.id,project!.version,targetShotId?{targetShotId,instruction:instruction||""}:undefined,takeSkills("shots"));
      opened=true;setReview("shot");return r;
    }, targetShotId ? "shotRevision" : "shots");
    return opened;
  }
  async function addScene(){
    await run(async()=>{const r=await series.createCinematicManualScene(id,project!.version,crypto.randomUUID());
      if(r.scene)selectScene(r.scene.id);return r;});
  }
  const workflow=manifest.data?.rewamp?.workflow;
  const locale = i18n.language.startsWith("th") ? "th" : "en";
  const catalog = manifest.data?.writingSettings;
  const skillSource={scene,chapterStory:project.chapterStory,projectTitle:project.title,fullStory:full?owner?.fullStoryVersions.find(v=>v.id===owner.activeFullStoryVersionId)?.content:undefined};
  function skillsFor(task:string) {
    if(!catalog) return [];
    const selected=overrideFor(task) ?? selectStorySkills(catalog,owner?.writingSettings,task,skillSource);
    return selected.flatMap(id=>owner?.writingSettings?.customSkills?.find(skill=>skill.id===id)?.name ?? catalog.skills.find(skill=>skill.id===id)?.label[locale] ?? []);
  }
  const stages=[
    {key:"script",label:"script",icon:NotebookPen,available:true},
    {key:"chapters",label:"planStage",icon:BookOpen,available:!!owner?.activeFullStoryVersionId},
    {key:"episode",label:"chapterScript",icon:Layers,available:true},
    {key:"scenes",label:"stage.setup",icon:MapPin,available:true},
    {key:"shots",label:"shotsStage",icon:Clapperboard,available:scenes.length>0},
  ];
  const guide=step==="characters"?"guideCharacters":step==="chapters"?"guidePlan":step==="scenes"?(scenes.length?"guidePickScene":"guideNoScenes"):
    step==="staging"?"stage.guide":step==="shots"?(scene?.shots.length?"guideEditShot":"guideMakeShots"):
    full?(owner?.activeFullStoryVersionId?"guideReadyPlan":"guideFull"):(project.activeChapterVersionId?"guideReadyScenes":"guideScript");
  return <StoryRunSkillContext.Provider value={{catalog,settings:owner?.writingSettings??undefined,source:skillSource,overrides,
    change:(task,ids)=>setOverrides(current=>({...current,[task]:ids}))}}><main className="story-workspace">
    <header className="story-project-header">
      <Link className="story-project-back" to="/story"><ChevronRight size={14} aria-hidden/>{t("projects")}</Link>
      <h1>{chapters.data?.productionProject.title || project.title}</h1>
      <div className="story-project-controls">
        {chapters.data && chapters.data.chapters.length > 1 && <label className="story-chapter-picker">
          <span>{t(owner?.writingSettings?.direction?.format === "series" ? "brief.episode"
            : owner?.writingSettings?.direction?.format === "feature" ? "brief.chapter" : "chapter")}</span>
          <select disabled={busy} value={id} onChange={event=>navigate("/story/"+encodeURIComponent(event.target.value)+"?step=episode")}>
            {chapters.data.chapters.map(chapter=><option key={chapter.projectId} value={chapter.projectId}>{isSeries ? episodeLabel(chapter.seriesMembership?.chapterNumber ?? chapter.order,chapter.title) : chapter.order+" · "+chapter.title}</option>)}
          </select>
        </label>}
        {chapters.data&&owner&&manifest.data?.writingSettings&&<WritingSettings project={owner} sourceScript={full?owner.fullStoryVersions.find(v=>v.id===owner.activeFullStoryVersionId)?.content:project.chapterStory} catalog={manifest.data.writingSettings} disabled={busy}/>}
        {owner&&<button type="button" aria-pressed={step==="characters"} disabled={busy}
          onClick={()=>goStage(step==="characters"?"script":"characters")}>{t("characters")}</button>}
      </div>
    </header>
    <nav className="story-stage-nav" aria-label={t("stages")}><ol>{stages.map(({key,label,icon:Icon,available},i)=>
      <li key={key}><button disabled={!available||busy} aria-current={(step==="staging"?"scenes":step)===key?"step":undefined}
        onClick={()=>{if(step!==key)goStage(key);}}><Icon size={17} aria-hidden/><span>{i+1}. {t(label)}</span></button>
        {i<stages.length-1&&<ChevronRight className="story-stage-arrow" size={14} aria-hidden/>}</li>)}</ol>
      <p>{t(guide)}</p></nav>
    {(step==="scenes" || step==="shots") && <StoryRunSkillPicker task={step}/>}
    {error && <p className="story-error" role="alert">{error}</p>}
    {(full||step==="episode")&&owner&&chapters.data&&<ChapterContinuityReview project={project} owner={owner} workspace={chapters.data} run={run} busy={busy}/>}
    {chapters.error && <p role="alert">{chapters.error.message} <button onClick={()=>void chapters.refetch()}>{t("retry")}</button></p>}
    {manifest.error && <p role="alert">{manifest.error.message} <button onClick={()=>void manifest.refetch()}>{t("retry")}</button></p>}
    {storyRoot.error&&fullStoryOwner!==id&&<p role="alert">{storyRoot.error.message} <button onClick={()=>void storyRoot.refetch()}>{t("retry")}</button></p>}
    {step!=="scenes"&&step!=="characters"&&scenes.length>0&&<button className="story-index-toggle" aria-expanded={drawer} onClick={()=>setDrawer(!drawer)}>{t("sceneIndex")} ({scenes.length})</button>}
    <fieldset disabled={busy} className="story-layout" data-stage={step} data-sidebar={step!=="characters"&&scenes.length>0}><legend className="sr-only">{t("workspace")}</legend>
      {step!=="characters"&&(step==="scenes"||scenes.length>0)&&<aside className="story-index" data-open={step==="scenes"||drawer}>
        <header><h2>{episodeLabel(episodeNumber,t("sceneIndex"))}</h2><span>{scenes.length}</span></header>
        <button className="story-scene-export" type="button" onClick={exportEpisodeScenes}><Download size={16} aria-hidden/>{t("exportSceneJson")}</button>
        <ol>{scenes.map((s,i)=><li key={s.id}><button data-completed={isSceneComplete(s)} aria-current={scene?.id===s.id?"page":undefined} onClick={()=>selectScene(s.id)}>
          <span className="story-scene-num">{i+1}</span><span className="story-scene-copy"><strong>{s.title}</strong>
          <ProductionMarks plan={s.productionPlan} scene showReasons={false}/>
          {(s.synopsis||s.storyChange)&&<span className="story-scene-synopsis">{s.synopsis||s.storyChange}</span>}
          <span className="story-scene-meta">{t("shotCount",{count:s.shots.length})}{s.planningStatus==="review_required" && <> · {t("sourceChanged")}</>}</span>
          {isSceneComplete(s) && <span className="story-completion-badge"><Check size={14} aria-hidden/>{t("completion.done")}</span>}</span>
          <ChevronRight size={15} aria-hidden/></button></li>)}</ol>
        {step==="scenes"&&project.activeChapterVersionId&&<button onClick={()=>void requestScenes(project)}>{t(sceneProposal?"reviewScenes":"proposeScenes")}</button>}
        <button onClick={()=>void addScene()}><Plus size={16} aria-hidden/>{t("addScene")}</button>
      </aside>
      }
      {step!=="scenes"&&<section className="story-reader">
        {step==="episode" && project.activeChapterVersionId && <header className="story-publication-entry">
          <strong>{episodeLabel(episodeNumber,project.title)}</strong>
          <button type="button" onClick={()=>setPublication(true)}>{t("openPublication")}</button>
        </header>}
        {step==="characters" ? owner && <StoryCharacters key={JSON.stringify([identityScope,owner.id])} project={project} owner={owner} catalog={catalog} run={run} error={error} busy={busy}/>
        :scene?<ScenePanel key={scene.id} project={project} scene={scene} index={scenes.indexOf(scene)+1} episodeNumber={episodeNumber} run={run} error={error}
          stage={step==="shots"?"shots":"staging"} showStage={stage=>selectScene(scene.id,stage)} openScene={id=>selectScene(id,"shots")}
          aspectRatio={owner?.writingSettings?.direction?.aspectRatio??project.aspectRatio}
          mergeTemplate={owner?.writingSettings?.direction?.destination === "flow" ? "flow" : "seedance"}
          back={()=>goStage("scenes")} requestShots={requestShots} pending={!!shotProposal}
          shotLimit={workflow?.authoring.shotDocumentMaximumCharacters}
          skills={skillsFor("shots")}/>
        :step==="chapters"?(owner?.activeFullStoryVersionId?<FullStoryPlan project={owner} run={run} onDraftProgress={setDraftProgress} goChapter={chapterId=>{
          navigate("/story/"+encodeURIComponent(chapterId)+"?step=episode");
        }}/>:<button onClick={()=>goStage("script")}>{t("fullScript")}</button>):
        <ScriptPanel key={step} project={project} owner={owner} full={full} workflow={workflow} run={run}
          openPlan={()=>goStage("chapters")} requestScenes={requestScenes} pending={!!sceneProposal} skills={skillsFor("full_story")}/>}
      </section>}
    </fieldset>
    {publication && <EpisodePublicationDialog key={project.id} project={project} episodeNumber={episodeNumber}
      cast={owner?.castAssignments} close={()=>setPublication(false)} run={run} error={error}/>}
    {busy && !activity && <div className="story-saving" role="status"><ProcessingSpinner/> {t("processing")}</div>}
    {activity && activity!=="shotRevision" && !(activity==="scenes"&&review==="scene"&&sceneProposal) && !(activity==="shots"&&review==="shot"&&shotProposal) &&
      <Dialog label={t("writingActivity."+activity)} onClose={()=>{}}>
      <div className="story-writing-progress" role="status">
        <PenLine className="story-writing-pen" aria-hidden="true"/>
        <p>{t("writingActivity."+activity)}</p>
        {activity==="scenes" && draftProgress && <>
          <progress style={{width:"100%"}} aria-label={t("writingActivity.scenes")} value={draftProgress.completed} max={draftProgress.total}/>
          <strong>{t("scenePartsProgress",draftProgress)} · {Math.floor(100*draftProgress.completed/draftProgress.total)}%</strong>
          <p>{draftProgress.title}</p>
        </>}
        {activity==="chapters" && draftProgress && <>
          <progress style={{width:"100%"}} aria-label={t("writingActivity.chapters")} value={draftProgress.completed} max={draftProgress.total}/>
          <strong>{Math.floor(100*draftProgress.completed/draftProgress.total)}% · {draftProgress.completed}/{draftProgress.total}</strong>
          <p>{t(draftProgress.completed ? "storyPlan:finishedChapter" : "storyPlan:firstChapter",{title:draftProgress.title})}</p>
        </>}
      </div>
    </Dialog>}
    {review==="scene"&&sceneProposal && <ProposalReview key={sceneProposal.id} project={project} proposal={sceneProposal} busy={busy} error={error} run={run}
      close={()=>setReview(null)} onApplied={()=>goStage("scenes")}/>}
    {review==="shot"&&shotProposal&&scene && <ProposalReview key={shotProposal.id} project={project} proposal={shotProposal} scene={scene}
      busy={busy} error={error} run={run} close={()=>setReview(null)} onApplied={()=>selectScene(scene.id,"shots")}/>}
  </main></StoryRunSkillContext.Provider>;
}
