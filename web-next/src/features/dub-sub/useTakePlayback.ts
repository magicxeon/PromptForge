import { useEffect, useRef } from "react";
import { useQueries } from "@tanstack/react-query";
import { shouldLevel } from "../../../../server/domain/voice-studio/speechLoudness.js";
import { reading } from "./Loudness";
import { speakerGain } from "./SpeakerMixer";
import type { Cue, Project } from "./projectApi";
type Take = Cue["takes"][string];
type Player = {
  audio: HTMLAudioElement;
  source?: MediaElementAudioSourceNode;
  gain?: GainNode;
  limited?: boolean;
};
function dispose(player: Player) {
  player.audio.pause();
  player.audio.removeAttribute("src");
  player.audio.load();
  player.source?.disconnect();
  player.gain?.disconnect();
}
export function useTakePlayback(
  cues: Cue[],
  language: string,
  timeMs: number,
  playing: boolean,
  volume: number,
  mixer: Project["mixer"],
  audition: (Take & { cueId: string }) | null,
  mutedSpeakers?: ReadonlySet<string>,
  loudness?: Project["loudness"],
  scope = "",
) {
  const upcoming = new Map<string,Take>();
  if (loudness?.enabled) for (const cue of cues) {
    const take = audition ? (audition.cueId===cue.id ? audition : null) : cue.takes[language];
    const elapsed = timeMs - cue.startMs - (cue.offsetMs || 0);
    if (take && elapsed >= -2000 && elapsed < take.durationMs && shouldLevel(loudness,take.id))
      upcoming.set(take.id,take);
  }
  const takes = [...upcoming.values()];
  const results = useQueries({queries:takes.map(take=>reading(scope,take))});
  const gains = new Map(takes.map((take,i)=>[take.id, results[i].data?.gain ?? 1]));
  const ceiling = useRef<DynamicsCompressorNode | null>(null);
  const players = useRef(new Map<string, Player>()),
    context = useRef<AudioContext | null>(null);
  useEffect(() => {
    const entries = players.current;
    return () => {
      for (const player of entries.values()) dispose(player);
      entries.clear();
      if (context.current) void context.current.close().catch(() => {});
      context.current = null;
      ceiling.current = null;
    };
  }, []);
  useEffect(() => {
    const needed = new Set<string>();
    for (const cue of cues) {
      if (audition && audition.cueId!==cue.id) continue;
      const take = audition?.cueId === cue.id ? audition : cue.takes[language];
      if (!take) continue;
      const elapsed = timeMs - cue.startMs - (cue.offsetMs || 0);
      if (elapsed < 0 || elapsed >= take.durationMs || volume === 0) continue;
      const key = cue.id + "/" + take.id;
      needed.add(key);
      let player = players.current.get(key);
      if (!player) {
        const audio = new Audio(take.audioUrl);
        player = { audio };
        players.current.set(key, player);
      }
      if (playing && !player.gain && typeof AudioContext !== "undefined") {
        context.current ??= new AudioContext();
        const ctx = context.current;
        player.source = ctx.createMediaElementSource(player.audio);
        player.gain = ctx.createGain();
        player.source.connect(player.gain);
        if (ctx.state === "suspended") void ctx.resume().catch(() => {});
      }
      if (player.gain && context.current && player.limited !== !!loudness?.enabled) {
        const ctx=context.current;
        if (!ceiling.current && loudness?.enabled) {
          const node = ctx.createDynamicsCompressor();
          node.threshold.value = -1;
          node.knee.value = 0;
          node.ratio.value = 20;
          node.attack.value = 0;
          node.release.value = 0.05;
          node.connect(ctx.destination);
          ceiling.current = node;
        }
        player.limited=!!loudness?.enabled;
        player.gain.disconnect();
        player.gain.connect(player.limited && ceiling.current || ctx.destination);
      }
      const gain =
        volume *
        (gains.get(take.id) ?? 1) *
        (cue.gain ?? 1) *
        speakerGain(mixer[language] || {}, cue.speaker || "");
      player.audio.muted = mutedSpeakers?.has(cue.speaker || "") ?? false;
      const previewGain = player.audio.muted ? 0 : gain;
      if (player.gain) player.gain.gain.value = previewGain;
      else player.audio.volume = Math.min(1, previewGain);
      if (Math.abs(player.audio.currentTime - elapsed / 1000) > 0.12)
        player.audio.currentTime = elapsed / 1000;
      if (playing && player.audio.paused)
        void player.audio.play().catch(() => {});
      if (!playing) player.audio.pause();
    }
    for (const [id, player] of players.current)
      if (!needed.has(id)) {
        dispose(player);
        players.current.delete(id);
      }
  }, [cues, language, timeMs, playing, volume, mixer, audition, mutedSpeakers, gains, loudness]);
}
