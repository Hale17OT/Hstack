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
    return options.exhausted ? null : "separate";
  },
  agent:{*try(name,{model,brief}){
    calls.push({name,model,brief});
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
  const it=run({project:"test",task:"revamp",parentProviderInstanceId:opts.parent||"test",writer:opts.writer||"astra",tool:"penpot",destination:"file/page"},{id:"test"});
  let step=it.next();
  while(!step.done) step=it.next(await step.value);
  return step.value;
}
const writes=()=>calls.filter(c=>c.name.startsWith("canvas"));
test("independent pitches, same proposal, Fable writes and Astra inspects",async()=>{
  await simulate({writer:"fable"});
  assert(!calls[2].brief.includes("pitch-astra"));
  assert.equal(calls.length,8);
  assert.equal(calls[4].brief.split("\n\n").at(-2),calls[5].brief.split("\n\n").at(-2));
  assert.equal(writes()[0].model.model,"claude-fable-5-2");
  assert.equal(calls.at(-1).model.model,"gpt-6.3-astra");
});
test("conditional approval resets both votes",async()=>{
  await simulate({edit:(n,v)=>{if(n==="vote-fable-r1")v.changes="fix"}});
  assert.equal(calls.filter(c=>c.name.startsWith("vote")).length,4);
  assert.equal(calls.at(-3).name,"vote-fable-r2");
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
