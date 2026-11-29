const frameLine = /^\s*(?:ภาพต่อเนื่องจากช็อตก่อน|Previous shot reference frame)\s*[:：]\s*(.+)$/im;

export function continuityFrameDetail(shot) {
  return shot?.shotDocument?.match(frameLine)?.[1]?.trim() || '';
}

export function withoutFrameAdvice(document) {
  return document.replace(frameLine, '');
}

export function previousStoryShot(project, scene, shot) {
  const scenes = [...(project.scenes || [])].sort((a,b)=>a.orderKey-b.orderKey);
  const ordered = [...(scene.shots || [])].sort((a,b)=>a.orderKey-b.orderKey);
  const index = ordered.findIndex(item=>item.id===shot.id);
  if (index > 0) return {scene,shot:ordered[index-1]};
  const prior = scenes[scenes.findIndex(item=>item.id===scene.id)-1];
  const last = prior && [...(prior.shots || [])].sort((a,b)=>b.orderKey-a.orderKey)[0];
  return index===0 && last ? {scene:prior,shot:last} : null;
}
