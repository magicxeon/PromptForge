import { dubError } from "../../repositories/dub-sub/DubProjectRepository.js";

function check(valid) {
  if (!valid) throw dubError("dub_invalid_input");
}
function text(value) {
  check(typeof value === "string" && value.trim() && value.length <= 160);
  return value.trim();
}
function unique(rows, limit, key) {
  check(Array.isArray(rows) && rows.length <= limit && rows.every(r => r != null));
  check(new Set(rows.map(key)).size === rows.length);
  return rows;
}

export async function seriesSettings(repo, studio, actor, body, verify) {
  const records = new Map((await repo.activeRecords(actor)).map(p => [p.id,p]));
  const voices = await studio.dubVoiceIndex(actor, "voices");
  if (!body) {
    const state = await repo.series(actor);
    for (const group of state.groups) {
      group.projects = group.projects.filter(p => records.has(p.id));
      group.voices = group.voices.filter(id => voices.has(id));
      for (const member of group.cast)
        member.defaults = member.defaults.filter(d => voices.get(d.id) === d.language);
    }
    return state;
  }
  const assigned = new Set();
  const groups = unique(body.groups, 500, g => text(g.name)).map(g => {
    const name = text(g.name);
    check(name !== "-");
    const cast = unique(g.cast, 500, c => text(c.name)).map(c => ({
      name:text(c.name),
      defaults:unique(c.defaults, 50, d => d.language).map(d => {
        check(voices.has(d.id) && voices.get(d.id) === text(d.language));
        return {id:d.id,language:d.language};
      }),
    }));
    const projects = unique(g.projects, 500, p => p.id).map(p => {
      const project = records.get(p.id);
      check(project && !assigned.has(p.id) && Number.isInteger(p.episode) && p.episode >= 0 && p.episode <= 99999);
      assigned.add(p.id);
      const links = unique(p.links, 500, l => text(l.speaker)).map(l => {
        check(cast.some(c => c.name === l.character));
        return {speaker:text(l.speaker), character:l.character};
      });
      return {id:p.id,episode:p.episode,links};
    });
    const ids = unique(g.voices, 1000, id => id);
    check(ids.every(id => voices.has(id)));
    return {name,projects,cast,voices:ids};
  });
  return repo.series(actor, async state => {
    if (state.version !== body.version) throw dubError("dub_revision_conflict",409);
    await verify?.();
    state.groups = groups;
    state.version++;
    return state;
  });
}

export async function timelineHistory(repo, studio, actor) {
  const records = await repo.activeRecords(actor);
  const takes = await studio.dubVoiceIndex(actor, "takes");
  const uses = new Map();
  for (const project of records) {
    for (const cue of project.cues || []) {
      for (const [language,take] of Object.entries(cue.takes || {})) {
        const voice = takes.get(take?.id);
        if (!voice || !cue.speaker) continue;
        const key = JSON.stringify([project.id,cue.speaker,language,voice]);
        if (!uses.has(key)) uses.set(key, {
          project:project.id, title:project.name, speaker:cue.speaker,
          name:project.speakerProfiles?.[cue.speaker]?.name || cue.speaker,
          language, voice, count:0,
        });
        uses.get(key).count++;
      }
    }
  }
  return [...uses.values()];
}
