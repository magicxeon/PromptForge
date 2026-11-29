import {useTranslation} from "react-i18next";
import type {CinematicShot} from "../../../../../web/src/features/cinematic/schemas/cinematicSchemas";

type Format = "flow" | "seedance";

export function hasSavedShotPrompt(shot:CinematicShot, template:Format) {
  return Boolean(shot.storyPromptVariants?.[template]?.text?.trim());
}

export function MissingShotPrompts({shots, template, open, disabled}:{
  shots:CinematicShot[]; template:Format; open:(id:string)=>void; disabled?:boolean;
}) {
  const {t}=useTranslation("storyPrompt");
  const missing=shots.filter(shot=>!hasSavedShotPrompt(shot,template));
  if (!missing.length) return null;
  return <section className="story-merge-missing">
    <strong>{t("merge.needSaved",{provider:t(template),count:missing.length})}</strong>
    <ul>{missing.map(shot=><li key={shot.id}><span>{shot.title}</span>
      <button type="button" disabled={disabled} onClick={()=>open(shot.id)}>{t("merge.openShot")}</button></li>)}</ul>
  </section>;
}
