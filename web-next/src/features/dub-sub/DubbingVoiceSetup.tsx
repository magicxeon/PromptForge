import { VoiceModel, seedModels, usableModel, modelName } from "./VoiceModel";
import { useEffect, useRef, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { SeriesBar, useSeries, VoiceGroups } from "./Series";
import { Check, Pencil, Play, Plus, Square, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { voiceApi, type VoiceDesignInput } from "../../../../web/src/features/voice-studio/api/voiceStudioApi";
import type { CustomVoice, VoiceCatalog } from "../../../../web/src/features/voice-studio/schemas/voiceStudioSchemas";
import { assertIdentityEpoch } from "../../../../web/src/lib/auth/actorStore";
import { getIdentitySnapshot, pollingPolicy, ProcessingSpinner, readActorScopedDraft, removeActorScopedDraft, useActor, writeActorScopedDraft } from "../../lib/canonical";
import { usePrivateImage } from "../../components/media/MediaImage";
import config from "./dubbing-voice-config.json";
import dubbingGenres from "../../../../server/config/voice-studio/dubbing-genres.json";
import { prepareSeedReference } from "./seedReferenceAudio";
import { useWorkspaceCredits } from "../../lib/workspaceConfig";
import { createSpeechRequest } from "./speechRequest";
import { Dialog } from "./Dialog";
import "./dubbingVoiceSetup.css";
import { VoiceFilters, useVoiceFilters, voiceGenre } from "./VoiceFilters";

type ReturnProps = { onReturn?: (voice?: CustomVoice) => void };
const feature = "dub-seed-voice-preview";
type PreviewSession = { samples: { operationId: string; voiceId: string }[]; selected: string };
const choicesFeature = feature + "-choices";
type DesignQuote = { price: Awaited<ReturnType<typeof voiceApi.quoteVoiceDesign>>; input: VoiceDesignInput; requestId: string };
const workingStates = ["admitting", "queued", "dispatching", "delivered"];
const genres = Object.entries(dubbingGenres);
function genreOf(description: string) {
  return genres.find(([, phrase]) => description.trimEnd().toLowerCase().endsWith(phrase.toLowerCase()));
}

function Sample({ src, label, autoPlay }: { src: string; label: string; autoPlay: boolean }) {
  const { t } = useTranslation("seedSetup");
  const media = usePrivateImage(src);
  if (media.error) return <button type="button" onClick={media.retry}>{t("retryAudio")}</button>;
  return media.url ? <audio controls autoPlay={autoPlay} preload="metadata" src={media.url} aria-label={label} /> : <ProcessingSpinner className="small-spinner" />;
}

function SavedVoices({ scope, models, maxTitleLength }: { scope: string; models:VoiceCatalog["models"]; maxTitleLength?: number }) {
  const [filterId, setFilterId] = useState("");
  const { t, i18n } = useTranslation("seedSetup");
  const series = useSeries(true);
  const [group,setGroup] = useState("");
  const client = useQueryClient();
  const [playing, setPlaying] = useState("");
  const [failedSample, setFailedSample] = useState("");
  const [filters, setFilters] = useVoiceFilters();
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(filters.search.trim()), 250);
    return () => clearTimeout(timer);
  }, [filters.search]);
  const [editing, setEditing] = useState<CustomVoice | null>(null);
  const [draftName, setDraftName] = useState("");
  const [saving, setSaving] = useState(false);
  const [renameError, setRenameError] = useState("");
  async function rename() {
    if (!editing || saving || !draftName.trim()) return;
    setSaving(true); setRenameError("");
    const { epoch } = getIdentitySnapshot();
    try {
      await voiceApi.updateCustomVoice(editing.id, { expectedRevision: editing.revision, name: draftName.trim() });
      assertIdentityEpoch(epoch);
      await Promise.all([client.invalidateQueries({ queryKey: ["dubVoice", scope] }), client.invalidateQueries({ queryKey: ["dub-speaker-choices", scope] })]);
      await client.invalidateQueries({queryKey:["dub-series",scope]});
      setEditing(null);
    } catch (e) {
      setRenameError(t("failed", {code: e && typeof e === "object" && "code" in e ? String(e.code) : ""}));
      await list.refetch();
    } finally { setSaving(false); }
  }
  const [removing, setRemoving] = useState<CustomVoice | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const deleteLock = useRef(false);
  async function remove() {
    if (!removing || deleteLock.current) return;
    deleteLock.current = true;
    setDeleting(true); setDeleteError("");
    const { epoch } = getIdentitySnapshot();
    try {
      await voiceApi.deleteCustomVoice(removing.id, { retireLinkedCharacters: true });
      assertIdentityEpoch(epoch);
      setRemoving(null); setPlaying("");
      await client.invalidateQueries({ queryKey: ["dubVoice", scope] });
      await client.invalidateQueries({ queryKey: ["dub-speaker-choices", scope] });
    } catch (e) {
      setDeleteError(t("failed", { code: e && typeof e === "object" && "code" in e ? String(e.code) : "" }));
    } finally { setDeleting(false); deleteLock.current = false; }
  }
  const list = useInfiniteQuery({
    queryKey: ["dubVoice", scope, "savedSeedVoices", filterId, filters.gender, filters.genre, search, !!group],
    initialPageParam: "",
    queryFn: async ({ pageParam }) => {
      const {epoch}=getIdentitySnapshot();
      const pageFor=(cursor:string)=>voiceApi.customVoices(new URLSearchParams({ saved: "true", limit: "50", cursor, ...(filterId ? {modelId:filterId} : {}), voiceGender: filters.gender, genre: filters.genre, search }));
      const page=await pageFor(pageParam);
      while(group && page.nextCursor){
        assertIdentityEpoch(epoch);
        const next=await pageFor(page.nextCursor);
        page.items.push(...next.items);
        page.nextCursor=next.nextCursor;
      }
      assertIdentityEpoch(epoch);
      return page;
    },
    getNextPageParam: page => page.nextCursor || undefined,
  });
  const available = list.data?.pages.flatMap(page => page.items).filter(v => (!filterId || filterId === v.modelId) && (v.modelId === config.modelId || v.providerId === "byteplus-seed-speech") && v.savedAt && v.lifecycleState === "ready") ?? [];
  const ids=series.groups.find(g=>g.name===group)?.voices ?? [];
  const voices=!group?available:group==="-"?available.filter(v=>!series.groups.some(g=>g.voices.includes(v.id))):
    available.filter(v=>ids.includes(v.id)).sort((a,b)=>ids.indexOf(a.id)-ids.indexOf(b.id));
  const languages = new Intl.DisplayNames([i18n.language], { type: "language" });
  const selected = voices.find(v => v.id === playing);
  const media = usePrivateImage(selected?.audioUrl);
  useEffect(() => {
    if (!playing) return;
    const fail = () => { setFailedSample(playing); setPlaying(""); };
    if (media.error) { fail(); return; }
    if (!media.url) return;
    const audio = new Audio(media.url);
    let active = true;
    audio.onended = () => setPlaying("");
    audio.onerror = fail;
    void audio.play().catch(() => { if (active) fail(); });
    return () => {
      active = false;
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
    };
  }, [playing, media.url, media.error]);
  return <section className="seed-setup-list">
    <header className="seed-list-heading"><h2>{t("savedVoices")}</h2></header>
    <SeriesBar store={series} value={group} select={name=>{setPlaying("");setGroup(name);}}/>
    <VoiceModel models={models} value={filterId} filter change={id=>{setFilterId(id);setPlaying("");}}/>
    <VoiceFilters value={filters} change={next => { setFilters(next); setPlaying(""); }} />
    {list.isPending && <ProcessingSpinner className="small-spinner" />}
    {list.isError && <button type="button" onClick={() => void list.refetch()}>{t("reload")}</button>}
    {!list.isPending && !list.isError && !voices.length && <p role="status">{t(Object.values(filters).some(Boolean) ? "noMatches" : "empty")}</p>}
    <ul>{voices.map(v => <li key={v.id}>
      <div className="seed-voice-info">
      {editing?.id === v.id ? <form className="seed-inline-rename" onSubmit={e => { e.preventDefault(); void rename(); }}>
        <input aria-label={t("name")} autoFocus required disabled={saving} maxLength={maxTitleLength} value={draftName} onChange={e => setDraftName(e.target.value)} />
        <button className="primary" aria-label={t("saveName")} title={t("saveName")} disabled={saving || !draftName.trim() || draftName.trim() === editing.name}><Check size={17} /></button>
        <button type="button" aria-label={t("cancel")} title={t("cancel")} disabled={saving} onClick={() => setEditing(null)}><X size={17} /></button>
        {renameError && <small role="alert">{renameError}</small>}
      </form> : <div className="seed-voice-title"><strong>{v.name}</strong><button title={t("rename")} aria-label={t("rename") + " " + v.name} disabled={saving} onClick={() => { setEditing(v); setDraftName(v.name); setRenameError(""); }}><Pencil size={15} /></button></div>}
      <small>{[modelName(models,v.modelId), t(v.voiceGender || "unspecified"), languages.of(v.language), t("genres." + voiceGenre(v)), t(v.sourceType === "reference" ? "reference" : "description")].join(" · ")}</small>
      <VoiceGroups store={series} selected={group} id={v.id} label={v.name} visible={voices.map(item=>item.id)}/></div>
      <div className="seed-voice-actions">
      <button type="button" onClick={() => { setFailedSample(""); setPlaying(playing === v.id ? "" : v.id); }}>
        {playing === v.id ? <Square size={15} fill="currentColor" /> : <Play size={15} />}
        {t(playing === v.id ? "stopSample" : failedSample === v.id ? "retryAudio" : "listen")}
      </button>
      <button aria-label={t("deleteName", { name: v.name })} onClick={() => { setDeleteError(""); setRemoving(v); }}><Trash2 size={16} aria-hidden /></button>
      </div>
    </li>)}</ul>
    {list.hasNextPage && <button disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{t("more")}</button>}
    {removing && <Dialog label={t("deleteName", { name: removing.name })} onClose={() => { if (!deleteLock.current) setRemoving(null); }}>
      <h2>{t("deleteName", { name: removing.name })}</h2><p>{t("deleteInfo")}</p>
      {deleteError && <p role="alert">{deleteError}</p>}
      <div className="seed-actions"><button autoFocus disabled={deleting} onClick={() => setRemoving(null)}>{t("cancel")}</button>
        <button className="dub-delete-confirm" disabled={deleting} onClick={() => void remove()}>{t("delete")}</button></div>
    </Dialog>}
  </section>;
}

function Designer({ scope, actorId, models, policy, initialId, onReset, onClose, onSaved }: {
  scope: string; actorId: string; models: VoiceCatalog["models"]; policy: VoiceCatalog["policy"];
  initialId: string; onReset: () => void; onClose: () => void; onSaved: (voice: CustomVoice) => void;
}) {
  const { t, i18n } = useTranslation("seedSetup");
  const client = useQueryClient();
  const [mode, setMode] = useState<"description" | "reference">("description");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [role, setRole] = useState("");
  const [suggesting, setSuggesting] = useState(false);
  const [suggestionError, setSuggestionError] = useState(false);
  const [genre, setGenre] = useState("");
  const [modelId,setModelId] = useState(models.find(m=>m.id===config.modelId && usableModel(m))?.id || models.find(m=>usableModel(m))?.id || models[0].id);
  const model = models.find(m=>m.id===modelId) || models[0];
  const minSeconds = model.limits?.minReferenceSeconds || 0;
  const languages = model.capabilities.languages || [];
  const [language, setLanguage] = useState(languages.includes(i18n.language) ? i18n.language : languages[0] || "");
  const [gender, setGender] = useState<VoiceDesignInput["voiceGender"]>("unspecified");
  const [sampleText, setSampleText] = useState("");
  const suggestedLine = useRef("");
  const [editedPreview,setEditedPreview] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileUrl, setFileUrl] = useState("");
  const [quote, setQuote] = useState<DesignQuote | null>(null);
  const creditsEnabled = useWorkspaceCredits();
  const [opId, setOpId] = useState(initialId);
  const [autoPlayId, setAutoPlayId] = useState("");
  const [session, setSession] = useState(() => readActorScopedDraft<PreviewSession>({
    actorId, feature: choicesFeature, schemaVersion: 1, fallback: { samples: [], selected: "" },
  }));
  function remember(next: PreviewSession) {
    writeActorScopedDraft({ actorId, feature: choicesFeature, schemaVersion: 1, payload: next });
    setSession(next);
  }
  function showOperation(id: string) {
    setAutoPlayId("");
    writeActorScopedDraft({ actorId, feature, schemaVersion: 1, payload: id });
    setOpId(id);
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!file) { setFileUrl(""); return; }
    const url = URL.createObjectURL(file);
    setFileUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const operationKey = ["dubVoice", scope, "operation", opId];
  const op = useQuery({
    queryKey: operationKey, queryFn: () => voiceApi.operation(opId), enabled: Boolean(opId) && !busy,
    refetchInterval: q => pollingPolicy.comparison(Boolean(q.state.data && workingStates.includes(q.state.data.status))),
  });
  const candidate = op.data?.customVoice;
  const previewReady = candidate?.lifecycleState === "ready";
  useEffect(()=>{
    if (!previewReady || session.samples.some(item => item.operationId === opId)) return;
    remember({ samples: [...session.samples, { operationId: opId, voiceId: candidate.id }], selected: opId });
  },[previewReady,candidate,session,opId]);
  const missing = op.error && "status" in op.error && op.error.status === 404;
  const unavailable = op.data?.status === "succeeded" && !previewReady;
  const valid = model.id === modelId && usableModel(model, language) && (!model.capabilities.designSources || model.capabilities.designSources.includes(mode)) && name.trim() && language && sampleText.trim() && (!policy.maxDesignLength || description.length <= Number(policy.maxDesignLength)) && (mode === "description" ? description.trim() : file);
  const waiting = !!opId && !op.isError && !previewReady && (!op.data || workingStates.includes(op.data.status));
  const locked = (!!opId && (!previewReady || !!candidate?.savedAt)) || busy || suggesting;
  const restored = useRef(false);
  useEffect(()=>{
    if (!initialId || restored.current || !op.data) return;
    restored.current=true;
    const source=op.data.snapshot;
    setModelId(source?.modelId || candidate?.modelId || config.modelId);
    const text=source?.description ?? candidate?.designPrompt ?? "";
    const legacy = genreOf(text);
    setDescription(legacy ? text.trimEnd().slice(0,-legacy[1].length).trimEnd() : text);
    setGenre(String(source?.genre ?? candidate?.genre ?? legacy?.[0] ?? ""));
    setName(source?.name ?? candidate?.name ?? "");
    setLanguage(source?.language ?? candidate?.language ?? language);
    setSampleText(String(source?.sampleText ?? candidate?.sampleText ?? ""));
    setMode((source?.sourceType ?? candidate?.sourceType)==="reference"?"reference":"description");
    const restoredGender=source?.voiceGender ?? candidate?.voiceGender;
    if(restoredGender==="female" || restoredGender==="male") setGender(restoredGender);
  },[initialId,op.data,candidate,language]);
  async function suggestDescription() {
    if (locked || lock.current) return;
    lock.current = true;
    const {epoch} = getIdentitySnapshot();
    setSuggesting(true);
    setSuggestionError(false);
    try {
      const result = await voiceApi.suggestDescription({role:role.trim(),name:name.trim(),genre,language,
        voiceGender:gender,locale:i18n.language.startsWith("th") ? "th" : "en"});
      assertIdentityEpoch(epoch);
      if (alive.current) {
        setDescription(result.description);
        if (!sampleText.trim() || sampleText===suggestedLine.current) {
          setSampleText(result.sampleText);
          suggestedLine.current=result.sampleText;
        }
        setEditedPreview(true);
        setQuote(null);
      }
    } catch {
      if (alive.current && getIdentitySnapshot().epoch === epoch) setSuggestionError(true);
    } finally {
      lock.current = false;
      if (alive.current) setSuggesting(false);
    }
  }
  async function run(fn: (verify: () => void) => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    const { epoch } = getIdentitySnapshot();
    const verify = () => { assertIdentityEpoch(epoch); if (!alive.current) throw new Error("unmounted"); };
    setBusy(true);
    setError("");
    try { await fn(verify); }
    catch (e) {
      if (!alive.current || getIdentitySnapshot().epoch !== epoch) return;
      const issue = e instanceof Error ? e.message : "";
      const code = e && typeof e === "object" && "code" in e ? String(e.code) : "";
      setError(issue === "referenceFile" || issue === "referenceDuration" ? t(issue)
        : code === "voice_custom_limit" ? t("voiceLimit") : t("failed", { code }));
    } finally { lock.current = false; if (alive.current) setBusy(false); }
  }
  function prepareSample() {
    if (creditsEnabled === undefined || !valid || locked) return;
    void run(async verify => {
      const referenceAudio = mode === "reference" && file ? await prepareSeedReference(file,minSeconds) : undefined;
      verify();
      const input = { name: name.trim(), description: description.trim(), genre, language, modelId: model.id,
        sampleText: sampleText.trim(), sourceType: mode, voiceGender: gender, ...(referenceAudio ? { referenceAudio, retainOriginal: true } : {}) };
      if (!creditsEnabled) {
        const { id, requestId } = createSpeechRequest();
        await submitDesign(input, id, requestId, verify);
        return;
      }
      const price = await voiceApi.quoteVoiceDesign(input);
      verify();
      setQuote({ price, input, requestId: crypto.randomUUID() });
    });
  }
  function generate() {
    if (!creditsEnabled || !quote || locked) return;
    if (quote.price.expiresAt && Date.parse(quote.price.expiresAt) <= Date.now()) {
      setQuote(null); setError(t("expired")); return;
    }
    void run(verify => submitDesign(quote.input, quote.price.id, quote.requestId, verify));
  }
  async function submitDesign(input: VoiceDesignInput, id: string, requestId: string, verify: () => void) {
    writeActorScopedDraft({ actorId, feature, schemaVersion: 1, payload: id });
    try {
      const submitted = await voiceApi.designVoice({ ...input, quoteId: id, requestId });
      verify();
      client.setQueryData(["dubVoice", scope, "operation", id], submitted);
    } catch (e) {
      verify();
      if (e && typeof e === "object" && "code" in e && e.code === "voice_custom_limit") {
        if (opId) writeActorScopedDraft({ actorId, feature, schemaVersion: 1, payload: opId });
        else removeActorScopedDraft(actorId, feature);
      } else {
        setOpId(id);
        setAutoPlayId(id);
        setEditedPreview(false);
      }
      throw e;
    }
    setEditedPreview(false);
    setAutoPlayId(id);
    setOpId(id);
    setQuote(null);
  }
  function reset() {
    const remaining = session.samples.filter(sample => sample.operationId !== opId);
    if (remaining.length) {
      const selected = remaining.find(sample => sample.operationId === session.selected)?.operationId || remaining[0].operationId;
      remember({ samples: remaining, selected });
      showOperation(selected); setEditedPreview(true); setQuote(null); setError("");
      return;
    }
    removeActorScopedDraft(actorId, choicesFeature);
    setSession({ samples: [], selected: "" });
    removeActorScopedDraft(actorId, feature);
    onReset();
    setOpId(""); setQuote(null); setError("");
  }
  function discard() {
    void run(async verify => {
      if (candidate && !candidate.savedAt) await voiceApi.deleteCustomVoice(candidate.id,{onlyIfUnsaved:true});
      verify(); reset();
    });
  }
  function save() {
    if (!candidate || !previewReady || session.selected !== opId) return;
    void run(async verify => {
      const saved = candidate.savedAt ? candidate : await voiceApi.saveCustomVoice(candidate.id);
      verify();
      client.setQueryData(operationKey, { ...op.data, customVoice: saved });
      for (const sample of session.samples) {
        if (sample.voiceId === saved.id) continue;
        try { await voiceApi.deleteCustomVoice(sample.voiceId, { onlyIfUnsaved: true }); }
        catch (issue) {
          if (!(issue && typeof issue === "object" && "status" in issue && issue.status === 404)) throw issue;
        }
        verify();
      }
      removeActorScopedDraft(actorId, choicesFeature);
      removeActorScopedDraft(actorId, feature);
      void client.invalidateQueries({ queryKey: ["dubVoice", scope] });
      void client.invalidateQueries({ queryKey: ["dub-speaker-choices", scope] });
      onSaved(saved);
    });
  }
  return <section className="seed-designer">
    <h2>{t("create")}</h2>
    <form onSubmit={e => { e.preventDefault(); if (!creditsEnabled || !quote) prepareSample(); }}
      onChange={() => { setQuote(null); setError(""); if(previewReady) setEditedPreview(true); }}>
      <fieldset disabled={locked}>
        <legend>{t("source")}</legend>
        <VoiceModel models={models} value={modelId} change={id=>{
          setModelId(id);
          const options = models.find(m=>m.id===id)?.capabilities.languages || [];
          if (!options.includes(language)) setLanguage(options[0] || "");
        }}/>
        <div className="seed-source-options">{(["description", "reference"] as const).filter(type=>!model.capabilities.designSources || model.capabilities.designSources.includes(type)).map(type =>
          <label key={type}><input type="radio" name="seed-source" checked={mode === type} onChange={() => { setMode(type); setFile(null); }} />
            <span>{t(type)}</span></label>)}</div>
        <label>{t("name")}<input required value={name} maxLength={Number(policy.maxTitleLength) || undefined} onChange={e => setName(e.target.value)} /></label>
        <div className="seed-pair">
          <label>{t("language")}<select value={language} onChange={e => setLanguage(e.target.value)}>{languages.map(l =>
            <option key={l} value={l}>{new Intl.DisplayNames([i18n.language], { type: "language" }).of(l)}</option>)}</select></label>
          <label>{t("gender")}<select value={gender} onChange={e => setGender(e.target.value as VoiceDesignInput["voiceGender"])}>{["unspecified", "female", "male"].map(k =>
            <option value={k} key={k}>{t(k)}</option>)}</select></label>
        </div>
        {mode === "reference" && <>
          <label>{t("recording")}<input type="file" accept={config.acceptedReferenceExtensions.join(",")} onChange={e => setFile(e.target.files?.[0] || null)} /></label>
          <small>{t(creditsEnabled ? "fileHint" : "directFileHint", { seconds: config.maximumReferenceSeconds, mb: config.maximumReferenceBytes / 1048576 })}</small>
          {!!minSeconds && <small>{t("dubVoice:minSeconds",{seconds:minSeconds})}</small>}
          {fileUrl && <audio src={fileUrl} controls preload="metadata" aria-label={t("recording")} />}
          <small>{t("retain")}</small>
        </>}
        <label>{t("genre")}<select value={genre} onChange={e => setGenre(e.target.value)}>
          <option value="">{t("genres.none")}</option>
          {genres.map(([id]) => <option key={id} value={id}>{t("genres." + id)}</option>)}
        </select></label>
        <fieldset className="seed-voice-brief"><legend>{t("voiceBrief")}</legend>
        <label>{t("role")}<textarea rows={2} value={role} maxLength={config.maximumRoleLength}
          placeholder={t("roleHint")} onChange={e=>setRole(e.target.value)} /></label>
        <button className="seed-suggest" type="button" onClick={()=>void suggestDescription()} disabled={locked}>{t("randomDescription")}</button>
        {suggesting && <small role="status">{t("suggesting")}</small>}
        {suggestionError && <small role="alert">{t("suggestionFailed")}</small>}
        </fieldset>
        <label>{t(mode === "reference" ? "optionalNotes" : "describe")}<textarea rows={3} required={mode === "description"} value={description}
          placeholder={t("descriptionExample")} maxLength={Number(policy.maxDesignLength) || undefined} onChange={e => setDescription(e.target.value)} /></label>
        <label>{t("sampleText")}<textarea rows={2} required value={sampleText} maxLength={policy.maxTextLength} onChange={e => setSampleText(e.target.value)} /></label>
      </fieldset>
      {creditsEnabled === false && <small>{t("directProvider")}</small>}
      {creditsEnabled && quote && <p role="status">{model.displayName} · {t("price", { credits: quote.price.totalCredits })}</p>}
      <div className="seed-actions">{creditsEnabled && quote
        ? <button className="primary" disabled={locked} type="button" onClick={generate}>{t(previewReady ? "regenerate" : "generate")}</button>
        : <button className="primary" disabled={creditsEnabled === undefined || !valid || locked} type="submit">{t(creditsEnabled ? "quote" : previewReady ? "regenerate" : "generate")}</button>}
        {!opId && <button type="button" disabled={busy} onClick={onClose}>{t("cancel")}</button>}</div>
    </form>
    {waiting && <Dialog label={t("pending")} onClose={()=>{}}>
      <div className="seed-progress" role="status"><ProcessingSpinner variant="wave" className="seed-generation-wave" /><p>{t("pending")}</p>
        <button disabled={busy || op.isFetching} onClick={()=>void op.refetch()}>{t("check")}</button></div>
    </Dialog>}
    {opId && !waiting && <div className="seed-preview" aria-live="polite">
      {previewReady ? <>
        <label>{t("chooseSample")}<select disabled={busy || suggesting || !!candidate.savedAt} value={session.selected} onChange={e => {
          const selected = e.target.value;
          remember({ ...session, selected }); showOperation(selected); setQuote(null); setError("");
        }}>{session.samples.map((sample, index) => <option key={sample.operationId} value={sample.operationId}>{t("sampleNumber", { number: index + 1 })}</option>)}</select></label>
        <strong>{candidate.name} · {modelName(models,candidate.modelId)}</strong>
        {op.data?.snapshot?.directionSource === "form" && <small>{t("formDirection")}</small>}
        {op.data?.snapshot?.providerPrompt && <details><summary>{t("sentPrompt")}</summary>
          <p style={{whiteSpace: "pre-wrap", overflowWrap: "anywhere"}}>{op.data.snapshot.providerPrompt}</p></details>}
        <label>{t("preview")}<Sample key={candidate.id} src={candidate.audioUrl} label={t("preview")} autoPlay={autoPlayId === opId} /></label>
        {editedPreview && <small>{t("previewChanged")}</small>}
        <div className="seed-actions"><button className="primary" disabled={busy || suggesting || session.selected !== opId} onClick={save}>{t("save")}</button>
          {!candidate.savedAt && session.samples.length === 1 && <button disabled={busy} onClick={discard}>{t("discard")}</button>}</div>
      </> : <>
        {(!op.data || workingStates.includes(op.data.status)) && !op.isError && <ProcessingSpinner variant="wave" className="seed-generation-wave" />}
        <p>{t(unavailable || missing ? "unavailableCandidate" : op.isError ? "statusError" : op.data?.status === "reconciliation_required" ? "review" :
          op.data?.status === "failed" ? (["speech_direction_needs_english", "speech_direction_translation_unavailable"].includes(op.data.errorCode ?? "") ? "needsEnglish" : op.data.errorCode === "speech_invalid_wav" ? "unusableSample" : "generationFailed") : op.data?.status === "quoted" ? "notSubmitted" : "pending")}</p>
        {op.data?.status !== "failed" && <button disabled={busy || op.isFetching} onClick={() => void op.refetch()}>{t("check")}</button>}
        {(op.data?.status === "failed" || op.data?.status === "quoted" || unavailable || missing) && <button disabled={busy} onClick={reset}>{t("newQuote")}</button>}
      </>}
    </div>}
    {error && <p role="alert">{error}</p>}
    {busy && !opId && <ProcessingSpinner variant="wave" className="seed-generation-wave" />}
  </section>;
}

export default function DubbingVoiceSetup(props: ReturnProps) {
  const { actor, identityScope } = useActor();
  return <Workspace key={identityScope} scope={identityScope} actorId={actor?.userId || ""} {...props} />;
}

function Workspace({ scope, actorId, onReturn }: ReturnProps & {scope: string; actorId: string}) {
  const { t } = useTranslation("seedSetup");
  const [pendingId] = useState(() => readActorScopedDraft({ actorId, feature, schemaVersion: 1, fallback: "" }));
  const [adding, setAdding] = useState(Boolean(pendingId));
  const [saved, setSaved] = useState<CustomVoice>();
  const [initialId, setInitialId] = useState(typeof pendingId === "string" ? pendingId : "");
  const catalog = useQuery({ queryKey: ["dubVoice", scope, "catalog"], queryFn: voiceApi.catalog });
  const models = seedModels(catalog.data).filter(m=>m.capabilities.voiceDesign);
  const enabled = models.some(m=>usableModel(m));
  return <section className="seed-setup">
    <header><h1>{t("title")}</h1>
      {onReturn && <button onClick={() => onReturn(saved)}>{t("return")}</button>}
      {!adding && <button className="primary" disabled={!enabled} onClick={() => { setSaved(undefined); setAdding(true); }}><Plus size={16} aria-hidden />{t("create")}</button>}
    </header>
    {catalog.isPending ? <ProcessingSpinner className="small-spinner" /> : catalog.isError
      ? <button onClick={() => void catalog.refetch()}>{t("reload")}</button> : !enabled && <p role="status">{t("unavailable")}</p>}
    {adding && (enabled || initialId) && !!models.length && catalog.data
      ? <Designer scope={scope} actorId={actorId} initialId={initialId} models={models} policy={catalog.data.policy}
        onReset={() => setInitialId("")} onClose={() => setAdding(false)} onSaved={voice => { setInitialId(""); setAdding(false); setSaved(voice); if (onReturn) onReturn(voice); }} />
      : <>{saved && <p role="status">{t("saved", { name: saved.name })}</p>}<SavedVoices models={models} scope={scope} maxTitleLength={Number(catalog.data?.policy.maxTitleLength) || undefined} /></>}
  </section>;
}
