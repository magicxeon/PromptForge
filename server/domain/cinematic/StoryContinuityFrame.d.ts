export function continuityFrameDetail(shot:{shotDocument?:string|null}):string;
export function previousStoryShot<T extends {id:string;orderKey:number},S extends {id:string;orderKey:number;shots:T[]}>(project:{scenes:S[]},scene:S,shot:T):{scene:S;shot:S["shots"][number]}|null;
export function withoutFrameAdvice(document:string):string;
