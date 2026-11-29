import {useEffect, useRef, useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {Copy, Check} from "lucide-react";
import {useActor} from "../../../lib/canonical";
import {prepareCinematicShotWriter} from "../../../../../web/src/features/cinematic/api/cinematicSeriesApi";
import type {CinematicProject, CinematicScene, CinematicShot} from "../../../../../web/src/features/cinematic/schemas/cinematicSchemas";
import {formatStoryPromptWholeSeconds} from "../../../../../server/domain/cinematic/StoryPromptFormatting.js";

export function ShotCardPrompt({project, scene, shot}: {project:CinematicProject; scene:CinematicScene; shot:CinematicShot}) {
  const {t} = useTranslation("storyPrompt");
  const {identityScope} = useActor();
  const row = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [feedback, setFeedback] = useState("");
  const format = project.writingSettings?.direction?.destination === "flow" ? "flow" : "seedance";
  const legacy = !shot.storyPromptVariants && !!shot.videoPromptOverride;
  const variant = shot.storyPromptVariants?.[format];
  const text = formatStoryPromptWholeSeconds((legacy ? shot.videoPromptOverride : variant)?.text || "");
  useEffect(() => {
    if (!row.current || !window.IntersectionObserver) { setVisible(true); return; }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(row.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => setFeedback(""), [text, project.version]);
  const preparation = useQuery({
    queryKey:["story-shot-attachments",identityScope,project.id,project.version,scene.id,shot.id,format],
    queryFn:()=>prepareCinematicShotWriter(project.id,scene.id,shot.id,"story",format),
    enabled:visible && !legacy, staleTime:Infinity, refetchOnWindowFocus:false, retry:false
  });
  const packet = preparation.data?.storyPacket;
  const outdated = !!variant && !!packet && variant.sourceFingerprint !== packet.sourceFingerprint;
  const refs = outdated ? packet?.references : variant?.references ?? packet?.references;
  const groups = new Map<string, string[]>();
  for (const ref of refs ?? []) {
    const names = groups.get(ref.role);
    if (names) names.push(ref.name);
    else groups.set(ref.role, [ref.name]);
  }
  const missing = packet?.missingCharacters || [];
  const reason = outdated ? t("refsChanged") : missing.length ? t("missingCharacters",{names:missing.join(", ")}) :
    !text.trim() ? t("cardUnsaved",{format:t(format)}) : "";
  async function copy() {
    try { await navigator.clipboard.writeText(text); setFeedback("copied"); }
    catch { setFeedback("copyFailed"); }
  }
  return <div ref={row} className="story-card-prompt">
    <div className="story-card-attachments"><strong>{t("attachments")}</strong>
      {groups.size > 0 ? <ol>{Array.from(groups, ([role, names]) =>
        <li key={role}><b>{t([ `cardRole.${role}`, role ])}:</b> {names.join(", ")}</li>
      )}</ol> :
        <small>{t(legacy ? "unknownRefs" : preparation.isError ? "refsError" : refs ? "noRefs" : "loadingRefs")}</small>}
    </div>
    <button type="button" disabled={!!reason || (!legacy && !packet)} onClick={copy}>
      {feedback==="copied" ? <Check size={15}/> : <Copy size={15}/>}
      {t(feedback==="copied" ? "copied" : "copy")}
    </button>
    {(reason || feedback==="copyFailed") && <small role="status">{reason || t("copyFailed")}</small>}
  </div>;
}
