import policy from "../../config/voice-studio/speech-loudness.json" with { type: "json" };

export function loudnessSettings(value, invalid) {
  if (typeof value?.enabled !== "boolean" || !Array.isArray(value.skipped) ||
      value.skipped.length > 5000 || value.skipped.some(id => typeof id !== "string" || !id || id.length > 160))
    throw invalid();
  return { enabled: value.enabled, skipped: [...new Set(value.skipped)] };
}

export function shouldLevel(settings, id) {
  return !!settings?.enabled && !settings.skipped.includes(id);
}

// BS.1770 K-weighting, with coefficients derived for the take's sample rate.
function stage(rate, shelf) {
  const k = Math.tan(Math.PI * (shelf ? 1681.97445 : 38.13547) / rate);
  const q = k / (shelf ? 0.707175 : 0.500327);
  const d = 1 + q + k*k;
  const h = 10 ** (3.99984 / 20);
  const b = h ** 0.499666 * q;
  const b0 = shelf ? (h + b + k*k) / d : 1;
  const b1 = shelf ? 2 * (k*k - h) / d : -2;
  const b2 = shelf ? (h - b + k*k) / d : 1;
  const a1 = 2 * (k*k - 1) / d, a2 = (1 - q + k*k) / d;
  let z1 = 0, z2 = 0;
  return x => {
    const y = b0*x + z1;
    z1 = b1*x - a1*y + z2;
    z2 = b2*x - a2*y;
    return y;
  };
}

// Canonical mono PCM16. Short blocks exclude pauses from the speech estimate.
export function measureSpeech(bytes) {
  const fallback = {gain:1, review:true};
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12 || view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57415645) return fallback;
  let rate = 0, start = 0, end = 0;
  for (let i=12; i+8<=bytes.length;) {
    const tag=view.getUint32(i), size=view.getUint32(i+4,true);
    i+=8;
    if (i+size>bytes.length) return fallback;
    if (tag===0x666d7420) {
      if (size<16 || view.getUint16(i,true)!==1 || view.getUint16(i+2,true)!==1 || view.getUint16(i+14,true)!==16) return fallback;
      rate=view.getUint32(i+4,true);
    }
    if (tag===0x64617461) {
      if (start || size%2) return fallback;
      start=i;
      end=i+size;
    }
    i+=size+size%2;
  }
  if (!start || rate<8000 || rate>192000) return fallback;
  const shelf=stage(rate,true), highPass=stage(rate,false);
  const block=Math.round(rate/10), powers=[];
  let peak=0, power=0, count=0;
  for (let i=start; i<end; i+=2) {
    const x=view.getInt16(i,true)/32768;
    peak=Math.max(peak,Math.abs(x));
    power+=highPass(shelf(x))**2;
    if (++count===block) {
      if (power/block>1e-7) powers.push(power/block);
      power=count=0;
    }
  }
  const mean = values => values.reduce((sum,x)=>sum+x,0)/values.length;
  const gate=Math.max(mean(powers)/10,10**((policy.minLufs+0.691)/10));
  const active=powers.filter(p=>p>=gate);
  if (!active.length || active.length*100<policy.minActiveMs) return {...fallback,start,end,peak};
  const lufs=-0.691+10*Math.log10(mean(active));
  const db=Math.max(-policy.maxReductionDb,Math.min(policy.maxBoostDb,policy.targetLufs-lufs));
  return {gain:Math.min(10**(db/20),10**(policy.peakDb/20)/peak),review:false,lufs,start,end,peak};
}

export function levelSpeech(bytes, manual=1, skip=false) {
  const result=measureSpeech(bytes);
  if (!result.peak || ((skip || result.review) && manual===1)) return bytes;
  const copy=new Uint8Array(bytes);
  const view=new DataView(copy.buffer);
  const gain=Math.min((skip ? 1 : result.gain)*manual,0.98/result.peak);
  for (let i=result.start; i<result.end; i+=2)
    view.setInt16(i,Math.round(view.getInt16(i,true)*gain),true);
  return copy;
}
