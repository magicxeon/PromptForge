import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Download, Upload, ScanLine } from "lucide-react";
import { z } from "zod";
import { apiRequest, ProcessingSpinner } from "../../lib/canonical";
import "./subtitleCleanup.css";

const endpoint = "/api/utilities/subtitle-cleanup/jobs";
const receipt = z.object({
  id: z.string().uuid(), progress: z.number().min(0).max(100), stage: z.string(),
  status: z.enum(["queued", "running", "awaiting_confirmation", "completed", "failed", "cancelled"]),
  estimatedCredits: z.number().nonnegative().optional(), estimatedOutputUsd: z.number().nonnegative().optional(), billableSeconds: z.number().optional(),
  segmentCount: z.number().optional(),
  method: z.enum(["local", "omni"]).optional(),
  error: z.string().nullish(), errorCode: z.string().nullish(),
});
type Region = { x: number; y: number; width: number; height: number };
const initialRegion: Region = { x: 15, y: 68, width: 70, height: 12 };
type Segment = {start: number; end: number; region: Region};
const initialSegment: Segment = { start: 0, end: 0, region: initialRegion };
const active = (status?: string) => status === "queued" || status === "running";

export default function SubtitleCleanup({ identityScope }: { identityScope: string }) {
  const { t } = useTranslation("utilities");
  const client = useQueryClient();
  const key = "mpf.cleanup.job." + identityScope;
  const [id, setId] = useState(() => sessionStorage.getItem(key) || "");
  const [file, setFile] = useState<File>();
  const [source, setSource] = useState("");
  const [duration, setDuration] = useState(0);
  const [segments, setSegments] = useState([initialSegment]);
  const [selected, select] = useState(0);
  const {start, end, region} = segments[selected];
  function updateSegment(change: Partial<Segment>) {
    setSegments(items => items.map((item, i) => i === selected ? {...item, ...change} : item));
  }
  function setRegion(region: Region) { updateSegment({region}); }
  function seek(time: number) {
    if (video.current) video.current.currentTime = time;
    setPosition(time);
  }
  const [position, setPosition] = useState(0);
  const [sending, setSending] = useState(false);
  const [method, setMethod] = useState<"local" | "omni">("local");
  const [confirming, setConfirming] = useState(false);
  const submitting = useRef(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const loupe = useRef<HTMLCanvasElement>(null);
  const anchor = useRef<{ x: number; y: number } | null>(null);
  const jobKey = ["subtitle-cleanup", identityScope, id];
  const job = useQuery({
    queryKey: jobKey, enabled: !!id, retry: 1,
    queryFn: ({ signal }) => apiRequest(endpoint + "/" + id, { schema: receipt, signal }),
    refetchInterval: query => active(query.state.data?.status) && !query.state.error ? 750 : false,
  });
  const data = job.data;
  const awaiting = data?.status === "awaiting_confirmation";
  const busy = sending || confirming || awaiting || (!!id && (!data || active(data.status)));
  const displayedMethod = awaiting || (busy && data?.method === "omni") ? "omni" : method;
  const ordered = [...segments].sort((a,b) => a.start-b.start);
  const overlap = ordered.some((s,i) => i > 0 && s.start < ordered[i-1].end);
  const tooLong = method === "omni" && segments.some(s => s.end-s.start > 10);
  const valid = file && !overlap && !tooLong && segments.every(({start,end,region:r}) =>
    start >= 0 && end > start && end <= duration && r.width > 0 && r.height > 0 &&
    r.x >= 0 && r.y >= 0 && r.x+r.width <= 100.000001 && r.y+r.height <= 100.000001);
  useEffect(() => {
    if (!file) { setSource(""); return; }
    const url = URL.createObjectURL(file);
    setSource(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function forget() { sessionStorage.removeItem(key); setId(""); }
  function point(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const percent = (value: number) => Math.min(100, Math.max(0, value * 100));
    return { x: percent((e.clientX - rect.left) / rect.width), y: percent((e.clientY - rect.top) / rect.height) };
  }
  function hideLoupe() {
    if (loupe.current) loupe.current.hidden = true;
  }
  function drag(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || busy || !duration) return;
    const to = point(e);
    const from = anchor.current;
    const box = from ? { x: Math.min(from.x,to.x), y: Math.min(from.y,to.y),
      width: Math.abs(from.x-to.x), height: Math.abs(from.y-to.y) } : region;
    if (from) setRegion(box);
    const canvas = loupe.current, frame = video.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx && frame && frame.readyState >= 2) {
      canvas.hidden = false;
      canvas.dataset.corner = to.y < 50 ? "bottom" : "top";
      const bounds = e.currentTarget.getBoundingClientRect();
      const scale = canvas.clientWidth / (4 * bounds.width);
      const side = scale * frame.videoWidth;
      const size = canvas.width;
      ctx.fillStyle = "#192821";
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(frame, to.x * frame.videoWidth / 100 - side / 2,
        to.y * frame.videoHeight / 100 - side / 2, side, side, 0, 0, size, size);
      const mid = size / 2;
      const sx = frame.videoWidth * size / (100 * side);
      const sy = frame.videoHeight * size / (100 * side);
      ctx.lineWidth = 3; ctx.strokeStyle = "#ffcc57";
      ctx.strokeRect(mid + (box.x-to.x)*sx, mid + (box.y-to.y)*sy, box.width*sx, box.height*sy);
      ctx.beginPath();
      for (const offset of [-1, 1]) {
        ctx.moveTo(mid + offset * 5, mid); ctx.lineTo(mid + offset * 24, mid);
        ctx.moveTo(mid, mid + offset * 5); ctx.lineTo(mid, mid + offset * 24);
      }
      ctx.lineWidth = 5; ctx.strokeStyle = "#173328"; ctx.stroke();
      ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.stroke();
    }
  }
  async function run() {
    if (!valid || busy || submitting.current) return;
    submitting.current = true;
    setSending(true); setError("");
    const plan = { method, segments: ordered.map(({start,end,region}) => ({ startSeconds: start, endSeconds: end,
      region: Object.fromEntries(Object.entries(region).map(([field, value]) => [field, value / 100])) })) };
    try {
      const result = await apiRequest(endpoint + "?plan=" + encodeURIComponent(JSON.stringify(plan)), {
        method: "POST", body: file, headers: { "Content-Type": "video/mp4" }, schema: receipt,
      });
      client.setQueryData(["subtitle-cleanup", identityScope, result.id], result);
      sessionStorage.setItem(key, result.id); setId(result.id);
    } catch (err) { setError(apiErrorText(err)); }
    finally { setSending(false); submitting.current = false; }
  }
  async function confirmAi() {
    if (!awaiting || data.estimatedCredits === undefined || submitting.current) return;
    submitting.current = true;
    setConfirming(true); setError("");
    try {
      const result = await apiRequest(endpoint + "/" + id + "/confirm", {
        method: "POST", body: {confirmed:true, estimatedCredits:data.estimatedCredits}, schema: receipt,
      });
      client.setQueryData(jobKey, result);
    } catch (err) {
      setError(apiErrorText(err));
      await job.refetch();
    } finally { setConfirming(false); submitting.current = false; }
  }
  function apiErrorText(err: unknown) {
    if (err instanceof Error && "code" in err && typeof err.code === "string") {
      return t(err.code, {defaultValue: t("failed")});
    }
    return t("failed");
  }
  async function cancel() {
    setCancelling(true); setError("");
    try {
      await apiRequest(endpoint + "/" + id, { method: "DELETE" });
      await job.refetch();
    } catch { setError(t("cancelError")); }
    finally { setCancelling(false); }
  }
  return <main className="cleanup">
    <header><small>{t("menu")}</small><h1>{t("title")}</h1><p>{t("intro")}</p></header>
    <div className="cleanup-grid">
      <section className="cleanup-card"><h2>{t("original")}</h2>
        <label className="cleanup-upload"><Upload size={19} />{file?.name || t("select")}
          <input type="file" accept="video/mp4,.mp4" disabled={busy} onChange={e => {
            const next = e.target.files?.[0]; if (!next) return;
            forget(); setFile(next); setDuration(0); select(0); setSegments([initialSegment]); setPosition(0); setError("");
          }} /></label>
        {source && <><div className="cleanup-stage"><div className="cleanup-frame">
          <video ref={video} src={source} preload="auto" playsInline onLoadedMetadata={e => {
            const seconds = e.currentTarget.duration;
            if (Number.isFinite(seconds)) { setDuration(seconds); setSegments([{...initialSegment, end:seconds}]); }
          }} onTimeUpdate={e => setPosition(e.currentTarget.currentTime)} onError={() => setError(t("videoError"))} />
          <div className="cleanup-overlay" onPointerDown={e => {
            if (!e.isPrimary || busy || !duration) return;
            e.currentTarget.setPointerCapture(e.pointerId); anchor.current = point(e);
            drag(e);
          }} onPointerMove={drag} onPointerUp={e => { if (e.isPrimary && anchor.current) drag(e); }}
            onLostPointerCapture={e => { if (e.isPrimary) { anchor.current = null; hideLoupe(); } }}
            onPointerLeave={() => { if (!anchor.current) hideLoupe(); }}>
            <span style={{ left: region.x+"%", top: region.y+"%", width: region.width+"%", height: region.height+"%" }} />
            <canvas ref={loupe} className="cleanup-loupe" width={224} height={224} hidden aria-hidden="true" />
          </div>
        </div></div><label>{t("inspect")} · {position.toFixed(2)} s
          <input type="range" min={0} max={duration} step="0.01" value={position} onChange={e => {
            if (video.current) video.current.currentTime = Number(e.target.value); setPosition(Number(e.target.value));
          }} /></label>
          {duration > 0 && <div className="cleanup-strip">{segments.map((s,i) =>
            <button key={i} aria-label={t("rangeNumber",{n:i+1})} aria-pressed={selected===i}
              disabled={busy} style={{left:100*s.start/duration+"%",width:100*(s.end-s.start)/duration+"%"}}
              onClick={() => {select(i); seek(s.start);}} />)}</div>}</>}
      </section>
      <section className="cleanup-card"><h2><ScanLine size={20} />{t("area")}</h2><p>{t("draw")}</p>
        <fieldset disabled={busy || !duration}><legend>{t("interval")}</legend>
        <div className="cleanup-ranges">{segments.map((s,i) => <button key={i}
          aria-pressed={selected===i} onClick={() => {select(i); seek(s.start);}}>
          {t("rangeNumber",{n:i+1})} · {s.start.toFixed(2)}–{s.end.toFixed(2)}</button>)}</div>
        <div className="cleanup-inputs">
          <label>{t("start")}<input type="number" min="0" step="any" value={start} onChange={e => updateSegment({start:Number(e.target.value)})}/></label>
          <label>{t("end")}<input type="number" min="0" step="any" value={end} onChange={e => updateSegment({end:Number(e.target.value)})}/></label>
          <button onClick={() => updateSegment({start:position})}>{t("startHere")}</button>
          <button onClick={() => updateSegment({end:position})}>{t("endHere")}</button>
        </div>
        <details><summary>{t("coords")}</summary><div className="cleanup-inputs">{(Object.keys(region) as (keyof Region)[]).map(k =>
          <label key={k}>{t(k)} (%)<input type="number" min="0" max="100" step="any" value={Number(region[k].toFixed(2))}
            onChange={e => setRegion({ ...region, [k]: Number(e.target.value) })}/></label>)}</div></details>
        <div className="cleanup-ranges"><button disabled={segments.length>=16} onClick={() => {
          const time = position >= end && position < duration ? position : Math.min(end,duration);
          setSegments([...segments,{start:time,end:Math.min(time+1,duration),region:{...region}}]);
          select(segments.length); seek(time);
        }}>{t("addRange")}</button>
        <button disabled={segments.length===1} onClick={() => {
          const remaining = segments.filter((_,i) => i!==selected);
          const i = Math.min(selected,remaining.length-1);
          setSegments(remaining); select(i); seek(remaining[i].start);
        }}>{t("removeRange")}</button></div></fieldset>
        <fieldset className="cleanup-method" disabled={busy}><legend>{t("method")}</legend>
          <div className="cleanup-methods">{(["local", "omni"] as const).map(option =>
            <label key={option}><input type="radio" name="cleanup-method" checked={displayedMethod === option}
              onChange={() => { setMethod(option); setError(""); }}/> {t(option)}</label>)}</div>
          {displayedMethod === "omni" && <p>{t("omniDetail")}</p>}
        </fieldset>
        {!!duration && !valid && <p role="alert">{t(overlap ? "overlap" : tooLong ? "cleanup_ai_range_too_long" : "invalid")}</p>}
        {!awaiting && <button className="cleanup-primary" disabled={!valid || busy} onClick={run}>{t(method === "omni" ? "estimateAi" : "run")}</button>}
        {awaiting && <section className="cleanup-consent" aria-label={t("estimateAi")}>
          <strong>{t("quoteAi", {credits:data.estimatedCredits, seconds:data.billableSeconds, count:data.segmentCount})}</strong>
          {data.estimatedOutputUsd !== undefined && <p>{t("quoteOutput", {usd:data.estimatedOutputUsd.toFixed(3)})}</p>}
          <p>{t("confirmAiDetail")}</p>
          <small>{t("cancelAiDetail")}</small>
          <div className="cleanup-ranges"><button className="cleanup-primary" disabled={confirming || cancelling || data.estimatedCredits === undefined}
            onClick={confirmAi}>{t("confirmAi")}</button>
            <button disabled={confirming || cancelling} onClick={cancel}>{t("cancel")}</button></div></section>}
        {sending && <p role="status"><ProcessingSpinner /> {t("uploading")}</p>}
        {id && !job.isError && (!data || active(data.status)) && <div className="cleanup-progress">
          <p role="status"><ProcessingSpinner /> {data ? t(data.stage, { defaultValue: t(data.status) }) : t("checking")} {data && <b>{data.progress}%</b>}</p>
          <progress aria-label={t("running")} max={100} value={data?.progress}/>
          <button disabled={cancelling} onClick={cancel}>{t("cancel")}</button></div>}
        {job.isError && <div role="alert"><p>{t("lost")}</p><button onClick={() => void job.refetch()}>{t("retry")}</button>
          <button onClick={forget}>{t("dismiss")}</button></div>}
        {error && <p role="alert">{error}</p>}
        {data?.status === "failed" && <p role="alert">{t(data.errorCode || "failed", {defaultValue: t("failed")})}</p>}
        {data?.status === "cancelled" && <p role="status">{t("cancelled")}</p>}
      </section>
    </div>
    {data?.status === "completed" && <section className="cleanup-card cleanup-result"><h2>{t("result")} · 100%</h2>
      <video src={endpoint + "/" + id + "/output"} controls playsInline preload="metadata"/>
      <a className="button cleanup-primary" href={endpoint + "/" + id + "/output?download=1"} download><Download size={18}/>{t("download")}</a>
    </section>}
  </main>;
}
