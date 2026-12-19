// @vitest-environment jsdom
import { render, fireEvent, screen, cleanup } from "@testing-library/react";
import { expect, it, vi, afterEach } from "vitest";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { CastLink, useSeries, VoiceGroups } from "./Series";
import { apiRequest } from "../../lib/canonical";
vi.mock("../../lib/canonical",()=>({apiRequest:vi.fn(),useActor:()=>({identityScope:"one"})}));
vi.mock("react-i18next",()=>({useTranslation:()=>({t:(key:string)=>key})}));
afterEach(cleanup);
it("only suggests a voice after linking, previews separately and saves series order independently",async()=>{
  const choose=vi.fn(), preview=vi.fn();
  const settings={version:0,groups:[{name:"Show",voices:["v","hidden","other"],cast:[{name:"Lead",defaults:[]}],projects:[
    {id:"one",episode:1,links:[{speaker:"s",character:"Lead"}]},{id:"two",episode:2,links:[]}
  ]}]};
  const uses=["th","en"].map(language=>({language,voice:language==="th"?"v":"other",name:"Lead",title:"First",speaker:"s",count:2,project:"one"}));
  const request=vi.mocked(apiRequest);
  request.mockImplementation(async (url,options)=>url.endsWith("history")?uses:options?.body||settings);
  function Panel(){
    const store=useSeries(true);
    return <><CastLink store={store} project="two" speaker="a" name="Lead" language="th" current="other" voices={[{id:"v",name:"Example"},{id:"other",name:"Other"}]} choose={choose} preview={preview}/>
      <VoiceGroups id="v" store={store} selected="Show" visible={["v","other"]} label="Example"/></>;
  }
  render(<QueryClientProvider client={new QueryClient()}><Panel/></QueryClientProvider>);
  await screen.findByText(/series.history · Lead/);
  expect(screen.queryByText("series.use")).toBeNull();
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"Lead"}});
  fireEvent.click(await screen.findByText("casting.listen"));
  expect(preview).toHaveBeenCalledWith("v");
  expect(choose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("series.use"));
  expect(choose).toHaveBeenCalledWith("v");
  fireEvent.click(screen.getByLabelText("series.down Example"));
  await vi.waitFor(()=>expect(request.mock.calls.at(-1)?.[1]?.body).toMatchObject({groups:[{voices:["hidden","other","v"]}]}));
});
