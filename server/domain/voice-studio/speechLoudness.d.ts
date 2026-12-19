export type Loudness = {enabled:boolean; skipped:string[]};
export function shouldLevel(settings:Loudness | undefined,id:string):boolean;
export function measureSpeech(bytes:Uint8Array):{gain:number;review:boolean};
export function levelSpeech(bytes:Uint8Array<ArrayBuffer>,manual?:number,skip?:boolean):Uint8Array<ArrayBuffer>;
