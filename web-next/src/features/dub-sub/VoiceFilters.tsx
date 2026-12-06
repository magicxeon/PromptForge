import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { CustomVoice } from "../../../../web/src/features/voice-studio/schemas/voiceStudioSchemas";
import catalog from "../../../../server/config/voice-studio/dubbing-genres.json";
import "./voiceFilters.css";

const empty = { search: "", gender: "", genre: "" };
export const useVoiceFilters = () => useState(empty);
export function voiceGenre(voice: CustomVoice) {
  return voice.genre || Object.entries(catalog).find(([, phrase]) =>
    voice.designPrompt.trimEnd().toLowerCase().endsWith(phrase.toLowerCase()))?.[0] || "none";
}
export function matchesVoice(voice: CustomVoice, filters: typeof empty) {
  return (!filters.gender || filters.gender === (voice.voiceGender || "unspecified"))
    && (!filters.genre || filters.genre === voiceGenre(voice))
    && [voice.name, voice.displayDescription].join(" ").toLowerCase().includes(filters.search.trim().toLowerCase());
}
export function VoiceFilters({ value, change, compact }: {
  value: typeof empty; change: (value: typeof empty) => void; compact?: boolean;
}) {
  const { t } = useTranslation("seedSetup");
  const active = Object.values(value).filter(Boolean).length;
  const fields = <div className="seed-library-filters">
    <label>{t("searchVoices")}<input type="search" maxLength={200} value={value.search} onChange={e => change({...value, search:e.target.value})}/></label>
    <label>{t("filterGender")}<select value={value.gender} onChange={e => change({...value, gender:e.target.value})}>
      <option value="">{t("allGenders")}</option>
      {["female","male","unspecified"].map(id => <option key={id} value={id}>{t(id)}</option>)}
    </select></label>
    <label>{t("genre")}<select value={value.genre} onChange={e => change({...value, genre:e.target.value})}>
      <option value="">{t("allGenres")}</option>
      {["none", ...Object.keys(catalog)].map(id => <option key={id} value={id}>{t("genres."+id)}</option>)}
    </select></label>
    {active > 0 && <button type="button" onClick={() => change(empty)}>{t("clearFilters")}</button>}
  </div>;
  return compact ? <details><summary>{t("voiceFilters")}{active > 0 && ` (${active})`}</summary>{fields}</details> : fields;
}
