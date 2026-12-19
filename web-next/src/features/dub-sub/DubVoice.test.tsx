// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DubVoice } from "./DubVoice";
import { LevelControl } from "./Loudness";
import { useState } from "react";
import type { CueDelivery } from "./projectApi";

const api = vi.hoisted(() => ({
  mediaBlob: vi.fn(),
  catalog: vi.fn(),
  characters: vi.fn(),
  customVoices: vi.fn(),
  document: vi.fn(),
  saveDocument: vi.fn(),
  quote: vi.fn(),
  generate: vi.fn(),
  operation: vi.fn(),
  takes: vi.fn(),
  select: vi.fn(),
  saveTake: vi.fn(),
}));
vi.mock("../../../../web/src/features/voice-studio/api/voiceStudioApi", () => ({
  voiceApi: api,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string, options?:{number?:number}) => key==="takeNumber" ? "Take "+options?.number : key }),
}));
vi.mock("../../lib/canonical", () => ({
  apiMediaBlob: api.mediaBlob,
  useActor: () => ({ identityScope: "session:a" }),
  getIdentitySnapshot: () => ({ epoch: 0 }),
  pollingPolicy: { comparison: () => false },
  ProcessingSpinner: () => null,
}));
const privateMedia = vi.hoisted(() => ({ url: "" }));
const policy = vi.hoisted(() => ({ creditsEnabled: true }));
vi.mock("../../lib/workspaceConfig", () => ({ useWorkspaceCredits: () => policy.creditsEnabled }));
vi.mock("../../components/media/MediaImage", () => ({
  usePrivateImage: () => privateMedia,
}));
afterEach(cleanup);
beforeEach(() => { vi.clearAllMocks(); policy.creditsEnabled = true; });

it("keeps skipped takes when switching off and warns only for unskipped takes",()=>{
  const changeLevel=vi.fn();
  const loudness={enabled:true,skipped:["old"]};
  const view=render(<LevelControl changeLevel={changeLevel}/>);
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
  view.rerender(<LevelControl changeLevel={changeLevel} loudness={loudness}/>);
  fireEvent.click(screen.getByRole("checkbox"));
  expect(changeLevel).toHaveBeenCalledWith({enabled:false,skipped:["old"]});
  view.rerender(<LevelControl changeLevel={changeLevel} loudness={loudness} takeId="next" review/>);
  expect(screen.getByRole("status").textContent).toBe("reviewLevel");
  fireEvent.click(screen.getByRole("checkbox"));
  expect(changeLevel).toHaveBeenCalledWith({enabled:true,skipped:["old","next"]});
  view.rerender(<LevelControl changeLevel={changeLevel} loudness={loudness} takeId="old" review/>);
  expect(screen.queryByRole("status")).toBeNull();
});

it("resolves a returned saved voice beyond the first page and rejects an unavailable choice", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  api.catalog.mockResolvedValue({
    models: [{ id: "dola-seed-audio", displayName: "Seed", capabilities: { languages: ["th"] } }],
    voices: [], policy: {},
  });
  api.characters.mockResolvedValue({ items: [] });
  api.customVoices.mockImplementation(async (params: URLSearchParams) =>
    params.get("cursor") === "more"
      ? { items: [{ id: "voice42", name: "Voice 42", savedAt: "today", lifecycleState: "ready", language: "th", modelId: "dola-seed-audio" }] }
      : { items: [{id:"legacy", name:"Legacy Gemini", modelId:"gemini-tts", language:"th", savedAt:"today", lifecycleState:"ready"}], nextCursor: "more" },
  );
  const inspect = (voice: string) => (
    <QueryClientProvider client={client}>
      <DubVoice key={voice} projectId="p" cueId="c" text="test" language="th" speaker=""
        initialSelection={"custom/" + voice} onBind={() => {}} onUse={() => {}} onDeliveryChange={() => {}} />
    </QueryClientProvider>
  );
  const view = render(inspect("voice42"));
  await screen.findByRole("option", { name: "Voice 42" });
  expect((screen.getByLabelText("character") as HTMLSelectElement).value).toBe("voice42");
  expect(screen.queryByLabelText("model")).toBeNull();
  expect(screen.queryByRole("option", {name:"Legacy Gemini"})).toBeNull();
  view.rerender(inspect("removed"));
  await screen.findByRole("option", { name: "selectionUnavailable" });
  expect((screen.getByText("quote") as HTMLButtonElement).disabled).toBe(true);
});

it.each([[true,"source",0], [false,"within",0], [false,"full",0], [false,"full",8.5]] as const)("sends the directed cue once with creditsEnabled=%s, timing=%s and target seconds=%s", async (creditsEnabled,timing,seconds) => {
  policy.creditsEnabled = creditsEnabled;
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const character = {
    id: "hero",
    name: "Hero",
    voiceId: "seed-speaker",
    voiceKind: "custom",
  };
  const doc = {
    id: "doc",
    rows: [{ id: "row", text: "", delivery: {}, enabled: true }],
    revision: 1,
    modelId: "dola-seed-audio",
  };
  const take = {
    id: "op",
    audioUrl: "/outputs/voice-studio/a.wav",
    durationMs: 1500,
    inputSnapshot: { characterName: "Hero" },
  };
  const onUse = vi.fn(),
    onAudition = vi.fn();
  api.catalog.mockResolvedValue({
    models: [
      { id: "dola-seed-audio", displayName: "Seed", capabilities: { languages: ["th"] } },
    ],
    voices: [
      {
        id: "seed-speaker",
        displayName: "A",
        modelIds: ["seed"],
        languages: ["th"],
      },
    ],
    policy: { stylePresets: { emotion: ["happy"] } },
  });
  api.characters.mockResolvedValue({ items: [character] });
  api.customVoices.mockResolvedValue({ items: [{id:character.voiceId, name:"Saved Seed", savedAt:"today", lifecycleState:"ready", language:"th", modelId:"dola-seed-audio"}] });
  api.document.mockResolvedValue(doc);
  api.saveDocument.mockImplementation(async (d) => ({ ...d, revision: 2 }));
  api.quote.mockResolvedValue({ id: "op", totalCredits: 10 });
  api.generate.mockResolvedValue({ id: "op", status: "queued" });
  api.operation.mockResolvedValue({ id: "op", status: "succeeded", take });
  api.takes.mockResolvedValue({ items: [] });
  api.select.mockResolvedValue({
    ...doc,
    rows: [{ ...doc.rows[0], selectedTakeId: "op" }],
    revision: 3,
  });
  api.saveTake.mockResolvedValue({ ...take, savedAt: "now" });
  const loadWindows=vi.fn(async()=>[{startMs:120,endMs:1650}]);
  function DirectedCue() {
    const [overrides, setOverrides] = useState<CueDelivery>({});
    return (
    <QueryClientProvider client={queryClient}>
      <DubVoice
        projectId="p"
        cueId="c"
        language="th"
        text="สวัสดี"
        speaker="Hero"
        targetMs={2400}
        loadSpeechWindows={loadWindows}
        defaultCharacterId="hero"
        suggestedDelivery={{direction:"A soft greeting."}}
        overrides={overrides} onDeliveryChange={setOverrides}
        binding={{ documentId: "doc", rowId: "row" }}
        onBind={() => {}}
        onUse={onUse}
        onAudition={onAudition}
      />
    </QueryClientProvider>
    );
  }
  render(<DirectedCue />);
  fireEvent.click(await screen.findByText("editPerformance"));
  fireEvent.change(screen.getByLabelText("timing"), { target: { value: timing } });
  if (timing === "full") {
    const duration = screen.getByRole("spinbutton", {name:/fullDuration/});
    expect((duration as HTMLInputElement).value).toBe("0");
    fireEvent.change(duration, {target:{value:"-1"}});
    expect((screen.getByText("generateTake") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(duration, {target:{value:String(seconds)}});
  }
  fireEvent.change(await screen.findByLabelText("emotion"), {
    target: { value: "happy" },
  });
  expect(api.generate).not.toHaveBeenCalled();
  if (creditsEnabled) {
    fireEvent.click(screen.getByText("quote"));
    fireEvent.click(await screen.findByText("generate"));
  } else {
    expect(screen.queryByText("quote")).toBeNull();
    fireEvent.click(screen.getByText("generateTake"));
  }
  await waitFor(() => expect(api.generate).toHaveBeenCalledTimes(1));
  expect(api.quote).toHaveBeenCalledTimes(creditsEnabled ? 1 : 0);
  if (!creditsEnabled) {
    const [, , , operationId, requestId] = api.generate.mock.calls[0];
    expect(operationId).toBe(`speech_${requestId}`);
  }
  expect(api.saveDocument.mock.calls[0][0].rows[0]).toMatchObject({
    targetDurationMs: timing === "full" ? seconds * 1000 || undefined : 2400,
    speechWindows:creditsEnabled ? [{startMs:120,endMs:1650}] : undefined,
    boundaryTimingOnly:timing === "within" || seconds > 0,
    text: "สวัสดี",
    characterPresetId: "hero",
    delivery: { emotion: "happy", direction: "A soft greeting." },
  });
  fireEvent.click(await screen.findByText("listen"));
  expect(loadWindows).toHaveBeenCalledTimes(creditsEnabled ? 1 : 0);
  expect(onAudition).toHaveBeenCalledWith(take);
  fireEvent.click(screen.getByText("use"));
  await waitFor(() =>
    expect(onUse).toHaveBeenCalledWith({
      id: take.id,
      audioUrl: take.audioUrl,
      durationMs: take.durationMs,
    }),
  );
  expect(api.saveTake).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByText("save"));
  await waitFor(() => expect(api.saveTake).toHaveBeenCalledWith("op"));
  expect(api.generate).toHaveBeenCalledTimes(1);
});

it.each(["original", "edited", "timeout"])("handles an interrupted direct operation with %s cue text", async (text) => {
  policy.creditsEnabled = false;
  const requestId = crypto.randomUUID();
  const id = "speech_" + requestId;
  const binding = {documentId:"doc", rowId:"row", characterId:"hero", operationId:id, operationRevision:2};
  const onBind = vi.fn();
  api.catalog.mockResolvedValue({
    models: [{id:"dola-seed-audio", capabilities:{languages:["en"]}}],
    voices: [{id:"speaker", modelIds:["seed"], languages:["en"]}], policy:{},
  });
  api.characters.mockResolvedValue({items:[{id:"hero", name:"Hero", voiceId:"speaker", voiceKind:"custom"}]});
  api.customVoices.mockResolvedValue({items:[{id:"speaker", name:"Saved Seed", savedAt:"today", lifecycleState:"ready", language:"en", modelId:"dola-seed-audio"}]});
  api.document.mockResolvedValue({id:"doc", modelId:"dola-seed-audio", language:"en", revision:2,
    rows:[{id:"row", characterPresetId:"hero", text:"original", delivery:{}, enabled:true}]});
  api.operation.mockRejectedValue(Object.assign(new Error("missing"), {status:404}));
  if (text === "timeout") api.operation.mockResolvedValue({id,status:"reconciliation_required",errorCode:"speech_dub_unconfirmed"});
  api.takes.mockResolvedValue({items:[]});
  const client = new QueryClient({defaultOptions:{queries:{retry:false, gcTime:0}}});
  render(<QueryClientProvider client={client}><DubVoice projectId="p" cueId="c" text={text} language="en" speaker="Hero"
    binding={binding} loadSpeechWindows={async () => [{startMs:250,endMs:750}]} onBind={onBind} onUse={() => {}} onDeliveryChange={() => {}} /></QueryClientProvider>);
  if (text === "timeout") {
    await screen.findByText("takeUnknown");
    expect(screen.queryByText("review")).toBeNull();
    const prototype = HTMLDialogElement.prototype;
    const original = Object.getOwnPropertyDescriptor(prototype,"showModal");
    Object.defineProperty(prototype,"showModal",{configurable:true,value(this:HTMLDialogElement){
      this.open=true;
      this.close=()=>{this.open=false;};
    }});
    try {
      fireEvent.click(screen.getByText("generateTake"));
      await screen.findByText("confirmNewTake");
    } finally {
      if (original) Object.defineProperty(prototype,"showModal",original);
      else Reflect.deleteProperty(prototype,"showModal");
    }
    expect(api.generate).not.toHaveBeenCalled();
    return;
  }
  await screen.findByText("requestMissing");
  expect(api.generate).not.toHaveBeenCalled();
  if (text === "original") {
    fireEvent.click(screen.getByText("retryTake"));
    await waitFor(() => expect(api.generate).toHaveBeenCalledWith("doc", "row", 2, id, requestId));
    expect(api.quote).not.toHaveBeenCalled();
  } else {
    expect(screen.queryByText("retryTake")).toBeNull();
    fireEvent.click(screen.getByText("editTake"));
    await waitFor(() => expect(onBind).toHaveBeenCalledWith({...binding, operationId:undefined, operationRevision:undefined}));
    expect(api.generate).not.toHaveBeenCalled();
  }
});

it("puts the completed take above existing takes and keeps the timeline marker on its own row", async () => {
  const take = (n:number) => ({id:"take"+n, takeNumber:n, durationMs:1000, audioUrl:"/outputs/t"+n+".wav",
    inputSnapshot:{characterName:"Hero"}});
  api.catalog.mockResolvedValue({models:[], voices:[], policy:{}});
  api.characters.mockResolvedValue({items:[]});
  api.customVoices.mockResolvedValue({items:[]});
  api.document.mockResolvedValue({id:"doc", rows:[{id:"row",delivery:{}}]});
  api.takes.mockResolvedValue({items:[take(2),take(1)]});
  api.operation.mockResolvedValue({id:"op",status:"succeeded",take:take(3)});
  const client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
  const view=render(<QueryClientProvider client={client}><DubVoice projectId="p" cueId="c" text="line" language="en" speaker="Hero"
    binding={{documentId:"doc",rowId:"row",operationId:"op"}} usedTakeId="take1"
    onBind={()=>{}} onUse={()=>{}} onDeliveryChange={()=>{}} /></QueryClientProvider>);
  await waitFor(()=>expect(Array.from(view.container.querySelectorAll(".dub-take strong"),node=>node.textContent))
    .toEqual(["Take 3 · ","Take 2 · ","Take 1 · "]));
  expect(screen.getByText("selected").closest(".dub-take")?.querySelector("strong")?.textContent).toBe("Take 1 · ");
  api.mediaBlob.mockResolvedValue(new Blob(["wav"], {type:"audio/wav"}));
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn(() => "blob:test");
    static revokeObjectURL = vi.fn();
  });
  const click = vi.spyOn(HTMLAnchorElement.prototype,"click").mockImplementation(() => {});
  try {
    const more = screen.getAllByRole("button", {name:"takeActions"});
    expect(screen.queryByRole("button", {name:"downloadTake"})).toBeNull();
    expect(screen.getAllByRole("button", {name:"listen"})).toHaveLength(3);
    expect(screen.getAllByRole("button", {name:"use"})).toHaveLength(2);
    fireEvent.click(more[0]);
    expect(more[0].getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(more[1]);
    expect(more[0].getAttribute("aria-expanded")).toBe("false");
    expect(more[1].getAttribute("aria-expanded")).toBe("true");
    const activeTake = within(more[1].closest<HTMLElement>(".dub-take")!);
    expect(activeTake.getByRole("button", {name:"save"})).toBeTruthy();
    expect(activeTake.getByRole("button", {name:"deleteTake"})).toBeTruthy();
    fireEvent.click(activeTake.getByRole("button", {name:"downloadTake"}));
    await waitFor(()=>expect(click).toHaveBeenCalledOnce());
    expect(api.mediaBlob).toHaveBeenCalledWith("/outputs/t2.wav");
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe("dub-en-0ms-take-2.wav");
    fireEvent.click(more[2]);
    expect(within(more[2].closest<HTMLElement>(".dub-take")!)
      .getByRole<HTMLButtonElement>("button", {name:"deleteTake"}).disabled).toBe(true);
    fireEvent.click(more[2]);
    expect(screen.queryByRole("button", {name:"downloadTake"})).toBeNull();
  } finally {
    click.mockRestore();
    vi.unstubAllGlobals();
  }
});

it("stops and detaches the private preview when the inspector closes", async () => {
  const pause = vi
    .spyOn(HTMLMediaElement.prototype, "pause")
    .mockImplementation(() => {});
  const load = vi
    .spyOn(HTMLMediaElement.prototype, "load")
    .mockImplementation(() => {});
  privateMedia.url = "blob:fixture-private-take";
  try {
    api.catalog.mockResolvedValue({ models: [], voices: [], policy: {} });
    api.characters.mockResolvedValue({ items: [] });
    api.customVoices.mockResolvedValue({ items: [] });
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    const view = render(
      <QueryClientProvider client={client}>
        <DubVoice
          projectId="p"
          cueId="c"
          language="th"
          text="line"
          speaker="A"
          onDeliveryChange={() => {}}
          onBind={() => {}}
          onUse={() => {}}
        />
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(view.container.querySelector("audio")?.getAttribute("src")).toBe(
        privateMedia.url,
      ),
    );
    const player = view.container.querySelector("audio")!;
    view.unmount();
    expect(pause).toHaveBeenCalled();
    expect(player.hasAttribute("src")).toBe(false);
    expect(load).toHaveBeenCalled();
  } finally {
    privateMedia.url = "";
    pause.mockRestore();
    load.mockRestore();
  }
});
