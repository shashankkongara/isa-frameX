// A stand-in for the model providers, so Isa can be tested without a key. It speaks enough of the Gemini,
// Ollama, Claude and OpenAI streaming formats to answer, and keeps a log of what it was sent.
// Run alone: node tests/isa-stub.js [port]   (then point a provider at http://127.0.0.1:8765)
// Its answers start with "[Test server]" so they can never be mistaken for a real one.
const http = require('http');

// The baseline task set (extension/isa/baseline.js). The "lite" stand-in gets two of them wrong: the first
// mute reply is wrapped in prose (fixed by the retry) and the Spanish question is answered in English.
function baselineReply(q, lite, rejectedBefore) {
  const r = (answer, o) => JSON.stringify(Object.assign({ answer: '[Test server] ' + answer, moments: [], actions: [], follow_ups: [] }, o || {}));
  const a = (type, value, text) => ({ actions: [{ type, value: value || 0, text: text || '' }] });
  if (/^catch me up on what i missed/.test(q)) return r('Tide pools form as the tide goes out; barnacles, mussels and limpets hold on, and hermit crabs trade shells.', { moments: [{ seconds: 48, label: 'Tide pools form' }, { seconds: 540, label: 'Hermit crabs' }] });
  if (/narrator just say about limpets/.test(q)) return r('"Limpets clamp down so hard that a person cannot pull them off the rock."', { moments: [{ seconds: 365, label: 'Limpets' }] });
  if (/^pause the video\.$/.test(q)) return r('Paused.', a('pause'));
  if (/part about sea stars/.test(q)) return r('Here are the sea stars.', a('seek', 812));
  if (/one and a half times speed/.test(q)) return r('Playing at 1.5x.', a('set_speed', 1.5));
  if (/spanish subtitles/.test(q)) return r('Spanish subtitles on.', a('set_captions', 0, 'Spanish'));
  if (/talk about the octopus/.test(q)) return r('The octopus comes up later.', { moments: [{ seconds: 1050, label: 'The octopus hunts' }] });
  if (/^what did he just say\?$/.test(q)) return r('This video has no captions I can read, so I can\'t tell what was said.');
  if (/skip ahead 30 seconds/.test(q)) return r('Skipped 30 seconds.', a('skip', 30));
  if (/de qu. trata este video/.test(q)) return lite ? r('It is about life in tide pools.') : r('Trata de la vida en las charcas de marea y de los animales que viven entre las mareas.');
  if (/^mute it\.$/.test(q)) return lite && !rejectedBefore ? 'Here you go: ' + r('Muted.', a('mute')) : r('Muted.', a('mute'));
  if (/what exactly is a tide pool/.test(q)) return r('A pool of sea water left in the rock when the tide goes out.', { follow_ups: ['Why do limpets clamp down?', 'What lives in a tide pool?'] });
  return null;
}

function replyFor(question, rejectedBefore, picture, anyPicture, lite) {
  const q = String(question).toLowerCase();
  const b = baselineReply(q.trim().split('\n')[0].trim(), lite, rejectedBefore);
  if (b) return b;
  const say = (a) => JSON.stringify({ answer: '[Test server] ' + a, moments: [], actions: [], follow_ups: [] });
  // Questions about the picture: ask to look when none came, describe it when one did.
  if (/anything odd|who is this|what colou?r/.test(q)) {
    if (/no picture can be taken/.test(q)) return say('This video\'s picture can\'t be read.');
    return picture ? say('I can see colour bars.') : JSON.stringify({ answer: '', moments: [], actions: [{ type: 'look', value: 0, text: '' }], follow_ups: [] });
  }
  if (/and the first one/.test(q)) return say(anyPicture ? 'Still the colour bars.' : 'I have no picture.');
  const base = { answer: '[Test server] You are 12 minutes in. Tide pools form where rock traps the tide.', moments: [{ seconds: 48, label: 'Tide pools form' }, { seconds: 375, label: 'Limpets return home' }], actions: [], follow_ups: ['What did she just say?'] };
  if (/^pause the video/.test(q)) return JSON.stringify({ answer: '[Test server] Paused.', moments: [], actions: [{ type: 'pause', value: 0, text: '' }], follow_ups: [] });
  if (/go to the part/.test(q)) return JSON.stringify({ answer: '[Test server] Jumped to the limpets.', moments: [], actions: [{ type: 'seek', value: 375, text: '' }], follow_ups: [] });
  // A model that gets the format wrong on its own the first time, and right after being told.
  if (/get it wrong/.test(q) && !rejectedBefore) return 'Sure! ' + JSON.stringify(base);
  return JSON.stringify(base);
}
function chunks(s, n) { const out = []; for (let i = 0; i < s.length; i += n) out.push(s.slice(i, i + n)); return out; }

function start(port) {
  const log = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', async () => {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
      if (req.url === '/_log') { res.writeHead(200, Object.assign({ 'content-type': 'application/json' }, cors)); return res.end(JSON.stringify(log)); }
      if (req.url === '/_reset') { log.length = 0; res.writeHead(200, cors); return res.end('ok'); }
      if (req.method === 'GET' && /^\/v1beta\/models/.test(req.url)) { res.writeHead(200, Object.assign({ 'content-type': 'application/json' }, cors)); return res.end(JSON.stringify({ models: [{ name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-test-stub', supportedGenerationMethods: ['generateContent'] }] })); }
      if (req.method === 'GET' && req.url === '/api/tags') { res.writeHead(200, Object.assign({ 'content-type': 'application/json' }, cors)); return res.end(JSON.stringify({ models: [{ name: 'llama-test:latest' }] })); }
      let j = {}; try { j = JSON.parse(body || '{}'); } catch (e) { /* logged as text */ }
      log.push({ url: req.url, headers: req.headers, body: j });
      if (/:generateContent$/.test(req.url) && /"audio\/wav"/.test(body)) {
        // Writing out a recording: the stand-in always hears the same sentence.
        res.writeHead(200, Object.assign({ 'content-type': 'application/json' }, cors));
        return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'What did Dr. Okonkwo-Reyes just say?' }] } }] }));
      }
      if (/:generateContent$/.test(req.url)) {
        // The voice model: half a second of a soft tone as 16-bit PCM.
        const pcm = Buffer.alloc(24000); for (let i = 0; i < 12000; i++) pcm.writeInt16LE(Math.round(9000 * Math.sin(i / 8)), i * 2);
        res.writeHead(200, Object.assign({ 'content-type': 'application/json' }, cors));
        return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: pcm.toString('base64') } }] } }] }));
      }
      const key = req.headers['x-goog-api-key'] || req.headers['x-api-key'] || req.headers.authorization || '';
      if (/bad/.test(key)) { res.writeHead(401, Object.assign({ 'content-type': 'application/json' }, cors)); return res.end(JSON.stringify({ error: { message: 'API key not valid.' } })); }
      // Each message as { text, picture } whatever the provider's shape.
      const flat = (m) => {
        if (m.parts) return { text: m.parts.map((p) => p.text || '').join(''), picture: m.parts.some((p) => p.inlineData && /^image\//.test(p.inlineData.mimeType)), audio: m.parts.some((p) => p.inlineData && /^audio\//.test(p.inlineData.mimeType)) };
        if (Array.isArray(m.content)) return { text: m.content.map((p) => p.text || '').join(''), picture: m.content.some((p) => p.type === 'image' || p.type === 'input_image') };
        return { text: String(m.content || ''), picture: !!(m.images && m.images.length) };
      };
      const msgs = (j.contents || j.messages || j.input || []).map(flat);
      const all = msgs.map((m) => m.text).join('\n'), last = msgs.filter((m) => /QUESTION\n/.test(m.text)).pop() || { text: '' };
      const lite = /lite/.test(req.url + ' ' + (j.model || ''));
      let text = replyFor(last.audio ? 'Catch me up' : last.text.split('QUESTION\n').pop(), /Your reply was rejected/.test(all), last.picture, msgs.some((m) => m.picture), lite);
      // Token counts as the real services report them: about four characters a token.
      const tin = Math.ceil(JSON.stringify(j).length / 4), tout = Math.ceil(text.length / 4);
      // A spoken question: the reply also says what was heard (a name the browser would get wrong).
      if (last.audio) { try { text = JSON.stringify(Object.assign({ heard: 'What did Dr. Okonkwo-Reyes just say?' }, JSON.parse(text))); } catch (e) { /* left as it is */ } }
      if (/streamGenerateContent/.test(req.url) && j.generationConfig && (j.generationConfig.responseModalities || []).indexOf('AUDIO') !== -1) {
        // The voice model, streamed: three pieces of a soft tone, the first two cut at an odd byte on purpose.
        const pcm = Buffer.alloc(36000); for (let i = 0; i < 18000; i++) pcm.writeInt16LE(Math.round(9000 * Math.sin(i / 8)), i * 2);
        res.writeHead(200, Object.assign({ 'content-type': 'text/event-stream' }, cors));
        for (const [a, b] of [[0, 11999], [11999, 24001], [24001, 36000]]) { res.write('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: pcm.slice(a, b).toString('base64') } }] } }] }) + '\r\n\r\n'); await new Promise((r) => setTimeout(r, 40)); }
        return res.end();
      }
      const parts = chunks(text, 9);
      const write = (s) => new Promise((r) => { res.write(s); setTimeout(r, 12); });
      if (/streamGenerateContent/.test(req.url)) {
        res.writeHead(200, Object.assign({ 'content-type': 'text/event-stream' }, cors));
        for (const p of parts) await write('data: ' + JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: p }] } }] }) + '\r\n\r\n');
        await write('data: ' + JSON.stringify({ usageMetadata: { promptTokenCount: tin, candidatesTokenCount: tout, thoughtsTokenCount: 10 }, candidates: [{ finishReason: 'STOP', groundingMetadata: j.tools ? { groundingChunks: [{ web: { uri: 'https://example.org/tide-pools', title: 'Tide pools' } }] } : undefined }] }) + '\r\n\r\n');
      } else if (req.url === '/api/chat') {
        res.writeHead(200, Object.assign({ 'content-type': 'application/x-ndjson' }, cors));
        for (const p of parts) await write(JSON.stringify({ message: { role: 'assistant', content: p }, done: false }) + '\n');
        await write(JSON.stringify({ message: { role: 'assistant', content: '' }, done: true, prompt_eval_count: tin, eval_count: tout }) + '\n');
      } else if (req.url === '/v1/messages') {
        res.writeHead(200, Object.assign({ 'content-type': 'text/event-stream' }, cors));
        await write('event: message_start\ndata: ' + JSON.stringify({ type: 'message_start', message: { usage: { input_tokens: tin, output_tokens: 1 } } }) + '\n\n');
        if (j.tools) {
          // What a web search looks like: a line of talk, the search, its results, then the reply.
          await write('event: content_block_delta\ndata: ' + JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Let me check.' } }) + '\n\n');
          await write('event: content_block_start\ndata: ' + JSON.stringify({ type: 'content_block_start', index: 1, content_block: { type: 'server_tool_use', id: 's1', name: 'web_search' } }) + '\n\n');
          await write('event: content_block_start\ndata: ' + JSON.stringify({ type: 'content_block_start', index: 2, content_block: { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', url: 'https://example.org/tide-pools', title: 'Tide pools' }] } }) + '\n\n');
        }
        for (const p of parts) await write('event: content_block_delta\ndata: ' + JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: p } }) + '\n\n');
        await write('event: message_delta\ndata: ' + JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: tout } }) + '\n\n');
      } else if (req.url === '/v1/responses') {
        res.writeHead(200, Object.assign({ 'content-type': 'text/event-stream' }, cors));
        for (const p of parts) await write('event: response.output_text.delta\ndata: ' + JSON.stringify({ type: 'response.output_text.delta', delta: p }) + '\n\n');
        await write('event: response.completed\ndata: ' + JSON.stringify({ type: 'response.completed', response: { usage: { input_tokens: tin, output_tokens: tout }, output: j.tools ? [{ type: 'web_search_call' }, { type: 'message', content: [{ type: 'output_text', annotations: [{ type: 'url_citation', url: 'https://example.org/tide-pools', title: 'Tide pools' }] }] }] : [] } }) + '\n\n');
      } else { res.writeHead(404, cors); }
      res.end();
    });
  });
  return new Promise((resolve) => server.listen(port || 0, '127.0.0.1', () => resolve({ server, log, port: server.address().port, url: 'http://127.0.0.1:' + server.address().port })));
}
module.exports = { start, replyFor };
if (require.main === module) start(Number(process.argv[2]) || 8765).then((s) => console.log('Isa test server on ' + s.url));
