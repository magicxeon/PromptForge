import {z} from "zod";
import {apiRequest} from "../../../lib/canonical";
import {withCinematicWritingQuote} from "../../../../../web/src/features/cinematic/api/cinematicWritingBilling";
import type {CinematicProject} from "../../../../../web/src/features/cinematic/schemas/cinematicSchemas";

const copy=z.object({text:z.string(),language:z.string(),sourceRevisionId:z.string()});
const cover=z.object({jobId:z.string(),imageUrl:z.string(),concept:z.string(),prompt:z.string(),
  sceneId:z.string().nullish(),referenceIds:z.array(z.string()),sourceRevisionId:z.string()});
const response=z.object({version:z.number(),sourceRevisionId:z.string(),publication:z.object({
  cover:cover.nullable(),copy:z.object({facebook:copy.optional(),tiktok:copy.optional()})})});
const base=(id:string)=>`/api/cinematic/projects/${encodeURIComponent(id)}`;
export const getPublication=(id:string)=>apiRequest(base(id)+"/episode-publication",{schema:response,cache:"no-store"});
export const savePublication=(id:string,body:Record<string,unknown>)=>
  apiRequest(base(id)+"/episode-publication",{method:"PATCH",body,schema:response});
export type Platform="facebook"|"tiktok";
export function writePublication(id:string,kind:Platform|"cover",input:Record<string,unknown>){
  const schema=z.union([z.object({concept:z.string().min(1),prompt:z.string().min(1),sourceRevisionId:z.string()}),
    z.object({text:z.string().min(1),sourceRevisionId:z.string()})]);
  return withCinematicWritingQuote({projectId:id,operation:"chapters",input:{...input,scope:"selected",purpose:"episode_publication",kind},resultSchema:schema},
    body=>apiRequest(base(id)+"/chapter-proposals",{method:"POST",body,schema}));
}
export type CoverRef={id:string;label:string;role:"location"|"character";url?:string;preferred:boolean};
export function coverReferences(project:CinematicProject,sceneId:string):CoverRef[]{
  const scene=project.scenes.find(item=>item.id===sceneId);
  const candidates=[...(scene?.approvedEnvironmentSource?[scene.approvedEnvironmentSource]:[]),...(scene?.environmentSources||[])];
  const locations=Array.from(new Map(candidates.map(item=>[item.assetId,item])).values());
  const castIds=new Set([...(scene?.castAssignmentIds||[]),...(scene?.shots.flatMap(s=>s.castAssignmentIds)||[])]);
  const cast=[...project.castAssignments].sort((a,b)=>a.displayName.localeCompare(b.displayName,"th"));
  return [...locations.map((item,index)=>({id:item.assetId,role:"location" as const,label:item.location||scene?.location||scene?.title||"",url:item.imageUrl,preferred:index===0})),
    ...cast.map(person=>{
      const outfit=person.storyOutfits?.find(item=>item.id===scene?.storyOutfitIds?.[person.id]);
      return {id:outfit?.assetId||(!outfit && person.storyReference?.assetId)||person.id,role:"character" as const,
        label:[person.displayName,outfit?.name].filter(Boolean).join(" · "),url:outfit?outfit.imageUrl:person.storyReference?.imageUrl,preferred:castIds.has(person.id)};
    })];
}
