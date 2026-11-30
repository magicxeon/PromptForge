import {useState} from "react";
import {ImagePlus, Image as ImageIcon, Captions, Sparkles} from "lucide-react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import type {CinematicProject} from "../../../../web/src/features/cinematic/schemas/cinematicSchemas";
import {ProcessingSpinner,useActor} from "../../lib/canonical";
import {MediaImage} from "../../components/media/MediaImage";
import {Dialog} from "../dub-sub/Dialog";
import {emptyDraft,outputStorageKey,roles,type ImageReference} from "../playground/state/imageDraft";
import {StoryLooksheetDialog} from "./StoryLooksheetDialog";
import {EpisodeCoverPreview} from "./EpisodeCoverPreview";
import {coverReferences,getPublication,savePublication,writePublication,type Platform} from "./data/episodePublication";
import {episodeLabel} from "./data/episodeLabel";
import {storyKeys} from "./data/storyQueryKeys";
import "./scenes/storyPrompt.css";

type CopyDraft={text:string;language:string;sourceRevisionId:string};
export function EpisodePublicationDialog({project,cast,episodeNumber,close}:{
  project:CinematicProject;cast?:CinematicProject["castAssignments"];episodeNumber?:number;close:()=>void;run?:unknown;error?:string;
}){
  const {t,i18n}=useTranslation("storyPrompt");
  const p=(key:string)=>t("publication."+key);
  const title=episodeLabel(episodeNumber??project.seriesMembership?.chapterNumber,project.title);
  const {identityScope}=useActor(),cache=useQueryClient();
  const queryKey=["episode-publication",identityScope,project.id];
  const query=useQuery({queryKey,queryFn:()=>getPublication(project.id)});
  const record=query.data;
  const [tab,setTab]=useState<"cover"|Platform>("cover");
  const [lastPlatform,setLastPlatform]=useState<Platform>("facebook");
  const [sceneId,setSceneId]=useState(project.scenes[0]?.id||"");
  const [selection,setSelection]=useState<string[]>();
  const candidates=coverReferences({...project,castAssignments:cast??project.castAssignments},sceneId);
  const selected=candidates.filter(ref=>selection?selection.includes(ref.id):ref.preferred);
  const [idea,setIdea]=useState<{concept:string;prompt:string;sourceRevisionId:string}>();
  const [copy,setCopy]=useState<Partial<Record<Platform,CopyDraft>>>({});
  const [language,setLanguage]=useState(i18n.language.startsWith("th")?"th":"en");
  const [instruction,setInstruction]=useState("");
  const [generator,setGenerator]=useState<ImageReference[]>();
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const platform=tab==="cover"?"facebook":tab;
  const draft=copy[platform]??record?.publication.copy[platform];
  const cover=record?.publication.cover;
  const invalidRefs=selected.length>roles.length || selected.some(ref=>!ref.url?.startsWith("/outputs/"));
  async function perform(work:()=>Promise<void>){
    if(busy)return;
    setError("");setNotice("");setBusy(true);
    try{await work();}catch(cause){setError((cause as Error).message);}
    finally{setBusy(false);}
  }
  async function store(body:Record<string,unknown>){
    const updated=await savePublication(project.id,{expectedVersion:record!.version,...body});
    cache.setQueryData(queryKey,updated);
    await cache.invalidateQueries({queryKey:storyKeys.project(identityScope,project.id)});
    setNotice(p("saved"));
  }
  async function propose(openAfter=false){
    if(!record)return;
    const result=await writePublication(project.id,tab,{expectedVersion:record.version,language,sceneId:sceneId||undefined,
      references:tab==="cover"?selected.map(({role,label})=>({role,label})):undefined,instruction});
    if("concept" in result){
      setIdea(result);
      if(openAfter && result.sourceRevisionId===record.sourceRevisionId)openGenerator();
    }
    else if(tab!=="cover")setCopy(prev=>({...prev,[tab]:{...result,language}}));
  }
  function openGenerator(){
    if(invalidRefs)return;
    try{
      const available:ImageReference["role"][]=["character_reference","face_reference","outfit_front","pose_reference","outfit_back","style_reference"];
      const refs=selected.map(ref=>{
        const index=ref.role==="location"?available.indexOf("style_reference"):0;
        const role=available.splice(Math.max(0,index),1)[0];
        return {id:ref.id,name:ref.label,role,storageKey:outputStorageKey(ref.url!),status:"ready" as const};
      });
      setGenerator(refs);
    }catch{setError(p("refError"));}
  }
  return <Dialog label={p("title")} onClose={()=>{if(!busy&&!generator)close();}}>
    <div className="story-dialog story-publication"><header className="story-bar">
      <div><h2>{p("title")}</h2><strong>{title}</strong></div><button disabled={busy} onClick={close}>{p("close")}</button></header>
      <nav className="publication-tabs" aria-label={p("title")}>{(["cover","captions"] as const).map(key=>
        <button key={key} aria-pressed={key==="cover"?tab==="cover":tab!=="cover"} disabled={busy} onClick={()=>{setTab(key==="cover"?"cover":lastPlatform);setNotice("");setError("");}}>{key==="cover"?<ImageIcon size={17}/>:<Captions size={17}/>} {p(key)}</button>)}</nav>
      {query.isPending && <p role="status"><ProcessingSpinner/> {p("loading")}</p>}
      {query.isError && <p role="alert">{query.error.message} <button onClick={()=>void query.refetch()}>{p("retry")}</button></p>}
      {record && <fieldset disabled={busy} className={tab==="cover"?"publication-columns":"publication-copy"}>
        {tab==="cover"?<><div className="publication-stack"><section className="publication-panel">
          <label>{p("scene")}<select value={sceneId} onChange={e=>{setSceneId(e.target.value);setSelection(undefined);setIdea(undefined);}}>
            <option value="">{p("noScene")}</option>{project.scenes.map(s=><option value={s.id} key={s.id}>{s.title}</option>)}</select></label>
          <h3>{p("references")}</h3>
          <div className="publication-refs">{candidates.map(ref=><label key={ref.id}>
            <input type="checkbox" checked={selected.some(x=>x.id===ref.id)} onChange={e=>{
              setSelection(e.target.checked?[...selected.map(x=>x.id),ref.id]:selected.filter(x=>x.id!==ref.id).map(x=>x.id));setIdea(undefined);}}/>
            {ref.url && <MediaImage src={ref.url} alt=""/>}<span>{selected.some(x=>x.id===ref.id)&&<b>{selected.findIndex(x=>x.id===ref.id)+1}. </b>}{ref.label}{!ref.url && <small>{p("missing")}</small>}</span></label>)}</div>
          {invalidRefs && <p role="alert">{p("refError")}</p>}
        </section><section className="publication-panel"><h3>{p("generate")}</h3>
          <label>{p("instruction")}<textarea rows={2} value={instruction} onChange={e=>{setInstruction(e.target.value);setIdea(undefined);}}/></label>
          {idea && <><strong>{idea.concept}</strong><label>{p("prompt")}<textarea rows={7} value={idea.prompt} onChange={e=>setIdea({...idea,prompt:e.target.value})}/></label></>}
          <div className="story-actions"><button className="primary" disabled={invalidRefs||Boolean(idea&&(!idea.prompt.trim()||idea.sourceRevisionId!==record.sourceRevisionId))}
            onClick={()=>idea?openGenerator():void perform(()=>propose(true))}><ImagePlus size={17}/> {p(idea?"openGenerator":"prepareGenerator")}</button>
          <button disabled={invalidRefs} onClick={()=>void perform(propose)}><Sparkles size={16}/> {p("createIdea")}</button></div>
        </section></div><section className="publication-panel publication-proof"><h3>{p("approved")}</h3>{cover?<><EpisodeCoverPreview image={cover.imageUrl} title={title}/>
          {cover.sourceRevisionId!==record.sourceRevisionId && <p>{p("stale")}</p>}</>:<div className="publication-placeholder"><ImageIcon size={32}/><p>{p("empty")}</p></div>}</section></>:
        <section className="publication-panel"><div className="publication-tabs" role="group" aria-label={p("captions")}>{(["facebook","tiktok"] as const).map(key=>
          <button key={key} aria-pressed={tab===key} onClick={()=>{setTab(key);setLastPlatform(key);setNotice("");setError("");}}>{p(key)}</button>)}</div>
          <label>{p("language")}<select value={language} onChange={e=>setLanguage(e.target.value)}>
          <option value="th">ไทย</option><option value="en">English</option></select></label>
          <button onClick={()=>void perform(propose)}>{p("createCopy")}</button>
          <label>{p(tab)}<textarea rows={7} value={draft?.text||""} onChange={e=>setCopy(prev=>({...prev,[platform]:{text:e.target.value,
            language:draft?.language||language,sourceRevisionId:draft?.sourceRevisionId||record.sourceRevisionId}}))}/></label>
          {draft&&draft.sourceRevisionId!==record.sourceRevisionId && <p>{p("stale")}</p>}
          <div className="story-actions"><button disabled={!draft?.text.trim()} onClick={()=>void perform(async()=>{
            await navigator.clipboard.writeText(draft!.text);setNotice(p("copied"));})}>{p("copy")}</button>
            <button className="primary" disabled={!draft?.text.trim()||draft.sourceRevisionId!==record.sourceRevisionId}
              onClick={()=>void perform(()=>store({platform,...draft}))}>{p("save")}</button></div>
        </section>}
      </fieldset>}
      {busy && <p role="status"><ProcessingSpinner/> {p("loading")}</p>}
      {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    </div>
    {generator && idea && <StoryLooksheetDialog name={title} title={p("generate")} coverLabel={p("useCover")}
      reference={cover?{imageUrl:cover.imageUrl}:undefined} close={()=>setGenerator(undefined)}
      session={{scope:JSON.stringify(["episode-cover",project.id,idea.sourceRevisionId,sceneId,generator.map(r=>r.id),idea.prompt]),
        sourceVersion:idea.sourceRevisionId,initialDraft:{...emptyDraft,prompt:idea.prompt,ratio:"9:16",references:generator}}}
      save={async(_image,jobId,prompt)=>{
        if(!jobId)throw new Error(p("imageError"));
        await store({sourceRevisionId:idea.sourceRevisionId,cover:{jobId,prompt:prompt||idea.prompt,concept:idea.concept,
          sceneId:sceneId||undefined,referenceIds:generator.map(ref=>ref.id)}});return true;
      }}/>}
  </Dialog>;
}
