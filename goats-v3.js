/* Goat cards: one record per goat, dated events, due list and a buyer card.
   Loaded on demand by index.html, with its own collections, listeners and error handling,
   so a problem here can never stop the expense tracker.
   Cached by the service worker: when this file changes, rename it (goats-v4.js) in index.html and sw.js. */
const TYPES = {
  vaccine: ['💉', 'টিকা'], worm: ['💊', 'কৃমির ওষুধ'], sick: ['🤒', 'অসুখ'],
  weight: ['⚖️', 'ওজন'], breed: ['🍼', 'প্রজনন / বাচ্চা'], note: ['📝', 'অন্যান্য'],
};
const VACCINES = { ppr: 'পিপিআর', pox: 'গোট পক্স', fmd: 'ক্ষুরা রোগ', anthrax: 'তড়কা', et: 'এন্টারোটক্সিমিয়া' };
const SEX = { f: 'ছাগী', m: 'পাঁঠা', w: 'খাসি' };
const STATUS = { active: 'খামারে আছে', sold: 'বিক্রি হয়েছে', dead: 'মারা গেছে' };
const NEXT = { '3m': '৩ মাস পরে', '6m': '৬ মাস পরে', '12m': '১ বছর পরে', date: 'অন্য তারিখ', none: 'মনে করানোর দরকার নেই' };
export const DUE_KEY = 'goatfarm_due';

const CSS = `
.gv-bar{display:flex;gap:8px;margin:0 0 12px}.gv-bar .btn{flex:1;padding:14px 8px;font-size:15.5px}
#goatView .card{margin-bottom:12px}
.gv-goat,.gv-task{display:flex;gap:12px;align-items:center;text-align:left;width:100%;border:0;border-top:1px solid #e3ece5;background:none;padding:10px 0;min-height:56px}
#gvList .gv-goat:first-child,h2+.gv-task,.card>.gv-task:first-child{border-top:0}
.gv-task>b,.gv-task>span:nth-child(2){flex:1;min-width:0}.gv-ic{flex:none;font-size:24px;width:32px;text-align:center}.gv-go{flex:none;color:#55695c;font-size:20px}
.gv-no{flex:none;min-width:46px;height:46px;padding:0 8px;border-radius:12px;background:var(--g8);color:#fff;font-size:20px;font-weight:700;display:grid;place-items:center}
.gv-off .gv-no{background:var(--muted)}
.gv-sub{font-size:13px;color:#55695c;font-weight:400}
.gv-tag{display:inline-block;border-radius:8px;padding:2px 8px;font-size:12.5px;font-weight:600;background:var(--g1);color:var(--g8);white-space:nowrap}
.gv-tag.warn{background:#fff3d6;color:#8a4d00}.gv-tag.bad{background:#fdecea;color:#a93226}
.gv-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.gv-line{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:10px 0;border-top:1px solid #e3ece5}h2+.gv-line{border-top:0}
.gv-nums{display:grid;grid-template-columns:repeat(auto-fill,minmax(52px,1fr));gap:8px}
.gv-num{height:48px;border-radius:10px;border:1.5px solid #b9cfbf;background:#fff;font-weight:700;font-size:17px;padding:0 4px}
.gv-num.on{background:var(--g8);color:#fff;border-color:var(--g8)}.gv-num.done{background:var(--g1);color:var(--g8);border-style:dashed;font-size:15px}
.gv-top{display:flex;gap:12px;align-items:center}
.gv-ill{display:flex;gap:10px;align-items:center;justify-content:space-between;background:#fdecea;color:#8f2a1f;border-radius:12px;padding:10px 12px;margin-top:12px;font-size:14px}.gv-ill .btn{flex:none;padding:10px 12px;font-size:14px}
.gv-ill.preg{background:#fdeef4;color:#7a2450}
.gv-four{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px}.gv-four .btn{min-height:58px;padding:8px;font-size:15px;border:1px solid #b9cfbf;background:#fff}
.gv-sheet{position:fixed;inset:0;z-index:45;background:var(--g0);overflow-y:auto;padding:calc(12px + env(safe-area-inset-top,0px)) 14px calc(110px + env(safe-area-inset-bottom,0px))}
.gv-in{max-width:560px;margin:0 auto}.gv-sheet .card{margin-bottom:12px}
.gv-head{display:flex;align-items:center;gap:10px;margin-bottom:12px}.gv-head h2{margin:0;font-size:18px;color:var(--g8)}.gv-sheet .gv-head h2::before{display:none}
.gv-sheet .input{font-size:16px}
.gv-pick{display:flex;gap:6px;flex-wrap:wrap}.gv-pick .chip{padding:9px 14px;font-size:14px}
.gv-foot{position:sticky;background:var(--g0);padding:8px 0 calc(10px + env(safe-area-inset-bottom,0px));text-align:center;bottom:calc(-110px - env(safe-area-inset-bottom,0px))}
.gv-foot .btn:disabled{opacity:.55}
.gv-check{display:flex;gap:8px;align-items:center;margin:0 0 12px}.gv-check input{width:20px;height:20px}
.gv-more{margin:4px 0 10px}.gv-more summary{padding:10px 0;color:var(--g8);font-weight:600;cursor:pointer}
.gv-err{color:#a93226;font-weight:600;min-height:22px}
.gv-sheet img{width:100%;border-radius:12px;border:1px solid var(--line);display:block;margin-bottom:12px}
`;

export function createGoats(d) {
  const { fs, db, bn, en, esc, iso, bnDate, money, toast } = d;
  const { collection, doc, onSnapshot, writeBatch } = fs;
  const goatsCol = collection(db, 'goats'), evCol = collection(db, 'goat_events');
  const body = document.createElement('div'), sheet = document.createElement('div');
  sheet.className = 'gv-sheet';
  sheet.hidden = true;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  d.root.append(body);
  document.body.append(sheet);

  let goats = [], events = [], unsubs = [], error = null, state = { v: 'list' }, byGoat = new Map();
  const meta = { goats: null, events: null };
  const today = () => iso(new Date());

  /* ---------- data ---------- */
  function start() {
    if (unsubs.length) return;
    error = null;
    const sub = (col, key, set) => onSnapshot(col, { includeMetadataChanges: true }, snap => {
      set(snap.docs.map(x => ({ ...x.data(), id: x.id })));
      meta[key] = { pending: snap.metadata.hasPendingWrites, cache: snap.metadata.fromCache };
      d.onPending(!!(meta.goats?.pending || meta.events?.pending));
      render();
    }, err => { console.error(err); stop(); error = err; render(); });
    unsubs = [sub(goatsCol, 'goats', v => { goats = v; }), sub(evCol, 'events', v => { events = v; index(); })];
  }
  function stop() {
    unsubs.forEach(u => u());
    unsubs = []; goats = []; events = []; index(); meta.goats = meta.events = null;
    d.onPending(false);
  }
  // An empty answer from the phone's own copy proves nothing: only the server can say "no goats".
  const loaded = () => !!(meta.goats && meta.events && (!meta.goats.cache || goats.length) && (!meta.events.cache || events.length || goats.length));
  function ready(ms) {
    start();
    return new Promise(res => {
      const t0 = Date.now();
      const tick = () => loaded() ? res(true) : error || Date.now() - t0 > ms ? res(false) : setTimeout(tick, 100);
      tick();
    });
  }
  function commit(ops) {
    for (let i = 0; i < ops.length; i += 400) {
      const b = writeBatch(db);
      ops.slice(i, i + 400).forEach(([ref, data]) => data ? b.set(ref, data) : b.delete(ref));
      b.commit().catch(err => {
        console.error(err);
        toast(err.code === 'permission-denied' ? 'সেভ হয়নি: ছাগলের তথ্য রাখার অনুমতি নেই' : 'সেভ হয়নি, আবার চেষ্টা করুন');
      });
    }
  }
  const strip = ({ id, ...rest }) => rest;
  const saveEvent = ev => commit([[doc(evCol, ev.id), strip(ev)]]);

  /* ---------- derived ---------- */
  const byNew = (a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || '');
  // Sorted once per change, so a hundred goats stay quick to draw.
  function index() { byGoat = new Map(); [...events].sort(byNew).forEach(x => byGoat.has(x.goatId) ? byGoat.get(x.goatId).push(x) : byGoat.set(x.goatId, [x])); }
  const evOf = (g, type) => (byGoat.get(g.id) || []).filter(x => !type || x.type === type);
  const active = () => goats.filter(g => g.status === 'active').sort((a, b) => a.no - b.no);
  const days = s => Math.round((new Date(s + 'T00:00') - new Date(today() + 'T00:00')) / 864e5);
  const illOpen = g => evOf(g, 'sick').filter(x => !x.recoveredOn);
  const codeOf = ev => ev.type === 'worm' ? 'worm' : ev.code;
  const nameOf = ev => ev.type === 'vaccine' ? `${ev.title} টিকা` : ev.title || TYPES[ev.type][1];
  function addMonths(s, n) {
    const [y, m, day] = s.split('-').map(Number);
    const last = new Date(y, m + n, 0).getDate();
    return iso(new Date(y, m - 1 + n, Math.min(day, last)));
  }
  // The newest record of each vaccine decides that vaccine's reminder, never another vaccine's.
  function latestPer(g) {
    const seen = new Map();
    evOf(g).filter(x => x.type === 'vaccine' || x.type === 'worm').forEach(x => { if (!seen.has(codeOf(x))) seen.set(codeOf(x), x); });
    return [...seen.values()];
  }
  const dues = () => active().flatMap(g => latestPer(g).filter(x => x.nextDate).map(ev => ({ g, ev, in: days(ev.nextDate) })));
  function age(g) {
    if (!g.birth) return 'বয়স জানা নেই';
    const [y, m, day] = g.birth.split('-').map(Number);
    const [Y, Mo, Da] = (g.status !== 'active' && g.statusDate || today()).split('-').map(Number);
    const n = Math.max(0, (Y - y) * 12 + Mo - m - (Da < day ? 1 : 0));
    const txt = n < 1 ? '১ মাসের কম' : (n >= 12 ? `${bn(Math.floor(n / 12))} বছর ` : '') + (n % 12 ? `${bn(n % 12)} মাস` : '');
    return (g.birthApprox ? 'আনুমানিক ' : '') + txt.trim();
  }
  const kgText = ev => `${bn(ev.kg)} কেজি${ev.kgApprox ? ' (আনুমানিক)' : ''}`;
  const title = g => [g.breed, SEX[g.sex]].filter(Boolean).join(', ') || 'ছাগল';

  /* ---------- screens ---------- */
  const home = document.createElement('div'), page = document.createElement('div');
  home.innerHTML = `<div id="gvTop"></div><div class="card"><div class="gv-head"><h2 id="gvCount" style="flex:1"></h2><button class="btn light sm" data-gv="add">+ নতুন ছাগল</button></div>
    <input class="input" id="gvQ" inputmode="numeric" autocomplete="off" placeholder="🔍 নম্বর লিখে খুঁজুন" aria-label="নম্বর লিখে খুঁজুন"><div class="gv-pick" id="gvFilters" style="margin:8px 0"></div><div id="gvList"></div></div><div id="gvLater"></div>`;
  body.append(home, page);
  const inHome = s => home.querySelector(s);
  let filter = 'all', allRows = false, allTasks = false, allHist = false, laterOpen = false;
  inHome('#gvQ').addEventListener('input', () => drawList());
  inHome('#gvQ').addEventListener('keydown', ev => { if (ev.key === 'Enter') { const f = home.querySelector('.gv-goat'); if (f) f.click(); } });

  // A real drop between two scale readings, big enough not to be a full or empty stomach.
  // Breeding events: code 'mated' or 'born'; older ones without a code count as a birth.
  const CARRY = 150;
  const addDays = (s, n) => { const [y, m, x] = s.split('-').map(Number); return iso(new Date(y, m - 1, x + n)); };
  const births = g => evOf(g, 'breed').filter(x => x.code !== 'mated');
  const bornAfter = (g, date) => births(g).map(x => x.date).filter(x => x > date).sort()[0];
  function preg(g) {
    if (g.sex !== 'f' || g.status !== 'active') return null;
    const m = evOf(g, 'breed').find(x => x.code === 'mated');
    return !m || m.failedOn || births(g).some(x => x.date >= m.date) ? null : { ev: m, due: addDays(m.date, CARRY) };
  }
  // Time spent carrying: weight then includes the kids, so it is never read as fattening.
  function carrying(g) {
    const now = preg(g)?.ev.id;
    return evOf(g, 'breed').filter(x => x.code === 'mated' && !x.failedOn).map(x => ({ from: x.date, to: bornAfter(g, x.date) || (x.id === now ? '9999' : addDays(x.date, CARRY)) }));
  }
  const withKids = (g, date) => carrying(g).some(p => date >= p.from && date < p.to);
  function loss(g) {
    const w = evOf(g, 'weight').filter(x => !x.kgApprox), now = w[0];
    if (!now || days(now.date) < -60) return null;
    const at = x => days(now.date) - days(x.date);
    const top = w.slice(1).filter(x => at(x) >= 14 && at(x) <= 120).sort((a, b) => b.kg - a.kg)[0];
    if (!top || top.kg - now.kg < 1 || (top.kg - now.kg) / top.kg < .1) return null;
    return births(g).some(x => x.date >= top.date && x.date <= now.date) ? null : { from: top.kg, to: now.kg };
  }
  const nums = (gs, max = 6) => gs.slice(0, max).map(g => bn(g.no)).join(', ') + (gs.length > max ? ` +${bn(gs.length - max)}` : '');
  const lateText = n => n < 0 ? `${bn(-n)} দিন পেরিয়েছে` : n ? `${bn(n)} দিন পরে` : 'আজ';
  const titleOf = (type, code) => type === 'worm' ? 'কৃমির ওষুধ' : `${VACCINES[code] || events.find(x => x.code === code)?.title || ''} টিকা`;

  function render() {
    d.root.dataset.ready = loaded() ? '1' : '';
    const g = state.id && goats.find(x => x.id === state.id), ok = !error && loaded(), onPage = !!(ok && g);
    home.hidden = !ok || onPage;
    page.hidden = !home.hidden;
    if (error) {
      const no = error.code === 'permission-denied';
      page.innerHTML = `<div class="card" style="margin-top:14px"><b>${no ? 'ছাগলের তথ্য রাখার অনুমতি এখনো চালু হয়নি।' : 'ছাগলের তথ্য আনা যায়নি।'}</b>
        <p class="hint">${no ? 'Firebase-এর Rules-এ ছাগলের নিয়ম যোগ করতে হবে।' : 'ইন্টারনেট দেখে আবার চেষ্টা করুন।'} খরচের হিসাব ঠিকই চলছে।</p><button class="btn light" data-gv="retry">আবার চেষ্টা করুন</button></div>`;
      return;
    }
    if (!ok) {
      page.innerHTML = `<div class="card" style="margin-top:14px"><div class="empty">${navigator.onLine ? 'ছাগলের তথ্য আসছে…' : 'ইন্টারনেট নেই। একবার অনলাইনে এলে ছাগলের তথ্য ফোনে থেকে যাবে।'}</div></div>`;
      return;
    }
    const all = dues();
    try { localStorage.setItem(DUE_KEY, JSON.stringify([...all.map(x => x.ev.nextDate), ...active().map(g => preg(g)?.due).filter(Boolean)])); } catch (_) {}
    d.onDue();
    if (onPage) page.innerHTML = goatHTML(g); else drawHome(all);
  }

  function byMed(all) {
    const m = new Map();
    all.forEach(x => { const k = codeOf(x.ev); m.set(k, [...(m.get(k) || []), x]); });
    return [...m.entries()].map(([code, xs]) => ({ code, type: xs[0].ev.type, xs: xs.sort((a, b) => a.in - b.in || a.g.no - b.g.no) })).sort((a, b) => a.xs[0].in - b.xs[0].in);
  }
  const task = (icon, big, small, attrs) => `<button class="gv-task" ${attrs}><span class="gv-ic">${icon}</span><span><b>${big}</b><br><span class="gv-sub">${small}</span></span><span class="gv-go">›</span></button>`;
  const medTask = m => task(TYPES[m.type][0], `${esc(titleOf(m.type, m.code))} · ${bn(m.xs.length)}টি বাকি`, `নম্বর ${nums(m.xs.map(x => x.g))} · ${lateText(m.xs[0].in)}`, `data-gv="give" data-type="${m.type}" data-code="${esc(m.code)}"`);

  function drawHome(all) {
    const act = active(), ill = act.filter(g => illOpen(g).length), thin = act.filter(loss);
    const tasks = [];
    if (ill.length > 2) tasks.push(task('🤒', `${bn(ill.length)}টি ছাগল অসুস্থ`, `নম্বর ${nums(ill)}`, 'data-gv="filter" data-f="ill"'));
    else ill.forEach(g => { const x = illOpen(g)[0]; tasks.push(task('🤒', `${bn(g.no)} নম্বর অসুস্থ`, `${esc(x.title)} · ${bnDate(x.date)} থেকে`, `data-gv="goat" data-id="${g.id}"`)); });
    const kids = act.filter(preg).map(g => ({ g, due: preg(g).due })).sort((a, b) => a.due.localeCompare(b.due));
    const kidTask = k => task('🍼', `${bn(k.g.no)} নম্বরের বাচ্চা হওয়ার সময়`, `আনুমানিক ${bnDate(k.due)} · ${lateText(days(k.due))}`, `data-gv="goat" data-id="${k.g.id}"`);
    kids.filter(k => days(k.due) <= 7).forEach(k => tasks.push(kidTask(k)));
    byMed(all.filter(x => x.in <= 7)).forEach(m => tasks.push(medTask(m)));
    if (thin.length) tasks.push(task('⚖️', `${bn(thin.length)}টির ওজন কমেছে`, `নম্বর ${nums(thin)} · আবার মেপে দেখুন`, 'data-gv="filter" data-f="thin"'));
    inHome('#gvTop').innerHTML = act.length ? `<div class="card" style="margin-top:14px"><h2>আজকের কাজ</h2>${tasks.slice(0, allTasks ? 99 : 4).join('') || '<span class="hint">আজ কোনো কাজ বাকি নেই ✔</span>'}
      ${tasks.length > 4 && !allTasks ? `<button class="btn ghost sm" data-gv="tasks">আরও ${bn(tasks.length - 4)}টি দেখুন</button>` : ''}</div>
      <div class="gv-bar"><button class="btn primary" data-gv="med">💉 টিকা / ওষুধ দিয়েছি</button><button class="btn primary" data-gv="weigh">⚖️ ওজন মাপা</button></div>` : '<div style="height:14px"></div>';
    drawList();
    const later = byMed(all.filter(x => x.in > 7 && x.in <= 30)), none = act.filter(g => !evOf(g, 'vaccine').length);
    const unweighed = act.some(g => evOf(g, 'weight').length) ? act.filter(g => { const w = evOf(g, 'weight')[0], p = preg(g); if (p && days(p.due) <= 30) return false; return !w || days(w.date) < -60; }) : [];
    const gone = goats.filter(g => g.status !== 'active').sort((a, b) => (b.statusDate || '').localeCompare(a.statusDate || ''));
    const soonKids = kids.filter(k => days(k.due) > 7 && days(k.due) <= 30);
    const bits = [soonKids.length && soonKids.map(kidTask).join(''), later.length && `<h2>৮ থেকে ৩০ দিনের মধ্যে</h2>${later.map(medTask).join('')}`, none.length && `<p><b>টিকার কোনো রেকর্ড নেই: ${bn(none.length)}টি</b><br><span class="gv-sub">নম্বর ${nums(none, 100)}</span></p>`,
      unweighed.length && `<p><b>২ মাস ওজন মাপা হয়নি: ${bn(unweighed.length)}টি</b><br><span class="gv-sub">নম্বর ${nums(unweighed, 100)}</span></p>`,
      gone.length && `<h2 style="margin-top:14px">বিক্রি বা মারা যাওয়া (${bn(gone.length)})</h2>${gone.map(g => goatRow(g)).join('')}`].filter(Boolean);
    inHome('#gvLater').innerHTML = bits.length ? `<button class="btn ghost" style="width:100%" data-gv="later">${laterOpen ? '▲' : '▼'} পরে আসছে ও পুরোনো ছাগল</button>${laterOpen ? `<div class="card" style="margin-top:8px">${bits.join('')}</div>` : ''}` : '';
  }

  function goatRow(g, clash) {
    const w = evOf(g, 'weight')[0], on = g.status === 'active', l = on && loss(g);
    const late = on ? latestPer(g).filter(x => x.nextDate && days(x.nextDate) <= 0) : [];
    const tag = !on ? `<span class="gv-tag">${STATUS[g.status]}</span>` : clash ? '<span class="gv-tag bad">একই নম্বর দুইটির</span>' : illOpen(g).length ? '<span class="gv-tag bad">🤒 অসুস্থ</span>'
      : l ? `<span class="gv-tag warn">⚖️ ${bn(l.from)} → ${bn(l.to)}</span>` : late.length ? `<span class="gv-tag warn">${TYPES[late[0].type][0]} বাকি</span>` : preg(g) ? '<span class="gv-tag" style="background:#fdeef4;color:#7a2450">🍼 গর্ভবতী</span>' : '';
    return `<button class="gv-goat ${on ? '' : 'gv-off'}" data-gv="goat" data-id="${g.id}"><span class="gv-no">${bn(g.no)}</span><span style="flex:1"><b>${SEX[g.sex] || 'ছাগল'}</b><br><span class="gv-sub">${w ? `${kgText(w)} · ${bnDate(w.date)}` : 'ওজন লেখা নেই'}</span></span>${tag}</button>`;
  }
  function drawList() {
    const act = active(), q = en(inHome('#gvQ').value).replace(/\D/g, ''), sets = { all: act, ill: act.filter(g => illOpen(g).length), thin: act.filter(loss), preg: act.filter(preg) };
    if (!sets[filter].length) filter = 'all';
    const count = act.reduce((m, g) => m.set(g.no, (m.get(g.no) || 0) + 1), new Map());
    let rows = sets[filter];
    if (q) rows = act.filter(g => String(g.no).startsWith(q)).sort((a, b) => (String(b.no) === q) - (String(a.no) === q) || a.no - b.no);
    inHome('#gvCount').textContent = `সব ছাগল (${bn(act.length)})`;
    inHome('#gvQ').hidden = act.length < 6;
    inHome('#gvFilters').innerHTML = q || (!sets.ill.length && !sets.thin.length && !sets.preg.length) ? '' : [['all', 'সব'], ['ill', '🤒 অসুস্থ'], ['thin', '⚖️ ওজন কমেছে'], ['preg', '🍼 গর্ভবতী']].filter(([k]) => sets[k].length).map(([k, t]) => `<button class="chip ${k === filter ? 'on' : ''}" data-gv="filter" data-f="${k}">${t} (${bn(sets[k].length)})</button>`).join('');
    inHome('#gvList').innerHTML = !act.length ? '<div class="empty"><div class="big">🐐</div>প্রথম ছাগলটি যোগ করুন</div>' : !rows.length ? `<div class="empty">${bn(q)} নম্বরের কোনো ছাগল নেই</div>`
      : rows.slice(0, allRows || q ? 999 : 20).map(g => goatRow(g, count.get(g.no) > 1)).join('') + (rows.length > 20 && !allRows && !q ? `<button class="btn ghost" style="width:100%" data-gv="rows">সব দেখুন (${bn(rows.length)})</button>` : '');
  }

  function graph(g) {
    const from = -365, w = evOf(g, 'weight').filter(x => days(x.date) >= from).reverse();
    if (!w.length) return '';
    if (w.length < 2 || w[0].date === w[w.length - 1].date) return `<div class="card"><h2>⚖️ ওজন</h2><b>${kgText(w[w.length - 1])}</b> <span class="gv-sub">${bnDate(w[w.length - 1].date)}</span><p class="hint">আরেকবার মাপলে গ্রাফ দেখা যাবে।</p></div>`;
    const a = w[0], b = w[w.length - 1], d0 = days(a.date), span = days(b.date) - d0, lo = Math.min(...w.map(x => x.kg)), hi = Math.max(...w.map(x => x.kg)), pad = Math.max(1, (hi - lo) * .15);
    const X = x => 24 + (days(x.date) - d0) / span * 292, Y = x => 96 - (x.kg - lo + pad) / (hi - lo + pad * 2) * 74;
    const falls = x => x === b && w[w.length - 2].kg > x.kg;
    const lab = (x, anchor) => `<text x="${X(x) + (anchor === 'start' ? -8 : 8)}" y="${Y(x) + (falls(x) ? 20 : -10)}" text-anchor="${anchor}" font-size="14" font-weight="700" fill="#1f2d24">${bn(x.kg)}</text><text x="${X(x) + (anchor === 'start' ? -8 : 8)}" y="132" text-anchor="${anchor}" font-size="11" fill="#55695c">${bnDate(x.date)}</text>`;
    // Growth is judged on weights without kids inside: before a pregnancy against after the birth.
    const own = w.filter(x => !withKids(g, x.date)), o1 = own[0], o2 = own[own.length - 1], heavy = withKids(g, b.date), skipped = own.length < w.length;
    const diff = o1 && o1 !== o2 ? Math.round((o2.kg - o1.kg) * 10) / 10 : null, gap = diff === null ? 0 : days(o2.date) - days(o1.date);
    const px = s => 24 + Math.min(1, Math.max(0, (days(s) - d0) / span)) * 292;
    const bands = carrying(g).filter(p => p.from < b.date && p.to > a.date).map(p => { const x1 = px(p.from), x2 = p.to === '9999' ? 332 : px(p.to); return `<rect x="${x1.toFixed(1)}" y="4" width="${Math.max(2, x2 - x1).toFixed(1)}" height="108" fill="#fbdce8"/>`; }).join('');
    const time = gap >= 45 ? `${bn(Math.round(gap / 30.4))} মাসে` : `${bn(gap)} দিনে`;
    return `<div class="card"><h2>⚖️ ওজন</h2><b style="color:${!heavy && diff < 0 ? '#a93226' : 'var(--g8)'}">${heavy || diff === null ? `এখন ${kgText(b)}` : `${skipped ? 'গর্ভের সময় বাদ দিয়ে ' : ''}${time} ${diff > 0 ? `${bn(diff)} কেজি বেড়েছে` : diff < 0 ? `${bn(-diff)} কেজি কমেছে` : 'ওজন একই আছে'}`}</b>
      <svg viewBox="0 0 340 138" role="img" aria-label="ওজনের গ্রাফ" style="width:100%;display:block">${bands}<polyline points="${w.map(x => `${X(x).toFixed(1)},${Y(x).toFixed(1)}`).join(' ')}" fill="none" stroke="#1b5e3a" stroke-width="2.5" stroke-linejoin="round"/>
      ${w.map(x => `<circle cx="${X(x).toFixed(1)}" cy="${Y(x).toFixed(1)}" r="4" fill="${x.kgApprox ? '#fff' : '#1b5e3a'}" stroke="#1b5e3a" stroke-width="2"/>`).join('')}${lab(a, 'start')}${lab(b, 'end')}</svg>${bands ? `<span class="hint"><span style="color:#d86a98">■</span> ${heavy ? 'গোলাপি অংশে গর্ভবতী, এই ওজনে বাচ্চাও আছে।' : 'গোলাপি অংশে গর্ভবতী ছিল।'}</span><br>` : ''}${w.some(x => x.kgApprox) ? '<span class="hint">ফাঁকা গোল মানে আন্দাজে লেখা ওজন।</span>' : ''}</div>`;
  }

  function evHTML(x) {
    const bits = [bnDate(x.date), x.detail && esc(x.detail), x.recoveredOn ? `সুস্থ: ${bnDate(x.recoveredOn)}` : x.type === 'sick' && 'এখনো অসুস্থ', x.failedOn && 'গর্ভ ধরেনি', x.by && esc(x.by)].filter(Boolean);
    return `<button class="gv-task" data-gv="edit" data-id="${x.id}"><span class="gv-ic">${TYPES[x.type][0]}</span><span><b>${esc(nameOf(x))}${x.type === 'weight' ? ': ' + kgText(x) : ''}</b><br><span class="gv-sub">${bits.join(' · ')}${x.secret ? `<br>🔒 ${esc(x.secret)}` : ''}</span></span><span class="gv-go">✏️</span></button>`;
  }
  function goatHTML(g) {
    const p = preg(g), on = g.status === 'active', w = evOf(g, 'weight')[0], per = latestPer(g), evs = evOf(g);
    const act = (k, t) => `<button class="btn light" data-gv="${k}">${t}</button>`, row = (k, t) => `<button class="gv-task" data-gv="${k}"><b>${t}</b><span class="gv-go">›</span></button>`;
    return `<div style="margin:14px 0"><button class="btn light" data-gv="back">← সব ছাগল</button></div>
      <div class="card ${on ? '' : 'gv-off'}"><div class="gv-top"><span class="gv-no">${bn(g.no)}</span><div><b>${esc(title(g))}</b><br><span class="gv-sub">${[g.color && esc(g.color), age(g), w && kgText(w)].filter(Boolean).join(' · ')}</span></div></div>
      ${on ? illOpen(g).map(x => `<div class="gv-ill"><span><b>🤒 ${esc(x.title)}</b><br>${bnDate(x.date)} থেকে অসুস্থ</span><button class="btn white sm" data-gv="well" data-id="${x.id}">✔ সুস্থ হয়েছে</button></div>`).join('') + (p ? `<div class="gv-ill preg"><span><b>🍼 সম্ভবত গর্ভবতী</b><br>পাঁঠা দেখানো: ${bnDate(p.ev.date)}<br>বাচ্চা হতে পারে: ${bnDate(p.due)}-এর কাছাকাছি (${lateText(days(p.due))})</span><span style="display:grid;gap:6px"><button class="btn white sm" data-gv="born">✔ বাচ্চা দিয়েছে</button><button class="btn white sm" data-gv="nopreg" data-id="${p.ev.id}">গর্ভ ধরেনি</button></span></div>` : '') : `<p><span class="gv-tag">${STATUS[g.status]}${g.statusDate ? ': ' + bnDate(g.statusDate) : ''}</span></p><button class="btn light" data-gv="revive">↩ খামারে ফিরিয়ে আনুন</button>`}</div>
      ${on ? `<div class="gv-four">${act('weigh1', '⚖️ ওজন লিখুন')}${act('sick', '🤒 অসুস্থ হয়েছে')}${act('med1', '💉 টিকা / ওষুধ দিয়েছি')}${act('other', g.sex === 'f' ? '🍼 গর্ভ / বাচ্চা / অন্য' : '📝 অন্য কিছু')}</div>` : ''}
      ${graph(g)}<div class="card"><h2>💉 টিকা ও কৃমির ওষুধ</h2>${per.length ? per.map(x => { const n = x.nextDate ? days(x.nextDate) : null; return `<div class="gv-line"><span><b>${esc(nameOf(x))}</b><br><span class="gv-sub">শেষ দিয়েছেন: ${bnDate(x.date)}<br>${x.nextDate ? `পরের বার: ${bnDate(x.nextDate)}${on ? ` (${lateText(n)})` : ''}` : 'পরের তারিখ দেওয়া নেই'}</span></span>${on && n !== null && n <= 7 ? `<button class="btn primary sm" style="flex:none;font-size:14px;padding:10px 12px" data-gv="give" data-one="${g.id}" data-type="${x.type}" data-code="${esc(codeOf(x))}">✔ দিয়েছি</button>` : ''}</div>`; }).join('') : '<span class="hint">এখনো কিছু লেখা নেই।</span>'}</div>
      <div class="card"><h2>ইতিহাস</h2>${evs.length ? evs.slice(0, allHist ? 999 : 5).map(evHTML).join('') + (evs.length > 5 && !allHist ? `<button class="btn ghost sm" data-gv="hist">আরও ${bn(evs.length - 5)}টি দেখুন</button>` : '') : '<span class="hint">টিকা, অসুখ, ওজন যা লিখবেন সব এখানে থাকবে।</span>'}
      <p class="hint">${g.arrived ? `খামারে এসেছে: ${bnDate(g.arrived)}` : ''}${g.price ? `${g.arrived ? ' · ' : ''}কেনা দাম: ${money(g.price)} (মোট খরচে যোগ হয় না)` : ''}${g.secret ? `<br>🔒 ${esc(g.secret)}` : ''}</p></div>
      <div class="card">${row('card', '📄 ক্রেতাকে পাঠানোর কার্ড')}${row('info', '✏️ নম্বর, জাত, বয়স ঠিক করুন')}${on ? row('sold', '💰 বিক্রি হয়েছে') + row('dead', 'মারা গেছে') : ''}</div>`;
  }

  /* ---------- sheets: drawn once when opened, so a partner's save never wipes a half-filled form ---------- */
  const q = s => sheet.querySelector(s);
  const val = n => q(`[name=${n}]`)?.value.trim() ?? '';
  const numIn = s => Number(en(s).replace(',', '.').replace(/[^\d.]/g, ''));
  const field = (label, html, id = '') => `<div class="field" ${id ? `id="${id}"` : ''}><label>${label}</label>${html}</div>`;
  const inp = (name, v = '', extra = '') => `<input class="input" name="${name}" value="${esc(v)}" ${extra}>`;
  const pick = (name, opts, v) => `<div class="gv-pick" data-pick="${name}">${Object.entries(opts).map(([k, t]) => `<button type="button" class="chip ${k === v ? 'on' : ''}" data-v="${esc(k)}">${esc(t)}</button>`).join('')}</div><input type="hidden" name="${name}" value="${esc(v || '')}">`;
  const when = () => field('কবে?', pick('when', { d0: 'আজ', d1: 'গতকাল', dx: 'অন্য দিন' }, 'd0') + inp('date', today(), `type="date" max="${today()}" hidden style="margin-top:8px"`));
  const syncWhen = name => { if (name === 'when') { const v = val('when'), i = q('[name=date]'); i.hidden = v !== 'dx'; if (v !== 'dx') { const t = new Date(); t.setDate(t.getDate() - (v === 'd1' ? 1 : 0)); i.value = iso(t); } } };
  const more = html => `<details class="gv-more"><summary>আরও লিখুন (না লিখলেও চলবে)</summary>${html}</details>`;
  const extra = old => field('বিবরণ (ক্রেতার কার্ডে দেখা যাবে)', inp('detail', old?.detail, 'placeholder="যেমন: ৫ দিন ওষুধ চলেছে"')) + field('🔒 নিজের নোট (ক্রেতা দেখবে না)', inp('secret', old?.secret));
  const saveBtn = (t = '✔ সেভ করুন') => `<div class="gv-err" role="alert"></div><button class="btn primary" style="width:100%">${t}</button>`;
  function openSheet(head, html) {
    sheet.innerHTML = `<div class="gv-in"><div class="gv-head"><button class="btn light sm" type="button" data-gv="back" aria-label="ফিরে যান">←</button><h2>${head}</h2></div>${html}</div>`;
    sheet.hidden = false;
    sheet.scrollTop = 0;
  }
  const bad = msg => { q('.gv-err').textContent = msg; };
  const goodDate = s => s && s <= today();

  function goatForm(g) {
    openSheet(g ? `${bn(g.no)} নম্বর ছাগলের তথ্য` : 'নতুন ছাগল', `<form class="card" novalidate>
      ${field('নম্বর *', inp('no', g ? bn(g.no) : bn(Math.max(0, ...goats.map(x => x.no || 0)) + 1), 'inputmode="numeric"'))}
      ${field('ছাগী, পাঁঠা না খাসি? *', pick('sex', SEX, g?.sex))}
      ${field(`আনুমানিক বয়স কত মাস?${g?.birthApprox ? ` (এখন লেখা: ${age(g)})` : ''}`, inp('months', '', 'inputmode="numeric" placeholder="যেমন: ১০"'))}
      ${field('জাত', inp('breed', g?.breed, 'placeholder="যেমন: ব্ল্যাক বেঙ্গল"'))}
      ${more(`${field('জন্ম তারিখ (জানা থাকলে, আনুমানিক বয়স লাগবে না)', inp('birth', g && !g.birthApprox ? g.birth : '', `type="date" max="${today()}"`))}${field('রং বা চেনার চিহ্ন', inp('color', g?.color))}
      ${field('খামারে আসার তারিখ', inp('arrived', g?.arrived, `type="date" max="${today()}"`))}${field('কেনা দাম (মোট খরচে যোগ হয় না)', inp('price', g?.price ? bn(g.price) : '', 'inputmode="numeric"'))}
      ${field('🔒 নিজের নোট (ক্রেতা দেখবে না)', inp('secret', g?.secret))}`)}${saveBtn()}
      ${g && !evOf(g).length ? '<button type="button" class="btn ghost" style="width:100%;margin-top:8px" data-gv="delgoat">ভুলে যোগ হয়েছে, মুছে দিন</button>' : ''}</form>`);
    if (g) q('details').open = true;
    sheet.onsubmit = ev => {
      ev.preventDefault();
      const no = numIn(val('no')), m = val('months') ? numIn(val('months')) : null, cur = g ? goats.find(x => x.id === g.id) || g : null, status = cur?.status || 'active';
      if (!Number.isInteger(no) || no < 1) return bad('নম্বর লিখুন');
      if (status === 'active' && goats.some(x => x.status === 'active' && x.no === no && x.id !== g?.id)) return bad(`${bn(no)} নম্বর আরেকটি ছাগলের আছে`);
      if (!val('sex')) return bad('ছাগী, পাঁঠা না খাসি, বেছে নিন');
      if (m !== null && !(m >= 0 && m <= 240)) return bad('বয়স ঠিক করে লিখুন');
      if ([val('birth'), val('arrived')].some(x => x > today())) return bad('তারিখ ঠিক করে দিন');
      const birth = m !== null ? addMonths(today(), -Math.round(m)) : val('birth') || (cur?.birthApprox ? cur.birth : '');
      const now = new Date().toISOString(), ref = g ? doc(goatsCol, g.id) : doc(goatsCol);
      commit([[ref, { ...(cur ? strip(cur) : { createdAt: now, statusDate: '' }), no, sex: val('sex'), breed: val('breed'), color: val('color'), birth, birthApprox: !!birth && (m !== null || !val('birth')),
        arrived: val('arrived'), price: numIn(val('price')) || 0, secret: val('secret'), status, by: d.user(), updatedAt: now }]]);
      toast(g ? 'আপডেট হয়েছে ✔' : `${bn(no)} নম্বর ছাগল যোগ হয়েছে ✔`);
      history.back();
    };
  }

  // Which medicine? Then the same "who got it" screen as the task list.
  function medSheet(s) {
    const own = new Map(events.filter(x => x.type === 'vaccine' && x.code?.startsWith('x:')).map(x => [x.code, x.title]));
    const b = (type, code, t) => `<button type="button" class="gv-task" data-gv="give" data-swap="1" data-one="${s.id || ''}" data-type="${type}" data-code="${esc(code)}"><b>${esc(t)}</b><span class="gv-go">›</span></button>`;
    openSheet('কী দিয়েছেন?', `<div class="card">${b('worm', 'worm', '💊 কৃমির ওষুধ')}${[...Object.entries(VACCINES), ...own].map(([k, t]) => b('vaccine', k, `💉 ${t} টিকা`)).join('')}</div>
      <form class="card">${field('তালিকায় নেই? টিকার নাম লিখুন', inp('title'))}<div class="gv-err" role="alert"></div><button class="btn light" style="width:100%">এগিয়ে যান</button></form>`);
    sheet.onsubmit = ev => { ev.preventDefault(); const t = val('title'); if (!t) return bad('টিকার নাম লিখুন'); swap({ v: 'give', type: 'vaccine', code: Object.keys(VACCINES).find(k => VACCINES[k] === t) || 'x:' + t.toLowerCase(), name: t, id: s.id }); };
  }

  function giveSheet(s) {
    const act = active(), name = s.type === 'worm' ? 'কৃমির ওষুধ' : `${s.name || VACCINES[s.code] || events.find(x => x.code === s.code)?.title || ''} টিকা`, chosen = new Set(s.id ? [s.id] : []);
    const last = g => latestPer(g).find(x => codeOf(x) === s.code), did = act.filter(g => evOf(g).some(x => codeOf(x) === s.code && x.date === today()));
    const rest = act.filter(g => !did.includes(g)), n = g => { const l = last(g); return l?.nextDate ? days(l.nextDate) : null; };
    const due = rest.filter(g => n(g) !== null && n(g) <= 7), soon = rest.filter(g => n(g) > 7), none = rest.filter(g => n(g) === null);
    const grid = (h, gs) => gs.length ? `<div class="field"><label>${h}</label><div class="gv-nums">${gs.map(g => `<button type="button" class="gv-num ${chosen.has(g.id) ? 'on' : ''}" aria-pressed="${chosen.has(g.id)}" data-num="${g.id}">${bn(g.no)}</button>`).join('')}</div></div>` : '';
    openSheet(`${TYPES[s.type][0]} ${esc(name)}`, `<form novalidate><div class="card"><b>কোন কোন ছাগলকে দিয়েছেন? নম্বরে চাপ দিন</b><div class="gv-row" style="margin:10px 0">${due.length > 1 && due.length < rest.length ? `<button type="button" class="btn light sm" data-all="due">বাকি ${bn(due.length)}টি সব</button>` : ''}${rest.length > 1 ? `<button type="button" class="btn light sm" data-all="all">খামারের সব ${bn(rest.length)}টি</button>` : ''}${rest.length > 1 ? '<button type="button" class="btn ghost sm" data-all="none" hidden>কোনোটা না</button>' : ''}</div>
      ${rest.length > 30 ? `<div class="gv-row field"><input class="input" style="width:76px" name="r1" inputmode="numeric" aria-label="কত নম্বর থেকে"> থেকে <input class="input" style="width:76px" name="r2" inputmode="numeric" aria-label="কত নম্বর পর্যন্ত"><button type="button" class="btn light sm" data-range>বাছুন</button></div>` : ''}
      ${grid(`বাকি (${bn(due.length)})`, due)}${grid('এখনো সময় হয়নি', soon)}${grid('আগে দেওয়ার রেকর্ড বা পরের তারিখ নেই', none)}
      ${did.length ? `<div class="field"><label>আজ দেওয়া হয়েছে লেখা আছে: ${bn(did.length)}টি (ভুল হলে নম্বরে চাপুন)</label><div class="gv-nums">${did.map(g => `<button type="button" class="gv-num done" data-did="${g.id}">✔ ${bn(g.no)}</button>`).join('')}</div></div>` : ''}</div>
      <div class="card">${when()}<div id="gvNextLine" class="gv-row"></div><div id="gvNextPick">${field('পরের বার কবে? <span class="hint" style="font-weight:400">(ডাক্তারের কথামতো)</span>', pick('nextIn', NEXT))}${inp('nextDate', '', `type="date" min="${today()}" hidden aria-label="পরের তারিখ"`)}</div>
      ${more((s.type === 'worm' ? field('ওষুধের নাম', inp('title')) : '') + extra())}</div>
      <div class="gv-foot"><div class="gv-sub" id="gvPreg" style="color:#7a2450;font-weight:600"></div><div class="gv-err" role="alert"></div><button class="btn primary" style="width:100%"></button><div class="gv-sub" id="gvLeft"></div></div></form>`);
    let manual = false;
    const herd = () => events.filter(x => codeOf(x) === s.code && /^\d+m$/.test(x.nextIn || '')).sort(byNew)[0]?.nextIn;
    const guess = () => { const v = new Set([...chosen].map(id => last(goats.find(x => x.id === id) || {})?.nextIn).filter(x => /^\d+m$/.test(x || ''))); return v.size === 1 ? [...v][0] : v.size ? '' : herd() || ''; };
    const sync = from => {
      syncWhen(from);
      if (from === 'nextIn') manual = true;
      sheet.querySelectorAll('[data-num]').forEach(b => { const on = chosen.has(b.dataset.num); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      if (!manual) { q('[name=nextIn]').value = guess(); sheet.querySelectorAll('[data-pick=nextIn] .chip').forEach(b => b.classList.toggle('on', b.dataset.v === val('nextIn'))); }
      const auto = !manual && val('nextIn');
      q('#gvNextLine').innerHTML = auto && chosen.size ? `<span>পরের বার: <b>${NEXT[auto]}</b> (${bnDate(addMonths(val('date') || today(), parseInt(auto)))})</span><button type="button" class="btn ghost sm" data-change>বদলান</button>` : '';
      q('#gvNextPick').hidden = !chosen.size || !!auto;
      q('[name=nextDate]').hidden = val('nextIn') !== 'date';
      const left = due.filter(g => !chosen.has(g.id)).length, b = q('.gv-foot .btn');
      b.textContent = chosen.size ? `✔ ${bn(chosen.size)}টিকে দিয়েছি, সেভ করুন` : 'আগে ছাগল বাছুন';
      b.disabled = !chosen.size;
      const out = rest.filter(g => !chosen.has(g.id));
      q('#gvLeft').textContent = !chosen.size ? '' : left ? `বাকি ${bn(left)}টি তালিকায় থেকে যাবে (নম্বর ${nums(due.filter(g => !chosen.has(g.id)))})` : out.length && out.length <= 10 && chosen.size > 5 ? `বাদ: ${nums(out, 10)}` : '';
      const carry = active().filter(g => chosen.has(g.id) && preg(g));
      q('#gvPreg').textContent = carry.length ? `🍼 ${nums(carry)} নম্বর গর্ভবতী। দেওয়া যাবে কিনা ডাক্তারকে জিজ্ঞেস করুন।` : '';
      const clear = q('[data-all=none]'); if (clear) clear.hidden = !chosen.size;
    };
    sheet.onchange = ev => sync(ev.target.name);
    sheet.onclick = ev => {
      const b = ev.target.closest('button');
      if (!b) return;
      const o = b.dataset;
      if (o.num) chosen.has(o.num) ? chosen.delete(o.num) : chosen.add(o.num);
      else if (o.all) { chosen.clear(); ({ due, all: rest, none: [] })[o.all].forEach(g => chosen.add(g.id)); }
      else if ('range' in o) { const a = numIn(val('r1')), z = numIn(val('r2')); if (!(a > 0 && z >= a)) return bad('দুইটা নম্বর ঠিক করে লিখুন'); bad(''); rest.filter(g => g.no >= a && g.no <= z).forEach(g => chosen.add(g.id)); }
      else if ('change' in o) manual = true;
      else if (o.did) {
        const g = goats.find(x => x.id === o.did), x = g && evOf(g).find(y => codeOf(y) === s.code && y.date === today());
        if (!x || !confirm(`${bn(g.no)} নম্বরের আজকের "${name}" লেখাটা ভুল? মুছে দেব?`)) return;
        commit([[doc(evCol, x.id), null]]);
        toast(`${bn(g.no)} নম্বরের লেখা মুছে গেছে`, { label: '↩ ফেরত', fn: () => saveEvent(x) });
        return history.back();
      } else return;
      sync('');
    };
    sync('');
    sheet.onsubmit = ev => {
      ev.preventDefault();
      const date = val('date'), nextIn = val('nextIn');
      if (!chosen.size) return bad('অন্তত একটি ছাগল বেছে নিন');
      if (!goodDate(date)) return bad('তারিখ ঠিক করে দিন');
      if (!nextIn) return bad('পরের বার কবে, বেছে নিন');
      const nextDate = nextIn === 'none' ? '' : nextIn === 'date' ? val('nextDate') : addMonths(date, parseInt(nextIn));
      if (nextIn !== 'none' && !(nextDate > date)) return bad('পরের তারিখ ঠিক করে দিন');
      const now = new Date().toISOString(), batchId = d.uid(), ops = [];
      chosen.forEach(goatId => {
        // A partner may have written the same dose a moment ago.
        if (events.some(x => x.goatId === goatId && codeOf(x) === s.code && x.date === date)) return;
        ops.push([doc(evCol), { goatId, type: s.type, ...(s.type === 'vaccine' ? { code: s.code } : {}), title: s.type === 'vaccine' ? name.replace(/ টিকা$/, '') : val('title'), date, nextIn, nextDate, detail: val('detail'), secret: val('secret'), createdAt: now, batchId, by: d.user() }]);
      });
      if (!ops.length) return bad('এই তারিখে এগুলোর জন্য আগেই লেখা আছে');
      commit(ops);
      const left = due.filter(g => !chosen.has(g.id)).length;
      toast(`${bn(ops.length)}টি লেখা হয়েছে ✔${left ? ` ${bn(left)}টি এখনো বাকি` : ''}`, { label: '↩ ফেরত', fn: () => commit(ops.map(([ref]) => [ref, null])) });
      history.back();
    };
  }

  // Goats reach the scale in any order: type number, type weight, next.
  function weighSheet(one) {
    const done = [];
    openSheet(one ? `⚖️ ${bn(one.no)} নম্বরের ওজন` : '⚖️ ওজন মাপা', `<form class="card" novalidate>${one ? '' : field('ছাগলের নম্বর', inp('no', '', 'inputmode="numeric" autocomplete="off" style="font-size:22px"'))}<div class="gv-sub" id="gvPrev" style="min-height:22px"></div>
      ${field('ওজন, কেজি', inp('kg', '', 'inputmode="decimal" autocomplete="off" style="font-size:22px"'))}<label class="gv-check"><input type="checkbox" name="kgApprox"> আন্দাজে লেখা (পাল্লায় মাপা নয়)</label>${when()}${saveBtn(one ? '✔ সেভ করুন' : '✔ সেভ, পরেরটি')}</form><div id="gvDone"></div>`);
    const who = () => one || active().find(g => g.no === numIn(val('no')) && val('no'));
    const prev = () => { const g = who(), w = g && evOf(g, 'weight')[0]; q('#gvPrev').textContent = !g ? val('no') ? 'এই নম্বরের ছাগল নেই' : '' : w ? `আগের ওজন: ${kgText(w)}, ${bnDate(w.date)}` : 'আগে ওজন লেখা হয়নি'; };
    const list = () => { q('#gvDone').innerHTML = done.length ? `<div class="card"><h2>এইমাত্র লেখা (${bn(done.length)})</h2>${done.map((x, i) => `<div class="gv-line"><span><b>${bn(x.no)} নম্বর</b>: ${bn(x.kg)} কেজি</span><button class="btn ghost sm" type="button" data-un="${i}">↩ মুছুন</button></div>`).reverse().join('')}</div>` : ''; };
    prev();
    q(one ? '[name=kg]' : '[name=no]').focus();
    sheet.oninput = prev;
    sheet.onchange = ev => syncWhen(ev.target.name);
    sheet.onclick = ev => { const b = ev.target.closest('[data-un]'); if (b) { commit([[done.splice(+b.dataset.un, 1)[0].ref, null]]); list(); } };
    sheet.onsubmit = ev => {
      ev.preventDefault();
      const g = who(), kg = numIn(val('kg')), date = val('date');
      if (!g) return bad('ছাগলের নম্বর ঠিক করে লিখুন');
      if (!(kg > 0 && kg < 200)) return bad('ওজন ঠিক করে লিখুন');
      if (!goodDate(date)) return bad('তারিখ ঠিক করে দিন');
      const ref = doc(evCol);
      commit([[ref, { goatId: g.id, type: 'weight', title: '', date, kg, kgApprox: q('[name=kgApprox]').checked, detail: '', secret: '', createdAt: new Date().toISOString(), batchId: d.uid(), by: d.user() }]]);
      if (one) { toast(`${bn(kg)} কেজি লেখা হয়েছে ✔`, { label: '↩ ফেরত', fn: () => commit([[ref, null]]) }); return history.back(); }
      done.push({ no: g.no, kg, ref });
      bad(''); q('[name=no]').value = q('[name=kg]').value = '';
      list(); prev(); q('[name=no]').focus();
    };
  }

  const NAMES = { sick: 'কী অসুখ বা লক্ষণ? *', breed: 'কী হয়েছে? *', note: 'কী লিখবেন? *', worm: 'ওষুধের নাম', vaccine: 'টিকার নাম *' };
  function eventForm(g, type, old) {
    const born = type === 'born', other = !old && (type === 'other' || born), f = g.sex === 'f', reminds = type === 'vaccine' || type === 'worm';
    if (other) type = 'note';
    const kinds = f && (other || type === 'breed');
    openSheet(old ? `${TYPES[type][0]} লেখাটা ঠিক করুন` : `${bn(g.no)} নম্বর: ${type === 'sick' ? 'অসুস্থ হয়েছে' : f ? 'গর্ভ, বাচ্চা বা অন্য কিছু' : 'অন্য কিছু'}`, `<form class="card" novalidate>
      ${kinds ? field('কী হয়েছে? *', pick('kind', { mated: 'পাঁঠা দেখানো হয়েছে', born: '🍼 বাচ্চা দিয়েছে', ...(old ? {} : { note: '📝 অন্য কিছু' }) }, born ? 'born' : old?.code)) : ''}
      ${type === 'weight' ? field('ওজন, কেজি *', inp('kg', bn(old.kg), 'inputmode="decimal"')) + `<label class="gv-check"><input type="checkbox" name="kgApprox" ${old.kgApprox ? 'checked' : ''}> আন্দাজে লেখা</label>`
        : type === 'vaccine' && VACCINES[old.code] ? `<p><b>${esc(old.title)} টিকা</b></p>` : field(NAMES[type], inp('title', old?.title, type === 'sick' ? 'placeholder="যেমন: জ্বর, কাশি, পাতলা পায়খানা"' : ''), 'gvTitle')}
      ${kinds ? `<div class="gv-row field" id="gvKids"><label style="flex:1">পাঁঠা বাচ্চা কয়টা?${inp('kidsM', old?.kidsM ? bn(old.kidsM) : '', 'inputmode="numeric"')}</label><label style="flex:1">ছাগী বাচ্চা কয়টা?${inp('kidsF', old?.kidsF ? bn(old.kidsF) : '', 'inputmode="numeric"')}</label></div>` : ''}
      ${old ? field('তারিখ *', inp('date', old.date, `type="date" max="${today()}"`)) : when()}
      ${kinds ? '<p class="hint" id="gvMated">তারিখ ঠিক মনে না থাকলে আন্দাজে দিন। বাচ্চা হওয়ার আনুমানিক সময় এখান থেকে ১৫০ দিন পরে ধরা হবে।</p>' : ''}${old?.code === 'mated' ? `<label class="gv-check"><input type="checkbox" name="failed" ${old.failedOn ? 'checked' : ''}> গর্ভ ধরেনি</label>` : ''}
      ${reminds ? field('পরের বার কবে?', pick('nextIn', NEXT, old.nextIn)) + inp('nextDate', old.nextIn === 'date' ? old.nextDate : '', 'type="date" aria-label="পরের তারিখ"') : ''}
      ${old && type === 'sick' ? field('সুস্থ হওয়ার তারিখ (এখনো অসুস্থ হলে খালি রাখুন)', inp('recoveredOn', old.recoveredOn, `type="date" max="${today()}"`)) : ''}
      ${type === 'weight' ? '' : old ? extra(old) : more(extra())}${saveBtn()}${old ? '<button type="button" class="btn ghost" style="width:100%;margin-top:10px;color:#a93226" data-gv="del">🗑️ এই লেখাটা মুছে দিন</button>' : ''}</form>`);
    const sync = n => { syncWhen(n); if (reminds) q('[name=nextDate]').hidden = val('nextIn') !== 'date';
      if (kinds) { const k = val('kind'); q('#gvTitle').hidden = k !== 'note' && !(old && !k); q('#gvKids').hidden = k !== 'born'; q('#gvMated').hidden = k !== 'mated'; } };
    sheet.onchange = ev => sync(ev.target.name);
    sync('');
    sheet.onsubmit = ev => {
      ev.preventDefault();
      const kind = kinds ? val('kind') : '', t = kinds ? kind === 'note' ? 'note' : 'breed' : type, date = val('date'), base = old ? strip(events.find(x => x.id === old.id) || old) : {}, now = new Date().toISOString(), x = { ...base, goatId: g.id, type: t, date };
      if (kinds && !kind && !old) return bad('কী হয়েছে, বেছে নিন');
      if (!goodDate(date)) return bad('তারিখ ঠিক করে দিন');
      if (t === 'breed' && kind) {
        const m = numIn(val('kidsM')) || 0, fe = numIn(val('kidsF')) || 0;
        if (![m, fe].every(n => Number.isInteger(n) && n <= 8)) return bad('বাচ্চা কয়টা, ঠিক করে লিখুন');
        x.code = kind; delete x.kidsM; delete x.kidsF;
        if (kind === 'born') { x.kidsM = m; x.kidsF = fe; delete x.failedOn; } else if (q('[name=failed]')) { if (q('[name=failed]').checked) x.failedOn ||= today(); else delete x.failedOn; }
        x.title = kind === 'mated' ? 'পাঁঠা দেখানো হয়েছে' : m + fe ? `${bn(m + fe)}টা বাচ্চা দিয়েছে (${[m && `${bn(m)} পাঁঠা`, fe && `${bn(fe)} ছাগী`].filter(Boolean).join(', ')})` : 'বাচ্চা দিয়েছে';
        x.detail = val('detail'); x.secret = val('secret');
      } else if (t === 'weight') {
        x.kg = numIn(val('kg')); x.kgApprox = q('[name=kgApprox]').checked;
        if (!(x.kg > 0 && x.kg < 200)) return bad('ওজন ঠিক করে লিখুন');
      } else {
        if (q('[name=title]')) x.title = val('title');
        if (!x.title && t !== 'worm') return bad('কী হয়েছে, লিখুন');
        x.detail = val('detail'); x.secret = val('secret');
      }
      if (t === 'vaccine' && !VACCINES[x.code]) x.code = 'x:' + x.title.toLowerCase();
      if (reminds) {
        x.nextIn = val('nextIn');
        if (!x.nextIn) return bad('পরের বার কবে, বেছে নিন');
        x.nextDate = x.nextIn === 'none' ? '' : x.nextIn === 'date' ? val('nextDate') : addMonths(date, parseInt(x.nextIn));
        if (x.nextIn !== 'none' && !(x.nextDate > date)) return bad('পরের তারিখ ঠিক করে দিন');
      }
      if (t === 'sick') {
        x.recoveredOn = val('recoveredOn');
        if (x.recoveredOn && (x.recoveredOn < date || !goodDate(x.recoveredOn))) return bad('সুস্থ হওয়ার তারিখ ঠিক করে দিন');
      }
      Object.assign(x, old ? { editedBy: d.user(), editedAt: now } : { createdAt: now, batchId: d.uid(), by: d.user() });
      commit([[old ? doc(evCol, old.id) : doc(evCol), x]]);
      toast(old ? 'আপডেট হয়েছে ✔' : 'লেখা হয়েছে ✔');
      history.back();
    };
  }

  function endSheet(g, status) {
    openSheet(`${bn(g.no)} নম্বর: ${STATUS[status]}`, `<form class="card" novalidate>${when()}<p class="hint">ছাগলটা মূল তালিকা থেকে সরে যাবে। ওর পুরো ইতিহাস থেকে যাবে, চাইলে ফিরিয়ে আনা যাবে।</p>${saveBtn()}</form>`);
    sheet.onchange = ev => syncWhen(ev.target.name);
    sheet.onsubmit = ev => {
      ev.preventDefault();
      if (!goodDate(val('date'))) return bad('তারিখ ঠিক করে দিন');
      const cur = goats.find(x => x.id === g.id) || g;
      commit([[doc(goatsCol, g.id), { ...strip(cur), status, statusDate: val('date'), by: d.user(), updatedAt: new Date().toISOString() }]]);
      toast(`${bn(g.no)} নম্বর: ${STATUS[status]} ✔`, { label: '↩ ফেরত', fn: () => commit([[doc(goatsCol, g.id), strip(cur)]]) });
      history.back();
    };
  }

  /* ---------- buyer card: a picture, so it can be sent on WhatsApp or Facebook ---------- */
  function drawCard(g) {
    const W = 1080, P = 60, c = document.createElement('canvas'), x = c.getContext('2d');
    const F = (s, b) => `${b ? '700 ' : ''}${s}px "Noto Sans Bengali", "Nirmala UI", BnPdf, sans-serif`;
    const w = evOf(g, 'weight').slice(0, 4), sick = evOf(g, 'sick'), vac = evOf(g, 'vaccine'), worm = evOf(g, 'worm');
    const rows = [];
    const sec = (h, list, empty, f) => { rows.push(['h', h]); list.length ? list.forEach(e => rows.push(['r', bnDate(e.date), ...f(e)])) : rows.push(['p', empty]); };
    const next = e => e.nextDate ? `পরের তারিখ: ${bnDate(e.nextDate)}` : '';
    sec('টিকা', vac, 'আমাদের খাতায় টিকার রেকর্ড নেই', e => [nameOf(e), e.detail, next(e)]);
    sec('কৃমির ওষুধ', worm, 'আমাদের খাতায় কৃমির ওষুধের রেকর্ড নেই', e => [e.title || 'কৃমির ওষুধ', e.detail, next(e)]);
    sec('অসুখের ইতিহাস', sick, 'আমাদের খাতায় অসুখের রেকর্ড নেই', e => [e.title, e.detail, e.recoveredOn ? `সুস্থ হয়েছে: ${bnDate(e.recoveredOn)}` : 'চিকিৎসা চলছে']);
    if (evOf(g, 'breed').length) sec('প্রজনন ও বাচ্চা', evOf(g, 'breed'), '', e => [e.title, e.detail, e.failedOn ? 'গর্ভ ধরেনি' : preg(g)?.ev.id === e.id ? `সম্ভবত গর্ভবতী, বাচ্চা হতে পারে ${bnDate(preg(g).due)}-এর কাছাকাছি` : '']);
    sec('ওজন', w, 'ওজনের রেকর্ড নেই', e => [kgText(e) + (withKids(g, e.date) ? ' (গর্ভবতী অবস্থায়)' : '')]);
    rows.push(['p', g.arrived ? `খামারে আছে ${bnDate(g.arrived)} থেকে। এর আগের ইতিহাস আমাদের জানা নেই।` : 'খামারে আসার আগের ইতিহাস আমাদের জানা নেই।']);
    rows.push(['p', `কার্ড তৈরি: ${bnDate(today())}। তথ্য খামারের নিজস্ব খাতা থেকে নেওয়া, এটি পশু চিকিৎসকের সনদ নয়।`]);
    const wrap = (t, max) => { const out = []; let cur = ''; String(t).split(/\s+/).forEach(word => { const n = cur ? cur + ' ' + word : word; if (x.measureText(n).width <= max || !cur) cur = n; else { out.push(cur); cur = word; } }); if (cur) out.push(cur); return out; };
    const paint = real => {
      let y = 0;
      const put = (t, px, size, col, bold, max) => { x.font = F(size, bold); x.fillStyle = col; wrap(t, max).forEach(l => { y += size * 1.5; if (real) x.fillText(l, px, y); }); };
      if (real) { x.fillStyle = '#fff'; x.fillRect(0, 0, W, c.height); x.fillStyle = '#1b5e3a'; x.fillRect(0, 0, W, 300); x.fillStyle = '#fff'; x.beginPath(); x.arc(P + 80, 150, 80, 0, 7); x.fill(); x.fillStyle = '#1b5e3a'; x.textAlign = 'center'; x.font = F(72, true); x.fillText(bn(g.no), P + 80, 176, 140); x.textAlign = 'left'; }
      y = 40; put('খামারের রেকর্ড কার্ড', P + 200, 50, '#fff', true, W - P * 2 - 200);
      put(title(g), P + 200, 38, '#fff', false, W - P * 2 - 200);
      put([g.color, age(g)].filter(Boolean).join(' · '), P + 200, 34, '#dcecdf', false, W - P * 2 - 200);
      y = Math.max(y, 300) + 10;
      rows.forEach(([k, a, ...b]) => {
        if (k === 'h') { y += 26; put(a, P, 40, '#1b5e3a', true, W - P * 2); y += 6; }
        else if (k === 'p') { y += 6; put(a, P, 30, '#55695c', false, W - P * 2); }
        else { const y0 = y; put(a, P, 30, '#55695c', false, 300); const y1 = y; y = y0; b.filter(Boolean).forEach((t, i) => put(t, P + 320, i ? 30 : 34, i ? '#55695c' : '#1f2d24', !i, W - P * 2 - 320)); y = Math.max(y, y1) + 14; if (real) { x.fillStyle = '#d5e8d9'; x.fillRect(P, y, W - P * 2, 2); } }
      });
      return y + 50;
    };
    c.width = W; c.height = 10;
    c.height = Math.ceil(paint(false));
    paint(true);
    return c;
  }
  async function cardSheet(g) {
    openSheet('ক্রেতার কার্ড', '<div class="empty">কার্ড তৈরি হচ্ছে…</div>');
    document.body.classList.add('quiet');
    try { await d.ensureFont(); } catch (_) {}
    if (state.v !== 'card' || state.id !== g.id) return;
    const cv = drawCard(g), blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    if (!blob || state.v !== 'card' || state.id !== g.id) return;
    const file = new File([blob], `goat_${g.no}_card.png`, { type: 'image/png' }), url = URL.createObjectURL(blob);
    openSheet('ক্রেতার কার্ড', `${illOpen(g).length ? '<div class="card" style="background:#fdecea;color:#a93226;margin-bottom:12px"><b>এই ছাগলের চিকিৎসা চলছে।</b> সুস্থ না হওয়া পর্যন্ত বিক্রি না করাই ভালো।</div>' : ''}
      <img alt="${bn(g.no)} নম্বর ছাগলের রেকর্ড কার্ড"><button class="btn primary" style="width:100%" id="gvShare">📤 ছবি পাঠান বা সেভ করুন</button><p class="hint">কেনা দাম আর 🔒 নিজের নোট এই ছবিতে নেই। পাঠানোর আগে একবার পড়ে নিন।</p>`);
    sheet.querySelector('img').src = url;
    sheet.querySelector('#gvShare').onclick = () => {
      const save = () => { const a = document.createElement('a'); a.href = url; a.download = file.name; document.body.append(a); a.click(); a.remove(); };
      if (navigator.canShare?.({ files: [file] })) navigator.share({ files: [file] }).catch(err => { if (err.name !== 'AbortError') save(); }); else save();
    };
  }

  /* ---------- navigation: the phone's back button closes a form, then a card, then the goat page ---------- */
  let homeY = 0;
  function go(s) { if (!home.hidden && sheet.hidden) homeY = scrollY; history.pushState({ gv: s }, ''); show(s); }
  function swap(s) { history.replaceState({ gv: s }, ''); show(s); }
  function show(s) {
    if (s.id !== state.id) allHist = false;
    const from = state;
    state = s;
    start();
    hide();
    render();
    const g = goats.find(x => x.id === s.id), old = s.ev && events.find(x => x.id === s.ev);
    if (s.v === 'add') goatForm();
    else if (s.v === 'med') medSheet(s);
    else if (s.v === 'give') giveSheet(s);
    else if (s.v === 'weigh') weighSheet(g);
    else if (s.v === 'info' && g) goatForm(g);
    else if (['sick', 'other', 'born'].includes(s.v) && g) eventForm(g, s.v);
    else if (s.v === 'edit' && g && old) eventForm(g, old.type, old);
    else if ((s.v === 'sold' || s.v === 'dead') && g) endSheet(g, s.v);
    else if (s.v === 'card' && g) cardSheet(g);
    else if (s.v === 'list') scrollTo(0, homeY);
    else if (from.v === 'list' || from.id !== s.id) scrollTo(0, 0);
  }
  function hide() {
    document.body.classList.remove('quiet');
    sheet.hidden = true;
    sheet.innerHTML = '';
    sheet.onsubmit = sheet.onchange = sheet.oninput = sheet.onclick = null;
  }

  function click(ev) {
    const b = ev.target.closest('button');
    if (!b) return;
    const p = b.closest('[data-pick]');
    if (p) {
      const i = p.nextElementSibling;
      i.value = b.dataset.v;
      p.querySelectorAll('.chip').forEach(o => o.classList.toggle('on', o === b));
      i.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    const o = b.dataset, id = o.id, g = goats.find(x => x.id === state.id);
    switch (o.gv) {
      case 'back': return history.back();
      case 'retry': stop(); start(); return render();
      case 'tasks': allTasks = true; return render();
      case 'rows': allRows = true; return drawList();
      case 'hist': allHist = true; return render();
      case 'later': laterOpen = !laterOpen; return render();
      case 'filter': filter = o.f; inHome('#gvQ').value = ''; drawList(); if (b.closest('#gvTop')) inHome('#gvCount').scrollIntoView({ behavior: 'smooth' }); return;
      case 'goat': return go({ v: 'goat', id });
      case 'add': case 'med': case 'weigh': return go({ v: o.gv });
      case 'med1': return go({ v: 'med', id: state.id });
      case 'weigh1': return go({ v: 'weigh', id: state.id });
      case 'give': { const s = { v: 'give', type: o.type, code: o.code, ...(o.one ? { id: o.one } : {}) }; return o.swap ? swap(s) : go(s); }
      case 'info': case 'card': case 'sick': case 'other': case 'born': case 'sold': case 'dead': return go({ v: o.gv, id: state.id });
      case 'edit': return go({ v: 'edit', id: state.id, ev: id });
      case 'revive':
        if (goats.some(x => x.status === 'active' && x.no === g.no)) return toast(`${bn(g.no)} নম্বর এখন আরেকটি ছাগলের। আগে এর নম্বর বদলান।`);
        commit([[doc(goatsCol, g.id), { ...strip(g), status: 'active', statusDate: '', by: d.user(), updatedAt: new Date().toISOString() }]]);
        return toast('খামারে ফিরিয়ে আনা হয়েছে ✔');
      case 'well': {
        const old = events.find(x => x.id === id);
        if (!old) return;
        saveEvent({ ...old, recoveredOn: today(), editedBy: d.user(), editedAt: new Date().toISOString() });
        return toast('সুস্থ লেখা হয়েছে ✔', { label: '↩ ফেরত', fn: () => saveEvent(old) });
      }
      case 'nopreg': {
        const old = events.find(x => x.id === id);
        if (!old) return;
        saveEvent({ ...old, failedOn: today(), editedBy: d.user(), editedAt: new Date().toISOString() });
        return toast('গর্ভ ধরেনি লেখা হয়েছে ✔', { label: '↩ ফেরত', fn: () => saveEvent(old) });
      }
      case 'del': {
        const old = events.find(x => x.id === state.ev);
        if (!old) return;
        commit([[doc(evCol, old.id), null]]);
        toast(`মুছে ফেলা হয়েছে: ${nameOf(old)}`, { label: '↩ ফিরিয়ে আনুন', fn: () => saveEvent(old) });
        return history.back();
      }
      case 'delgoat':
        if (!g || evOf(g).length) return;
        commit([[doc(goatsCol, g.id), null]]);
        toast(`${bn(g.no)} নম্বর মুছে ফেলা হয়েছে`, { label: '↩ ফিরিয়ে আনুন', fn: () => commit([[doc(goatsCol, g.id), strip(g)]]) });
        return history.go(-2);
    }
  }
  body.addEventListener('click', click);
  sheet.addEventListener('click', click);
  addEventListener('online', render);
  addEventListener('offline', render);

  return {
    go, show, hide, stop,
    async backup() { return await ready(6000) ? { goats, goatEvents: events } : null; },
    // Adds only what is missing; never overwrites or deletes a goat record.
    async restore(gs, evs) {
      if (!await ready(8000)) return null;
      const okG = gs.filter(x => x && x.id && Number.isInteger(x.no) && x.status && !goats.some(y => y.id === x.id));
      const okE = (Array.isArray(evs) ? evs : []).filter(x => x && x.id && x.goatId && x.date && TYPES[x.type] && !events.some(y => y.id === x.id));
      commit([...okG.map(x => [doc(goatsCol, x.id), strip(x)]), ...okE.map(x => [doc(evCol, x.id), strip(x)])]);
      return okG.length;
    },
  };
}
