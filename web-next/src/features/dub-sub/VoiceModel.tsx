import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { VoiceCatalog } from "../../../../web/src/features/voice-studio/schemas/voiceStudioSchemas";
import config from "./dubbing-voice-config.json";

export type Models = VoiceCatalog["models"];
export const defaultVoiceModel = config.modelId;
export const seedModels = (catalog?: VoiceCatalog) => catalog?.models.filter(
  m => m.providerId === "byteplus-seed-speech" || m.id === defaultVoiceModel
) ?? [];
export const modelName = (models: Models, id: string) => models.find(m => m.id === id)?.displayName || id;
export const usableModel = (m: Models[number], language?: string) =>
  m.available !== false && m.enabled !== false && (!language || !!m.capabilities.languages?.includes(language));

const compactName = (name: string) => name.replace(/^Dola (Seed Audio \d+\.\d+)(?: Multilingual)?$/, "$1");

export function VoiceModel({ models, value, change, language, inherit, filter, disabled, voiceModels }: {
  models: Models; value?: string | null; change: (id: string) => void;
  voiceModels?: string[];
  language?: string; inherit?: string; filter?: boolean; disabled?: boolean;
}) {
  const { t } = useTranslation("dubVoice");
  if (!models.length) return null;
  const options = filter ? models : models.filter(m => usableModel(m, language) && (!voiceModels || voiceModels.includes(m.id)));
  const selected = options.find(model => model.id === (value || inherit));
  const inherited = options.find(m => m.id === inherit);
  const label = t(inherit ? "lineModel" : "model");
  if (!filter && !options.length) return <small role="alert">{t("modelUnavailable")}</small>;
  if (voiceModels && selected && options.length === 1 && !(value && inherited)) {
    return <small title={selected.displayName} style={{overflowWrap:"anywhere"}}>
      {t("model")} · <strong>{compactName(selected.displayName)}</strong>
    </small>;
  }
  return <label style={{ display:"grid", gap:4, minWidth:0, maxWidth:"100%" }}>
    {label}
    <select aria-label={label} title={selected?.displayName} value={value || ""} disabled={disabled} style={{ minWidth:0, width:"100%", maxWidth:"100%" }} onChange={e => change(e.target.value)}>
      {inherited && <option value="">{t("inherit", { model:compactName(inherited.displayName) })}</option>}
      {filter && <option value="">{t("allModels")}</option>}
      {!selected && (!filter || value) && <option hidden disabled value={value || ""}>{t("notReady")}</option>}
      {options.map(m => <option key={m.id} value={m.id}>{compactName(m.displayName)}</option>)}
    </select>
    {!filter && !selected && <small role="alert">{t("modelUnavailable")}</small>}
  </label>;
}

export function VocalEvent({ direction = "", change, max }: {direction?:string;change:(v:string)=>void;max?:number}) {
  const { t } = useTranslation("dubVoice");
  const [sound,setSound] = useState("laugh");
  const [show,setShow] = useState(false);
  const [when,setWhen] = useState("before");
  const [duration,setDuration] = useState("");
  const seconds = Number(duration);
  const next = [direction.trim(),t("vocalInstruction", { sound:t(sound), when:t(when) }) +
    (seconds > 0 ? " " + t("vocalDuration", {seconds}) : "")].filter(Boolean).join("\n");
  return <div style={{gridColumn:"1/-1", minWidth:0}}>
    <button type="button" aria-expanded={show} onClick={()=>setShow(!show)}>{t("vocalEvent")}</button>
    {show && <div style={{display:"grid", gridTemplateColumns:"repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap:8, alignItems:"end"}}>
      <label>{t("sound")}<select value={sound} onChange={e=>setSound(e.target.value)}>
        {["laugh","inhale","sigh","sob"].map(k=><option key={k} value={k}>{t(k)}</option>)}
      </select></label>
      <label>{t("position")}<select value={when} onChange={e=>setWhen(e.target.value)}>
        {["before","during","after"].map(k=><option key={k} value={k}>{t(k)}</option>)}
      </select></label>
      <label>{t("vocalSeconds")}<input type="number" min="0" step="any" value={duration} placeholder="0" onChange={e=>setDuration(e.target.value)}/></label>
      <button type="button" disabled={seconds<0 || (!!max && next.length>max)} onClick={()=>change(next)}>{t("addVocal")}</button>
      <small style={{gridColumn:"1/-1"}}>{t("eventHint")}</small>
    </div>}
  </div>;
}
