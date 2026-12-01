(() => {
'use strict';
const CFG = window.CREW_CONFIG || {};
const VEH = { car: '汽車', scooter: '機車', truck: '小貨車' };
const ST = { submitted: '待核准', approved: '已核准', returned: '已退回' };
const BUCKET = 'receipts';

const S = {
  sb: null, user: null, name: '', loading: true, recovery: false,
  authMode: 'login', authMsg: '', projects: [], cur: null, members: [], recs: [],
  view: 'new', F: null, P: null, ft: '全部', fg: '全部', fs: '全部',
  retId: null, delId: null, delProj: false, busy: false, urls: {}, local: {}, joinInfo: null, joinErr: ''
};

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { const n = parseFloat(v); return isFinite(n) ? n : 0; };
const money = n => Math.round(n).toLocaleString('zh-TW') + ' 元';
const km1 = n => (Math.round(n * 10) / 10).toLocaleString('zh-TW');
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const stamp = () => today().replace(/-/g, '');
const isOwner = () => !!(S.cur && S.user && S.cur.owner_id === S.user.id);
const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} };
function toast(m) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = m; document.body.appendChild(d); setTimeout(() => d.remove(), 2800); }
function errText(e) {
  const m = (e && (e.message || e.error_description)) || String(e || '');
  if (/Invalid login credentials/i.test(m)) return '帳號或密碼錯誤';
  if (/already registered|already been registered/i.test(m)) return '這個 Email 已經註冊過，請直接登入';
  if (/Email not confirmed/i.test(m)) return '請先到信箱點確認連結，再登入';
  if (/Password should be at least/i.test(m)) return '密碼至少要 6 個字元';
  if (/rate limit|too many/i.test(m)) return '操作太頻繁，請稍後再試';
  if (/row-level security|permission denied/i.test(m)) return '沒有權限做這個操作';
  if (/Failed to fetch|NetworkError/i.test(m)) return '連不上伺服器，請檢查網路';
  return m || '發生錯誤，請再試一次';
}
const groups = () => (S.cur && S.cur.groups && S.cur.groups.length) ? S.cur.groups : ['美術組'];
const rates = () => (S.cur && S.cur.rates) || { car: 3, scooter: 2, truck: 4 };
const blankF = () => ({ id: null, date: today(), grp: lsGet('crew-grp') || groups()[0], vehicle: lsGet('crew-veh') || 'car', purpose: '', scene: '', props: '', toll: 0, stops: [{ n: '', km: 0, pk: '' }, { n: '', km: '', pk: '' }] });
const blankP = () => ({ id: null, date: today(), grp: lsGet('crew-grp') || groups()[0], place: '', amount: '', time_range: '', scene: '', purpose: '', photo: null });
function calc(t) {
  if (t.kind === 'parking') { const a = num(t.amount); return { km: 0, rate: 0, fuel: 0, park: a, toll: 0, trans: 0, total: a }; }
  const stops = t.stops || [];
  const km = stops.slice(1).reduce((a, s) => a + num(s.km), 0);
  const rate = num(rates()[t.vehicle]);
  const fuel = Math.round(km * rate);
  const park = stops.reduce((a, s) => a + num(s.pk), 0);
  const toll = num(t.toll);
  return { km, rate, fuel, park, toll, trans: fuel + toll, total: fuel + park + toll };
}
const routeText = t => t.kind === 'parking' ? '停車：' + (t.place || '（未填地點）') : (t.stops || []).map(s => s.n || '（未填）').join(' → ');
const imgSrc = p => p ? (S.local[p] || S.urls[p] || '') : '';

/* ---------- data ---------- */
async function loadProjects() {
  const { data, error } = await S.sb.from('members')
    .select('role, project:projects(id,name,owner_id,invite_code,rates,groups,cash,created_at)')
    .eq('user_id', S.user.id);
  if (error) throw error;
  S.projects = (data || []).filter(m => m.project).map(m => Object.assign({}, m.project, { role: m.role }))
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
}
async function loadRecs() {
  if (!S.cur) return;
  const { data, error } = await S.sb.from('records').select('*').eq('project_id', S.cur.id)
    .order('date', { ascending: false }).order('updated_at', { ascending: false });
  if (error) throw error;
  S.recs = data || [];
  await signUrls();
}
async function loadMembers() {
  if (!S.cur) return;
  const { data, error } = await S.sb.from('members').select('user_id,display_name,role,joined_at').eq('project_id', S.cur.id);
  if (error) throw error;
  S.members = (data || []).sort((a, b) => (a.role === 'owner' ? -1 : 0) - (b.role === 'owner' ? -1 : 0) || (a.joined_at || '').localeCompare(b.joined_at || ''));
}
async function signUrls() {
  const paths = new Set();
  for (const r of S.recs) { if (r.photo) paths.add(r.photo); for (const s of (r.stops || [])) if (s && s.ph) paths.add(s.ph); }
  const need = [...paths].filter(p => !S.urls[p] && !S.local[p]);
  if (!need.length) return;
  try {
    const { data } = await S.sb.storage.from(BUCKET).createSignedUrls(need, 3600);
    for (const d of (data || [])) if (d && d.signedUrl && /^https:\/\//.test(d.signedUrl)) S.urls[d.path] = d.signedUrl;
  } catch (e) {}
}
async function openProject(id) {
  S.cur = S.projects.find(p => p.id === id) || null;
  S.recs = []; S.members = []; S.F = null; S.P = null; S.fg = S.fs = S.ft = '全部'; S.delProj = false;
  lsSet('crew-cur', S.cur ? S.cur.id : null);
  if (!S.cur) { go('projects'); return; }
  render();
  try { await Promise.all([loadRecs(), loadMembers()]); } catch (e) { toast(errText(e)); }
  if (!location.hash || ['#projects', '#account'].includes(location.hash)) go('new'); else render();
}
async function refresh() { try { await loadRecs(); render(); } catch (e) { toast(errText(e)); } }

/* ---------- auth ---------- */
async function afterAuth(user) {
  const uid = user ? user.id : null;
  if (S.authUid !== undefined && S.authUid === uid) { if (user) { S.user = user; S.name = user.user_metadata?.name || S.name; } if (!S.loading) render(); return; }
  S.authUid = uid;
  S.user = user || null;
  S.name = user ? (user.user_metadata?.name || (user.email || '').split('@')[0]) : '';
  S.projects = []; S.cur = null; S.recs = []; S.members = []; S.urls = {};
  if (!S.user) { S.authMode = 'login'; S.authMsg = ''; }
  if (S.user) {
    try { await loadProjects(); } catch (e) { toast(errText(e)); }
    const pending = sessionStorage.getItem('crew-join');
    if (pending) await previewJoin(pending);
    const last = lsGet('crew-cur');
    const pick = (last && S.projects.some(p => p.id === last)) ? last : (S.projects.length === 1 ? S.projects[0].id : null);
    if (!S.joinInfo && pick) { S.loading = false; await openProject(pick); return; }
  }
  S.loading = false;
  render();
}
async function previewJoin(code) {
  S.joinErr = '';
  try {
    const { data, error } = await S.sb.rpc('project_by_code', { code });
    if (error) throw error;
    const p = Array.isArray(data) ? data[0] : data;
    if (!p) { S.joinErr = '這個邀請連結無效，可能已被組頭更換。請向組頭要新的連結。'; sessionStorage.removeItem('crew-join'); S.joinInfo = { bad: true }; return; }
    if (S.projects.some(x => x.id === p.id)) { sessionStorage.removeItem('crew-join'); S.joinInfo = null; lsSet('crew-cur', p.id); return; }
    S.joinInfo = { code, id: p.id, name: p.name, owner: p.owner_name };
  } catch (e) { S.joinErr = errText(e); S.joinInfo = { bad: true }; }
}

/* ---------- routing ---------- */
const VIEWS = ['new', 'parking', 'records', 'summary', 'team', 'projects', 'account'];
function go(v) { if (location.hash === '#' + v) route(); else location.hash = v; }
function route() {
  const h = location.hash.slice(1);
  S.view = VIEWS.includes(h) ? h : (S.cur ? 'new' : 'projects');
  if (!isOwner() && S.view === 'summary') S.view = 'records';
  S.retId = null; S.delId = null;
  render();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);

/* ---------- render ---------- */
function setHeader() {
  $('#pname').textContent = (S.user && S.cur && !['projects', 'account'].includes(S.view)) ? S.cur.name : '劇組交通報帳';
  const ub = $('#userbar');
  if (S.user) {
    ub.innerHTML = `<a href="#account" class="who">${esc(S.name)}</a>`;
  } else ub.innerHTML = '';
  const nav = $('#tabs');
  if (!S.user || !S.cur || S.joinInfo || ['projects', 'account'].includes(S.view)) {
    nav.innerHTML = S.user && S.projects.length && S.cur && ['projects', 'account'].includes(S.view) ? `<a href="#new">← 回到「${esc(S.cur.name)}」</a>` : '';
    return;
  }
  const own = isOwner();
  const mine = S.recs.length;
  const tabs = [['new', '記一趟'], ['parking', '記停車'], ['records', own ? `紀錄 <span class="badge">${mine}</span>` : `我的紀錄 <span class="badge">${mine}</span>`]]
    .concat(own ? [['summary', '彙整'], ['team', '成員與設定']] : [['team', '專案資訊']])
    .concat([['projects', '切換專案']]);
  nav.innerHTML = tabs.map(([v, l]) => `<a href="#${v}" ${v === S.view ? 'aria-current="page"' : ''}>${l}</a>`).join('');
}
function render() {
  setHeader();
  const app = $('#app');
  if (!CFG.supabaseUrl || !CFG.supabaseAnonKey) { app.innerHTML = vSetup(); return; }
  if (!window.supabase) { app.innerHTML = '<div class="empty">載入失敗，請檢查網路後重新整理。</div>'; return; }
  if (S.loading) { app.innerHTML = '<p class="mute">載入中…</p>'; return; }
  if (S.recovery) { app.innerHTML = vRecovery(); return; }
  if (!S.user) { app.innerHTML = vAuth(); return; }
  if (S.joinInfo) { app.innerHTML = vJoin(); return; }
  if (S.view === 'account') { app.innerHTML = vAccount(); return; }
  if (!S.cur || S.view === 'projects') { app.innerHTML = vProjects(); return; }
  const v = { new: vNew, parking: vPark, records: vRecords, summary: vSum, team: vTeam }[S.view] || vNew;
  app.innerHTML = v();
  if (S.view === 'new') upTotal();
  if (S.view === 'parking') upP();
}

function vSetup() {
  return `<div class="sheet narrow"><h2>登入版準備中</h2><p>帳號登入和專案分享功能還在設定資料庫，完成後這裡就能註冊使用。</p><p>現在可以先用<a href="./local/">單機版</a>：資料存在你自己的手機，可以匯出備份傳給製片。</p></div>`;
}
function vAuth() {
  const reg = S.authMode === 'register', fg = S.authMode === 'forgot';
  const joining = !!sessionStorage.getItem('crew-join');
  return `<div class="sheet narrow">
${joining ? '<p class="callout">你收到一個專案邀請。先登入或註冊，就會帶你加入。</p>' : ''}
<div class="seg" role="tablist"><button role="tab" aria-selected="${!reg && !fg}" data-am="login">登入</button><button role="tab" aria-selected="${reg}" data-am="register">註冊</button></div>
<form id="authForm" class="grid" novalidate>
${reg ? '<label>你的名字（會顯示在紀錄上）<input id="aName" autocomplete="name" required placeholder="例：王小明"></label>' : ''}
<label>Email<input id="aEmail" type="email" autocomplete="email" inputmode="email" required></label>
${fg ? '' : `<label>密碼${reg ? '（至少 6 個字元）' : ''}<input id="aPass" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" required minlength="6"></label>`}
<button class="pri" type="submit" ${S.busy ? 'disabled' : ''}>${fg ? '寄送重設密碼信' : reg ? '註冊' : '登入'}</button>
</form>
${S.authMsg ? `<p class="callout">${esc(S.authMsg)}</p>` : ''}
<p class="note">${fg ? '<a href="#" data-am="login">回到登入</a>' : reg ? '' : '<a href="#" data-am="forgot">忘記密碼？</a>'}</p>
</div>`;
}
function vRecovery() {
  return `<div class="sheet narrow"><h2>設定新密碼</h2><form id="recForm" class="grid"><label>新密碼（至少 6 個字元）<input id="rPass" type="password" autocomplete="new-password" minlength="6" required></label><button class="pri" type="submit">儲存新密碼</button></form></div>`;
}
function vJoin() {
  const j = S.joinInfo;
  if (j.bad) return `<div class="sheet narrow"><h2>無法加入</h2><p>${esc(S.joinErr)}</p><button data-joincancel>回到我的專案</button></div>`;
  return `<div class="sheet narrow"><h2>加入專案</h2><p class="big2">${esc(j.name)}</p><p class="mute">組頭：${esc(j.owner || '（未提供名字）')}</p>
<p>加入後，你可以記錄自己的交通費和停車費，組頭會看到並核准。你只會看到自己的紀錄。</p>
<div class="actions"><button class="pri" data-joinok ${S.busy ? 'disabled' : ''}>加入「${esc(j.name)}」</button><button class="ghost" data-joincancel>先不要</button></div></div>`;
}
function vAccount() {
  return `<h2>我的帳號</h2><div class="sheet narrow">
<p class="mute">登入 Email：${esc(S.user.email)}</p>
<label>名字<input id="acName" value="${esc(S.name)}"></label>
<p class="note">新的名字會用在之後加入的專案。已加入專案裡顯示的名字，請組頭在「成員與設定」修改。</p>
<div class="actions" style="margin-top:12px"><button class="pri" data-savename>儲存名字</button><button class="red" data-logout>登出</button></div></div>`;
}
function vProjects() {
  const list = S.projects.map(p => `<button class="pcard" data-open="${esc(p.id)}"><b>${esc(p.name)}</b><span class="pill ${p.role === 'owner' ? 'own' : ''}">${p.role === 'owner' ? '我是組頭' : '組員'}</span></button>`).join('');
  return `<h2>我的專案</h2>
${S.projects.length ? `<div class="plist">${list}</div>` : '<div class="empty">還沒有專案。你可以自己開一個，或請組頭傳邀請連結給你。</div>'}
<div class="sheet narrow" style="margin-top:20px"><h3 style="margin-top:0">開一個新專案</h3>
<p class="mute">開專案的人就是組頭：可以看全部紀錄、核准或退回、設定單價和零用金，並產生邀請連結給組員。</p>
<form id="newProj" class="row"><input id="npName" placeholder="例：《晚安台北》美術組" maxlength="60" required><button class="pri" type="submit" ${S.busy ? 'disabled' : ''}>建立</button></form></div>`;
}
function groupOpts(sel, all) { return (all ? ['全部'] : []).concat(groups()).map(g => `<option ${g === sel ? 'selected' : ''}>${esc(g)}</option>`).join(''); }
function photoBox(path, up, attr, label) {
  const src = imgSrc(path);
  return `<label class="photo" title="停車單照片">${src ? `<img src="${esc(src)}" alt="停車單">` : (up ? '上傳中' : '照片')}<input type="file" accept="image/*" ${attr} aria-label="${esc(label)}"></label>`;
}
function vNew() {
  if (!S.F) S.F = blankF();
  const F = S.F, r = rates();
  const stops = F.stops.map((s, i) => `${i ? '<div class="leg">距上一站</div>' : ''}<div class="stop">
<div class="dot">${i + 1}</div>
<label class="nm">${i === 0 ? '出發地' : '第 ' + (i + 1) + ' 站'}<input data-s="${i}" data-k="n" value="${esc(s.n)}" placeholder="${i === 0 ? '例：美術工作室' : '例：道具行'}"></label>
${i ? `<label class="km">公里數<input data-s="${i}" data-k="km" type="number" inputmode="decimal" step="0.1" min="0" value="${esc(s.km)}"></label>` : '<span class="km"></span>'}
<label class="pk">停車費<input data-s="${i}" data-k="pk" type="number" inputmode="numeric" min="0" value="${esc(s.pk)}" placeholder="0"></label>
<div class="tools">${photoBox(s.ph, s.up, `data-ph="${i}"`, `第 ${i + 1} 站停車單照片`)}${F.stops.length > 2 && i > 0 ? `<button class="iconbtn" data-rm="${i}" aria-label="刪除第 ${i + 1} 站">✕</button>` : ''}</div>
</div>`).join('');
  return `<div class="form"><div class="sheet">
<h2>${F.id ? '修改這一趟' : '記一趟'}</h2>
<p class="mute" style="margin-top:-6px">記錄人：${esc(F.id ? (S.recs.find(x => x.id === F.id)?.person || '') : S.name)}</p>
<div class="grid g3">
<label>日期<input type="date" data-f="date" value="${esc(F.date)}"></label>
<label>組別<select data-f="grp">${groupOpts(F.grp)}</select></label>
<label>車種<select data-f="vehicle">${Object.entries(VEH).map(([k, l]) => `<option value="${k}" ${k === F.vehicle ? 'selected' : ''}>${l}（每公里 ${esc(r[k])} 元）</option>`).join('')}</select></label>
<label>場次<input data-f="scene" value="${esc(F.scene)}" placeholder="例：第 12 場"></label>
<label>國道通行費<input data-f="toll" type="number" inputmode="numeric" min="0" value="${esc(F.toll)}"></label>
<label>道具／物品<input data-f="props" value="${esc(F.props)}" placeholder="例：桌燈、木櫃"></label>
</div>
<label style="margin-top:12px">事由<input data-f="purpose" value="${esc(F.purpose)}" placeholder="例：取道具、還租借品"></label>
<div class="stops">${stops}</div>
<div class="actions"><button data-add>＋ 加一站</button><a class="btn" id="gmap" href="#" target="_blank" rel="noopener">在 Google 地圖查各段距離</a></div>
<p class="note">各段公里數請手動填，可以先按上面的按鈕到 Google 地圖查。停車單可拍照附上。</p>
</div>
<aside class="total" aria-live="polite">
<div><div class="lbl mute">本趟合計</div><div class="big" id="tBig">0 元</div></div>
<div class="lines" id="tLines"></div><div class="formula" id="tFormula"></div>
<div class="actions"><button class="pri" data-save ${S.busy ? 'disabled' : ''}>${F.id ? '更新' : '送出'}</button><button class="ghost" data-reset>${F.id ? '取消修改' : '清空'}</button></div>
</aside></div>`;
}
function upTotal() {
  const F = S.F; if (!F || !$('#tBig')) return; const c = calc(F);
  $('#tBig').textContent = money(c.total);
  $('#tLines').innerHTML = `<div><span>里程</span><b>${km1(c.km)} km</b></div><div><span>油資</span><b>${money(c.fuel)}</b></div><div><span>國道通行費</span><b>${money(c.toll)}</b></div><div><span>停車費</span><b>${money(c.park)}</b></div>`;
  $('#tFormula').textContent = `${km1(c.km)} km × ${c.rate} 元（${VEH[F.vehicle]}）＝ ${money(c.fuel)}`;
  const names = F.stops.map(s => s.n.trim()).filter(Boolean); const a = $('#gmap');
  if (names.length >= 2) {
    const u = new URL('https://www.google.com/maps/dir/'); u.searchParams.set('api', '1');
    u.searchParams.set('origin', names[0]); u.searchParams.set('destination', names[names.length - 1]);
    if (names.length > 2) u.searchParams.set('waypoints', names.slice(1, -1).join('|'));
    u.searchParams.set('travelmode', 'driving'); a.href = u.toString(); a.removeAttribute('aria-disabled');
  } else { a.href = '#'; a.setAttribute('aria-disabled', 'true'); }
}
function vPark() {
  if (!S.P) S.P = blankP(); const P = S.P;
  return `<div class="form"><div class="sheet">
<h2>${P.id ? '修改停車費' : '記停車'}</h2>
<p class="mute" style="margin-top:-6px">不屬於某一趟的停車費，例如整天停在片場、場勘停車、停車場月租。跑道具途中的停車費，請在「記一趟」的各站填寫。</p>
<div class="grid g3">
<label>日期<input type="date" data-p="date" value="${esc(P.date)}"></label>
<label>組別<select data-p="grp">${groupOpts(P.grp)}</select></label>
<label>金額<input data-p="amount" type="number" inputmode="numeric" min="0" value="${esc(P.amount)}" placeholder="0"></label>
<label>停車地點<input data-p="place" value="${esc(P.place)}" placeholder="例：片場旁停車場"></label>
<label>時段<input data-p="time_range" value="${esc(P.time_range)}" placeholder="例：09:00–21:00"></label>
<label>場次<input data-p="scene" value="${esc(P.scene)}" placeholder="例：第 12 場"></label>
</div>
<label style="margin-top:12px">事由<input data-p="purpose" value="${esc(P.purpose)}" placeholder="例：拍攝日整天停車"></label>
<div style="margin-top:14px;display:flex;align-items:center;gap:10px">${photoBox(P.photo, P.up, 'data-pph="1"', '停車單照片')}<span class="mute">停車單或發票照片</span></div>
</div>
<aside class="total" aria-live="polite">
<div><div class="lbl mute">停車費</div><div class="big" id="pBig">0 元</div></div>
<div class="formula" id="pFormula"></div>
<div class="actions"><button class="pri" data-savep ${S.busy ? 'disabled' : ''}>${P.id ? '更新' : '送出'}</button><button class="ghost" data-resetp>${P.id ? '取消修改' : '清空'}</button></div>
</aside></div>`;
}
function upP() { const P = S.P; if (!P || !$('#pBig')) return; $('#pBig').textContent = money(num(P.amount)); $('#pFormula').textContent = [P.place, P.time_range].filter(Boolean).join('｜') || '單獨一筆停車費，彙整時算在停車費'; }
function filtered() {
  return S.recs.filter(t => (S.ft === '全部' || (S.ft === '停車' ? t.kind === 'parking' : t.kind !== 'parking'))
    && (S.fg === '全部' || t.grp === S.fg) && (S.fs === '全部' || t.status === S.fs));
}
function vRecords() {
  const own = isOwner(), list = filtered();
  const cards = list.map(t => {
    const c = calc(t), mine = t.user_id === S.user.id;
    const ph = t.kind === 'parking' ? (t.photo ? [{ ph: t.photo, n: t.place }] : []) : (t.stops || []).filter(s => s && s.ph);
    const canEdit = own || (mine && t.status !== 'approved');
    return `<article class="card">
${t.status === 'approved' ? '<div class="stamp">核准</div>' : t.status === 'returned' ? '<div class="stamp ret">退回</div>' : ''}
<div class="hd"><span>${esc(t.date)}｜${esc(t.grp)}</span><span class="pill ${t.status === 'submitted' ? 'sub' : ''}">${esc(ST[t.status] || '')}</span></div>
<div><b>${esc(t.person || '（未知）')}</b> <span class="pill">${t.kind === 'parking' ? '單獨停車' : '行程'}</span> <span class="meta">${t.kind === 'parking' ? '' : esc(VEH[t.vehicle] || '')}</span></div>
<div class="amt">${money(c.total)}</div>
<div class="route">${esc(routeText(t))}</div>
<div class="meta">${t.kind === 'parking' ? esc(t.time_range || '') : `交通 ${money(c.trans)}（${km1(c.km)} km × ${c.rate} 元${c.toll ? '＋國道 ' + c.toll : ''}）｜停車 ${money(c.park)}`}</div>
<div class="meta">${[t.scene, t.purpose, t.props].filter(Boolean).map(esc).join('｜')}</div>
${ph.length ? `<div class="thumbs">${ph.map(s => imgSrc(s.ph) ? `<a href="${esc(imgSrc(s.ph))}" target="_blank" rel="noopener"><img src="${esc(imgSrc(s.ph))}" alt="${esc(s.n)} 停車單" loading="lazy"></a>` : '').join('')}</div>` : ''}
${t.status === 'returned' && t.note ? `<div class="retnote">退回原因：${esc(t.note)}</div>` : ''}
${S.retId === t.id ? `<label>退回原因<input id="retIn" placeholder="例：缺停車單"></label><div class="actions"><button class="red" data-act="retok" data-id="${esc(t.id)}">確認退回</button><button class="ghost" data-act="retcancel">取消</button></div>` :
`<div class="actions">${own && t.status !== 'approved' ? `<button data-act="ok" data-id="${esc(t.id)}">核准</button>` : ''}${own && t.status !== 'returned' ? `<button data-act="ret" data-id="${esc(t.id)}">退回</button>` : ''}${canEdit ? `<button data-act="edit" data-id="${esc(t.id)}">修改</button>` : ''}<button data-act="copy" data-id="${esc(t.id)}">複製明細</button>${canEdit ? `<button class="${S.delId === t.id ? 'red' : 'ghost'}" data-act="del" data-id="${esc(t.id)}">${S.delId === t.id ? '再按一次刪除' : '刪除'}</button>` : ''}</div>`}
${!own && t.status === 'approved' ? '<p class="note">已核准的紀錄不能再修改，需要更正請找組頭。</p>' : ''}
</article>`;
  }).join('');
  return `<div class="titlebar"><h2>${own ? '紀錄' : '我的紀錄'}</h2><button class="ghost" data-refresh>重新整理</button></div>
${own ? '' : '<p class="mute" style="margin-top:-6px">只有你和組頭看得到你的紀錄。</p>'}
<div class="filters"><label>類型<select id="ft">${['全部', '行程', '停車'].map(k => `<option ${k === S.ft ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
${own ? `<label>組別<select id="fg">${groupOpts(S.fg, true)}</select></label>` : ''}
<label>狀態<select id="fs">${['全部', 'submitted', 'approved', 'returned'].map(k => `<option value="${k}" ${k === S.fs ? 'selected' : ''}>${k === '全部' ? '全部' : ST[k]}</option>`).join('')}</select></label></div>
${list.length ? `<div class="cards">${cards}</div>` : '<div class="empty">沒有符合的紀錄。到「記一趟」或「記停車」新增。</div>'}`;
}
function agg(key) {
  const m = new Map();
  for (const t of S.recs) {
    if (t.status === 'returned') continue;
    const k = key(t) || '（未填）', c = calc(t);
    const r = m.get(k) || { n: 0, km: 0, park: 0, trans: 0, total: 0, ok: 0 };
    r.n++; r.km += c.km; r.park += c.park; r.trans += c.trans; r.total += c.total; if (t.status === 'approved') r.ok += c.total;
    m.set(k, r);
  }
  return [...m.entries()].sort((a, b) => b[1].total - a[1].total);
}
function vSum() {
  const g = agg(t => t.grp), p = agg(t => t.person), sc = agg(t => t.scene);
  const tot = g.reduce((a, [, r]) => ({ total: a.total + r.total, park: a.park + r.park, trans: a.trans + r.trans, ok: a.ok + r.ok }), { total: 0, park: 0, trans: 0, ok: 0 });
  const solo = S.recs.filter(t => t.kind === 'parking' && t.status !== 'returned').reduce((a, t) => a + num(t.amount), 0);
  const pend = S.recs.filter(t => t.status === 'submitted').length;
  const cashMap = S.cur.cash || {};
  const gRows = g.map(([k, r]) => { const cash = num(cashMap[k]); const bal = cash - r.total; return `<tr class="${cash && bal < 0 ? 'neg' : ''}"><td>${esc(k)}</td><td class="n">${r.n}</td><td class="n">${km1(r.km)}</td><td class="n">${money(r.trans)}</td><td class="n">${money(r.park)}</td><td class="n"><b>${money(r.total)}</b></td><td class="n">${money(r.ok)}</td><td class="n">${cash ? money(cash) : '—'}</td><td class="n bal">${cash ? money(bal) : '—'}</td></tr>`; }).join('');
  const simple = (rows, h) => `<div class="scroll"><table><thead><tr><th>${h}</th><th class="n">筆數</th><th class="n">里程 km</th><th class="n">交通費</th><th class="n">停車費</th><th class="n">合計</th></tr></thead><tbody>${rows.map(([k, r]) => `<tr><td>${esc(k)}</td><td class="n">${r.n}</td><td class="n">${km1(r.km)}</td><td class="n">${money(r.trans)}</td><td class="n">${money(r.park)}</td><td class="n">${money(r.total)}</td></tr>`).join('')}</tbody></table></div>`;
  return `<div class="titlebar"><h2>彙整</h2><button class="ghost" data-refresh>重新整理</button></div>
<div class="kpis"><div><b>${money(tot.total)}</b><span>總計（不含退回）</span></div><div><b>${money(tot.trans)}</b><span>交通費（油資＋國道）</span></div><div><b>${money(tot.park)}</b><span>停車費（其中單獨停車 ${money(solo)}）</span></div><div><b>${money(tot.ok)}</b><span>已核准</span></div><div><b>${pend} 筆</b><span>待核准</span></div></div>
<div class="actions" style="margin-bottom:14px"><button class="pri" data-csv>下載 CSV（Excel 可開）</button><button data-copyall>複製文字彙整</button></div>
${g.length ? `<h3>依組別（含零用金餘額）</h3><div class="scroll"><table><thead><tr><th>組別</th><th class="n">筆數</th><th class="n">里程 km</th><th class="n">交通費</th><th class="n">停車費</th><th class="n">合計</th><th class="n">已核准</th><th class="n">零用金</th><th class="n">餘額</th></tr></thead><tbody>${gRows}</tbody></table></div>
<h3>依人</h3>${simple(p, '姓名')}<h3>依場次</h3>${simple(sc, '場次')}` : '<div class="empty">還沒有可彙整的紀錄。</div>'}
<p class="note">交通費＝油資＋國道通行費；停車費＝行程中各站停車費＋單獨記的停車費。餘額＝零用金－該組合計（不含退回），負數表示超支。</p>`;
}
function inviteURL() { return location.origin + location.pathname + '?join=' + encodeURIComponent(S.cur.invite_code); }
function vTeam() {
  const c = S.cur, r = rates();
  if (!isOwner()) {
    const owner = S.members.find(m => m.role === 'owner');
    return `<h2>專案資訊</h2><div class="sheet narrow">
<p class="big2">${esc(c.name)}</p><p class="mute">組頭：${esc(owner ? owner.display_name : '')}</p>
<h3>每公里單價（組頭設定）</h3><p>${Object.entries(VEH).map(([k, l]) => `${l} ${esc(r[k])} 元`).join('｜')}</p>
<p class="note">你可以新增自己的紀錄、修改或刪除還沒核准的紀錄。專案設定和其他人的紀錄只有組頭能管理。</p>
<div class="actions" style="margin-top:16px"><button class="${S.delProj ? 'red' : 'ghost'}" data-leave>${S.delProj ? '再按一次確認退出' : '退出這個專案'}</button></div></div>`;
  }
  const mem = S.members.map(m => `<tr><td>${m.role === 'owner' ? `<b>${esc(m.display_name || '（未填名字）')}</b>` : `<input class="mname" data-mid="${esc(m.user_id)}" value="${esc(m.display_name)}" aria-label="組員名字">`}</td><td>${m.role === 'owner' ? '組頭' : '組員'}</td><td class="n">${m.role === 'owner' ? '' : `<button class="ghost small" data-rmmem="${esc(m.user_id)}">${S.delId === m.user_id ? '再按一次移除' : '移除'}</button>`}</td></tr>`).join('');
  return `<h2>成員與設定</h2>
<div class="sheet narrow">
<h3 style="margin-top:0">邀請組員</h3>
<p class="mute">把這個連結傳給組員。他們註冊或登入後就會加入，只能記錄和查看自己的紀錄。</p>
<div class="invite"><code id="invUrl">${esc(inviteURL())}</code></div>
<div class="actions" style="margin-top:10px"><button class="pri" data-copyinv>複製邀請連結</button><button class="ghost" data-newcode>${S.delId === '__code' ? '再按一次：舊連結會失效' : '換一個新連結'}</button></div>
<h3>成員（${S.members.length} 人）</h3>
<div class="scroll"><table><thead><tr><th>名字</th><th>身分</th><th class="n"></th></tr></thead><tbody>${mem}</tbody></table></div>
<p class="note">可以直接修改組員名字，按下方「儲存設定」生效。被移除的組員看不到專案，但他已送出的紀錄會保留。</p>
</div>
<div class="sheet narrow" style="margin-top:20px">
<h3 style="margin-top:0">專案設定</h3>
<label>專案名稱<input id="cName" value="${esc(c.name)}" maxlength="60"></label>
<h3>每公里單價</h3>
<div class="grid g3">${Object.entries(VEH).map(([k, l]) => `<label>${l}（元／km）<input id="r_${k}" type="number" step="0.1" min="0" inputmode="decimal" value="${esc(r[k])}"></label>`).join('')}</div>
<div class="actions" style="margin-top:10px"><button data-preset="gov">套用公務標準（汽車 3、機車 2）</button></div>
<p class="note">要用實際油錢時，可填「當日油價 ÷ 油耗」，例如油價 30 元、油耗 12 km/L，填 2.5。</p>
<h3>組別</h3><label>用頓號或逗號分隔<input id="cGroups" value="${esc(groups().join('、'))}"></label>
<h3>零用金（預支給各組的金額）</h3>
<div class="grid g3">${groups().map((g, i) => `<label>${esc(g)}<input data-cash="${i}" type="number" min="0" inputmode="numeric" value="${esc((c.cash || {})[g] ?? '')}" placeholder="0"></label>`).join('')}</div>
<div class="actions" style="margin-top:16px"><button class="pri" data-savecfg ${S.busy ? 'disabled' : ''}>儲存設定</button></div>
</div>
<div class="sheet narrow danger" style="margin-top:20px"><h3 style="margin-top:0">刪除專案</h3><p class="mute">會刪除專案和所有人的紀錄，無法復原。刪除前請先下載 CSV 備份。</p>
<button class="${S.delProj ? 'red' : 'ghost'}" data-delproj>${S.delProj ? '再按一次：永久刪除' : '刪除這個專案'}</button></div>`;
}

/* ---------- export ---------- */
function csv() {
  const h = ['日期', '類型', '組別', '記錄人', '車種', '事由', '場次', '道具／時段', '路線或地點', '里程km', '每公里單價', '油資', '國道通行費', '交通費小計', '停車費', '合計', '狀態', '退回原因'];
  const rows = S.recs.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '')).map(t => { const c = calc(t); return [t.date, t.kind === 'parking' ? '停車' : '行程', t.grp, t.person, t.kind === 'parking' ? '' : (VEH[t.vehicle] || ''), t.purpose, t.scene, t.kind === 'parking' ? t.time_range : t.props, routeText(t), km1(c.km), c.rate, c.fuel, c.toll, c.trans, c.park, c.total, ST[t.status] || '', t.note || '']; });
  return '﻿' + [h].concat(rows).map(r => r.map(v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
}
function dl(name, data, type) { const b = new Blob([data], { type }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); }
function tripText(t) {
  const c = calc(t);
  if (t.kind === 'parking') return `${t.date} ${t.grp} ${t.person}（停車）\n地點：${t.place}${t.time_range ? '｜' + t.time_range : ''}\n停車費 ${c.park} 元${t.scene ? '｜' + t.scene : ''}${t.purpose ? '｜' + t.purpose : ''}`;
  return `${t.date} ${t.grp} ${t.person}（${VEH[t.vehicle]}）\n路線：${(t.stops || []).map(s => s.n + (num(s.pk) ? `（停車 ${num(s.pk)}）` : '')).join(' → ')}\n里程 ${km1(c.km)} km × ${c.rate} 元 ＝ ${c.fuel} 元\n交通費 ${c.trans} 元（含國道 ${c.toll} 元）｜停車費 ${c.park} 元\n合計 ${c.total} 元${t.scene ? '｜' + t.scene : ''}${t.purpose ? '｜' + t.purpose : ''}`;
}
async function copy(txt) { try { await navigator.clipboard.writeText(txt); toast('已複製'); } catch (e) { toast('無法複製'); } }

/* ---------- photos ---------- */
async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file); const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    return await new Promise(r => cv.toBlob(b => r(b || file), 'image/jpeg', .75));
  } catch (e) { return file; }
}
async function uploadPhoto(file) {
  const b = await shrink(file);
  const path = `${S.cur.id}/${S.user.id}/${crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)}.jpg`;
  const { error } = await S.sb.storage.from(BUCKET).upload(path, b, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  S.local[path] = URL.createObjectURL(b);
  return path;
}
async function onPhoto(target, file) {
  target.up = true; render();
  try { target[target === S.P ? 'photo' : 'ph'] = await uploadPhoto(file); } catch (e) { toast('照片上傳失敗：' + errText(e)); }
  target.up = false; render();
}

/* ---------- actions ---------- */
async function saveTrip() {
  const F = S.F;
  if (F.stops.filter(s => s.n.trim()).length < 2) { toast('至少要填兩站'); return; }
  const body = { kind: 'trip', date: F.date || today(), grp: F.grp, vehicle: F.vehicle, purpose: F.purpose.trim(), scene: F.scene.trim(), props: F.props.trim(), toll: num(F.toll),
    stops: F.stops.map((s, i) => Object.assign({ n: s.n.trim(), km: i ? num(s.km) : 0, pk: num(s.pk) }, s.ph ? { ph: s.ph } : {})) };
  await write(body, F.id, () => { lsSet('crew-grp', F.grp); lsSet('crew-veh', F.vehicle); S.F = blankF(); });
}
async function savePark() {
  const P = S.P;
  if (!num(P.amount)) { toast('請填金額'); return; }
  const body = { kind: 'parking', date: P.date || today(), grp: P.grp, place: P.place.trim(), amount: num(P.amount), time_range: P.time_range.trim(), scene: P.scene.trim(), purpose: P.purpose.trim(), photo: P.photo || null };
  await write(body, P.id, () => { lsSet('crew-grp', P.grp); S.P = blankP(); });
}
async function write(body, id, done) {
  S.busy = true; render();
  try {
    const q = id ? S.sb.from('records').update(body).eq('id', id) : S.sb.from('records').insert(Object.assign({ project_id: S.cur.id }, body));
    const { error } = await q; if (error) throw error;
    toast(id ? (isOwner() ? '已更新' : '已更新，狀態改回待核准') : '已送出'); done();
    await loadRecs();
  } catch (e) { toast('儲存失敗：' + errText(e)); }
  S.busy = false; render();
}
async function patch(id, fields, msg) {
  try { const { error } = await S.sb.from('records').update(fields).eq('id', id); if (error) throw error; toast(msg); await loadRecs(); } catch (e) { toast(errText(e)); }
  render();
}
async function saveCfg() {
  const groupsArr = $('#cGroups').value.split(/[、,，]/).map(s => s.trim()).filter(Boolean);
  const cash = {}; document.querySelectorAll('[data-cash]').forEach(i => { const g = groups()[+i.dataset.cash]; if (g && num(i.value)) cash[g] = num(i.value); });
  const upd = { name: $('#cName').value.trim() || S.cur.name, rates: { car: num($('#r_car').value), scooter: num($('#r_scooter').value), truck: num($('#r_truck').value) }, groups: groupsArr.length ? groupsArr : groups(), cash };
  const renames = [...document.querySelectorAll('.mname')].map(i => ({ id: i.dataset.mid, v: i.value.trim() })).filter(x => { const m = S.members.find(y => y.user_id === x.id); return m && m.display_name !== x.v; });
  S.busy = true; render();
  try {
    const { error } = await S.sb.from('projects').update(upd).eq('id', S.cur.id); if (error) throw error;
    for (const r of renames) { const { error: e2 } = await S.sb.from('members').update({ display_name: r.v }).eq('project_id', S.cur.id).eq('user_id', r.id); if (e2) throw e2; }
    Object.assign(S.cur, upd); await loadMembers(); toast('設定已儲存');
  } catch (e) { toast('儲存失敗：' + errText(e)); }
  S.busy = false; render();
}

/* ---------- events ---------- */
document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.p && S.P) { S.P[el.dataset.p] = el.value; upP(); return; }
  if (!S.F || S.view !== 'new') return;
  if (el.dataset.f) { S.F[el.dataset.f] = el.value; upTotal(); }
  else if (el.dataset.s !== undefined) { S.F.stops[+el.dataset.s][el.dataset.k] = el.value; upTotal(); }
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.id === 'ft') { S.ft = el.value; render(); }
  else if (el.id === 'fg') { S.fg = el.value; render(); }
  else if (el.id === 'fs') { S.fs = el.value; render(); }
  else if (el.dataset.ph !== undefined && el.files && el.files[0]) onPhoto(S.F.stops[+el.dataset.ph], el.files[0]);
  else if (el.dataset.pph && el.files && el.files[0]) onPhoto(S.P, el.files[0]);
});
document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'authForm') {
    const email = $('#aEmail').value.trim(), pass = $('#aPass') ? $('#aPass').value : '', name = $('#aName') ? $('#aName').value.trim() : '';
    if (!email) { toast('請填 Email'); return; }
    const redirect = location.origin + location.pathname;
    S.busy = true; S.authMsg = ''; render();
    try {
      if (S.authMode === 'register') {
        if (!name) throw new Error('請填你的名字');
        const { data, error } = await S.sb.auth.signUp({ email, password: pass, options: { data: { name }, emailRedirectTo: redirect + (sessionStorage.getItem('crew-join') ? '?join=' + encodeURIComponent(sessionStorage.getItem('crew-join')) : '') } });
        if (error) throw error;
        if (!data.session) S.authMsg = '註冊成功！請到信箱點確認連結，再回來登入。';
      } else if (S.authMode === 'forgot') {
        const { error } = await S.sb.auth.resetPasswordForEmail(email, { redirectTo: redirect });
        if (error) throw error;
        S.authMsg = '已寄出重設密碼信，請到信箱點連結。';
      } else {
        const { error } = await S.sb.auth.signInWithPassword({ email, password: pass });
        if (error) throw error;
      }
    } catch (err) { S.authMsg = errText(err); }
    S.busy = false; render();
    if (S.authMode !== 'login' && $('#aEmail')) $('#aEmail').value = email;
  } else if (f.id === 'recForm') {
    try { const { error } = await S.sb.auth.updateUser({ password: $('#rPass').value }); if (error) throw error; S.recovery = false; toast('密碼已更新'); render(); } catch (err) { toast(errText(err)); }
  } else if (f.id === 'newProj') {
    const name = $('#npName').value.trim(); if (!name) return;
    S.busy = true; render();
    try {
      const { data, error } = await S.sb.from('projects').insert({ name }).select('id').single(); if (error) throw error;
      await loadProjects(); S.busy = false; toast('專案已建立，可以到「成員與設定」複製邀請連結');
      await openProject(data.id); go('team');
    } catch (err) { S.busy = false; toast(errText(err)); render(); }
  }
});
document.addEventListener('click', async e => {
  const b = e.target.closest('button,a[data-am],a#gmap'); if (!b) return;
  const d = b.dataset;
  if (b.id === 'gmap') { if (b.getAttribute('aria-disabled')) { e.preventDefault(); toast('先填至少兩站的地點'); } return; }
  if (d.am) { e.preventDefault(); S.authMode = d.am; S.authMsg = ''; render(); return; }
  if (d.open) { await openProject(d.open); go('new'); return; }
  if ('joinok' in d) {
    S.busy = true; render();
    try { const { data, error } = await S.sb.rpc('join_project', { code: S.joinInfo.code }); if (error) throw error;
      sessionStorage.removeItem('crew-join'); S.joinInfo = null; await loadProjects(); S.busy = false; toast('已加入專案'); await openProject(data); go('new');
    } catch (err) { S.busy = false; S.joinErr = errText(err); S.joinInfo = { bad: true }; render(); }
    return;
  }
  if ('joincancel' in d) { sessionStorage.removeItem('crew-join'); S.joinInfo = null; go('projects'); return; }
  if ('logout' in d) { lsSet('crew-cur', null); history.replaceState(null, '', location.pathname); S.view = 'projects'; await S.sb.auth.signOut(); return; }
  if ('savename' in d) { const n = $('#acName').value.trim(); if (!n) return; try { const { error } = await S.sb.auth.updateUser({ data: { name: n } }); if (error) throw error; S.name = n; toast('名字已更新'); render(); } catch (err) { toast(errText(err)); } return; }
  if ('add' in d) { S.F.stops.push({ n: '', km: '', pk: '' }); render(); const ins = document.querySelectorAll('input[data-k="n"]'); ins[ins.length - 1]?.focus(); return; }
  if (d.rm) { S.F.stops.splice(+d.rm, 1); render(); return; }
  if ('reset' in d) { S.F = blankF(); render(); return; }
  if ('resetp' in d) { S.P = blankP(); render(); return; }
  if ('save' in d) { await saveTrip(); return; }
  if ('savep' in d) { await savePark(); return; }
  if ('refresh' in d) { await refresh(); toast('已更新'); return; }
  if (d.act) {
    const id = d.id, t = S.recs.find(x => x.id === id);
    if (d.act === 'ok') await patch(id, { status: 'approved', note: '' }, '已核准');
    else if (d.act === 'ret') { S.retId = id; S.delId = null; render(); $('#retIn')?.focus(); }
    else if (d.act === 'retcancel') { S.retId = null; render(); }
    else if (d.act === 'retok') { const note = ($('#retIn')?.value || '').trim(); S.retId = null; await patch(id, { status: 'returned', note }, '已退回'); }
    else if (d.act === 'copy' && t) copy(tripText(t));
    else if (d.act === 'edit' && t) {
      if (t.kind === 'parking') { S.P = { id: t.id, date: t.date, grp: t.grp, place: t.place || '', amount: t.amount ?? '', time_range: t.time_range || '', scene: t.scene || '', purpose: t.purpose || '', photo: t.photo || null }; go('parking'); }
      else { S.F = { id: t.id, date: t.date, grp: t.grp, vehicle: t.vehicle, purpose: t.purpose || '', scene: t.scene || '', props: t.props || '', toll: t.toll || 0, stops: JSON.parse(JSON.stringify(t.stops || [])) }; go('new'); }
    }
    else if (d.act === 'del') {
      if (S.delId === id) { S.delId = null; try { const { error } = await S.sb.from('records').delete().eq('id', id); if (error) throw error; toast('已刪除'); await loadRecs(); } catch (err) { toast(errText(err)); } render(); }
      else { S.delId = id; render(); }
    }
    return;
  }
  if ('csv' in d) { dl('crew-expense-' + stamp() + '.csv', csv(), 'text/csv'); return; }
  if ('copyall' in d) { copy(agg(t => t.grp).map(([k, r]) => `${k}：${r.n} 筆，${km1(r.km)} km，交通費 ${Math.round(r.trans)} 元，停車費 ${Math.round(r.park)} 元，合計 ${Math.round(r.total)} 元`).join('\n')); return; }
  if ('copyinv' in d) { copy(inviteURL()); return; }
  if ('newcode' in d) {
    if (S.delId !== '__code') { S.delId = '__code'; render(); return; }
    S.delId = null;
    const code = [...crypto.getRandomValues(new Uint8Array(8))].map(x => x.toString(16).padStart(2, '0')).join('');
    try { const { error } = await S.sb.from('projects').update({ invite_code: code }).eq('id', S.cur.id); if (error) throw error; S.cur.invite_code = code; toast('已換新連結，舊連結失效'); } catch (err) { toast(errText(err)); }
    render(); return;
  }
  if (d.rmmem) {
    if (S.delId !== d.rmmem) { S.delId = d.rmmem; render(); return; }
    S.delId = null;
    try { const { error } = await S.sb.from('members').delete().eq('project_id', S.cur.id).eq('user_id', d.rmmem); if (error) throw error; await loadMembers(); toast('已移除'); } catch (err) { toast(errText(err)); }
    render(); return;
  }
  if (d.preset === 'gov') { $('#r_car').value = 3; $('#r_scooter').value = 2; return; }
  if ('savecfg' in d) { await saveCfg(); return; }
  if ('leave' in d || 'delproj' in d) {
    if (!S.delProj) { S.delProj = true; render(); return; }
    S.delProj = false;
    try {
      const { error } = 'leave' in d
        ? await S.sb.from('members').delete().eq('project_id', S.cur.id).eq('user_id', S.user.id)
        : await S.sb.from('projects').delete().eq('id', S.cur.id);
      if (error) throw error;
      toast('leave' in d ? '已退出專案' : '專案已刪除');
      S.cur = null; lsSet('crew-cur', null); await loadProjects(); go('projects');
    } catch (err) { toast(errText(err)); render(); }
  }
});

/* ---------- boot ---------- */
(async () => {
  const qs = new URLSearchParams(location.search);
  const jc = qs.get('join');
  if (jc) { sessionStorage.setItem('crew-join', jc.slice(0, 64)); qs.delete('join'); history.replaceState(null, '', location.pathname + (qs.toString() ? '?' + qs : '') + location.hash); }
  render();
  if (!CFG.supabaseUrl || !CFG.supabaseAnonKey || !window.supabase) { S.loading = false; render(); return; }
  S.sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey);
  S.sb.auth.onAuthStateChange((ev, session) => {
    if (ev === 'PASSWORD_RECOVERY') { S.recovery = true; setTimeout(() => { S.loading = false; render(); }, 0); return; }
    if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT' || ev === 'USER_UPDATED' || ev === 'INITIAL_SESSION') setTimeout(() => afterAuth(session ? session.user : null), 0);
  });
})();
})();
