import crypto from 'node:crypto';
// Storage: Upstash Redis, added from the Vercel dashboard
async function redis(...cmd) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  const r = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: JSON.stringify(cmd) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}
// save only if nobody else changed the match in the meantime
const SWAP = "if redis.call('hget',KEYS[1],ARGV[1])==ARGV[2] then redis.call('hset',KEYS[1],ARGV[1],ARGV[3]) return 1 end return 0";
const store = {
  get: async id => JSON.parse(await redis('HGET', 'tt', id)),
  set: (id, m) => redis('HSET', 'tt', id, JSON.stringify(m)),
  del: id => redis('HDEL', 'tt', id),
  all: async () => (await redis('HVALS', 'tt')).map(x => JSON.parse(x))
};
const rid = n => crypto.randomBytes(n).toString('hex');
const clean = (s, d) => String(s || '').trim().slice(0, 40) || d;

const fresh = () => ({ pts: [0, 0], won: [0, 0], games: [], first: 0 });
function view(m) {
  const s = m.score, total = s.pts[0] + s.pts[1];
  const turn = s.pts[0] >= 10 && s.pts[1] >= 10 ? total - 10 : Math.floor(total / 2);
  const need = Math.ceil(m.bestOf / 2);
  return { id: m.id, title: m.title, names: m.names, bestOf: m.bestOf, ...s,
    server: (s.first + s.games.length + turn) % 2,
    winner: s.won[0] >= need ? 0 : s.won[1] >= need ? 1 : null };
}
function act(m, a) {
  const s = m.score;
  if (a.type === 'undo') { if (m.history.length) m.score = m.history.pop(); return; }
  const before = JSON.parse(JSON.stringify(s));
  if (a.type === 'point' && (a.p === 0 || a.p === 1) && view(m).winner === null) {
    s.pts[a.p]++;
    if (s.pts[a.p] >= 11 && s.pts[a.p] - s.pts[1 - a.p] >= 2) {
      s.games.push(s.pts); s.won[a.p]++; s.pts = [0, 0];
    }
  } else if (a.type === 'server') s.first = 1 - s.first;
  else if (a.type === 'reset') m.score = fresh();
  else return;
  m.history.push(before);
}
const names = (b, m) => {
  m.title = clean(b.title, m.title);
  m.names = [clean(b.a, m.names[0]), clean(b.b, m.names[1])];
};

const CSS = `<style>
*{box-sizing:border-box}body{margin:0;font-family:'Barlow Semi Condensed',Arial Narrow,sans-serif;background:#0f4c81;color:#fff;font-size:18px}
main{max-width:720px;margin:auto;padding:16px}input,select,button{font:inherit;padding:10px;border-radius:6px;border:0}
input,select{width:100%;margin:4px 0}button{background:#ff8a1f;color:#14202b;font-weight:700;cursor:pointer}
.row{display:flex;gap:8px;flex-wrap:wrap}.row>*{flex:1}section{border-top:2px solid #fff;padding:14px 0}a{color:#ffd2a6}
.pt{height:38vh;font-size:22px;background:#fff}.pt b{display:block;font-size:110px;line-height:1.1}
</style>`;
const page = (body, js, head = CSS) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>TT Score</title><link href="https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@500;700&display=swap" rel="stylesheet">${head}${body}<script>
const $=s=>document.querySelector(s),q=new URLSearchParams(location.search),key=q.get('key')||'',id=location.pathname.split('/')[2];
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const post=(u,b)=>fetch(u,{method:'POST',body:JSON.stringify(b)}).then(r=>{if(!r.ok)alert('Not saved. Check the link and key.');return r}).catch(()=>alert('No connection. Try again.'));
let last;
async function watch(cb){try{const r=await fetch('/api/view/'+id,{cache:'no-store'});if(r.ok){const t=await r.text();if(t!==last){last=t;cb(JSON.parse(t))}}}catch{}setTimeout(()=>watch(cb),2000)}
${js}</script>`;

const DASH = page(`<main><h1>Tournament dashboard</h1>
<input id="title" placeholder="Table or round, e.g. Table 1 Final">
<div class="row"><input id="a" placeholder="Player or team A"><input id="b" placeholder="Player or team B"></div>
<div class="row"><select id="bo"><option value="3">Best of 3</option><option value="5" selected>Best of 5</option><option value="7">Best of 7</option></select>
<button id="add">Create match</button></div><div id="list"></div></main>`, `
async function load(){
 const r=await fetch('/api/matches?key='+encodeURIComponent(key));
 if(!r.ok){$('#list').textContent='Open this page as /?key=YOUR_ADMIN_KEY';return}
 const L=await r.json();
 $('#list').innerHTML=L.map(m=>{const ref=location.origin+'/ref/'+m.id+'?key='+m.key,obs=location.origin+'/overlay/'+m.id;
 return '<section><b>'+esc(m.title)+'</b>: '+esc(m.names[0])+' v '+esc(m.names[1])+' ('+m.won.join('-')+')'+
 [['Referee',ref],['OBS',obs]].map(([n,u])=>'<div class="row"><a href="'+u+'" target="_blank">'+n+' console link</a><button data-copy="'+u+'">Copy '+n+' link</button></div>').join('')+
 '<div class="row"><button data-del="'+m.id+'">Delete match</button></div></section>'}).join('')||'<p>No matches yet. Create one above.</p>';
}
$('#add').onclick=async()=>{await post('/api/matches?key='+encodeURIComponent(key),{title:$('#title').value,a:$('#a').value,b:$('#b').value,bestOf:+$('#bo').value});load()};
$('#list').onclick=async e=>{const d=e.target.dataset;
 if(d.copy)prompt('Copy this link',d.copy);
 if(d.del&&confirm('Delete this match?')){await post('/api/delete/'+d.del+'?key='+encodeURIComponent(key),{});load()}};
load();`);

const REF = page(`<main><h2 id="title"></h2><p id="info"></p>
<div class="row"><button class="pt" id="p0"></button><button class="pt" id="p1"></button></div>
<section class="row"><button id="undo">Undo</button><button id="server">Change first server</button><button id="reset">Reset match</button></section>
<section><input id="t" aria-label="Match title"><div class="row"><input id="a" aria-label="Name A"><input id="b" aria-label="Name B"></div><button id="names">Save names</button></section></main>`, `
const send=a=>post('/api/match/'+id+'?key='+key,a);
watch(m=>{if(!m){document.body.textContent='This match was deleted.';return}
 $('#title').textContent=m.title;
 $('#info').textContent=m.winner!==null?m.names[m.winner]+' wins the match '+m.won.join('-'):'Games '+m.won.join('-')+'. Serving: '+m.names[m.server]+'. '+m.games.map(g=>g.join('-')).join(', ');
 [0,1].forEach(i=>$('#p'+i).innerHTML=esc(m.names[i])+'<b>'+m.pts[i]+'</b>');
 [['t',m.title],['a',m.names[0]],['b',m.names[1]]].forEach(([k,v])=>{const el=$('#'+k);if(el!==document.activeElement&&el.dataset.v!==v)el.value=el.dataset.v=v})});
[0,1].forEach(p=>$('#p'+p).onclick=()=>send({type:'point',p}));
$('#undo').onclick=()=>send({type:'undo'});$('#server').onclick=()=>send({type:'server'});
$('#reset').onclick=()=>confirm('Reset all scores?')&&send({type:'reset'});
$('#names').onclick=()=>send({type:'names',title:$('#t').value,a:$('#a').value,b:$('#b').value});`);

const OBS = page(`<div id="box"></div>`, `
watch(m=>{if(!m){$('#box').innerHTML='';return}
 $('#box').innerHTML='<table><caption>'+esc(m.title)+', best of '+m.bestOf+'</caption>'+[0,1].map(i=>'<tr><td class="n">'+esc(m.names[i])+'</td><td class="s">'+(m.winner===null&&m.server===i?'●':'')+'</td>'+
 m.games.map(g=>'<td>'+g[i]+'</td>').join('')+'<td class="g">'+m.won[i]+'</td><td class="p">'+m.pts[i]+'</td></tr>').join('')+'</table>'});`,
`<style>body{margin:12px;background:transparent;color:#fff;font:700 28px 'Barlow Semi Condensed',Arial Narrow,sans-serif}
table{border-collapse:collapse;background:#0f4c81}caption{background:#14202b;text-align:left;padding:4px 12px;font-size:18px;white-space:nowrap}
td{padding:6px 12px;text-align:center;border-top:2px solid #fff}.n{text-align:left;min-width:260px}.s{color:#ff8a1f;width:36px}
.g{background:#14202b}.p{background:#ff8a1f;color:#14202b;min-width:64px;font-size:36px}</style>`);


const reply = (body, status = 200, type = 'application/json') =>
  new Response(body, { status, headers: { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' } });

async function handle(req) {
  const u = new URL(req.url);
  const path = u.searchParams.has('path') ? '/' + u.searchParams.get('path') : u.pathname;
  const [, a, b, id] = path.split('/');
  const key = u.searchParams.get('key') || '', ADMIN = process.env.ADMIN_KEY;
  const isAdmin = !!ADMIN && key === ADMIN;
  if (req.method === 'GET') {
    if (!a) return reply(DASH, 200, 'text/html');
    if (a === 'ref') return reply(REF, 200, 'text/html');
    if (a === 'overlay') return reply(OBS, 200, 'text/html');
    if (a === 'api' && b === 'view' && id) {
      const m = await store.get(id);
      return reply(JSON.stringify(m ? view(m) : null));
    }
    if (a === 'api' && b === 'matches' && isAdmin) {
      const all = await store.all();
      return reply(JSON.stringify(all.map(m => ({ ...view(m), key: m.key }))));
    }
    return reply('{}', a === 'api' ? 403 : 404);
  }
  let d;
  try { d = (await req.json()) || {}; } catch { return reply('{}', 400); }
  if (b === 'matches' && isAdmin) {
    const m = { id: rid(4), key: rid(8), title: 'Match', names: ['Player A', 'Player B'], bestOf: [3, 5, 7].includes(d.bestOf) ? d.bestOf : 5, score: fresh(), history: [] };
    names(d, m); await store.set(m.id, m); return reply('{}');
  }
  if (b === 'delete' && isAdmin && id) { await store.del(id); return reply('{}'); }
  if (b === 'match' && id) {
    for (let tries = 0; tries < 5; tries++) {
      const old = await redis('HGET', 'tt', id);
      const m = JSON.parse(old);
      if (!m || m.key !== key) return reply('{}', 403);
      if (d.type === 'names') names(d, m); else act(m, d);
      m.history = m.history.slice(-100);
      if (await redis('EVAL', SWAP, 1, 'tt', id, old, JSON.stringify(m))) return reply('{}');
    }
    return reply('{}', 409);
  }
  return reply('{}', 403);
};

export default { fetch: handle };
