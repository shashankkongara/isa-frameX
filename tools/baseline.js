#!/usr/bin/env node
// Runs the baseline task set from the terminal, without the browser, and prints the table.
//   GEMINI_API_KEY=... node tools/baseline.js gemini:gemini-3.8-flash gemini:gemini-3.5-flash-lite
//   node tools/baseline.js ollama:llama3.2 gemini:gemini-3.8-flash        (Ollama needs no key)
// Keys: GEMINI_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY. Options: --break=no_answer (damage every first
// reply to see the retry), --gap=4000 (milliseconds between requests, for free tier limits), --csv=out.csv.
const fs = require('fs');
const baseline = require('../extension/isa/baseline.js');
const args = process.argv.slice(2), opt = {};
const picks = args.filter((a) => !a.startsWith('--'));
args.filter((a) => a.startsWith('--')).forEach((a) => { const [k, v] = a.slice(2).split('='); opt[k] = v == null ? true : v; });
const KEYS = { gemini: process.env.GEMINI_API_KEY, anthropic: process.env.ANTHROPIC_API_KEY, openai: process.env.OPENAI_API_KEY };
const models = (picks.length ? picks : ['gemini:gemini-3.8-flash', 'gemini:gemini-3.5-flash-lite']).map((p) => {
  const i = p.indexOf(':'); const provider = p.slice(0, i), model = p.slice(i + 1);
  return { provider, model, key: KEYS[provider], base: opt[provider + '-base'] };
});
(async () => {
  const out = await baseline.run({ models, breakMode: opt.break || '', gap: Number(opt.gap || 0) }, (type, d) => {
    if (type === 'row') console.log((d.ok ? 'pass ' : 'FAIL ') + d.model.padEnd(24) + d.name.padEnd(34) + (d.ms != null ? (d.ms / 1000).toFixed(1) + ' s' : '') + (d.retried ? '  (retried: ' + d.firstError.slice(0, 70) + ')' : '') + (d.why ? '  ' + d.why : ''));
    if (type === 'wait') console.log('rate limited, waiting ' + d.seconds + ' s');
  });
  console.log('\n' + baseline.markdown(out.summary));
  if (opt.csv) { fs.writeFileSync(opt.csv, baseline.csv(out.rows)); console.log('\nEvery task: ' + opt.csv); }
})().catch((e) => { console.error(e.message || e); process.exit(1); });
