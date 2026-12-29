/* Goat cards: one record per goat, dated events, due list and a buyer card.
   Loaded on demand by index.html, with its own collections, listeners and error handling,
   so a problem here can never stop the expense tracker.
   Cached by the service worker: when this file changes, rename it (goats-v2.js) in index.html and sw.js. */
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
.gv-bar{display:flex;gap:8px;flex-wrap:wrap;margin:14px 0}.gv-bar .btn{flex:1;min-width:150px}
#goatView .card{margin-bottom:12px}
.gv-goats{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px}
.gv-goat{display:flex;gap:12px;align-items:center;text-align:left;background:#fff;border:1px solid var(--line);border-radius:14px;padding:12px;width:100%}
.gv-no{flex:none;min-width:50px;height:50px;padding:0 8px;border-radius:12px;background:var(--g8);color:#fff;font-size:22px;font-weight:700;display:grid;place-items:center}
.gv-off .gv-no{background:var(--muted)}
.gv-sub{font-size:13px;color:#55695c}
.gv-tag{display:inline-block;border-radius:8px;padding:1px 8px;font-size:12.5px;font-weight:600;margin:3px 4px 0 0;background:var(--g1);color:var(--g8)}
.gv-tag.warn{background:#fff3d6;color:#8a4d00}.gv-tag.bad{background:#fdecea;color:#a93226}
.gv-due{border-top:1px dashed #e3ece5;padding:10px 0}.gv-due .row,.gv-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.gv-due .row>span:first-child{flex:1;min-width:150px}
.gv-nums{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.gv-num{min-width:44px;height:44px;border-radius:10px;border:1.5px solid #cfe0d3;background:#fff;font-weight:700;padding:0 8px}
.gv-num.on{background:var(--g8);color:#fff;border-color:var(--g8)}
.gv-top{display:flex;gap:12px;align-items:center}
.gv-ev{display:grid;grid-template-columns:28px 1fr auto;gap:8px;padding:10px 0;border-top:1px dashed #e3ece5}
.gv-ev .icon{min-width:40px;min-height:40px}
.gv-sheet{position:fixed;inset:0;z-index:45;background:var(--g0);overflow-y:auto;padding:calc(12px + env(safe-area-inset-top,0px)) 14px calc(110px + env(safe-area-inset-bottom,0px))}
.gv-in{max-width:560px;margin:0 auto}
.gv-head{display:flex;align-items:center;gap:10px;margin-bottom:12px}.gv-head h2{margin:0;font-size:18px;color:var(--g8)}
.gv-sheet .input{font-size:16px}
.gv-pick{display:flex;gap:6px;flex-wrap:wrap}.gv-pick .chip{padding:9px 14px;font-size:14px}
.gv-kg{display:grid;grid-template-columns:56px 1fr;gap:8px;align-items:center;margin-bottom:6px}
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

  let goats = [], events = [], unsubs = [], error = null, state = { v: 'list' }, showGone = false;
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
    unsubs = [sub(goatsCol, 'goats', v => { goats = v; }), sub(evCol, 'events', v => { events = v; })];
  }
  function stop() {
    unsubs.forEach(u => u());
    unsubs = []; goats = []; events = []; meta.goats = meta.events = null;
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
  const evOf = (g, type) => events.filter(x => x.goatId === g.id && (!type || x.type === type)).sort(byNew);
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
  function render() {
    d.root.dataset.ready = loaded() ? '1' : '';
    if (error) {
      body.innerHTML = `<div class="card" style="margin-top:14px"><b>${error.code === 'permission-denied' ? 'ছাগলের তথ্য রাখার অনুমতি এখনো চালু হয়নি।' : 'ছাগলের তথ্য আনা যায়নি।'}</b>
        <p class="hint">${error.code === 'permission-denied' ? 'Firebase-এর Rules-এ ছাগলের নিয়ম যোগ করতে হবে।' : 'ইন্টারনেট দেখে আবার চেষ্টা করুন।'} খরচের হিসাব ঠিকই চলছে।</p><button class="btn light" data-gv="retry">আবার চেষ্টা করুন</button></div>`;
      return;
    }
    if (!loaded()) {
      body.innerHTML = `<div class="card" style="margin-top:14px"><div class="empty">${navigator.onLine ? 'ছাগলের তথ্য আসছে…' : 'ইন্টারনেট নেই। একবার অনলাইনে এলে ছাগলের তথ্য ফোনে থেকে যাবে।'}</div></div>`;
      return;
    }
    try { localStorage.setItem(DUE_KEY, JSON.stringify(dues().map(x => x.ev.nextDate))); } catch (_) {}
    d.onDue();
    const g = state.id && goats.find(x => x.id === state.id);
    body.innerHTML = state.v !== 'list' && g ? goatHTML(g) : listHTML();
  }

  function goatRow(g, clash) {
    const w = evOf(g, 'weight')[0], ill = illOpen(g).length, late = g.status === 'active' ? dues().filter(x => x.g.id === g.id && x.in < 0).length : 0;
    return `<button class="gv-goat ${g.status !== 'active' ? 'gv-off' : ''}" data-gv="goat" data-id="${g.id}"><span class="gv-no">${bn(g.no)}</span><span><b>${esc(title(g))}</b>
      <br><span class="gv-sub">${age(g)}${w ? ' · ' + kgText(w) : ''}</span><br>${g.status !== 'active' ? `<span class="gv-tag">${STATUS[g.status]}</span>` : ''}
      ${ill && g.status === 'active' ? '<span class="gv-tag bad">🤒 অসুখ চলছে</span>' : ''}${late ? `<span class="gv-tag warn">⏰ ${bn(late)}টি সময় পেরিয়েছে</span>` : ''}${clash ? '<span class="gv-tag bad">এই নম্বর দুইটি ছাগলের, একটি বদলান</span>' : ''}</span></button>`;
  }

  function dueHTML() {
    const all = dues(), out = [];
    [['সময় পেরিয়ে গেছে', x => x.in < 0, 'bad'], ['আগামী ৭ দিনে', x => x.in >= 0 && x.in <= 7, 'warn'], ['আগামী ৩০ দিনে', x => x.in > 7 && x.in <= 30, '']].forEach(([label, test, cls]) => {
      const m = new Map();
      all.filter(test).forEach(x => { const k = codeOf(x.ev); m.set(k, [...(m.get(k) || []), x]); });
      [...m.entries()].forEach(([k, xs]) => {
        const first = xs.map(x => x.ev.nextDate).sort()[0];
        out.push(`<div class="gv-due"><div class="row"><span>${TYPES[xs[0].ev.type][0]} <b>${esc(nameOf(xs[0].ev))}</b> <span class="gv-tag ${cls}">${label}</span><br><span class="gv-sub">${bnDate(first)}${xs.length > 1 ? ' থেকে' : ''}</span></span>
          <button class="btn light sm" data-gv="give" data-type="${xs[0].ev.type}" data-code="${esc(k)}" data-ids="${xs.map(x => x.g.id).join(',')}">✔ দেওয়া হয়েছে</button></div>
          <div class="gv-nums">${xs.map(x => `<button class="gv-num" data-gv="goat" data-id="${x.g.id}">${bn(x.g.no)}</button>`).join('')}</div></div>`);
      });
    });
    const none = active().filter(g => !evOf(g, 'vaccine').length);
    if (none.length) out.push(`<div class="gv-due"><b>💉 টিকার কোনো রেকর্ড নেই</b><div class="gv-nums">${none.map(g => `<button class="gv-num" data-gv="goat" data-id="${g.id}">${bn(g.no)}</button>`).join('')}</div></div>`);
    return `<div class="card"><h2>কী বাকি</h2>${out.join('') || '<span class="hint">আগামী ৩০ দিনে কিছু বাকি নেই।</span>'}</div>`;
  }

  function listHTML() {
    const act = active(), gone = goats.filter(g => g.status !== 'active').sort((a, b) => (b.statusDate || '').localeCompare(a.statusDate || ''));
    const count = act.reduce((m, g) => m.set(g.no, (m.get(g.no) || 0) + 1), new Map());
    return `<div class="gv-bar">${act.length ? '<button class="btn primary" data-gv="bulk">➕ টিকা, ওষুধ বা ওজন লিখুন</button>' : ''}<button class="btn ${act.length ? 'light' : 'primary'}" data-gv="add">🐐 নতুন ছাগল</button></div>
      ${act.length ? dueHTML() : ''}<div class="card"><h2>ছাগল <span class="hint" style="font-weight:400">· ${bn(act.length)}টি</span></h2>
      ${act.length ? `<div class="gv-goats">${act.map(g => goatRow(g, count.get(g.no) > 1)).join('')}</div>` : '<div class="empty"><div class="big">🐐</div>প্রথম ছাগলটি যোগ করুন</div>'}</div>
      ${gone.length ? `<button class="btn ghost" data-gv="gone">${showGone ? '▲' : '▼'} বিক্রি বা মারা যাওয়া (${bn(gone.length)})</button>${showGone ? `<div class="gv-goats" style="margin-top:8px">${gone.map(g => goatRow(g)).join('')}</div>` : ''}` : ''}`;
  }

  function evHTML(x) {
    const bits = [bnDate(x.date), x.detail && esc(x.detail), x.recoveredOn && `সুস্থ: ${bnDate(x.recoveredOn)}`, x.nextDate && `পরের তারিখ: ${bnDate(x.nextDate)}`, x.by && esc(x.by)].filter(Boolean);
    return `<div class="gv-ev"><span>${TYPES[x.type][0]}</span><div><b>${esc(nameOf(x))}${x.type === 'weight' ? ': ' + kgText(x) : ''}</b><div class="gv-sub">${bits.join(' · ')}</div>
      ${x.secret ? `<div class="gv-sub">🔒 ${esc(x.secret)}</div>` : ''}${x.type === 'sick' && !x.recoveredOn ? `<button class="btn light sm" style="margin-top:6px" data-gv="well" data-id="${x.id}">✔ সুস্থ হয়েছে</button>` : ''}</div>
      <div><button class="icon" data-gv="edit" data-id="${x.id}" title="সম্পাদনা" aria-label="সম্পাদনা">✏️</button><button class="icon del" data-gv="del" data-id="${x.id}" title="মুছুন" aria-label="মুছুন">🗑️</button></div></div>`;
  }

  function goatHTML(g) {
    const w = evOf(g, 'weight')[0], per = latestPer(g), evs = evOf(g);
    return `<div class="gv-bar"><button class="btn light" data-gv="back" style="flex:0 1 auto;min-width:0">← সব ছাগল</button></div>
      <div class="card ${g.status !== 'active' ? 'gv-off' : ''}"><div class="gv-top"><span class="gv-no">${bn(g.no)}</span><div><b>${esc(title(g))}</b><br><span class="gv-sub">${[g.color && esc(g.color), age(g), w && kgText(w)].filter(Boolean).join(' · ')}</span>
      ${g.status !== 'active' ? `<br><span class="gv-tag">${STATUS[g.status]}${g.statusDate ? ': ' + bnDate(g.statusDate) : ''}</span>` : ''}</div></div>
      <p class="hint" style="margin:10px 0 0">${g.arrived ? `খামারে এসেছে: ${bnDate(g.arrived)}` : ''}${g.price ? `${g.arrived ? ' · ' : ''}কেনা দাম: ${money(g.price)} (মোট খরচে যোগ হয় না)` : ''}</p>${g.secret ? `<p class="hint">🔒 ${esc(g.secret)}</p>` : ''}
      <div class="gv-bar" style="margin-bottom:0"><button class="btn primary" data-gv="log">➕ লিখুন</button><button class="btn light" data-gv="card">📄 ক্রেতার কার্ড</button><button class="btn light" data-gv="info">✏️ তথ্য / বিক্রি</button></div></div>
      <div class="card"><h2>টিকা ও কৃমির ওষুধ</h2>${per.length ? per.map(x => { const n = x.nextDate ? days(x.nextDate) : null; return `<div class="gv-due">${TYPES[x.type][0]} <b>${esc(nameOf(x))}</b><br><span class="gv-sub">শেষ: ${bnDate(x.date)} · ${x.nextDate ? `পরের: ${bnDate(x.nextDate)}` : 'পরের তারিখ দেওয়া নেই'}</span>${n !== null && g.status === 'active' ? ` <span class="gv-tag ${n < 0 ? 'bad' : n <= 30 ? 'warn' : ''}">${n < 0 ? bn(-n) + ' দিন পেরিয়েছে' : n ? bn(n) + ' দিন বাকি' : 'আজ'}</span>` : ''}</div>`; }).join('') : '<span class="hint">এখনো কোনো রেকর্ড নেই।</span>'}</div>
      <div class="card"><h2>তারিখ অনুযায়ী ইতিহাস</h2>${evs.length ? evs.map(evHTML).join('') : '<span class="hint">টিকা, অসুখ, ওজন যা লিখবেন সব এখানে থাকবে।</span>'}</div>`;
  }

  /* ---------- sheets: drawn once when opened, so a partner's save never wipes a half-filled form ---------- */
  const val = n => sheet.querySelector(`[name=${n}]`)?.value.trim() ?? '';
  const numIn = s => Number(en(s).replace(',', '.').replace(/[^\d.]/g, ''));
  const field = (label, html, id = '') => `<div class="field" ${id ? `id="${id}"` : ''}><label>${label}</label>${html}</div>`;
  const inp = (name, v = '', extra = '') => `<input class="input" name="${name}" value="${esc(v)}" ${extra}>`;
  const pick = (name, opts, v) => `<div class="gv-pick" data-pick="${name}">${Object.entries(opts).map(([k, t]) => `<button type="button" class="chip ${k === v ? 'on' : ''}" data-v="${k}">${t}</button>`).join('')}</div><input type="hidden" name="${name}" value="${esc(v || '')}">`;
  function openSheet(head, html) {
    sheet.innerHTML = `<div class="gv-in"><div class="gv-head"><button class="btn light sm" type="button" data-gv="back">←</button><h2>${head}</h2></div>${html}</div>`;
    sheet.hidden = false;
    sheet.scrollTop = 0;
  }
  const bad = msg => { sheet.querySelector('.gv-err').textContent = msg; };

  function goatForm(g) {
    openSheet(g ? `${bn(g.no)} নম্বর ছাগলের তথ্য` : 'নতুন ছাগল', `<form class="card" novalidate>
      ${field('নম্বর *', inp('no', g ? bn(g.no) : bn(Math.max(0, ...goats.map(x => x.no || 0)) + 1), 'inputmode="numeric"'))}
      ${field('ছাগী, পাঁঠা না খাসি? *', pick('sex', SEX, g?.sex))}
      ${field('জাত', inp('breed', g?.breed, 'placeholder="যেমন: ব্ল্যাক বেঙ্গল"'))}
      ${field('রং বা চেনার চিহ্ন', inp('color', g?.color))}
      ${field('জন্ম তারিখ (জানা থাকলে)', inp('birth', g && !g.birthApprox ? g.birth : '', `type="date" max="${today()}"`))}
      ${field(`অথবা আনুমানিক বয়স, মাসে${g?.birthApprox ? ` (এখন লেখা আছে: ${age(g)})` : ''}`, inp('months', '', 'inputmode="numeric" placeholder="যেমন: ১০"'))}
      ${field('খামারে আসার তারিখ', inp('arrived', g?.arrived, `type="date" max="${today()}"`))}
      ${field('কেনা দাম (শুধু জানার জন্য, মোট খরচে যোগ হয় না)', inp('price', g?.price ? bn(g.price) : '', 'inputmode="numeric"'))}
      ${field('🔒 নিজের নোট (ক্রেতা দেখবে না)', inp('secret', g?.secret))}
      ${g ? field('অবস্থা', pick('status', STATUS, g.status)) + field('বিক্রি বা মৃত্যুর তারিখ', inp('statusDate', g.statusDate || today(), `type="date" max="${today()}"`), 'gvStat') : ''}
      <div class="gv-err" role="alert"></div><button class="btn primary" style="width:100%">✔ সেভ করুন</button>
      ${g && !evOf(g).length ? '<button type="button" class="btn ghost" style="width:100%;margin-top:8px" data-gv="delgoat">ভুলে যোগ হয়েছে, মুছে দিন</button>' : ''}</form>`);
    const sync = () => { if (g) sheet.querySelector('#gvStat').hidden = val('status') === 'active'; };
    sheet.onchange = sync; sync();
    sheet.onsubmit = ev => {
      ev.preventDefault();
      const no = numIn(val('no')), status = g ? val('status') : 'active', price = numIn(val('price')), m = val('months') ? numIn(val('months')) : null;
      if (!Number.isInteger(no) || no < 1) return bad('নম্বর লিখুন');
      if (status === 'active' && goats.some(x => x.status === 'active' && x.no === no && x.id !== g?.id)) return bad(`${bn(no)} নম্বর আরেকটি ছাগলের আছে`);
      if (!val('sex')) return bad('ছাগী, পাঁঠা না খাসি, বেছে নিন');
      if (m !== null && !(m >= 0 && m <= 240)) return bad('বয়স ঠিক করে লিখুন');
      if ([val('birth'), val('arrived')].some(x => x > today()) || (status !== 'active' && (!val('statusDate') || val('statusDate') > today()))) return bad('তারিখ ঠিক করে দিন');
      const birth = val('birth') || (m !== null ? addMonths(today(), -Math.round(m)) : g?.birthApprox ? g.birth : '');
      const now = new Date().toISOString(), ref = g ? doc(goatsCol, g.id) : doc(goatsCol);
      commit([[ref, { ...(g ? strip(goats.find(x => x.id === g.id) || g) : { createdAt: now }), no, sex: val('sex'), breed: val('breed'), color: val('color'), birth, birthApprox: !val('birth') && !!birth,
        arrived: val('arrived'), price: price || 0, secret: val('secret'), status, statusDate: status === 'active' ? '' : val('statusDate'), by: d.user(), updatedAt: now }]]);
      toast(g ? 'আপডেট হয়েছে ✔' : `${bn(no)} নম্বর ছাগল যোগ হয়েছে ✔`);
      history.back();
    };
  }

  function eventForm({ ids, type = '', code = '', old }) {
    const gone = goats.filter(g => ids.includes(g.id) && g.status !== 'active');
    // A sold or dead goat is logged alone: its number may already belong to another goat.
    const act = gone.length ? gone : active(), chosen = new Set(ids);
    const lastNext = () => {
      const c = val('type') === 'worm' ? 'worm' : val('code');
      const p = events.filter(x => (x.type === 'vaccine' || x.type === 'worm') && codeOf(x) === c && NEXT[x.nextIn] && x.nextIn !== 'date').sort(byNew)[0];
      return p?.nextIn || '';
    };
    const known = type === 'vaccine' && code && !VACCINES[code] ? events.find(x => x.code === code)?.title || '' : '';
    const femaleOnly = [...chosen].every(id => goats.find(x => x.id === id)?.sex === 'f');
    const types = Object.fromEntries(Object.entries(TYPES).filter(([k]) => k !== 'breed' || old?.type === 'breed' || (femaleOnly && ids.length === 1)).map(([k, t]) => [k, t.join(' ')]));
    openSheet(old ? 'ঠিক করুন' : 'নতুন লেখা', `<form class="card" novalidate>
      ${old ? `<input type="hidden" name="type" value="${old.type}">` : field('কী লিখবেন? *', pick('type', types, type))}
      ${old ? '' : field('কোন কোন ছাগল? * <button type="button" class="chip" data-gv="all">সব / কোনোটা না</button>', `<div class="gv-nums" id="gvNums">${act.map(g => `<button type="button" class="gv-num ${chosen.has(g.id) ? 'on' : ''}" aria-pressed="${chosen.has(g.id)}" data-num="${g.id}">${bn(g.no)}</button>`).join('')}</div>`)}
      ${field('কোন টিকা? *', pick('code', { ...VACCINES, other: 'অন্য টিকা' }, code && !VACCINES[code] ? 'other' : code), 'gvCode')}
      ${field('<span id="gvTitleL">নাম</span>', inp('title', old?.title ?? known), 'gvTitle')}
      ${field('তারিখ *', inp('date', old?.date || today(), `type="date" max="${today()}"`))}
      <div id="gvKg"></div>
      <div id="gvNext">${field('আবার কবে? * <span class="hint" style="font-weight:400">(ডাক্তারের কথামতো)</span>', pick('nextIn', NEXT, old?.nextIn))}${field('পরের তারিখ', inp('nextDate', old?.nextIn === 'date' ? old.nextDate : '', 'type="date"'), 'gvNextD')}</div>
      ${field('সুস্থ হওয়ার তারিখ (চিকিৎসা চললে খালি রাখুন)', inp('recoveredOn', old?.recoveredOn, `type="date" max="${today()}"`), 'gvWell')}
      ${field('বিবরণ (ক্রেতার কার্ডে দেখা যাবে)', inp('detail', old?.detail, 'placeholder="যেমন: ৫ দিন ওষুধ চলেছে"'), 'gvDetail')}
      ${field('🔒 নিজের নোট (ক্রেতা দেখবে না)', inp('secret', old?.secret, 'placeholder="যেমন: ডাক্তারের নাম, ফোন"'))}
      <div class="gv-err" role="alert"></div><button class="btn primary" style="width:100%">✔ সেভ করুন</button></form>`);
    const q = s => sheet.querySelector(s);
    const setPick = (name, v) => { q(`input[name=${name}]`).value = v; sheet.querySelectorAll(`[data-pick=${name}] .chip`).forEach(b => b.classList.toggle('on', b.dataset.v === v)); };
    let kgKey = '';
    const sync = name => {
      const t = val('type'), reminds = t === 'vaccine' || t === 'worm';
      if (!old && reminds && ['type', 'code', 'open'].includes(name)) setPick('nextIn', lastNext());
      q('#gvCode').hidden = t !== 'vaccine';
      q('#gvTitle').hidden = !(t === 'sick' || t === 'breed' || t === 'note' || t === 'worm' || (t === 'vaccine' && val('code') === 'other'));
      q('#gvTitleL').textContent = { sick: 'কী অসুখ বা লক্ষণ? *', breed: 'কী হয়েছে? *', note: 'কী লিখবেন? *', worm: 'ওষুধের নাম', vaccine: 'টিকার নাম *' }[t] || 'নাম';
      q('#gvNext').hidden = !reminds;
      q('#gvNextD').hidden = val('nextIn') !== 'date';
      q('#gvWell').hidden = t !== 'sick';
      q('#gvDetail').hidden = t === 'weight';
      const key = t === 'weight' ? [...chosen].join() || 'none' : '';
      if (key !== kgKey) {
        const had = Object.fromEntries([...sheet.querySelectorAll('[data-kg]')].map(x => [x.dataset.kg, x.value]));
        kgKey = key;
        q('#gvKg').innerHTML = !key || key === 'none' ? '' : `<div class="field"><label>ওজন, কেজি *</label>${(old ? [old.goatId] : act.filter(g => chosen.has(g.id)).map(g => g.id)).map(id => `<div class="gv-kg"><b>${bn(goats.find(x => x.id === id)?.no ?? '')} নং</b><input class="input" data-kg="${id}" inputmode="decimal" aria-label="ওজন" value="${esc(had[id] ?? (old?.kg ? bn(old.kg) : ''))}"></div>`).join('')}<label><input type="checkbox" name="kgApprox" ${old?.kgApprox ? 'checked' : ''}> আন্দাজে লেখা (পাল্লায় মাপা নয়)</label></div>`;
      }
    };
    sheet.onchange = ev => sync(ev.target.name);
    sheet.toggleGoat = id => { id === '*' ? (chosen.size ? chosen.clear() : act.forEach(g => chosen.add(g.id))) : chosen.has(id) ? chosen.delete(id) : chosen.add(id);
      sheet.querySelectorAll('[data-num]').forEach(b => { const on = chosen.has(b.dataset.num); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); sync('goats'); };
    sync('open');
    sheet.onsubmit = ev => {
      ev.preventDefault();
      const t = val('type'), date = val('date'), nextIn = val('nextIn'), targets = old ? [old.goatId] : [...chosen];
      if (!t) return bad('কী লিখবেন, বেছে নিন');
      if (!targets.length) return bad('অন্তত একটি ছাগল বেছে নিন');
      if (!date || date > today()) return bad('তারিখ ঠিক করে দিন');
      const v = val('code'), titled = t === 'vaccine' ? (v === 'other' ? val('title') : VACCINES[v] || '') : t === 'weight' ? '' : val('title');
      if (t === 'vaccine' && !titled) return bad('কোন টিকা, বেছে নিন');
      if (['sick', 'breed', 'note'].includes(t) && !titled) return bad('কী হয়েছে, লিখুন');
      const x = { type: t, title: titled, date, detail: t === 'weight' ? '' : val('detail'), secret: val('secret') };
      if (t === 'vaccine') x.code = v === 'other' ? 'x:' + titled.toLowerCase() : v;
      if (t === 'vaccine' || t === 'worm') {
        if (!nextIn) return bad('আবার কবে দিতে হবে, বেছে নিন');
        x.nextIn = nextIn;
        x.nextDate = nextIn === 'none' ? '' : nextIn === 'date' ? val('nextDate') : addMonths(date, parseInt(nextIn));
        if (nextIn !== 'none' && !(x.nextDate > date)) return bad('পরের তারিখ ঠিক করে দিন');
      }
      if (t === 'sick') {
        x.recoveredOn = val('recoveredOn');
        if (x.recoveredOn && (x.recoveredOn < date || x.recoveredOn > today())) return bad('সুস্থ হওয়ার তারিখ ঠিক করে দিন');
      }
      const now = new Date().toISOString(), batchId = d.uid(), ops = [];
      for (const goatId of targets) {
        const one = { ...x, goatId };
        if (t === 'weight') {
          const raw = sheet.querySelector(`[data-kg="${goatId}"]`)?.value.trim();
          if (!raw && !old) continue;
          one.kg = numIn(raw || '');
          one.kgApprox = q('[name=kgApprox]').checked;
          if (!(one.kg > 0 && one.kg < 200)) return bad('ওজন ঠিক করে লিখুন');
        }
        ops.push([old ? doc(evCol, old.id) : doc(evCol), old ? { ...one, createdAt: old.createdAt || now, batchId: old.batchId || '', by: old.by || d.user(), editedBy: d.user(), editedAt: now } : { ...one, createdAt: now, batchId, by: d.user() }]);
      }
      if (!ops.length) return bad('অন্তত একটি ওজন লিখুন');
      commit(ops);
      toast(old ? 'আপডেট হয়েছে ✔' : `${bn(ops.length)}টি ছাগলের জন্য লেখা হয়েছে ✔`);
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
    sec('ওজন', w, 'ওজনের রেকর্ড নেই', e => [kgText(e)]);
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
  function go(s) { history.pushState({ gv: s }, ''); show(s); }
  function show(s) {
    state = s;
    start();
    document.body.classList.remove('quiet');
    sheet.hidden = true; sheet.innerHTML = ''; sheet.onsubmit = sheet.onchange = null;
    render();
    const g = goats.find(x => x.id === s.id);
    if (s.v === 'add') goatForm();
    else if (s.v === 'info' && g) goatForm(g);
    else if (s.v === 'log' && (s.ids || g)) eventForm(s.ids ? s : { ids: [g.id] });
    else if (s.v === 'edit') { const old = events.find(x => x.id === s.ev); if (old) eventForm({ ids: [old.goatId], type: old.type, code: old.code, old }); }
    else if (s.v === 'card' && g) cardSheet(g);
    else scrollTo(0, 0);
  }
  function hide() { document.body.classList.remove('quiet'); sheet.hidden = true; sheet.innerHTML = ''; }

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
    if (b.dataset.num) return sheet.toggleGoat(b.dataset.num);
    const id = b.dataset.id;
    switch (b.dataset.gv) {
      case 'back': return history.back();
      case 'retry': stop(); start(); return render();
      case 'gone': showGone = !showGone; return render();
      case 'goat': return go({ v: 'goat', id });
      case 'add': return go({ v: 'add' });
      case 'bulk': return go({ v: 'log', ids: active().map(g => g.id) });
      case 'give': return go({ v: 'log', ids: b.dataset.ids.split(','), type: b.dataset.type, code: b.dataset.type === 'worm' ? '' : b.dataset.code });
      case 'log': case 'info': case 'card': return go({ v: b.dataset.gv, id: state.id });
      case 'edit': return go({ v: 'edit', id: state.id, ev: id });
      case 'all': return sheet.toggleGoat('*');
      case 'well': {
        const old = events.find(x => x.id === id);
        if (!old) return;
        saveEvent({ ...old, recoveredOn: today(), editedBy: d.user(), editedAt: new Date().toISOString() });
        return toast('সুস্থ লেখা হয়েছে ✔', { label: '↩ ফেরত', fn: () => saveEvent(old) });
      }
      case 'del': {
        const old = events.find(x => x.id === id);
        if (!old) return;
        commit([[doc(evCol, id), null]]);
        return toast(`মুছে ফেলা হয়েছে: ${nameOf(old)}`, { label: '↩ ফিরিয়ে আনুন', fn: () => saveEvent(old) });
      }
      case 'delgoat': {
        const g = goats.find(x => x.id === state.id);
        if (!g || evOf(g).length) return;
        commit([[doc(goatsCol, g.id), null]]);
        history.go(-2);
        return toast(`${bn(g.no)} নম্বর মুছে ফেলা হয়েছে`, { label: '↩ ফিরিয়ে আনুন', fn: () => commit([[doc(goatsCol, g.id), strip(g)]]) });
      }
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
