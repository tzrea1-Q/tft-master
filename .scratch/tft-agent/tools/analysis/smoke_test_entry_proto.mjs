import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
const [,, file, outDir] = process.argv;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--remote-debugging-port=9333', '--user-data-dir=' + mkdtempSync(outDir + '/chr-'), '--window-size=1400,900', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws; for (let i = 0; i < 40; i++) { try { const r = await fetch('http://127.0.0.1:9333/json'); const t = (await r.json()).find(x => x.type === 'page'); ws = new WebSocket(t.webSocketDebuggerUrl); break; } catch { await sleep(250); } }
await new Promise(r => ws.onopen = r);
let id = 0; const pend = {}; const errs = [];
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; } if (d.method === 'Runtime.exceptionThrown') errs.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errs.push('console: ' + JSON.stringify(d.params.args.map(a => a.value))); };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) errs.push('eval: ' + r.result.exceptionDetails.exception?.description); return r.result.result?.value; };
await send('Runtime.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
for (const v of ['A', 'B', 'C']) {
  await send('Page.navigate', { url: 'file://' + file + '?variant=' + v }); await sleep(2500);
  await ev(`document.getElementById('next').click()`); await ev(`document.getElementById('next').click()`); await ev(`document.getElementById('next').click()`);
  console.log(v, 'pinyin loaded:', await ev(`!!window.pinyinPro && UNITS.find(u=>u.name==='阿狸').ini`), '| pending:', await ev(`S.pending.length`), '| search al:', await ev(`search('al').slice(0,3).map(u=>u.name).join(',')`));
  // T1
  await ev(`document.querySelector('[data-task="1"]').click()`);
  if (v === 'A') await ev(`document.querySelector('[data-a-all]').click()`);
  if (v === 'B') await ev(`document.querySelector('[data-b-all]').click()`);
  if (v === 'C') await ev(`(()=>{const q=document.getElementById('cq');q.value='';q.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))})()`);
  console.log(v, 'T1 result:', await ev(`JSON.stringify(S.results)`), 'bench', await ev(`S.bench.length`));
  // T2
  await ev(`document.querySelector('[data-task="2"]').click()`);
  const want = await ev(`BY_ID[S.task.want].name`);
  if (v === 'A') { await ev(`document.querySelector('[data-a-open="bench"]').click()`); await ev(`document.querySelector('[data-a-star="2"]').click()`); await ev(`(()=>{const q=document.getElementById('aq');q.value=${JSON.stringify(want)};q.dispatchEvent(new Event('input'));const n=document.getElementById('aq');n.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))})()`); }
  if (v === 'B') { await ev(`document.querySelector('.slots.bench [data-b-empty]').click()`); await ev(`document.querySelector('[data-b-pstar="2"]').click()`); await ev(`(()=>{const q=document.getElementById('bq');q.value=${JSON.stringify(want)};q.dispatchEvent(new Event('input'));const n=document.getElementById('bq');n.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))})()`); }
  if (v === 'C') { await ev(`(()=>{const q=document.getElementById('cq');q.value=${JSON.stringify(want + '2')};q.dispatchEvent(new Event('input'));const n=document.getElementById('cq');n.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))})()`); }
  console.log(v, 'T2 want', want, '→', await ev(`JSON.stringify(S.results)`));
  // T3: start, then programmatically enter required board via the variant's search path for first unit only, then check state
  await ev(`document.querySelector('[data-task="3"]').click()`);
  console.log(v, 'T3 desc:', (await ev(`S.task&&S.task.desc`))?.slice(0, 80), '| board now', await ev(`S.board.length`));
  const shot = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${outDir}/variant-${v}.png`, Buffer.from(shot.result.data, 'base64'));
}
console.log('ERRORS:', errs.length ? errs : 'none');
ws.close(); chrome.kill();
