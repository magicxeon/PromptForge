// Only numbers explicitly identified as seconds are clock positions. Counts,
// lens lengths and other creative details remain ordinary free-form direction.
export function isValidRevisionTiming(instruction, durationSeconds) {
  const number = '(-?\\d+(?:\\.\\d+)?)';
  const range = '(?:\\s*(?:[-–—]|to|ถึง)\\s*' + number + ')?';
  const prefix = new RegExp('(?:วินาที(?:ที่)?|seconds?\\b)\\s*' + number + range, 'giu');
  const suffix = new RegExp('(?<![\\d.])' + number + range + '\\s*(?:วินาที|s(?:ec(?:ond)?s?)?\\b)', 'giu');
  return [prefix, suffix].every(pattern => Array.from(instruction.matchAll(pattern)).every(match => {
    const start = Number(match[1]);
    const end = match[2] === undefined ? start : Number(match[2]);
    return start >= 0 && start <= end && end <= durationSeconds;
  }));
}
