// Run with node skills/task-delivery/scripts/test-delivery.mjs workflows. Use a disposable copy so no live accounts or agents run.
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const base = mkdtempSync(join(tmpdir(),"delivery-tests-"));
cpSync(process.argv[2] || join(process.env.USERPROFILE,".t3/workflows"), base, {recursive:true});
const file = join(base,"shared/codex-routing.ts");
writeFileSync(file,readFileSync(file,"utf8")
  .replace("function readT3Settings() {","function readT3Settings() { return globalThis.settings;")
  .replace("settingsOverride = null) {","settingsOverride = null) { return globalThis.accounts;"));
const { MODELS:m, buildCandidates, classifyFailure, bucketKey } = await import(pathToFileURL(join(base,"shared/delivery-routing.ts")));
const sol=m.solHigh.model, astra=m.astraHigh.model, opus=m.opusMedium.model, neon=m.neonMedium.model, oldOpus=m.opusAntigravityMedium.model;
const account={instanceId:"a",identity:"a",index:0,used:20};
const pick=(role,opts={})=>buildCandidates({role,rankedCodex:[account],...opts}).map(s=>s.model);
test("model access, headroom, and shared vs separate quotas",()=>{
  assert.equal(pick("implement",{rankedCodex:[{...account,supports:[astra+":medium"]}]})[0],astra);
  assert.equal(pick("advanced",{rankedCodex:[{...account,used:100}]}).includes(sol),false);
  assert.equal(pick("advanced",{exhaustedBuckets:new Set(["codex:a/"+astra])})[0],sol);
  assert.equal(bucketKey(m.opusMedium),bucketKey(m.opusHigh));
  assert.notEqual(bucketKey(m.neonMedium),bucketKey(m.opusAntigravityMedium));
  assert.equal(classifyFailure("model not supported"),"model");
  assert.equal(classifyFailure("HTTP 503"),"outage");
  assert.equal(classifyFailure("account usage limit"),"exhausted");
  assert.equal(classifyFailure("invalid schema"),"fatal");
});
test("reviewer exclusions and preferred model on a new account",()=>{
  assert.deepEqual(pick("review-risk",{excludedFamilies:["codex","claude"]}),[neon]);
  assert.deepEqual(pick("review-visual",{excludedFamilies:["codex","claude","neon"]}),[]);
  assert.equal(pick("review-standard",{preferredModel:{...m.astraHigh,instanceId:"b"}})[0],astra);
  assert.equal(pick("implement",{rankedCodex:[],lastFallbackFamily:"neon"})[0],opus);
  assert.equal(pick("implement",{rankedCodex:[],lastFallbackFamily:"claude"})[0],neon);
});
globalThis.Schema={NullOr:s=>s,Struct:s=>s,Array:s=>[s],optional:s=>s,Literals:s=>s,String:"string",Boolean:"boolean"};
globalThis.Effect={fn:f=>f,gen:f=>f(),promise:f=>f};
globalThis.settings={providerInstances:Object.fromEntries(["a","b","claudeAgent","antigravity"].map(id=>[id,{enabled:true,driver:id==="claudeAgent"?"claudeAgent":"codex"}]))};
let calls,seen,config;
const evidence={summary:"done",checks:["observed"],reproduce:"open",blocker:"",artifactPaths:["scene"]};
globalThis.T3={
  workflow:(name,opts,run)=>({name,run,...opts}),
  title:function*(){}, within:function*(_,opts,gen){return yield* gen},
  stop:function*(message){throw Error(message)},
  step:function*(name,opts,fn){return yield fn()},
  agent:{try:function*(name,opts){
    assert(!seen.has(name),name); seen.add(name);
    const instanceId=opts.model?.instanceId ?? opts.thread.instanceId;
    assert(!config.forbidden?.includes(instanceId));
    const model=opts.model?.model || opts.thread.model;
    calls.push([name,model,opts.model?.options[0].value]);
    if(config.fail?.[name])return {outcome:"failed",reason:config.fail[name]};
    let value=evidence;
    if(opts.returns.engineering)value={engineering:"standard",scope:"frontend",substantial:true,uxFlow:false,risk:"",question:"",hasUi:true,requirementsPath:"r",architecturePath:"a",...config};
    if(!opts.returns.substantial)delete value.substantial;
    if(opts.returns.findings && !opts.returns.verdict)value={summary:"done",blocker:"",findings:config.critique?["missing empty state"]:[]};
    if(opts.returns.verdict){
      const fail=config.fixes-->0;
      value={...evidence,verdict:fail?"changes-requested":"pass",findings:fail?["bug"]:[],renderedEvidence:config.blind?[]:["desktop"],recurring:true,advancedFix:!!config.creative};
    }
    return {outcome:"done",thread:{model,instanceId},value};
  }}
};
const {default:workflows}=await import(pathToFileURL(join(base,"hale-delivery.ts")));
async function run(i,c={}){
  calls=[];seen=new Set();config=c;globalThis.accounts=c.pool ?? (c.noGPT?[]:c.second?[account,{...account,instanceId:"b",identity:"b",index:1,used:30}]:[account]);
  const it=workflows[i].run({project:"fixture",task:"test",parentProviderInstanceId:c.parent ?? "claudeAgent"},{id:"demo"});
  let step=it.next();
  while(!step.done)step=it.next(await step.value);
  return step.value;
}
test("mixed project: Opus flows and critique, Astra design, prototype and core, Sol integrates",async()=>{
  await run(1,{creative:true,engineering:"mixed"});
  assert.deepEqual(calls.map(c=>c[1]),[astra,opus,astra,opus,astra,astra,opus,sol,opus]);
  assert.equal(calls[6][0],"slice-independent-review");
});
test("missing visual evidence blocks expansion",async()=>{
  await assert.rejects(run(1,{blind:true}),/rendered UI/);
  assert(!seen.has("complete-mvp-build"));
});
test("recurring findings escalate after two fixes and recheck beyond three",async()=>{
  await run(0,{creative:true,fixes:4});
  assert.equal(calls.find(c=>c[0]==="diagnose-recurring-3")[1],opus);
  assert.equal(calls.filter(c=>c[0].startsWith("verify-review")&&c[1]===opus).length,4);
  assert.equal(calls.filter(c=>c[0].startsWith("fix-")&&c[1]===astra).length,4);
});
test("performance and high risk",async()=>{
  await run(0,{performance:true});assert.deepEqual(calls.map(c=>c[1]),[astra,neon,opus,astra,sol,neon]);
  await run(0,{critical:true});assert.deepEqual(calls.map(c=>c[1]),[astra,neon,opus,astra,sol,opus]);
  await run(0,{crossSystem:true});assert.deepEqual(calls.map(c=>c[1]),[astra,neon,astra,sol,neon]);
  await run(0,{critical:true,scope:"backend"});assert.deepEqual(calls.at(-1),["independent-review",neon,"high"]);
  await run(0,{risk:"auth",scope:"backend"});assert.deepEqual(calls.at(-1),["independent-review",neon,"high"]);
  await run(0,{scope:"backend"});assert.deepEqual(calls.at(-1),["independent-review",opus,"medium"]);
});
test("model-only denial allows Astra on same account",async()=>{
  const result=await run(0,{fail:{"implement-and-verify":"model not supported"}});
  assert.equal(calls.find(c=>c[0]==="implement-and-verify-fallback-1")[1],astra);assert(result.fallbacks.length);
});
test("failed partial writer excluded from final review",async()=>{
  await run(0,{fail:{"implement-and-verify":"account usage limit"}});
  assert.deepEqual(new Set(calls.slice(4).map(c=>c[1])),new Set([neon,opus]));
});
test("fallback reviewer and non-author fix",async()=>{
  await run(0,{fixes:1,fail:{"independent-review":"account usage limit","independent-review-fallback-1":"account usage limit"}});
  assert.deepEqual(calls.map(c=>c[1]),[astra,neon,astra,sol,opus,oldOpus,neon,sol,neon]);
});
test("no GPT, two fallback writers cannot approve the integrated build",async()=>{
  await assert.rejects(run(1,{noGPT:true}),/author-independence/);
  assert.notEqual(calls.find(c=>c[0]==="build-core-slice")[1],calls.find(c=>c[0]==="complete-mvp-build")[1]);
});


test("a build falls back across accounts before changing GPT model",async()=>{
  const result=await run(0,{substantial:false,second:true,fail:{"implement-and-verify":"account usage limit"}});
  assert.equal(result.fallbacks[0].selected.startsWith("b/"+sol),true);
});
test("reviewers follow the author and the risk",()=>{
  const first=(role,author)=>{const s=buildCandidates({role,rankedCodex:[account],excludedFamilies:[author]})[0];return [s.model,s.options[0].value]};
  assert.deepEqual(first("review-standard","codex"),[opus,"medium"]);
  assert.deepEqual(first("review-risk","codex"),[opus,"high"]);
  assert.deepEqual(first("review-visual","codex"),[opus,"high"]);
  assert.deepEqual(first("review-risk-code","codex"),[neon,"high"]);
  assert.deepEqual(first("review-risk-code","claude"),[neon,"high"]);
  assert.deepEqual(first("review-standard","claude"),[sol,"high"]);
  assert.deepEqual(first("review-risk","claude"),[neon,"high"]);
  assert.deepEqual(first("review-visual","claude"),[astra,"high"]);
  assert.deepEqual(first("review-standard","neon"),[opus,"medium"]);
});
test("Neon maps substantial work, Astra plans from it and small work skips both",async()=>{
  await run(0,{});
  assert.deepEqual(calls.slice(0,4).map(c=>c.slice(0,2)),[["inspect-and-route",astra],["map-code",neon],["plan-from-map",astra],["implement-and-verify",sol]]);
  await run(0,{substantial:false,scope:"backend"});
  assert.deepEqual(calls.map(c=>c[0]),["inspect-and-route","implement-and-verify"]);
});
test("each specialist role starts with its chosen model and effort",()=>{
  const chosen={plan:[astra,"medium"],implement:[sol,"high"],advanced:[astra,"high"],ux:[opus,"medium"],design:[astra,"high"],
    critique:[opus,"medium"],prototype:[astra,"high"],map:[neon,"medium"],diagnose:[opus,"medium"],escalate:[opus,"high"]};
  for(const [role,expected] of Object.entries(chosen)){
    const [s]=buildCandidates({role,rankedCodex:[account]});
    assert.deepEqual([s.model,s.options[0].value],expected,role);
  }
});
test("Antigravity Opus 5.5 only follows direct Opus 5.6, including on a recheck",()=>{
  assert.equal(opus,"claude-opus-5-6");
  assert.equal(oldOpus,"claude-opus-5-5");
  for(const opts of [{},{preferredModel:m.opusAntigravityMedium,exhaustedBuckets:new Set(["antigravity:claude"])}])
    assert.equal(pick("review-standard",opts)[0],opus);
  assert.equal(pick("review-standard",{exhaustedBuckets:new Set(["claudeAgent:claude"])})[0],oldOpus);
});
test("visual design gets one critique and revises only when there are findings",async()=>{
  const ui={substantial:false,visualDesign:true};
  await run(0,{...ui});
  assert.deepEqual(calls.map(c=>c[0]),["inspect-and-route","shape-ui-change","shape-ui-change-critique","implement-and-verify","independent-review"]);
  assert.deepEqual(calls.at(-1).slice(1),[opus,"high"]);
  await run(0,{...ui,uxFlow:true,critique:true});
  assert.deepEqual(calls.map(c=>c.slice(0,2)),[["inspect-and-route",astra],["shape-ui-change-flows",opus],["shape-ui-change",astra],
    ["shape-ui-change-critique",opus],["shape-ui-change-revision",astra],["implement-and-verify",sol],["independent-review",opus]]);
  await run(0,{...ui,fail:{"shape-ui-change":"provider unavailable"}});
  assert.deepEqual(calls.slice(2,4).map(c=>c[1]),[opus,neon]);
});
const {delegateAccounts}=await import(pathToFileURL(file));
test("parent excluded across both workflows including fixes and continuations",async()=>{
  for(const i of [0,1]) await run(i,{second:true,parent:"a",forbidden:["a"],fixes:1,substantial:true});
});
test("identity aliases, missing parent, and non-GPT supervision",async()=>{
  globalThis.accounts=[account,{...account,instanceId:"b"}];
  for(const id of ["a","b","unknown",undefined]) assert.deepEqual(await delegateAccounts(id),[]);
  assert.equal((await delegateAccounts("claudeAgent")).length,2);
  globalThis.accounts=[account];
  assert.deepEqual(await delegateAccounts("b"),[]);
});
test("last remaining account cannot be borrowed after quota failure",async()=>{
  await run(0,{second:true,parent:"a",forbidden:["a"],substantial:false,fail:{"implement-and-verify":"account usage limit"}});
  assert([opus,neon].includes(calls[2][1]));
});

test("Fable is never routed",()=>{
  assert(!Object.values(m).some(s=>s.model.includes("fable")));
});

test("discover configured providers and rotate tied delegates after parent exclusion", async () => {
  const { enabledCodexProviderIds, rankAccounts } = await import(pathToFileURL(file));
  const enabled = { driver: "codex", enabled: true };
  assert.deepEqual(enabledCodexProviderIds({providerInstances: {
    east: enabled, off: {...enabled, enabled:false}, other: {driver:"other", enabled:true}, west: enabled
  }}), ["east","west"]);
  const pool = [account, {...account, index:2, instanceId:"b", identity:"b"}];
  assert.equal(rankAccounts(pool, [], 1001)[0].instanceId, "b");
  assert.equal(rankAccounts(pool, [], 1002)[0].instanceId, "a");
  assert.deepEqual(rankAccounts([], [], 1), []);
});

test("rank on the tighter active window regardless of order and omit identity", async () => {
  const { usageSummary, snapshot, rankAccounts } = await import(pathToFileURL(file));
  const weekly = { windowDurationMins: 10080, usedPercent: 85 };
  const short = { windowDurationMins: 300, usedPercent: 10 };
  const a = { ...account, ...usageSummary({primary:weekly, secondary:short}) };
  assert.deepEqual(snapshot(a), {instanceId:"a", fiveHourRemaining:90, weeklyRemaining:15});
  const b = { instanceId:"b", identity:"b", used:35 };
  const missing = { instanceId:"c", identity:"c", ...usageSummary(null) };
  assert.deepEqual(rankAccounts([a, missing, b], [], 0), [b, a, missing]);
  assert.deepEqual(usageSummary({primary:{...weekly,resetsAt:99},secondary:short},100),
    {used:10, fiveHourRemaining:90, weeklyRemaining:null});
});

test("a newly exhausted account cannot continue on a retry", async () => {
  const { canContinueCodex } = await import(pathToFileURL(file));
  globalThis.accounts = [{...account, used:100}];
  const check = canContinueCodex("retry", "claudeAgent", "a");
  assert.equal(check.next(await check.next().value).value, false);
});

test("interactive CLI filters by model, reserves aliases and rotates tied accounts", () => {
  const entry = join(base, "accounts.mjs");
  writeFileSync(entry, readFileSync(new URL("./accounts.mjs", import.meta.url), "utf8")
    .replace('join(root, "workflows/shared/codex-routing.ts")', JSON.stringify(file)));
  const candidate = (instanceId, identity, used=20) =>
    ({instanceId, identity, used, supports:[astra+":high"], weeklyRemaining:100-used});
  const pool = [candidate("a","private"),candidate("alias","private"),candidate("b","one"),
    candidate("c","two"),candidate("full","three",100),{...candidate("other","four"),supports:[]}];
  const init = "globalThis.settings="+JSON.stringify(settings)+";globalThis.accounts="+JSON.stringify(pool)+";";
  const runCli = (...recent) => JSON.parse(execFileSync(process.execPath,
    ["--import","data:text/javascript,"+encodeURIComponent(init),entry,"a",astra,"high","D",...recent],
    {encoding:"utf8"}));
  const first = runCli();
  assert.deepEqual(first.eligible, ["b","c"]);
  assert.deepEqual(runCli("b").eligible, ["c","b"]);
  assert.deepEqual(first.capacity.map(a=>a.weeklyRemaining), [80,80,0]);
  assert(!JSON.stringify(first).includes("identity"));
});
