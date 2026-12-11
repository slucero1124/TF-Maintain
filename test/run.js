/* TF-Maintain headless regression run.
   Usage:  node test/run.js        (uses the pre-installed Playwright + Chromium)
   Serves the repo on a local port, swaps Trello's power-up.min.js for a mock,
   and drives every mode: scheduling math, standalone editor, card face,
   connector (badges, deterministic URL, comment queue flush), dashboard. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const FILE = 'tf-maintain.html';
let pass = 0, fail = 0;
function ok(cond, name, extra){ if(cond){ pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); } }

/* ---- syntax check every inline <script> block ---- */
const html = fs.readFileSync(path.join(ROOT, FILE), 'utf8');
const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tfm-'));
blocks.forEach((b, i) => { const f = path.join(tmp, 'b' + i + '.js'); fs.writeFileSync(f, b); try{ execSync('node --check ' + f); ok(true, 'syntax: script block ' + i); }catch(e){ ok(false, 'syntax: script block ' + i, String(e.stderr)); } });
const ver = (html.match(/var VERSION = '([^']+)'/) || [])[1];
ok(!!ver, 'VERSION present: ' + ver);

/* ---- mock Trello client library ---- */
const STUB = `
(function(){
  var top = window.top;
  top.__store = top.__store || {card:{}, board:{}};
  top.__sets = top.__sets || [];
  top.__modals = top.__modals || [];
  function merge(scope, obj){ var s = top.__store[scope]; Object.keys(obj).forEach(function(k){ s[k] = JSON.parse(JSON.stringify(obj[k])); }); }
  var t = {
    get: function(scope, vis, key){ var s = top.__store[scope] || {}; return Promise.resolve(key ? (s[key] === undefined ? undefined : JSON.parse(JSON.stringify(s[key]))) : JSON.parse(JSON.stringify(s))); },
    set: function(scope, vis, k, v){ var o = typeof k === 'string' ? (function(){ var x = {}; x[k] = v; return x; })() : k; merge(scope, o); top.__sets.push({scope:scope, from:location.search, data:JSON.parse(JSON.stringify(o))}); return Promise.resolve(); },
    member: function(){ return Promise.resolve({fullName:'Steven Lucero', username:'steven'}); },
    board: function(){ return Promise.resolve({members:[{fullName:'Valerie Bravo'},{fullName:'Tristan Adams'}]}); },
    modal: function(o){ top.__modals.push(o); return Promise.resolve(); },
    sizeTo: function(sel){ try{ top.__sized = document.querySelector(sel).getBoundingClientRect().height; }catch(e){} return Promise.resolve(); },
    render: function(){},
    showCard: function(id){ top.__shown = id; },
    getContext: function(){ return {theme:'dark', card:'card1', board:'board1'}; },
    signUrl: function(u){ return u + '#signed'; },
    storeSecret: function(k, v){ top.__secrets = top.__secrets || {}; top.__secrets[k] = v; return Promise.resolve(); },
    loadSecret: function(k){ return Promise.resolve((top.__secrets || {})[k]); },
    __opts: null,
    getRestApi: function(){ if(!(t.__opts && t.__opts.appKey)) throw new Error('appKey required'); return { isAuthorized: function(){ return Promise.resolve(!!top.__authorized); }, getToken: function(){ return Promise.resolve(top.__authorized ? 'tok' : null); }, authorize: function(){ top.__authorized = true; return Promise.resolve('tok'); } }; }
  };
  window.TrelloPowerUp = { iframe: function(o){ top.__iframeOpts = top.__iframeOpts || []; top.__iframeOpts.push(o); t.__opts = o; return t; }, initialize: function(caps, opts){ t.__opts = opts; top.__caps = caps; top.__capT = t; top.__initOpts = opts; } };
})();`;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if(u.pathname === '/harness.html'){ res.writeHead(200, {'content-type':'text/html'}); res.end('<!doctype html><html><body><script>window.__relays=[];var bc=new BroadcastChannel("tf-maint");bc.onmessage=function(e){window.__relays.push(e.data)};</script></body></html>'); return; }
  const f = path.join(ROOT, u.pathname);
  if(!f.startsWith(ROOT) || !fs.existsSync(f)){ res.writeHead(404); res.end(); return; }
  res.writeHead(200, {'content-type':'text/html; charset=utf-8'}); res.end(fs.readFileSync(f));
});

(async () => {
  await new Promise(r => server.listen(0, r));
  const BASE = 'http://localhost:' + server.address().port;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport:{width:900, height:1000} });
  await ctx.addInitScript(() => { window.__TODAY = '2026-11-20'; }); // pinned Friday for every page and frame
  await ctx.route('https://p.trellocdn.com/**', r => r.fulfill({ contentType:'application/javascript', body: STUB }));
  let posted = [];
  await ctx.route('https://api.trello.com/**', r => { posted.push({method:r.request().method(), url:r.request().url()}); r.fulfill({contentType:'application/json', body:'{}'}); });
  const errors = [];
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));

  /* ===== 1. scheduling math (standalone) ===== */
  console.log('\nScheduling');
  await page.goto(BASE + '/' + FILE);
  const R = await page.evaluate(() => {
    window.__TODAY = '2026-11-20'; // Friday
    var T = today(), st = function(k){ var s = slotStatus(k, k.ld, T); return s.st + ' ' + ymd(s.open) + ' ' + ymd(s.due); };
    var out = {};
    out.over   = st({ev:'2w', w:3, ld:'2026-11-02'});
    out.due    = st({ev:'2w', w:3, ld:'2026-11-06'});
    out.up     = st({ev:'2w', w:3, ld:'2026-11-09'});
    out.wkend  = st({ev:'2w', w:3, ld:'2026-11-07'});
    out.never  = st({ev:'1m', w:5, c:'2026-11-20'});
    out.fixOver= st({ev:'1m', w:3, md:'f', an:'2026-11-01'});
    out.fixDone= st({ev:'1m', w:3, md:'f', an:'2026-11-01', ld:'2026-11-03'});
    out.fixFut = st({ev:'1w', w:2, md:'f', an:'2026-11-23'});
    out.monthEnd = ymd(addM(new Date(2026,0,31), 1));
    out.ancW = resolveAnchor('f:w1'); out.ancM = resolveAnchor('f:m1');
    var unitK = {ev:'1w', w:2, ap:'m', m:['Bambu X1C|#1','Bambu X1C|#2'], lu:{'Bambu X1C|#1':'2026-11-19'}, c:'2026-11-20'};
    var su = statusOf(unitK, T); out.unit = su.st + ' ' + su.doneN + '/' + su.total;
    out.lbl = [mLabel('Bambu X1C|#2'), mLabel('Form 4B|'), mFull('Bambu X1C|#2')].join('/');
    out.mins = [fmtMin(5), fmtMin(60), fmtMin(90), fmtMin(75)].join('/');
    out.noAir = BUILTIN.every(function(t){ return !/compressor/i.test(t.n); });
    out.dupes = []; var seenT = {}; BUILTIN.forEach(function(tp){ if(seenT[tp.id]) out.dupes.push(tp.id); seenT[tp.id] = 1; var seen = {}; tp.k.forEach(function(r){ var n = r[0].toLowerCase(); if(seen[n]) out.dupes.push(tp.id + ': ' + r[0]); seen[n] = 1; }); });
    out.tpls = BUILTIN.filter(function(tp){ return /^(fdm|sla|mjf)$/.test(tp.id); }).sort(function(a,b){ return ['fdm','sla','mjf'].indexOf(a.id) - ['fdm','sla','mjf'].indexOf(b.id); }).map(function(tp){ return tp.id + ':' + tp.n + ':' + tp.k.map(function(r){ return r[0]; }).join('|'); });
    out.groups = []; BUILTIN.forEach(function(tp){ if(out.groups.indexOf(tp.g) < 0) out.groups.push(tp.g); });
    out.sorted = out.groups.every(function(g){ var n = BUILTIN.filter(function(tp){ return tp.g === g; }).map(function(tp){ return tp.n.toLowerCase(); }); return n.join('|') === n.slice().sort().join('|'); });
    out.names3d = BUILTIN.filter(function(tp){ return tp.g === '3D printing'; }).map(function(tp){ return tp.n; });
    out.cnc = (BUILTIN.filter(function(tp){ return tp.id === 'cnc'; })[0] || {k:[]}).k.map(function(r){ return r[0]; }).join('|');
    var VERBS = /^(Agitate|Break|Change|Check|Clean|Clear|Drain|Dry-mop|Dust|Empty|Flush|Inspect|Keep|Lubricate|Mop|Oil|Organize|Purge|Refill|Reorganize|Restock|Return|Run|Shake|Sort|Sweep|Vacuum|Wipe|TF Benchy)\b/;
    out.verbFirst = []; BUILTIN.forEach(function(tp){ tp.k.forEach(function(r){ if(!VERBS.test(r[0])) out.verbFirst.push(r[0]); }); });
    out.facility = BUILTIN.filter(function(tp){ return tp.g === 'Facility'; }).map(function(tp){ return tp.n; });
    out.sites = SITES.map(function(x){ return x[0]; }).join(',');
    var old = norm({v:1, s:'both', u:['X1C #1','Prusa XL'], k:[{i:'q', n:'Plates', ev:'1w', w:3, ap:'u', lu:{'X1C #1':'2026-11-19'}, ow:'Technician'}], h:[{k:'q', d:1, u:['X1C #1'], p:{'X1C #1':'2026-11-01'}}], fl:[{i:'f', k:'q', d:1, u:['Prusa XL']}]});
    out.mig = {s:old.s, u:old.u, ap:old.k[0].ap, m:old.k[0].m, lu:old.k[0].lu, ow:old.k[0].ow, hu:old.h[0].u, hp:old.h[0].p, fu:old.fl[0].u};
    out.counts = cardCounts({k:[{i:'a',n:'a',ev:'2w',w:3,ld:'2026-11-02'},{i:'b',n:'b',ev:'2w',w:3,ld:'2026-11-06'},{i:'c',n:'c',ev:'2w',w:3,ld:'2026-11-09'}], u:[]}, T);
    out.badges = badgesFor({k:[{i:'a',n:'a',ev:'2w',w:3,ld:'2026-11-02'},{i:'b',n:'b',ev:'2w',w:3,ld:'2026-11-06'}]}, T).map(function(b){ return b.text + '/' + b.color; });
    out.noBadge = badgesFor({k:[{i:'c',n:'c',ev:'2w',w:3,ld:'2026-11-09'}]}, T).length + badgesFor(null, T).length;
    out.evText = ['1w','2w','1m','3m','12m','10d'].map(evText).join('|');
    return out;
  });
  ok(R.over === 'over 2026-11-16 2026-11-18', 'from-last: 2w after Mon Nov 2 is overdue by Fri Nov 20', R.over);
  ok(R.due === 'due 2026-11-20 2026-11-24', 'from-last: window of 3 workdays skips the weekend', R.due);
  ok(R.up === 'up 2026-11-23 2026-11-25', 'from-last: not open yet -> upcoming', R.up);
  ok(R.wkend.indexOf('up 2026-11-23') === 0, 'opening on a Saturday moves to Monday', R.wkend);
  ok(R.never === 'due 2026-11-20 2026-11-26', 'never done: opens on creation day', R.never);
  ok(R.fixOver === 'over 2026-11-02 2026-11-04', 'fixed monthly: Sunday anchor opens Monday; missed -> overdue', R.fixOver);
  ok(R.fixDone.indexOf('up 2026-12-01') === 0, 'fixed monthly: done this cycle -> next is Dec 1', R.fixDone);
  ok(R.fixFut.indexOf('up 2026-11-23') === 0, 'fixed: future anchor is upcoming', R.fixFut);
  ok(R.monthEnd === '2026-02-28', 'month math clamps Jan 31 + 1m to Feb 28', R.monthEnd);
  ok(R.ancW === '2026-11-23' && R.ancM === '2026-12-01', 'template anchors start at the next occurrence', [R.ancW, R.ancM]);
  ok(R.unit === 'due 1/2', 'specific machines: one done, one due -> due 1/2', R.unit);
  ok(R.lbl === '#2/Form 4B/Bambu X1C · #2', 'machine = model + machine name', R.lbl);
  ok(R.mins === '5 min/1 h/1.5 h/1 h 15 min', 'time needed labels', R.mins);
  ok(R.noAir, 'no shop air compressor template');
  ok(R.tpls.length === 3 && /^fdm:FDM 3D printer:.*Clean build plates \(wipe \+ IPA\).*Vacuum build chamber debris.*Check machine for open maintenance routines.*TF Benchy test print/.test(R.tpls[0]) && !/belt tension/i.test(R.tpls[0]), 'FDM 3D printer (merged generic + industrial)', R.tpls[0]);
  ok(/^sla:SLA 3D printer:.*Agitate resin.*Shake resin.*resin spills.*liquid hazardous waste volume\|Check solid hazardous waste volume$/.test(R.tpls[1]) && !/Resin and IPA waste/.test(R.tpls[1]), 'SLA 3D printer tasks', R.tpls[1]);
  ok(R.tpls[2] === 'mjf:MJF 3D printer:Check printer for open maintenance tasks|Empty the powder vacuum|Dry-mop the MJF area|Wipe down outside of machines', 'MJF tasks', R.tpls[2]);
  ok(R.dupes.length === 0, 'no duplicate templates or duplicate tasks within a template', R.dupes);
  ok(JSON.stringify(R.facility) === JSON.stringify(['Cleaning and organization','Dust and fume extraction','Restocking','Safety checks','SLA post-processing area','Waste and recycling']), 'facility templates (combined, alphabetical)', R.facility);
  ok(JSON.stringify(R.groups) === JSON.stringify(['3D printing','Machining and cutting','Other equipment','Facility']), 'template groups', R.groups);
  ok(R.sorted, 'templates alphabetical within each group');
  ok(JSON.stringify(R.names3d) === JSON.stringify(['DLP 3D printer','FDM 3D printer','MJF 3D printer','PolyJet 3D printer','SLA 3D printer']), '3D printer template names', R.names3d);
  ok(R.cnc && !/probe/i.test(R.cnc) && /Check coolant concentration/.test(R.cnc) && /router/i.test(R.cnc) && /manual machines/.test(R.cnc), 'CNC machining merges HAAS, routers, manual mill/lathe; no probe calibration', R.cnc);
  ok(R.verbFirst.length === 0, 'built-in task names start with a verb (or "TF Benchy")', R.verbFirst);
  ok(R.sites === 'davis,as', 'site: Davis or Aggie Square only (no Both)', R.sites);
  ok(R.mig.s === '' && R.mig.u === undefined && R.mig.ap === 'm' && JSON.stringify(R.mig.m) === '["Prusa XL|","X1C #1|"]' || JSON.stringify(R.mig.m) === '["X1C #1|","Prusa XL|"]', 'old units migrate to task machines', R.mig);
  ok(R.mig.lu && R.mig.lu['X1C #1|'] === '2026-11-19' && JSON.stringify(R.mig.ow) === '["Technician"]' && R.mig.hu[0] === 'X1C #1|' && R.mig.hp['X1C #1|'] === '2026-11-01' && R.mig.fu[0] === 'Prusa XL|', 'migration re-keys dates, history, flags, owners', R.mig);
  ok(R.counts.over === 1 && R.counts.due === 1 && R.counts.up === 1, 'card counts', R.counts);
  ok(JSON.stringify(R.badges) === '["1 overdue/yellow","1 due/blue"]', 'badges: amber overdue + blue due', R.badges);
  ok(R.noBadge === 0, 'no badge when nothing is due, or no routine');
  ok(R.evText === 'Weekly|Every 2 weeks|Monthly|Quarterly|Yearly|Every 10 days', 'interval labels', R.evText);

  /* ===== 2. state rules ===== */
  console.log('\nState rules');
  const St = await page.evaluate(() => {
    window.__TODAY = '2026-11-20'; _member = 'Steven L.';
    S = blank(); S.k.push({i:'t1', n:'Sweep shop floor', ev:'2w', w:3, ld:'2026-11-02'});
    var out = {};
    mutate(function(){ logDone(S.k[0], null, {nt:'all good'}); });
    out.ld = S.k[0].ld; out.h = S.h.length; out.by = S.h[0].by;
    mutate(function(){ undoRecent(S.k[0]); });
    out.undoLd = S.k[0].ld; out.undoH = S.h.length;
    for(var i=0;i<45;i++) S.h.push({k:'t1', d:1700000000+i*86400, by:'Valerie B.'});
    mutate(function(){});
    out.hAfter = S.h.length; out.marker = S.h[0] && S.h[0].ar === (S.q[0] && S.q[0].i) && S.h[0].n; out.q = S.q.length; out.qText = S.q[0] && S.q[0].x.split('\n')[0];
    out.qLines = S.q[0] && S.q[0].x.split('\n').length;
    // second archive: recent (24 h) entries stay, old marker becomes a line in the new comment
    _qh = S.q[S.q.length-1].i; // first archive posted
    for(var i2=0;i2<45;i2++) S.h.push({k:'t1', d:1700000000+i2*86400, by:'Tristan A.'});
    S.h.push({k:'t1', d:nowSec() - 3600, by:'Olivia'});
    mutate(function(){});
    out.arch2 = {h:S.h.length, recentKept: S.h[1] && S.h[1].by === 'Olivia', mentionsPrev: /earlier history \(45 entries\) archived in a previous comment/.test(S.q[S.q.length-1].x)};
    S.q = []; S.h = [];
    var snap = JSON.stringify(S);
    out.refused = mutate(function(){ for(var j=0;j<200;j++) S.k.push({i:'z'+j, n:'Task number ' + j, ev:'1w', w:3}); });
    out.unchanged = JSON.stringify(S) === snap;
    mutate(function(){ addFlag(S.k[0], ['X1C'], 'nozzle clog'); });
    out.fl = S.fl.length; out.flagComment = S.q[S.q.length-1].x;
    _qh = S.q[S.q.length-1].i; mutate(function(){});
    out.pruned = S.q.length;
    // 24-hour recency
    S.h = [{k:'t1', d:nowSec() - 23*3600, by:'A'}, {k:'t1', d:nowSec() - 25*3600, by:'B'}];
    var dr = doneRecent(S.k[0]); out.recent = dr.any + '/' + dr.by;
    S.h = [{k:'t1', d:nowSec() - 25*3600, by:'B'}]; out.stale = doneRecent(S.k[0]).any;
    return out;
  });
  ok(St.ld === '2026-11-20' && St.h === 1 && St.by === 'Steven L.', 'logging sets last done and records who', St);
  ok(St.undoLd === '2026-11-02' && St.undoH === 0, 'tap again undoes and restores the previous date', St);
  ok(St.hAfter === 1 && St.q === 1 && /history archive/.test(St.qText), 'history over the limit: all of it goes into one archive comment', St);
  ok(St.arch2.h === 2 && St.arch2.recentKept && St.arch2.mentionsPrev, 'later archive keeps the last 24 h for undo and references the earlier archive', St.arch2);
  ok(St.marker === 45, 'a marker line in the history points to the archive comment', St.marker);
  ok(St.qLines >= 16, 'archive comment lists the moved entries', St.qLines);
  ok(St.refused === false && St.unchanged, 'over the 4 KB cap: change refused and rolled back');
  ok(St.fl === 1 && /issue flagged/.test(St.flagComment) && /X1C/.test(St.flagComment) && /nozzle clog/.test(St.flagComment), 'flag creates an open issue and queues a comment', St.flagComment);
  ok(St.pruned === 0, 'comments already posted by the connector are pruned on the next write');
  ok(St.recent === 'true/A' && St.stale === false, 'recently completed = last 24 hours only', [St.recent, St.stale]);

  /* ===== 3. standalone editor ===== */
  console.log('\nEditor (standalone)');
  await page.evaluate(() => { try{ localStorage.clear(); }catch(e){} });
  await page.goto(BASE + '/' + FILE);
  ok(await page.isVisible('#app') && !(await page.isVisible('#summaryView')), 'standalone shows the editor only');
  ok((await page.textContent('#verInline')) === 'v' + ver, 'version in header');
  ok(await page.isVisible('text=Add a maintenance routine'), 'empty card opens at the routine picker');
  const nTpl = await page.$$eval('.tpl', b => b.length);
  ok(nTpl >= 20, 'built-in templates listed: ' + nTpl);
  await page.click('.tpl[data-t="sla"]');
  ok(await page.isVisible('text=Check Form Wash IPA concentration'), 'template preview shows its tasks');
  const heads = await page.$$eval('.prev th', x => x.map(e => e.textContent));
  ok(heads.indexOf('Time') >= 0 && heads.indexOf('Schedule') >= 0 && heads.indexOf('Reading') < 0 && heads.indexOf('Applies to') >= 0, 'template table: Schedule + Time columns, no Reading column', heads);
  ok((await page.$$eval('.selRow', x => x.length)) === 10 && (await page.$$eval('.selRow:checked', x => x.length)) === 10, 'every template task has a check-box, all checked');
  await page.uncheck('#selAll');
  await page.click('[data-a="apply"]');
  ok((await page.$$eval('.trow', r => r.length)) === 0 && /Check at least one/.test(await page.textContent('#warn')), 'nothing checked: refused with a warning');
  await page.check('.selRow[data-i="0"]'); await page.check('.selRow[data-i="1"]'); await page.check('.selRow[data-i="2"]');
  await page.click('[data-a="apply"]');
  ok((await page.$$eval('.trow', r => r.length)) === 3, 'pick and choose: 3 of 10 SLA tasks added');
  const t0 = await page.evaluate(() => S.k[0]);
  ok(!t0.ap && !t0.m && t0.tn === 5, 'template task: machine not specified, brings time needed', t0);
  ok(await page.evaluate(() => BUILTIN.every(tp => tp.k.every(r => !r[3]))), 'no built-in template pre-populates machines');
  ok(!(await page.isVisible('text=Units')), 'no separate Units section');
  await page.click('[data-a="picker"]');
  ok(await page.isVisible('text=Add tasks from a template'), 'can add from a template again');
  await page.click('.tpl[data-t="sla"]');
  ok((await page.$$eval('.selRow:checked', x => x.length)) === 7 && await page.isVisible('text=(already on card)'), 'second visit: tasks already on the card start unchecked');
  await page.click('[data-a="apply"]');
  ok((await page.$$eval('.trow', r => r.length)) === 10, 'remaining 7 tasks added');
  // give the first task three machines via the input fields
  await page.click('.trow:first-child [data-a="edit"]');
  await page.click('#f_ap button[data-v="m"]');
  ok(!(await page.isVisible('#mPool')) && !(await page.isVisible('text=Select all')), 'no machine pick-list; just the input fields');
  for(const [mo, mn] of [['Form 3B',''],['Form 3BL',''],['Form 4B','#1'],['Form 4B','#9']]){ await page.fill('#mModel', mo); await page.fill('#mName', mn); await page.click('[data-a="madd"]'); }
  ok((await page.$$eval('#mList .mchip', x => x.length)) === 4, 'added machines listed under the inputs');
  await page.click('#mList [data-a="mrm"][data-u="Form 4B|#9"]');
  ok(JSON.stringify(await page.evaluate(() => E.draft.m)) === '["Form 3B|","Form 3BL|","Form 4B|#1"]', 'x removes a machine from the task', await page.evaluate(() => E.draft.m));
  await page.click('.trow:first-child [data-a="save"]');
  await page.click('.trow:first-child [data-a="log"]');
  ok(await page.isVisible('#lgUnits'), 'specific-machine task log form shows machine picks');
  await page.click('#lgUnits .pick[data-u="Form 3BL|"]');
  await page.fill('#lgNote', 'tank swapped');
  await page.check('#lgFlag');
  await page.click('[data-a="dolog"]');
  await page.waitForTimeout(400);
  const ed1 = await page.evaluate(() => ({h:S.h, fl:S.fl.length, q:S.q.length, stored: !!localStorage.getItem('tf-maintain-card')}));
  ok(ed1.h.length === 1 && ed1.h[0].u.length === 2 && ed1.h[0].u.indexOf('Form 3BL|') < 0 && ed1.h[0].nt === 'tank swapped', 'log with machine subset + note', ed1.h);
  ok(ed1.fl === 1 && ed1.q === 1, 'problem found -> flag + queued comment');
  ok(ed1.stored, 'saved to browser storage in standalone');
  ok(await page.isVisible('text=Open issues'), 'open issue listed in the editor');
  // edit: Save + Cancel replace Edit
  const before = await page.evaluate(() => JSON.stringify(S.k[1]));
  await page.click('.trow:nth-child(2) [data-a="edit"]');
  ok(await page.isVisible('.trow:nth-child(2) [data-a="save"]') && await page.isVisible('.trow:nth-child(2) [data-a="cancel"]') && !(await page.isVisible('.trow:nth-child(2) [data-a="edit"]')), 'editing: Edit becomes Save + Cancel');
  await page.fill('#f_n', 'Something else');
  await page.click('.trow:nth-child(2) [data-a="cancel"]');
  ok((await page.evaluate(() => JSON.stringify(S.k[1]))) === before, 'Cancel discards task edits');
  await page.click('.trow:nth-child(2) [data-a="edit"]');
  await page.fill('#f_n', 'Wipe build platforms with IPA');
  await page.fill('#f_evn', '3'); await page.selectOption('#f_evu', 'd');
  await page.fill('#f_tn', '20');
  ok(await page.isVisible('#owPool [data-o="Phyllicia"]') && await page.isVisible('#owPool [data-o="Olivia"]'), 'Phyllicia and Olivia offered as owners');
  await page.click('#owPool [data-o="Technician"]');
  await page.fill('#owOther', 'Hayley K.'); await page.click('[data-a="oadd"]');
  await page.click('#f_md button[data-v="f"]');
  ok(await page.isVisible('#f_an'), 'fixed schedule reveals its first due date');
  await page.click('#f_ap button[data-v="m"]');
  await page.fill('#mModel', 'Form 4B'); await page.fill('#mName', '#2'); await page.click('[data-a="madd"]');
  ok((await page.evaluate(() => E.draft.m)).indexOf('Form 4B|#2') >= 0, 'add a machine: model + machine name');
  ok((await page.evaluate(() => S.k[1].n)) !== 'Wipe build platforms with IPA', 'nothing saved until Save');
  await page.click('.trow:nth-child(2) [data-a="save"]');
  const ed2 = await page.evaluate(() => S.k[1]);
  ok(ed2.n === 'Wipe build platforms with IPA' && ed2.ev === '3d' && ed2.tn === 20 && ed2.md === 'f' && ed2.an, 'Save: name, interval, time needed, fixed schedule', ed2);
  ok(JSON.stringify(ed2.ow) === '["Technician","Hayley K."]', 'multiple owners, including a typed "other" name', ed2.ow);
  ok(ed2.m.indexOf('Form 4B|#2') >= 0, 'new machine saved on the task');
  ok(await page.isVisible('.trow:nth-child(2) [data-a="edit"]'), 'after Save the button reads Edit again');
  // new task: Not specified by default; Specific machine(s) needs a machine
  await page.click('[data-a="addtask"]');
  ok((await page.getAttribute('#f_ap button[data-v=""]', 'aria-pressed')) === 'true', 'Applies to defaults to Not specified');
  await page.fill('#f_n', 'Sweep resin room');
  await page.click('#f_ap button[data-v="m"]');
  await page.click('#row_new [data-a="save"]');
  ok(/at least one machine/.test(await page.textContent('#warn')), 'Specific machine(s) with none picked: refused');
  await page.click('#f_ap button[data-v=""]');
  await page.click('#row_new [data-a="save"]');
  const nt = await page.evaluate(() => S.k[S.k.length-1]);
  ok(nt.n === 'Sweep resin room' && !nt.ap && !nt.m, 'new task saved, machine not specified', nt);
  // site toggle
  await page.click('#siteSeg button[data-v="as"]');
  ok((await page.evaluate(() => S.s)) === 'as' && (await page.$$eval('#siteSeg button', b => b.length)) === 2, 'site: two options');
  // cancel changes
  ok(!(await page.isDisabled('#cancelAll')), 'Cancel changes enabled after edits');
  await page.click('[data-a="savetpl"]');
  await page.fill('#tplName', 'Our SLA routine'); await page.click('[data-a="dosavetpl"]');
  const bt = await page.evaluate(() => BOARD_T);
  const btIds = Object.keys(bt);
  ok(btIds.length === 1 && bt[btIds[0]].k.length === 11 && bt[btIds[0]].k[1][7] === 20, 'save routine as a board template (keeps time needed)', bt);
  await page.click('[data-a="picker"]');
  ok(await page.isVisible('text=Board templates') && await page.isVisible('.tpl >> text=Our SLA routine'), 'board template appears in the picker');
  await page.click('[data-a="closepicker"]');
  await page.click('[data-a="savetpl"]');
  await page.fill('#tplName', 'FDM 3D printer'); await page.click('[data-a="dosavetpl"]');
  const bt2 = await page.evaluate(() => ({fdm: BOARD_T.fdm && BOARD_T.fdm.n, edited: tplById('fdm').edited}));
  ok(bt2.fdm === 'FDM 3D printer' && bt2.edited, 'saving under a built-in name edits that built-in for the board');
  await page.click('#cancelAll');
  ok((await page.evaluate(() => S.k.length)) === 0 && await page.isVisible('text=Add a maintenance routine'), 'Cancel changes restores the card as it was when opened');
  await page.click('.tpl[data-t="clean"]'); await page.click('[data-a="apply"]');
  ok((await page.$$eval('.trow', r => r.length)) > 0, 'template added after Cancel changes');
  await page.click('[data-a="rmroutine"]'); await page.click('[data-a="rmroutine2"]');
  ok(await page.isVisible('text=Add a maintenance routine'), 'remove routine (two taps) returns to the picker');

  /* ===== 4. card face (summary) ===== */
  console.log('\nCard face');
  const todayStr = '2026-11-20';
  const MNT = { v:1, s:'davis', k:[
    {i:'a', n:'Sweep shop floor', ev:'2w', w:3, ld:'2026-10-01', tn:15},
    {i:'b', n:'Clean build plates', ev:'1w', w:3, ap:'m', m:['Bambu X1C|#1','Bambu X1C|#2','Prusa XL|'], lu:{'Bambu X1C|#1':'2026-11-19'}, c:'2026-11-20', ow:['Technician','Hayley K.']},
    {i:'c', n:'Probe calibration', ev:'3m', w:5, ld:'2026-11-19'},
    {i:'d', n:'Empty dust bins', ev:'1w', w:3, ld:'2026-11-20'}
  ], h:[{k:'d', d:1795176000 - 3*3600, by:'Valerie B.'}], fl:[], q:[] };
  const faceUrl = m => BASE + '/' + FILE + '?view=summary&th=dark&d=' + encodeURIComponent(JSON.stringify({m:m, q:0, n:'Steven L.'}));
  const hp = await ctx.newPage(); hp.on('pageerror', e => errors.push('harness: ' + e.message));
  await hp.goto(BASE + '/harness.html');
  const mount = async (src) => {
    await hp.evaluate(src => { document.body.querySelectorAll('iframe').forEach(f => f.remove()); window.__relays = []; window.__sets = []; window.__modals = []; var f = document.createElement('iframe'); f.style.cssText = 'width:440px;height:700px;border:0'; f.src = src; document.body.appendChild(f); }, src);
    await hp.waitForTimeout(500);
    return hp.frames()[1];
  };
  let fr = await mount(faceUrl(MNT));
  ok(!(await fr.isVisible('#app')), 'face never shows editor markup');
  ok(await hp.evaluate(() => (window.__iframeOpts || []).some(o => o && o.appKey && o.appName)), 'frames pass the API key + app name to Trello (needed for Authorize)');
  ok((await hp.evaluate(() => window.__sized)) > 150, 'face asks Trello to size it to its content');
  const fth = await fr.evaluate(() => ({mode: document.documentElement.getAttribute('data-color-mode'), cs: getComputedStyle(document.documentElement).colorScheme, bg: getComputedStyle(document.documentElement).backgroundColor, bbg: getComputedStyle(document.body).backgroundColor}));
  ok(fth.mode === 'dark' && fth.cs === 'dark' && fth.bg === 'rgba(0, 0, 0, 0)' && fth.bbg === 'rgba(0, 0, 0, 0)', 'face: dark theme, dark color-scheme, transparent background', fth);
  const g = await fr.$$eval('.sv-g', x => x.map(e => e.textContent));
  ok(JSON.stringify(g) === '["Overdue","Due now","Recently completed"]', 'groups: Overdue, Due now, Recently completed', g);
  ok(await fr.isVisible('.sv-t.done >> text=Empty dust bins') && await fr.isVisible('text=Valerie B.'), 'recently completed task listed with who did it');
  ok(await fr.isVisible('text=1 upcoming'), 'upcoming summarized in one line');
  ok((await fr.$$eval('.sv-uc', x => x.length)) === 3 && (await fr.$$eval('.sv-uc.on', x => x.length)) === 1, 'unit chips: one done, two open');
  ok(await fr.isVisible('text=Technician, Hayley K.'), 'owners shown on the task');
  ok(await fr.isVisible('text=15 min'), 'time needed shown on the task');
  ok(!(await fr.$('input,textarea,select')), 'card face has no input fields (one-tap only)');
  await fr.click('.sv-t.over .sv-chk');
  await hp.waitForTimeout(900);
  let rel = await hp.evaluate(() => window.__relays.filter(r => r.type === 'save').pop());
  ok(rel && rel.data.mnt.k[0].ld === todayStr && rel.data.mnt.h[1].by === 'Steven L.', 'tap: relayed save to the connector with date + member', rel && rel.data.mnt.h);
  ok(await hp.evaluate(() => window.__sets.some(s => s.data.mnt)), 'tap: direct t.set also attempted');
  ok(await fr.isVisible('.sv-t.done >> text=Sweep shop floor'), 'done task moves to Recently completed');
  await fr.click('.sv-t.done:has-text("Sweep shop floor") .sv-chk'); await hp.waitForTimeout(900);
  rel = await hp.evaluate(() => window.__relays.filter(r => r.type === 'save').pop());
  ok(rel.data.mnt.k[0].ld === MNT.k[0].ld && rel.data.mnt.h.length === 1, 'tap again: undo restores the old date');
  ok((await fr.textContent('.sv-uc[data-u="Bambu X1C|#2"]')).trim() === '#2', 'machine chip shows the machine name');
  await fr.click('.sv-uc[data-u="Prusa XL|"]'); await hp.waitForTimeout(900);
  rel = await hp.evaluate(() => window.__relays.filter(r => r.type === 'save').pop());
  ok(rel.data.mnt.k[1].lu['Prusa XL|'] === todayStr && rel.data.mnt.h[1].u[0] === 'Prusa XL|', 'machine chip logs that machine only');
  await fr.click('.sv-t.due .sv-chk'); await hp.waitForTimeout(900);
  rel = await hp.evaluate(() => window.__relays.filter(r => r.type === 'save').pop());
  ok(rel.data.mnt.k[1].lu['Bambu X1C|#2'] === todayStr, 'checkbox on a specific-machine task logs the remaining machines');
  await fr.click('[data-a="flag"][data-k="a"]'); await hp.waitForTimeout(900);
  rel = await hp.evaluate(() => window.__relays.filter(r => r.type === 'save').pop());
  ok(rel.data.mnt.fl.length === 1 && rel.data.mnt.q.length === 1, 'flag icon: open issue + queued comment');
  ok(await fr.isVisible('text=Open issues'), 'open issue shown at the top of the face');
  await fr.click('[data-a="note"][data-k="a"]'); await hp.waitForTimeout(200);
  const mo = await hp.evaluate(() => window.__modals.pop());
  ok(mo && /view=editor/.test(mo.url) && /task=a/.test(mo.url) && /do=log/.test(mo.url), 'note icon hands off to the expanded view at that task', mo);
  fr = await mount(faceUrl(null));
  ok(await fr.isVisible('text=No maintenance routine'), 'empty card: plain "No maintenance routine"');
  await fr.click('[data-a="add"]'); await hp.waitForTimeout(200);
  ok(/view=editor/.test((await hp.evaluate(() => window.__modals.pop()) || {}).url || ''), 'Add routine opens the expanded view');
  await hp.evaluate(() => document.documentElement.setAttribute('data-color-mode','light'));

  /* ===== 5. connector ===== */
  console.log('\nConnector');
  await hp.evaluate(m => { window.__store = {card:{mnt:m}, board:{}}; }, MNT);
  fr = await mount(BASE + '/' + FILE);
  const caps = await hp.evaluate(() => Object.keys(window.__caps || {}));
  ok(['card-badges','card-back-section','board-buttons'].every(c => caps.indexOf(c) >= 0), 'capabilities registered', caps);
  const cb = await hp.evaluate(async () => { var t = window.__capT; var a = await window.__caps['card-back-section'](t); var b = await window.__caps['card-back-section'](t); var bd = await window.__caps['card-badges'](t); var bb = window.__caps['board-buttons'](t); return {a:a.url||a.content.url, b:b.content.url, title:a.title, h:a.content.height, badges:bd.map(function(x){ return x.text; }), bb:bb[0].text}; });
  ok(cb.a === cb.b && !/cb=/.test(cb.a), 'identical data -> identical face URL (no cache-buster)');
  ok(/[?&]th=dark/.test(cb.a), 'connector passes Trello theme to the face');
  ok(/#signed$/.test(cb.a), 'face URL is signed (authenticates its Trello channel)');
  ok(cb.title === 'TF-Maintain v' + ver, 'section title carries the version', cb.title);
  ok(cb.h > 150 && cb.h <= 720, 'face height estimate: ' + cb.h);
  ok(JSON.stringify(cb.badges) === '["1 overdue","1 due"]', 'connector badges', cb.badges);
  ok(cb.bb === 'TF-Maintain', 'board button');
  ok(await hp.evaluate(() => (window.__initOpts || {}).appKey === 'c89327f7819118b25317794fb816c9fe'), 'connector passes the API key to Trello');
  await hp.evaluate(() => { window.__store.card = {}; });
  const empty = await hp.evaluate(async () => { var t = window.__capT; var a = await window.__caps['card-back-section'](t); var bd = await window.__caps['card-badges'](t); return {h:a.content.height, n:bd.length}; });
  ok(empty.n === 0 && empty.h <= 50, 'card without a routine: no badge, compact face');
  // relay save -> connector writes
  await hp.evaluate(() => { window.__sets = []; new BroadcastChannel('tf-maint').postMessage({type:'save', data:{mnt:{v:1,k:[],h:[],fl:[],q:[]}}}); });
  await hp.waitForTimeout(200);
  ok(await hp.evaluate(() => window.__sets.some(s => s.data.mnt)), 'connector performs relayed saves');
  // comment queue flush
  const fl = await fr.evaluate(async () => {
    CONFIG.APP_KEY = 'testkey'; window.top.__secrets = {tfm_token: 'b'.repeat(64)};
    var m = {v:1, k:[], h:[{ar:200, d:1, n:30}], fl:[], q:[{i:100, x:'first'}, {i:200, x:'second'}]}; window.top.__store.card.mnt = JSON.parse(JSON.stringify(m));
    var h = await flushQueue(window.top.__capT, m, 100);
    return {h:h, mntq: window.top.__store.card.mntq, q: window.top.__store.card.mnt.q.length, mk: window.top.__store.card.mnt.h.length};
  });
  ok(fl.h === 200 && fl.mntq && fl.mntq.h === 200, 'flush posts only unposted comments and records the high-water mark', fl);
  ok(fl.q === 0 && fl.mk === 1, 'once posted, the archive text is purged from the card right away (marker stays)', fl);
  ok(posted.length === 1 && posted[0].method === 'POST' && /cards\/card1\/actions\/comments/.test(posted[0].url) && /text=second/.test(posted[0].url) && /token=b{64}/.test(posted[0].url), 'comment POSTed to the card', posted);

  // manual archive button: needs authorization inside Trello
  await hp.evaluate(() => { window.__secrets = {}; window.__store.card = {mnt:{v:1, s:'davis', k:[{i:'a', n:'Sweep', ev:'1w', w:3}], h:[{k:'a', d:1700000000, by:'A'}, {k:'a', d:1700100000, by:'B'}], fl:[], q:[]}}; });
  fr = await mount(BASE + '/' + FILE + '?view=editor'); await hp.waitForTimeout(400);
  ok(!(await fr.isDisabled('#archNow')), 'Archive history button enabled when there is history to archive');
  await fr.click('#archNow'); await hp.waitForTimeout(200);
  ok(/Authorize TF-Maintain first/.test(await fr.textContent('#warn')) && (await hp.evaluate(() => window.__store.card.mnt.h.length)) === 2, 'not authorized: archive refused with a pointer to Authorize');
  await hp.evaluate(() => { window.__secrets = {tfm_token: 'c'.repeat(64)}; });
  fr = await mount(BASE + '/' + FILE + '?view=editor'); await hp.waitForTimeout(400);
  await fr.click('#archNow'); await hp.waitForTimeout(600);
  const arc = await hp.evaluate(() => window.__store.card.mnt);
  ok(arc.h.length === 1 && arc.h[0].ar && arc.h[0].n === 2 && arc.q.length === 1 && /history archive \(2 entries\)/.test(arc.q[0].x), 'Archive history: history saved as one queued comment + marker', arc);
  ok(await fr.isDisabled('#archNow'), 'nothing left to archive: button disabled');
  await hp.evaluate(q => { window.__store.card.mntq = {h:q}; window.__store.card.mnt.q = []; }, arc.q[0].i); await hp.waitForTimeout(1800);
  ok((await fr.evaluate(() => S.q.length)) === 0 && /archived to a card comment/.test(await fr.textContent('.arow')), 'once the connector posts it, the editor shows storage freed and the marker line', await fr.textContent('.arow'));

  // expanded view inside Trello: Authorize works
  await hp.evaluate(() => { window.__authorized = false; window.__secrets = {}; window.__store.card = {mnt:{v:1, s:'davis', k:[{i:'a', n:'Sweep', ev:'1w', w:3}], h:[], fl:[], q:[{i:1, x:'waiting'}]}}; });
  fr = await mount(BASE + '/' + FILE + '?view=editor');
  await hp.waitForTimeout(400);
  ok(await fr.isVisible('[data-a="authorize"]'), 'expanded view offers Authorize when not yet authorized');
  const au = await fr.evaluate(() => { window.__opened = []; window.open = function(u){ window.__opened.push(u); return {closed:false, close:function(){ this.closed = true; }}; }; return authUrl(); });
  ok(/^https:\/\/trello\.com\/1\/authorize\?/.test(au) && /callback_method=postMessage/.test(au) && /scope=read,write/.test(au) && /expiration=never/.test(au) && /key=c89327f7819118b25317794fb816c9fe/.test(au) && /return_url=http%3A%2F%2Flocalhost/.test(au), 'Authorize opens Trello\'s own approval page with our key', au);
  await fr.click('[data-a="authorize"]'); await hp.waitForTimeout(200);
  ok((await fr.evaluate(() => window.__opened.length)) === 1, 'one Trello window opened');
  await fr.evaluate(() => window.postMessage({type:'tfm-token', token:'a'.repeat(64)}, location.origin)); await hp.waitForTimeout(400);
  ok(await hp.evaluate(() => (window.__secrets || {}).tfm_token === 'a'.repeat(64)) && !(await fr.isVisible('[data-a="authorize"]')), 'token from Trello is stored for this member; Authorize link disappears');
  // closing the window without allowing gives a clear message
  await hp.evaluate(() => { window.__secrets = {}; });
  fr = await mount(BASE + '/' + FILE + '?view=editor'); await hp.waitForTimeout(400);
  await fr.evaluate(() => { window.open = function(){ return {closed:true, close:function(){}}; }; });
  await fr.click('[data-a="authorize"]'); await hp.waitForTimeout(1800);
  ok(/closed before Allow/.test(await fr.textContent('#warn')), 'closing the Trello window: clear message', await fr.textContent('#warn'));

  /* ===== 6. dashboard (standalone demo data) ===== */
  console.log('\nDashboard');
  const dp = await ctx.newPage(); dp.on('pageerror', e => errors.push('dash: ' + e.message));
  await dp.goto(BASE + '/' + FILE);
  await dp.evaluate(m => localStorage.setItem('tf-maintain-card', JSON.stringify(m)), MNT);
  await dp.goto(BASE + '/' + FILE + '?view=dash');
  ok(await dp.isVisible('#dashView') && !(await dp.isVisible('#app')), 'dashboard view');
  ok(/1 overdue · 1 due/.test(await dp.textContent('.dsum')), 'dashboard counts', await dp.textContent('.dsum'));
  await dp.selectOption('#dOwner', 'Technician');
  ok((await dp.$$eval('tbody tr', r => r.length)) === 1, 'owner filter');
  await dp.click('#dSite button[data-v="as"]');
  ok(/Nothing open/.test(await dp.textContent('tbody')), 'site filter (Davis card hidden under Aggie Square)');

  /* screenshots for a human glance */
  const shots = path.join(ROOT, 'test', 'shots'); fs.mkdirSync(shots, {recursive:true});
  fr = await mount(faceUrl(MNT)); await hp.evaluate(() => { document.body.style.background = '#1d2125'; });
  await hp.screenshot({path: path.join(shots, 'face.png'), clip:{x:0, y:0, width:460, height:420}});
  await page.goto(BASE + '/' + FILE); await page.evaluate(m => { localStorage.setItem('tf-maintain-card', JSON.stringify(m)); }, MNT);
  await page.goto(BASE + '/' + FILE); await page.screenshot({path: path.join(shots, 'editor.png'), fullPage:true});
  await dp.click('#dSite button[data-v="all"]'); await dp.selectOption('#dOwner', 'all'); await dp.screenshot({path: path.join(shots, 'dash.png')});

  ok(errors.length === 0, 'no page errors', errors);
  await browser.close(); server.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
