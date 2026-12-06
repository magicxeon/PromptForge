import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { PostProcessingServiceClient } from "../../providers/PostProcessingServiceClient.js";
import { dubError } from "../../repositories/dub-sub/DubProjectRepository.js";
import { mediaCommand, videoInput } from "./DubMediaService.js";
import { sceneTranscriptionPolicy, SceneTranscriptionService } from "../generation/SceneTranscriptionService.js";
import { languages, normalizeCues, normalizeDelivery } from "./projectFields.js";
import { bytesPerMs, chunkWav, mergeSceneParts, planSceneChunks, sceneSpeechIntervals } from "./sceneSpeechChunks.js";

const run = promisify(execFile);
function suggestedDelivery(value) {
  try {
    const result = normalizeDelivery(value);
    if (result.emotion && result.pace && result.intensity && typeof result.direction === "string" && result.direction.length <= 200)
      return result;
  } catch { /* Map invalid provider data to the scene response error. */ }
  throw Object.assign(dubError("dub_scene_invalid_response", 502), { reason: "invalid_delivery" });
}
const ocrLanguages = {
  th: "tha",
  zh: "chi_sim",
  "zh-CN": "chi_sim",
  "zh-TW": "chi_tra",
  en: "eng",
};

// Fresh transcription has new IDs. Transfer actor direction only across unambiguous cue matches.
function retainDeliveryOverrides(rows, previous) {
  const matches = new Map();
  for (const old of previous) {
    if (!old.deliveryOverrides) continue;
    const candidates = rows.filter(row => {
      const overlap = Math.min(row.endMs, old.endMs) - Math.max(row.startMs, old.startMs);
      return overlap > 0 && (row.text.trim() === old.text.trim() ||
        overlap >= 0.8 * Math.max(row.endMs - row.startMs, old.endMs - old.startMs));
    });
    if (candidates.length === 1) {
      const next = candidates[0];
      matches.set(next, matches.has(next) ? null : old.deliveryOverrides);
    }
  }
  for (const [row, overrides] of matches) if (overrides) row.deliveryOverrides = overrides;
}

export class DubLanguageService {
  constructor({
    postProcessing = new PostProcessingServiceClient(),
    sceneGeneration = new SceneTranscriptionService(),
  } = {}) {
    this.postProcessing = postProcessing;
    this.sceneGeneration = sceneGeneration;
  }

  async transcribeScene(project, source, targetLanguage, beforeDispatch, hooks = {}) {
    const policy = sceneTranscriptionPolicy;
    const {targetMs, maxMs, paddingMs, concurrency, skipPauseMs, maxParts} = policy.chunking;
    if (![targetMs, maxMs, paddingMs, concurrency, skipPauseMs, maxParts].every(Number.isSafeInteger) ||
        paddingMs < 0 || targetMs < 1 || maxMs - 2 * paddingMs < targetMs || skipPauseMs < 1 ||
        maxParts < 1 || maxParts > 50 || concurrency < 1 || concurrency > 2) throw dubError("dub_scene_provider_unavailable", 503);
    const offsetMs = hooks.range?.startMs ?? 0;
    const durationMs = (hooks.range?.endMs ?? project.durationMs) - offsetMs;
    if (!(durationMs > 0 && durationMs <= policy.maxDurationMs)) throw dubError("dub_scene_audio_limit", 413);
    const filters = ["aresample=16000:async=1:first_pts=0"];
    if (hooks.range) filters.push(`atrim=start_sample=${offsetMs * 16}:end_sample=${hooks.range.endMs * 16}`, "asetpts=PTS-STARTPTS");
    const { stdout: pcm } = await mediaCommand([
      ...videoInput(source), "-map", "0:a:0", "-vn", "-sn", "-dn", "-t", String(durationMs / 1000),
      "-ac", "1", "-af", filters.join(","), "-c:a", "pcm_s16le", "-f", "s16le", "pipe:1",
    ], { encoding: "buffer", timeout: policy.timeoutMs, maxBuffer: policy.maxDurationMs * bytesPerMs });
    if (!pcm.length && hooks.range) throw dubError("dub_no_speech", 422);
    if (!pcm.length) throw dubError("dub_scene_audio_limit", 413);
    const chunks = durationMs <= policy.chunking.maxMs
      ? [{startMs:0, endMs:durationMs}]
      : planSceneChunks(await sceneSpeechIntervals(pcm), durationMs, policy.chunking);
    if (chunks.length > maxParts) throw dubError("dub_scene_audio_limit", 413);
    await hooks.onPlan?.(chunks.length);
    if (!chunks.length) throw dubError("dub_no_speech", 422);
    const knownSpeakers = Object.entries(project.speakerProfiles || {}).map(([speaker, profile]) =>
      ({speaker, name:profile.name, style:profile.style}));
    const parts = new Array(chunks.length);
    let next = 0, failure;
    const worker = async () => {
      while (!failure && next < chunks.length) {
        const index = next++;
        const {startMs, endMs} = chunks[index];
        const cached = hooks.cachedParts?.[index];
        if (cached && cached.startMs === offsetMs + startMs && cached.endMs === offsetMs + endMs) {
          parts[index] = cached;
          continue;
        }
        try {
          const wav = chunkWav(pcm, startMs, endMs);
          if (wav.length > policy.maxAudioBytes) throw dubError("dub_scene_audio_limit", 413);
          const actor = await beforeDispatch(index);
          if (failure) return;
          const data = await this.sceneGeneration.transcribe(actor, wav, {
            sourceLanguage: project.sourceLanguage, targetLanguage, durationMs: endMs - startMs,
            storyContext: project.storyContext || "", languageStyle: project.languageStyle || "",
            ...(knownSpeakers.length > 0 && {knownSpeakers}),
          });
          const part = await this.scenePart(project, targetLanguage, data, offsetMs + startMs, offsetMs + endMs);
          if (hooks.range || chunks.length > 1) {
            for (const cue of part.cues) {
              // Numbered speaker IDs assigned inside one request have no cross-part identity.
              if (!Object.hasOwn(project.speakerProfiles || {}, cue.speaker) &&
                  /^(?:speaker|voice|person|พูด|ผู้พูด|เสียง|说话人|说话者|說話人|說話者)[\s#:_-]*(?:[\dA-Z]+|[一二三四五六七八九十]+)$/iu.test(cue.speaker))
                cue.speaker = "";
            }
          }
          // The provider has completed. A lost checkpoint must block re-dispatch, even
          // when a different worker concurrently returns an ordinary rejection.
          try {
            await hooks.onPart?.(index, part);
          } catch {
            throw dubError("dub_scene_outcome_unknown", 502);
          }
          parts[index] = part;
        } catch (error) {
          if (!failure || error.code === "dub_scene_outcome_unknown") failure = error;
        }
      }
    };
    await Promise.all(Array.from({length:Math.min(parts.length, policy.chunking.concurrency)}, worker));
    if (failure) throw failure;
    const cues = mergeSceneParts(parts);
    if (!cues.length) throw dubError("dub_no_speech", 422);
    if (cues.length > policy.maxCues) throw Object.assign(dubError("dub_scene_invalid_response", 502), {reason:"invalid_language_or_cue_list"});
    retainDeliveryOverrides(cues, project.cues || []);
    const result = {cues, language:parts.find(part => part.cues.length).language,
      ...(hooks.range && {range:hooks.range})};
    if (Buffer.byteLength(JSON.stringify(result)) > policy.maxPreviewBytes)
      throw Object.assign(dubError("dub_scene_invalid_response", 502), { reason: "preview_size_limit" });
    return result;
  }

  async scenePart(project, targetLanguage, data, startMs, endMs) {
    const policy = sceneTranscriptionPolicy;
    if (!data || typeof data.language !== "string" || !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/.test(data.language) ||
        !Array.isArray(data.cues) || data.cues.length > policy.maxCues ||
        (project.sourceLanguage !== "auto" && data.language.split("-")[0] !== project.sourceLanguage.split("-")[0]))
      throw Object.assign(dubError("dub_scene_invalid_response", 502), { reason: "invalid_language_or_cue_list" });
    const detected = languages.includes(data.language) ? data.language : data.language.split("-")[0];
    if (project.sourceLanguage === "auto" && !languages.includes(detected))
      throw dubError("dub_scene_language_unsupported", 422);
    const rows = data.cues.map(cue => {
      if (!cue || typeof cue.original !== "string" || !cue.original.trim() ||
          typeof cue.translation !== "string" || !cue.translation.trim() || typeof cue.speaker !== "string" ||
          !Number.isInteger(cue.startMs))
        throw Object.assign(dubError("dub_scene_invalid_response", 502), { reason: "invalid_cue_fields" });
      return { id: randomUUID(), startMs: cue.startMs, endMs: cue.endMs, text: cue.original.trim(), sourceOrigin: "gemini",
        speaker: cue.speaker.trim(), translations: { [targetLanguage]: cue.translation.trim() },
        ...(cue.speakerVoiceType ? {speakerVoiceType:cue.speakerVoiceType} : {}),
        suggestedDelivery: { [targetLanguage]: suggestedDelivery(cue.delivery) },
        translationOrigins: { [targetLanguage]: "gemini" } };
    });
    const cues = await normalizeCues(rows, {...project, durationMs:endMs-startMs}).catch(error => {
      throw Object.assign(dubError("dub_scene_invalid_response", 502), {
        reason: error.code === "dub_invalid_timing" ? "cue_outside_timeline" : "invalid_cue_fields",
      });
    });
    for (const cue of cues) {
      cue.startMs += startMs;
      cue.endMs += startMs;
    }
    const result = { startMs, endMs, cues, language: project.sourceLanguage === "auto" ? detected : project.sourceLanguage };
    if (Buffer.byteLength(JSON.stringify(result)) > policy.maxPreviewBytes)
      throw Object.assign(dubError("dub_scene_invalid_response", 502), { reason: "preview_size_limit" });
    return result;
  }

  async localRequest(route, body, code) {
    const client = this.postProcessing;
    try {
      const response = await client.fetchWithRetry(
        client.endpoint.replace(/\/$/, "") + route,
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(120000),
          headers: {
            "Content-Type": "application/json",
            ...(client.token
              ? { "X-Post-Processing-Token": client.token }
              : {}),
          },
          body: JSON.stringify(body),
        },
        1,
      );
      if (!response.ok) throw new Error();
      return await response.json();
    } catch {
      throw dubError(code, 503);
    }
  }

  translationContext(project, language, overwrite, cueIds) {
    if (!project.cues.length) throw dubError("dub_no_cues", 422);
    const selected = cueIds ? new Set(cueIds) : null;
    if (selected) {
      const available = new Set(project.cues.map(cue => cue.id));
      if ([...selected].some(id => !available.has(id))) throw dubError("dub_cue_missing", 422);
    }
    const cues = project.cues.filter(cue => (!selected || selected.has(cue.id)) && cue.text.trim() &&
      (overwrite || !cue.translations?.[language]?.trim())).map(({ id, text }) => ({ id, text }));
    const context = { sourceLanguage: project.detectedLanguage || project.sourceLanguage, targetLanguage: language,
      storyContext: project.storyContext || "", languageStyle: project.languageStyle || "", cues };
    if (cues.length > sceneTranscriptionPolicy.maxCues ||
        Buffer.byteLength(JSON.stringify(context)) > sceneTranscriptionPolicy.maxPreviewBytes)
      throw dubError("dub_translation_limit", 413);
    return context;
  }

  async translate(context, beforeDispatch) {
    const actor = await beforeDispatch();
    const output = await this.sceneGeneration.translate(actor, context);
    const expected = new Set(context.cues.map(cue => cue.id));
    if (!Array.isArray(output?.cues) || output.cues.length !== expected.size ||
        Buffer.byteLength(JSON.stringify(output.cues)) > sceneTranscriptionPolicy.maxPreviewBytes)
      throw dubError("dub_scene_invalid_response", 502);
    return output.cues.map(row => {
      if (!row || !expected.delete(row.id) || typeof row.translation !== "string" ||
          !row.translation.trim() || row.translation.length > 4000 || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(row.translation))
        throw dubError("dub_scene_invalid_response", 502);
      return { id: row.id, translation: row.translation.trim(), delivery: suggestedDelivery(row.delivery) };
    });
  }

  // OCR produces a review candidate. It never overwrites an edited transcript.
  async scan(project, directory, language) {
    const languagePack = ocrLanguages[language];
    if (!languagePack) throw dubError("dub_ocr_language_required", 422);
    const command = process.env.TESSERACT_PATH;
    const options = {
      windowsHide: true,
      timeout: 120000,
      maxBuffer: 4 * 1024 * 1024,
    };
    if (command)
      try {
        const { stdout } = await run(command, ["--list-langs"], options);
        if (!stdout.split(/\s+/).includes(languagePack)) throw new Error();
      } catch {
        throw dubError("dub_ocr_unavailable", 503);
      }
    const temp = await fs.mkdtemp(path.join(directory, "ocr-"));
    const cues = [];
    let previous;
    try {
      for (let offset = 0; offset < project.durationMs; offset += 15000) {
        const filter =
          "fps=2,crop=iw:ih*0.40:0:ih*0.60,scale=960:640:force_original_aspect_ratio=decrease,format=gray";
        await mediaCommand(
          [
            "-ss",
            String(offset / 1000),
            ...videoInput(path.join(directory, project.media.folder, "media")),
            "-t",
            "15",
            "-vf",
            filter,
            "-frames:v",
            "30",
            "page-%03d.png",
          ],
          { cwd: temp },
        );
        const frames = (await fs.readdir(temp))
          .filter((name) => /^page-\d+\.png$/.test(name))
          .sort();
        if (!frames.length) continue;
        let pages = [];
        if (command) {
          await fs.writeFile(
            path.join(temp, "pages.txt"),
            frames.join("\n") + "\n",
            "utf8",
          );
          try {
            const { stdout } = await run(
              command,
              ["pages.txt", "stdout", "-l", languagePack, "--psm", "6"],
              { ...options, cwd: temp },
            );
            pages = stdout.split("\f");
          } catch {
            throw dubError("dub_ocr_failed", 503);
          }
        } else {
          for (let start = 0; start < frames.length; start += 6) {
            const group = frames.slice(start, start + 6);
            const encoded = await Promise.all(
              group.map((name) => fs.readFile(path.join(temp, name), "base64")),
            );
            const result = await this.localRequest(
              "/v1/audio/subtitle-ocr",
              { language, frames: encoded },
              "dub_ocr_unavailable",
            );
            if (
              !Array.isArray(result.texts) ||
              result.texts.length !== group.length ||
              result.texts.some((t) => typeof t !== "string")
            )
              throw dubError("dub_ocr_failed", 503);
            pages.push(...result.texts);
          }
        }
        frames.forEach((name, index) => {
          const text = (pages[index] || "")
            .trim()
            .replace(/\s+/g, " ")
            .slice(0, 4000);
          if (!text) {
            previous = null;
            return;
          }
          const startMs = offset + index * 500;
          const endMs = Math.min(project.durationMs, startMs + 500);
          if (endMs <= startMs) return;
          if (previous?.text === text && previous.endMs === startMs)
            previous.endMs = endMs;
          else {
            previous = {
              id: randomUUID(),
              startMs,
              endMs,
              text,
              translations: {},
              speaker: "",
            };
            cues.push(previous);
          }
        });
        await Promise.all(
          frames.map((name) => fs.unlink(path.join(temp, name))),
        );
        if (cues.length > 3000) throw dubError("dub_cue_limit", 422);
      }
    } finally {
      await fs.rm(temp, { recursive: true, force: true });
    }
    if (!cues.length) throw dubError("dub_no_subtitles_detected", 422);
    return { cues, language };
  }
}
