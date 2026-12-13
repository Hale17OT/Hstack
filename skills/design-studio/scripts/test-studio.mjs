// Exercise the installed generator without opening a canvas or billing models.
import assert from "node:assert/strict";
import test from "node:test";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const load = file => import(pathToFileURL(join(homedir(), ".t3/workflows", file)));
globalThis.Schema = new Proxy({}, {get: (_,k) => k === "String" ? "string" : x => x});
globalThis.Effect = {fn:f=>f, gen:f=>f(), promise:f=>f};
globalThis.Option = {isNone:x=>!x};
let calls, options;
globalThis.T3 = {
  workflow:(name,schema,fn)=>fn,
  within: (name,config,gen)=>gen,
  *title(){},
  *stop(reason){throw Error(reason)},
  *ask(){return options.answer},
  *step(name,config,effect){
    if(name==="studio-guide") return yield effect();
    if(options.live) return yield effect();
    return options.exhausted ? null : { instanceId: "separate" };
  },
  agent:{*try(name,{model,brief}){
    calls.push({name,model,brief});
    if(options.fail?.[name]) return {outcome:"failed", reason:options.fail[name]};
    const revision = name.split("-").at(-1);
    const value = {blocker:""};
    if(name.startsWith("inspect-render")) Object.assign(value,{pass:true,evidence:"export",findings:""});
    else if(name.startsWith("inspect")) Object.assign(value,{target:"file/page",render:"blank",criteria:"clear",canEdit:true});
    else if(name.startsWith("pitch")) Object.assign(value,{concept:name,tradeoffs:"x"});
    else if(name.startsWith("synthesize")) Object.assign(value,{specification:name,decisions:"x"});
    else if(name.startsWith("vote")) Object.assign(value,{revision,approve:true,changes:"",coverage:"x",critique:"x"});
    else Object.assign(value,{target:"file/page",nodes:"root",renders:"export",handoff:"x"});
    options.edit?.(name,value);
    return {outcome:"done",value};
  }}
};
const [run] = (await load("design-studio.ts")).default;
async function simulate(opts={}) {
  calls=[];options=opts;
  const it=run({allowFable:opts.allowFable,project:"test",task:"revamp",parentProviderInstanceId:opts.parent||"test",writer:opts.writer||"astra",tool:"penpot",destination:"file/page"},{id:"test"});
  let step=it.next();
  while(!step.done) step=it.next(await step.value);
  return step.value;
}
const writes=()=>calls.filter(c=>c.name.startsWith("canvas"));
test("independent pitches, same proposal, Fable writes and Astra inspects",async()=>{
  await simulate({allowFable:true,writer:"fable"});
  assert(!calls[2].brief.includes("pitch-astra"));
  assert.equal(calls.length,8);
  assert.equal(calls[4].brief.split("\n\n").at(-2),calls[5].brief.split("\n\n").at(-2));
  assert.equal(writes()[0].model.model,"claude-fable-5-2");
  assert.equal(calls.at(-1).model.model,"gpt-6.3-astra");
});
test("conditional approval resets both votes",async()=>{
  await simulate({edit:(n,v)=>{if(n==="vote-opus-r1")v.changes="fix"}});
  assert.equal(calls.filter(c=>c.name.startsWith("vote")).length,4);
  assert.equal(calls.at(-3).name,"vote-opus-r2");
});
const dispute=(n,v)=>{if(/^vote-astra-r[123]$/.test(n))Object.assign(v,{approve:false,changes:"fix"})};
test("deadlock never writes",async()=>{
  await assert.rejects(simulate({edit:dispute}),/No consensus/);
  assert.equal(writes().length,0);
});
test("clarification requires fresh agreement",async()=>{
  const r=await simulate({edit:dispute,answer:{value:{choice:"Clarify",reason:"retain brand"}}});
  assert.equal(r.approved.revision,"r4");
  assert.equal(r.approved.clarification.trim(),"retain brand");
});
for(const [name,field,value,reason] of [
  ["inspect-penpot","canEdit",false,/Cannot edit/],
  ["vote-astra-r1","revision","r0",/Invalid/],
  ["canvas-0","renders","",/missing renders/],
  ["canvas-0","target","other",/Target or root/],
  ["canvas-0","blocker","partial edit",/partial edit/],
  ["inspect-render-0","evidence","",/missing evidence/],
])test(name+" "+field,async()=>{
  await assert.rejects(simulate({edit:(n,v)=>{if(n===name)v[field]=value}}),reason);
  assert(writes().length<=1);
});
test("persistent findings stop after two fixes",async()=>{
  await assert.rejects(simulate({edit:(n,v)=>{if(n.startsWith("inspect-render"))v.findings="clip"}}),/incomplete/);
  assert.equal(writes().length,3);
  assert(writes().every(c=>c.model.model==="gpt-6.3-astra"));
});
test("no eligible GPT account",async()=>{
  await assert.rejects(simulate({exhausted:true}),/No eligible/);
  assert.equal(calls.length,0);
});
test("unknown parent",async()=>{
  await assert.rejects(simulate({parent:"unknown"}),/supervising/);
  assert.equal(calls.length,0);
});
if(process.argv[2])test("real account selector, simulated agents",async()=>{
  const parent=process.argv[2];
  await simulate({live:true,parent});
  assert(calls.every(c=>c.model.instanceId && c.model.instanceId!==parent));
});

const credit = "Fable 5.2 requires usage credits. Switch to another model";
for(const stage of ["pitch-fable","vote-fable-r1","inspect-render-0"])test("credit rejection at "+stage,async()=>{
  const r=await simulate({allowFable:true,fail:{[stage]:credit}});
  assert.equal(r.reviewer,"opus");
  assert.equal(r.fallback.stage,stage);
  assert.equal(writes().length,1);
  assert(r.approved.votes[stage==="inspect-render-0"?"fable":"opus"].approve);
  const rest=calls.slice(calls.findIndex(c=>c.name===stage)+1);
  assert.equal(rest[0].model.model,"claude-opus-5-5");
  assert.deepEqual(rest[0].model.options,[{id:"effort",value:"high"}]);
  assert(rest.every(c=>c.model.model!=="claude-fable-5-2"));
  if(stage==="vote-fable-r1")assert.equal(rest[0].brief.split("\n\n").at(-2),calls[4].brief.split("\n\n").at(-2));
});
for(const stage of ["inspect-penpot","pitch-fable"])test("Claude writer blocked at "+stage,async()=>{
  const r=await simulate({allowFable:true,writer:"fable",fail:{[stage]:"Claude API rate limit reached"}});
  assert.equal(r.writer,"opus");
  assert.equal(r.reviewer,"astra");
  assert(calls.some(c=>c.name.startsWith("inspect-")&&c.model.model==="claude-opus-5-5"));
  assert.equal(writes()[0].model.model,"claude-opus-5-5");
});
test("no replay after a write failure",async()=>{
  await assert.rejects(simulate({allowFable:true,writer:"fable",fail:{"canvas-0":credit}}),/partial work/);
  assert.equal(writes().length,1);
});
test("Opus also blocked",async()=>{
  await assert.rejects(simulate({allowFable:true,fail:{"pitch-fable":credit,"pitch-opus":"usage limit"}}),/pitch-opus failed/);
  assert.equal(writes().length,0);
});
for(const reason of ["MCP 403","schema mismatch","cancelled"])test("no substitution for "+reason,async()=>{
  await assert.rejects(simulate({allowFable:true,fail:{"pitch-fable":reason}}),/pitch-fable failed/);
  assert.equal(calls.length,3);
});

for(const writer of ["astra","opus"])test("default pair with "+writer+" writing",async()=>{
  const r=await simulate({writer});
  assert.equal(r.writer,writer);
  assert.equal(r.reviewer,writer==="astra"?"opus":"astra");
  assert.equal(r.fallback,null);
  assert(r.approved.votes.opus.approve);
  assert(calls.every(c=>["claude-opus-5-5","gpt-6.3-astra"].includes(c.model.model)));
});
test("no Fable when Opus fails",async()=>{
  await assert.rejects(simulate({fail:{"pitch-opus":"usage limit"}}),/pitch-opus failed/);
  assert(!calls.some(c=>c.model.model.includes("fable")));
});
test("Fable writer requires consent",async()=>{
  await assert.rejects(simulate({writer:"fable"}),/opt-in/);
  assert.equal(calls.length,0);
});
