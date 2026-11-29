// These choices belong to the writing workspace. They are not generation settings.
export const productionPlanSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['importance', 'reason', 'kind', 'model', 'modelReason', 'establishingSuggestion'],
  properties: {
    importance: {type: 'string', enum: ['key', 'supporting']},
    reason: {type: 'string', maxLength: 1000},
    kind: {type: 'string', enum: ['establishing', 'narrative', 'emotional', 'fight', 'effects']},
    model: {type: 'string', enum: ['standard', 'seedance-2.5']},
    modelReason: {type: 'string', maxLength: 1000},
    establishingSuggestion: {type: 'string', maxLength: 1000}
  }
};

export function productionPlanFields(value) {
  if (value === undefined) return {};
  const plan = {};
  for (const [key, rule] of Object.entries(productionPlanSchema.properties)) {
    const field = value?.[key];
    if (typeof field !== 'string' || (rule.enum && !rule.enum.includes(field))
      || (rule.maxLength && field.length > rule.maxLength)) {
      throw Object.assign(new Error('Invalid cinematic production plan.'), {code: 'cinematic_production_plan_invalid', statusCode: 400});
    }
    plan[key] = field.trim();
  }
  return {productionPlan: plan};
}

export function planFromSavedShot(shot) {
  const purpose = String(shot.purpose || shot.visibleMoment || shot.subjectAction || shot.title || '').trim();
  const kinds = [
    ['fight', /ต่อสู้|ประลอง|fight|combat/i],
    ['effects', /เอฟเฟกต์|อภินิหาร|visual effects|vfx/i],
    ['emotional', /อารมณ์หลัก|สะเทือนใจ|emotional/i],
    ['establishing', /เปิดฉาก|แนะนำสถานที่|establishing/i]
  ];
  const evidence = [shot.purpose, shot.visibleMoment, shot.subjectAction, shot.title].filter(Boolean).join('\n');
  const kind = kinds.find(([, matches]) => matches.test(evidence))?.[0] || 'narrative';
  const premium = ['fight', 'effects', 'emotional'].includes(kind);
  return {
    importance: /ช็อตเสริม|ซีนเสริม|supporting shot|optional shot/i.test(evidence) ? 'supporting' : 'key',
    reason: purpose.slice(0, 1000), kind,
    model: premium ? 'seedance-2.5' : 'standard',
    modelReason: premium ? 'เน้นรายละเอียดการแสดงหรือเหตุการณ์พิเศษ' : 'ใช้รุ่นมาตรฐานสำหรับการเล่าเหตุการณ์ตามบท',
    establishingSuggestion: ''
  };
}
