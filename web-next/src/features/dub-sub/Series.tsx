import { useState } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ArrowUp, ArrowDown, FolderPlus } from "lucide-react";
import { z } from "zod";
import { apiRequest, useActor } from "../../lib/canonical";
import { base } from "./projectApi";
import { Dialog } from "./Dialog";
import "./series.css";

const str = z.string();
const schema = z.object({version:z.number(), groups:z.array(z.object({
  name:str, voices:z.array(str),
  projects:z.array(z.object({id:str, episode:z.number(),links:z.array(z.object({speaker:str,character:str}))})),
  cast:z.array(z.object({name:str,defaults:z.array(z.object({language:str,id:str}))})),
}))});
const historySchema = z.array(z.object({project:str,title:str,speaker:str,name:str,voice:str,language:str,count:z.number()}));
type Group = z.infer<typeof schema>["groups"][number];
type Series = ReturnType<typeof useSeries>;

export function CastLink({store,project,speaker,name,voices,language,current,choose,preview,playing}:{
  store:Series;project:string;speaker:string;name:string;voices:{id:string;name:string}[];
  language:string;current:string;choose:(id:string)=>void;preview:(id:string)=>void;playing?:string;
}){
  const {t}=useTranslation("dub");
  const [draft,setDraft]=useState(name);
  const group=store.groups.find(g=>g.projects.some(p=>p.id===project));
  if(!group)return null;
  const linked=group.projects.find(p=>p.id===project)?.links.find(l=>l.speaker===speaker)?.character;
  const index=group.cast.findIndex(c=>c.name===linked);
  const member=group.cast[index];
  const preferred=member?.defaults.find(d=>d.language===language)?.id;
  const history=linked?store.entries.filter(u=>u.group===group.name && u.character===linked && u.language===language):[];
  const previous=history.filter(u=>u.project!==project && voices.some(v=>v.id===u.voice));
  const suggestion=voices.find(v=>v.id===(preferred || (new Set(previous.map(u=>u.voice)).size===1?previous[0]?.voice:undefined)));
  function edit(fn:(g:Group)=>void){store.edit(gs=>fn(gs.find(g=>g.name===group!.name)!));}
  function link(character:string){
    edit(g=>{
      const p=g.projects.find(p=>p.id===project)!;
      p.links=p.links.filter(l=>l.speaker!==speaker);
      if(character){
        p.links.push({speaker,character});
        if(!g.cast.some(c=>c.name===character))g.cast.push({name:character,defaults:[]});
      }
    });
  }
  return <div className="series-cast">
    <details><summary>{group.name} · {linked || t("series.link")}</summary>
      <small role="status">{t(store.busy?"series.saving":"series.instant")}</small>
      {store.error && <SeriesError store={store}/>}
      <div className="series-meta">
        <label>{t("series.character")}<select disabled={store.busy} value={linked||""} onChange={e=>link(e.target.value)}>
          <option value="">{t("series.unlinked")}</option>
          {group.cast.map(c=><option key={c.name}>{c.name}</option>)}
        </select></label>
        {member && <Order label={member.name} index={index} total={group.cast.length} disabled={store.busy} move={to=>edit(g=>moveItem(g.cast,index,to))}/>}
        {!member && <><input aria-label={t("series.character")} maxLength={120} value={draft} onChange={e=>setDraft(e.target.value)}/>
          <button type="button" disabled={store.busy||!draft.trim()} onClick={()=>link(draft.trim())}>{t(group.cast.some(c=>c.name===draft.trim())?"series.link":"series.createCast")}</button></>}
        {member && preferred && <button type="button" disabled={store.busy} onClick={()=>edit(g=>{
          g.cast[index].defaults=member.defaults.filter(d=>d.language!==language);
        })}>{t("series.clear")}</button>}
        {member && <button type="button" disabled={store.busy||!voices.some(v=>v.id===current)||preferred===current} onClick={()=>edit(g=>{
          const c=g.cast[index];
          c.defaults=[...c.defaults.filter(d=>d.language!==language),{language,id:current}];
          if(!g.voices.includes(current))g.voices.push(current);
        })}>{t("series.default")}</button>}
      </div>
      {!!history.length && <strong>{t("series.history")}</strong>}
      {history.map((u,i)=><small key={i}>{u.episode?"EP"+u.episode+" · ":""}{u.title} · {voices.find(v=>v.id===u.voice)?.name||t("casting.unavailable")} · {t("casting.cues",{count:u.count})}</small>)}
    </details>
    {suggestion && <div className="series-meta">{t(preferred?"series.main":"series.previous")} · {suggestion.name}
      {current!==suggestion.id && <><button type="button" onClick={()=>preview(suggestion.id)}>{t(playing===suggestion.id?"casting.stop":"casting.listen")}</button>
      <button type="button" onClick={()=>choose(suggestion.id)}>{t("series.use")}</button></>}
    </div>}
  </div>;
}

export function useSeries(history = false) {
  const {identityScope} = useActor();
  const client = useQueryClient();
  const key = ["dub-series",identityScope];
  const settings = useQuery({queryKey:key,queryFn:()=>apiRequest(base+"/series",{schema}),retry:false});
  const uses = useQuery({queryKey:["dub-history",identityScope],queryFn:()=>apiRequest(base+"/voice-history",{schema:historySchema}),enabled:history,retry:false});
  const mutation = useMutation({
    mutationFn:(body:z.infer<typeof schema>)=>apiRequest(base+"/series",{method:"PATCH",body,schema}),
    onSuccess:data=>{
      client.setQueryData(key,data);
      void client.invalidateQueries({queryKey:["dub-projects",identityScope]});
    },
    onError:()=>{void settings.refetch();},
  });
  const groups = settings.data?.groups ?? [];
  function edit(change:(groups:Group[])=>void, done?:()=>void){
    if (!settings.data || mutation.isPending) return;
    const next = structuredClone(settings.data);
    change(next.groups);
    mutation.mutate(next,{onSuccess:done});
  }
  const entries = (uses.data ?? []).map(u=>{
    const group = groups.find(g=>g.projects.some(p=>p.id===u.project));
    const ep = group?.projects.find(p=>p.id===u.project);
    const character = ep?.links.find(l=>l.speaker===u.speaker)?.character;
    return {...u,group:group?.name,character,episode:ep?.episode};
  });
  return {groups,entries,edit,busy:mutation.isPending,ready:!!settings.data,
    error:settings.isError || mutation.isError || (history && uses.isError),
    retry:()=>{mutation.reset();void settings.refetch();if(history)void uses.refetch();}};
}

export function SeriesBar({store,value,select,projects=false}:{store:Series;value:string;select:(name:string)=>void;projects?:boolean}) {
  const {t}=useTranslation("dub");
  const [creating,setCreating]=useState(false);
  const [created,setCreated]=useState("");
  const [name,setName]=useState("");
  const group=store.groups.find(g=>g.name===value);
  const valid=name.trim() && name.trim()!=="-" && !store.groups.some(g=>g.name===name.trim());
  return <div className="series-bar">
    <label>{t("series.group")}<select value={value} disabled={!store.ready} onChange={e=>{setCreated("");select(e.target.value);}}>
      <option value="">{t("series.all")}</option><option value="-">{t("series.none")}</option>
      {store.groups.map(g=><option key={g.name}>{g.name}</option>)}
    </select></label>
    <button type="button" disabled={!store.ready || store.busy} onClick={()=>setCreating(true)}><FolderPlus size={16}/>{t("series.new")}</button>
    {projects && group && <button type="button" disabled={store.busy || group.projects.length<2} onClick={()=>store.edit(gs=>gs.find(g=>g.name===value)!.projects.sort((a,b)=>(a.episode||Infinity)-(b.episode||Infinity)))}>{t("series.sort")}</button>}
    {group && !(projects?group.projects:group.voices).length && <small>{t(projects?"series.addProjects":"series.addVoices")}</small>}
    {created && <small role="status">{created} · {t(projects?"series.addProjects":"series.addVoices")}</small>}
    {store.error && !creating && <SeriesError store={store}/>}
    {creating && <Dialog label={t("series.new")} onClose={()=>setCreating(false)}>
      <form className="series-editor" onSubmit={e=>{e.preventDefault();if(valid)store.edit(gs=>gs.push({name:name.trim(),cast:[],projects:[],voices:[]}),()=>{select("");setCreated(name.trim());setName("");setCreating(false);});}}>
        <label>{t("series.new")}<input autoFocus maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label>
        {name && !valid && <small>{t("series.invalid")}</small>}
        {store.error && <SeriesError store={store}/>}
        <div><button type="button" onClick={()=>setCreating(false)}>{t("cancel")}</button> <button className="primary" disabled={!valid || store.busy}>{t("save")}</button></div>
      </form>
    </Dialog>}
  </div>;
}
export function SeriesError({store}:{store:Series}){
  const {t}=useTranslation("dub");
  return <button type="button" role="alert" onClick={store.retry}>{t("series.error")}</button>;
}

export function Order({index,total,move,label,disabled}:{index:number;total:number;move:(to:number)=>void;label:string;disabled:boolean}){
  const {t}=useTranslation("dub");
  return <span className="series-order">{[-1,1].map(d=><button type="button" key={d} aria-label={t(d<0?"series.up":"series.down")+" "+label} disabled={disabled||index+d<0||index+d>=total} onClick={()=>move(index+d)}>{d<0?<ArrowUp size={16}/>:<ArrowDown size={16}/>}</button>)}</span>;
}
export function moveItem<T>(rows:T[],from:number,to:number){
  rows.splice(to,0,...rows.splice(from,1));
}

export function AssignProject({id,title,store,close}:{id:string;title:string;store:Series;close:()=>void}){
  const {t}=useTranslation("dub");
  const current=store.groups.find(g=>g.projects.some(p=>p.id===id));
  const [name,setName]=useState(current?.name??"");
  const [ep,setEp]=useState(String(current?.projects.find(p=>p.id===id)?.episode||""));
  return <Dialog label={t("series.assign")} onClose={close}><form className="series-editor" onSubmit={e=>{
    e.preventDefault();
    store.edit(gs=>{
      const old=gs.find(g=>g.name===current?.name);
      const next=gs.find(g=>g.name===name);
      if(old===next && old) old.projects.find(p=>p.id===id)!.episode=Number(ep);
      else {
        if(old)old.projects=old.projects.filter(p=>p.id!==id);
        next?.projects.push({id,episode:Number(ep),links:[]});
      }
    },close);
  }}>
    <strong>{title}</strong>
    <label>{t("series.group")}<select value={name} onChange={e=>setName(e.target.value)}><option value="">{t("series.none")}</option>{store.groups.map(g=><option key={g.name}>{g.name}</option>)}</select></label>
    {name && <label>{t("series.ep")}<input type="number" min="1" max="99999" value={ep} onChange={e=>setEp(e.target.value)}/></label>}
    {current && name!==current.name && <small>{t("series.change")}</small>}
    {store.error && <SeriesError store={store}/>}
    <div><button type="button" onClick={close}>{t("cancel")}</button> <button className="primary" disabled={store.busy}>{t("save")}</button></div>
  </form></Dialog>;
}

export function VoiceGroups({id,store,selected,label,visible}:{id:string;store:Series;selected:string;label:string;visible:string[]}){
  const {t}=useTranslation("dub");
  const uses=store.entries.filter(u=>u.voice===id);
  const group=store.groups.find(g=>g.name===selected);
  const index=visible.indexOf(id);
  const names=store.groups.filter(g=>g.voices.includes(id)).map(g=>g.name);
  return <div className="series-meta">
    {group && index>=0 && <Order index={index} total={visible.length} label={label} disabled={store.busy} move={to=>store.edit(gs=>moveItem(gs.find(g=>g.name===selected)!.voices,group.voices.indexOf(id),group.voices.indexOf(visible[to])))}/>}
    {!!store.groups.length && <details><summary>{names.join(" · ")||t("series.assign")}</summary>
      {store.groups.map((g,i)=><label key={g.name}><input type="checkbox" checked={g.voices.includes(id)} disabled={store.busy} onChange={()=>store.edit(gs=>{gs[i].voices=g.voices.includes(id)?g.voices.filter(v=>v!==id):[...g.voices,id];})}/>{g.name}</label>)}
    </details>}
    {!!uses.length && <details><summary>{t("series.history")} · {[...new Set(uses.map(u=>u.character||u.name))].join(", ")}</summary>
      {uses.map((u,i)=><small key={i}>{[u.group,u.episode?"EP"+u.episode:"",u.title,u.character||u.name,t("lang."+u.language,{defaultValue:u.language}),t("casting.cues",{count:u.count})].filter(Boolean).join(" · ")}</small>)}
    </details>}
  </div>;
}
