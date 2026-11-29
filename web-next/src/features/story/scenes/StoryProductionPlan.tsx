import {Aperture, BookOpen, Circle, Diamond, Focus, Heart, MapPin, Sparkles, Star, Swords} from "lucide-react";
import {useTranslation} from "react-i18next";
import {useState} from "react";
import type {CinematicProductionPlan} from "../../../../../web/src/features/cinematic/schemas/cinematicSchemas";

const kinds = {establishing:MapPin, narrative:BookOpen, emotional:Heart, fight:Swords, effects:Sparkles};
const importanceIcons = {key:Star, supporting:Circle};
const models = {standard:Aperture, "seedance-2.5":Diamond};
const keys = <T extends string>(values:Record<T, unknown>) => Object.keys(values) as T[];

export function ProductionMarks({plan, scene=false, compact=false, showReasons=true}:{
  plan?:CinematicProductionPlan; scene?:boolean; compact?:boolean; showReasons?:boolean;
}) {
  const {t} = useTranslation("story");
  if (!plan) return null;
  const marks = [
    {value:plan.importance, Icon:importanceIcons[plan.importance], reason:plan.reason},
    ...(scene ? [] : [
      {value:plan.kind, Icon:kinds[plan.kind], reason:""},
      {value:plan.model, Icon:models[plan.model], reason:plan.modelReason}
    ])
  ];
  return <span className={compact ? "story-plan-marks" : "story-plan-lines"}>
    {marks.map(({value,Icon,reason})=>{
      const label=t("stage.plan."+value);
      return <span key={value} className="story-plan-mark" data-value={value}>
        <span className="story-plan-symbol" role={compact ? "img" : undefined} aria-label={compact ? label : undefined} title={label}>
          <Icon aria-hidden size={16}/>
        </span>
        {!compact && <span><strong>{label}</strong>{showReasons && reason && <> · {reason}</>}</span>}
      </span>;
    })}
  </span>;
}

const emptyPlan:CinematicProductionPlan = {importance:"supporting",reason:"",kind:"narrative",model:"standard",modelReason:"",establishingSuggestion:""};

export function ProductionPlanFields({plan, scene, onChange}:{
  plan?:CinematicProductionPlan; scene:boolean; onChange:(plan:CinematicProductionPlan)=>void;
}) {
  const {t}=useTranslation("story");
  const value=plan ?? emptyPlan;
  const [expanded,setExpanded]=useState(!scene && !plan);
  return <details className="story-direction-controls" open={expanded} onToggle={event=>setExpanded(event.currentTarget.open)}><summary><Focus size={15} aria-hidden/> {t("stage.plan.title")}</summary>
    <label>{t("stage.plan.importance")}<select value={plan?.importance ?? ""} onChange={e=>onChange({...value,importance:e.target.value as typeof value.importance})}>
      {!plan && <option value="" disabled>{t("stage.plan.unset")}</option>}
      {keys(importanceIcons).map(k=><option key={k} value={k}>{t("stage.plan."+k)}</option>)}
    </select></label>
    <label>{t("stage.plan.reason")}<textarea rows={2} maxLength={1000} value={value.reason} onChange={e=>onChange({...value,reason:e.target.value})}/></label>
    {scene ? <label>{t("stage.plan.suggestion")}<textarea rows={2} maxLength={1000} value={value.establishingSuggestion}
      onChange={e=>onChange({...value,establishingSuggestion:e.target.value})}/></label> : <>
      <label>{t("stage.plan.kind")}<select value={plan?.kind ?? ""} onChange={e=>onChange({...value,kind:e.target.value as typeof value.kind})}>
        {!plan && <option value="" disabled>{t("stage.plan.unset")}</option>}
        {keys(kinds).map(k=><option key={k} value={k}>{t("stage.plan."+k)}</option>)}
      </select></label>
      <label>{t("stage.plan.model")}<select value={plan?.model ?? ""} onChange={e=>onChange({...value,model:e.target.value as typeof value.model,modelReason:""})}>
        {!plan && <option value="" disabled>{t("stage.plan.unset")}</option>}
        {keys(models).map(k=><option key={k} value={k}>{t("stage.plan."+k)}</option>)}
      </select></label>
      <label>{t("stage.plan.modelReason")}<textarea rows={2} maxLength={1000} value={value.modelReason} onChange={e=>onChange({...value,modelReason:e.target.value})}/></label>
    </>}
  </details>;
}
