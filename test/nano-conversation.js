'use strict';
// Opt-in loopback benchmark. The file supplies only the user turns. Prior
// assistant messages always come from this running server, never the fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {performance} = require('node:perf_hooks');

async function run(path, port = '8891', limit = '2048', policy = 'warm') {
  const max_tokens = Number(limit);
  assert(Number.isInteger(max_tokens) && max_tokens > 0);
  assert(/^\d+$/.test(port));
  const url = 'http://127.0.0.1:' + port;
  const health = await (await fetch(url + '/health')).json();
  assert(health.loaded && health.model === 'li-nano' && !health.busy && !health.queued);
  const prompts = fs.readFileSync(path, 'utf8').trim().split(/\r?\n/).map(line => {
    const message = JSON.parse(line).messages.at(-1);
    assert(message.role === 'user' && typeof message.content === 'string');
    return message;
  });
  assert(prompts.length > 1);
  assert(['fixed','warm'].includes(policy));
  const warm = policy === 'warm';
  const messages = [];
  let seconds = 0, tokens = 0, promotions = 0;
  for (const [i, prompt] of prompts.entries()) {
    messages.push(prompt);
    const start = performance.now();
    const response = await fetch(url + '/v1/chat/completions', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({model:'li-nano',messages,temperature:0,reasoning_effort:'high',
        max_tokens,plancia_mtp:true,plancia_warm:warm}),
      signal: AbortSignal.timeout(600000)
    });
    assert(response.ok, 'HTTP ' + response.status);
    const {choices,usage,timings:t} = await response.json();
    const wall = (performance.now() - start) / 1000;
    const msg = choices[0].message;
    assert(msg.role === 'assistant' && (msg.content || msg.reasoning_content));
    assert(t.predicted_n === usage.completion_tokens && t.predicted_ms > 0 && t.mtp_verified > 0);
    assert(t.expert_gpu + t.expert_cpu > 0 && Number.isInteger(t.expert_promotions));
    if (!warm) assert.equal(t.expert_promotions, 0);
    messages.push(msg);
    tokens += t.predicted_n;
    seconds += t.predicted_ms / 1000;
    promotions += t.expert_promotions;
    console.log(JSON.stringify({warm,turn:i+1,finish:choices[0].finish_reason,
      cache:t.cache_n, fresh:t.prompt_n, tokens:t.predicted_n, wall,
      tps:t.predicted_per_second, gpuShare:t.expert_gpu/(t.expert_gpu+t.expert_cpu),
      swaps:t.expert_promotions,warmMs:t.expert_warm_ms,accepted:t.mtp_accepted,offered:t.mtp_verified}));
  }
  console.log(JSON.stringify({warm,tokens,seconds,tps:tokens/seconds,promotions}));
  if (warm) assert(promotions > 0, 'No promotions. Check --fixed-placement and the cache size.');
}
run(...process.argv.slice(2)).catch(e => {console.error(e);process.exitCode = 1;});
