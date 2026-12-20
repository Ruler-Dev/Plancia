'use strict';
// Original Plancia adaptations. The chat can display documents but cannot publish them.
const DEPENDENCIES = {'grill-with-docs':['grilling','domain-modeling'],implement:['tdd','code-review']};
const FLOW=['grill-with-docs','to-spec','to-tickets','implement','code-review','retro'];
const entries=[
['grill-with-docs','Design interview with documentation', 'Clarify a proposed change by interviewing the user. Apply grilling and domain-modeling. Establish the affected users, current behavior, goal, constraints and failure modes. Ask about the highest impact unresolved decision first. As each term or important decision settles, emit separate fenced Markdown blocks tagged glossary and adr. Keep a short list of open questions. Finish with agreed behavior, exclusions, risks and the next step. Do not start implementation.'],
['grilling','Focused interview','Ask one decision-making question at a time. Give a recommendation with a concrete trade-off, then stop and wait. Check previous answers for contradictions. Use supplied evidence before asking the user for facts. End when the remaining unknowns cannot change the design.'],
['domain-modeling','Domain modeling','Use precise business language. Identify overloaded terms and distinguish entities by lifecycle and ownership. Record a durable decision only when it is costly to reverse, surprising or likely to be revisited. Include rationale, rejected alternatives and consequences. Example output\n\n```glossary\n**Run** — A single execution of a suite with fixed inputs.\n```\n\n```adr\n# Freeze inputs per run\nReproducibility requires preserving the original prompt when the library changes. This consumes extra storage.\n```'],
['to-spec','Write the specification','Synthesize a settled discussion into a self-contained implementation brief. Include the problem, users, goal, exclusions, glossary, worked examples, observable acceptance criteria, edge cases, rollout and verification. Link decisions to evidence. Mark unresolved assumptions. Produce a draft suitable for an issue tracker.'],
['to-tickets','Plan deliverable tickets','Split an agreed spec into independently demonstrable vertical slices. Give each a stable ID, user outcome, scope, dependencies, tests and acceptance criteria. Include enough context to execute it in a fresh session. List the first unblocked slice and check the dependency graph for cycles.'],
['implement','Implement a ticket','Take one ready ticket. Check its prerequisites, identify the smallest observable behavior and follow tdd. Implement one slice, run available checks, then use code-review. Report changes, evidence and unresolved failures. Leave commits and publishing to the user unless explicitly requested.'],
['tdd','Test-driven development','For each behavior write a test at a public boundary. Observe the expected failure, make the smallest change that passes, then refactor while keeping the suite green. Test one boundary case and one failure case. State which results were actually observed.'],
['code-review','Review a change','Compare the diff with the agreed acceptance criteria. Inspect behavior, data integrity, regressions and missing tests. For each finding give location, impact, a concrete example and a minimal fix. Order by severity. Separate blockers from optional improvements and disclose unverified paths.'],
['retro','Project retrospective','Compare the initial plan with the delivered result and test evidence. Identify one repeatable success and one source of rework. Trace each to a concrete event. Propose a small change to project guidance and a measurable check for the next run. Do not publish changes automatically.']
];
const skills=entries.map(([id,name,body])=>({id,name,category:'Engineering',text:'# '+name+'\n\n'+body+'\n\nUse only available tools and supplied materials. If you cannot read or write files, return proposed changes as Markdown. Never claim actions you did not perform.\n\nMethod adapted by Plancia from Matt Pocock, AI Hero — https://www.aihero.dev/skills-'+id+' (local edition).'}));
function expand(ids) {
  const out=new Set();
  function add(id){if(typeof id!=='string'||out.has(id))return;out.add(id);if(Object.hasOwn(DEPENDENCIES,id))DEPENDENCIES[id].forEach(add);}
  if(Array.isArray(ids))ids.forEach(add);
  return [...out];
}
module.exports={skills,expand,DEPENDENCIES,FLOW};