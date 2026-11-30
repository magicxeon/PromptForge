import {useTranslation} from "react-i18next";
import {emptyDraft, outputStorageKey, type ImageReference} from "../playground/state/imageDraft";
import {StoryLooksheetDialog} from "./StoryLooksheetDialog";

const referenceRoles:Partial<Record<string,ImageReference["role"]>>={
  character:"character_reference", location:"style_reference", continuity:"pose_reference"
};
export function supportsOpeningFrameReference(role:string) {
  return Object.hasOwn(referenceRoles,role);
}

type Props = {
  projectId:string; sceneId:string; shotId:string; shotTitle:string; prompt:string;
  sourceFingerprint:string; aspectRatio:string;
  references:readonly {assetId:string; role:string; name:string; imageUrl?:string|null}[];
  currentImageUrl?:string; close:()=>void; save:(jobId:string)=>Promise<boolean>;
};

export function OpeningFrameGenerator({projectId,sceneId,shotId,shotTitle,prompt,sourceFingerprint,
  aspectRatio,references,currentImageUrl,close,save}:Props) {
  const {t}=useTranslation("story");
  const inputs=references.map((item):ImageReference=>{
    const role=referenceRoles[item.role]!;
    let storageKey:string|undefined;
    try {storageKey=outputStorageKey(item.imageUrl ?? "");} catch { /* Display the missing input in its original position. */ }
    return {id:item.assetId,role,name:item.name,storageKey,status:storageKey?"ready":"reselect"};
  });
  return <StoryLooksheetDialog name={shotTitle} title={t("openingFrame.title",{name:shotTitle})}
    reference={currentImageUrl ? {imageUrl:currentImageUrl} : undefined} close={close}
    session={{scope:JSON.stringify(["opening-frame",projectId,sceneId,shotId,sourceFingerprint]),
      sourceVersion:sourceFingerprint,openingFrame:true,
      initialDraft:{...emptyDraft,ratio:aspectRatio,prompt,references:inputs}}}
    save={async (_,jobId)=>Boolean(jobId) && save(jobId!)}/>;
}
