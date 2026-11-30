{
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const show = c => c === '-' ? '−' : c;
const ls = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};

const SITE = /github\.io$/.test(location.hostname) || location.hostname === 'localhost'
  ? location.origin + location.pathname.replace(/index\.html$/, '')
  : 'https://ysuh89.github.io/sudle/';

/* ---------- 오늘의 문제 ---------- */
const DAILY_TRIES = 8;
const EPOCH = Date.UTC(2026, 10, 29); // #1 = 2026-11-29 (KST)
const KST = 9 * 3600e3;
function today() {
  const k = new Date(Date.now() + KST);
  const d = k.toISOString().slice(0, 10);
  const n = Math.floor((Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()) - EPOCH) / 864e5) + 1;
  return { d, n };
}
const dayBefore = d => new Date(Date.parse(d) - 864e5).toISOString().slice(0, 10);
const msToNext = () => 864e5 - ((Date.now() + KST) % 864e5);
const hms = ms => { const s = Math.floor(ms / 1000); return [s / 3600, s / 60 % 60, s % 60].map(x => String(Math.floor(x)).padStart(2, '0')).join(':'); };
const emptyStats = () => ({ played: 0, wins: 0, cur: 0, max: 0, last: null, dist: Array(DAILY_TRIES).fill(0) });

/* ---------- 상태 ---------- */
const S = Object.assign({ mode: 'daily', tries: 8 }, ls.get('eqwordle', {}));
if (!['daily', 'solo', 'online'].includes(S.mode)) S.mode = 'daily';
const saveS = () => ls.set('eqwordle', S);
let names = ['플레이어 1', '플레이어 2'];
let G = null;
let homeArmed = 0;
let cdTimer = null;

const T = () => !G ? S.tries : G.mode === 'daily' ? DAILY_TRIES : G.mode === 'online' ? G.cfg.tries : S.tries;
const STRICT = () => false; // 추측은 항상 자유 모드

/* ---------- 홈 ---------- */
function demo() {
  const g = '12×3+4=40', c = ['g','y','r','g','r','g','y','g','r'];
  $('demo').innerHTML = [...g].map((ch, i) => `<div class="t ${c[i]} rev" style="animation-delay:${i * 80}ms">${show(ch)}</div>`).join('');
}
function bindOpts(id, key, conv) {
  const box = $(id);
  const paint = () => box.querySelectorAll('.opt').forEach(b => b.classList.toggle('sel', String(conv(b.dataset.v)) === String(S[key])));
  box.addEventListener('click', e => {
    const b = e.target.closest('.opt'); if (!b) return;
    S[key] = conv(b.dataset.v); saveS(); paint(); homeExtras();
  });
  paint();
}
function homeExtras() {
  const daily = S.mode === 'daily';
  $('secTries').style.display = daily ? 'none' : '';
  $('triesLabel').textContent = S.mode === 'online' ? '라운드 수 (방장 설정)' : '기회';
  const t = today(), sv = ls.get('sudle-daily', {});
  $('dailyNo').innerHTML = `<span class="tag">#${t.n}</span>`;
  if (sv.d === t.d && sv.done) {
    $('dailySub').textContent = `완료 · ${sv.solved ? sv.rows.length : 'X'}/${DAILY_TRIES} · 다음 문제까지 ${hms(msToNext()).slice(0, 5)}`;
  } else if (sv.d === t.d && sv.rows?.length) {
    $('dailySub').textContent = `진행 중 · ${sv.rows.length}/${DAILY_TRIES}`;
  } else {
    $('dailySub').textContent = `하루 한 문제, 모두 같은 수식 · ${DAILY_TRIES}번`;
  }
  $('startBtn').textContent = daily && sv.d === t.d && sv.done ? '결과 보기' : '시작하기';
}

/* ---------- 게임 시작 ---------- */
const newBoard = answer => ({ answer, rows: [], cur: '', solved: false, out: false, anim: -1 });

function start() {
  homeArmed = 0;
  if (S.mode === 'online') { goLobby(); return; }
  if (S.mode === 'daily') {
    const day = today();
    const sv = ls.get('sudle-daily', {});
    const b = newBoard(sv.d === day.d && sv.a ? sv.a : genSeeded(day.d));
    let done = false;
    if (sv.d === day.d && Array.isArray(sv.rows)) {
      b.rows = sv.rows.map(r => ({ g: r.g, c: score(r.g, b.answer), p: 0 }));
      b.solved = b.rows.some(r => r.c.every(x => x === 'g'));
      b.out = !b.solved && b.rows.length >= DAILY_TRIES;
      done = b.solved || b.out;
    }
    G = { mode: 'daily', day, boards: [b], turn: 0, over: false };
    goGame();
    if (done) finishSolo(true);
  } else if (S.mode === 'versus') {
    G = { mode: 'versus', phase: 'setup', setupIdx: 0, secrets: [], setupCur: '', mask: true, boards: [], turn: 0, over: false };
    goGame();
    handoff(0, true);
  } else {
    G = { mode: S.mode, boards: [newBoard(genAnswer())], turn: 0, over: false };
    goGame();
  }
}
function screen(id) { ['home', 'lobby', 'game'].forEach(s => $(s).classList.toggle('on', s === id)); }
function goGame() {
  screen('game');
  $('pad').style.display = ''; render();
}
function goHome() {
  G = null; closeOv();
  if (typeof leaveLobby === 'function') leaveLobby();
  screen('home');
  $('pad').style.display = 'none'; homeExtras();
}

/* ---------- 입력 ---------- */
function board() { return G.mode === 'versus' ? G.boards[G.turn] : G.mode === 'online' ? G.boards[G.me] : G.boards[0]; }
function curGet() { return G.phase === 'setup' ? G.setupCur : board().cur; }
function curSet(v) { if (G.phase === 'setup') G.setupCur = v; else board().cur = v; }

function press(k) {
  if (!G || G.over || $('ov').classList.contains('on')) return;
  if (G.mode === 'online') {
    if (G.phase === 'setup' ? G.myReady : (G.mySub || isDone(G.boards[G.me]))) return;
    if (G.phase === 'play' && G.view !== G.me) { G.view = G.me; render(); }
  }
  const cur = curGet();
  if (k === 'DEL') { curSet([...cur].slice(0, -1).join('')); render(); return; }
  if (k === 'ENT') { G.phase === 'setup' ? submitSecret() : submitGuess(); return; }
  if ([...cur].length >= LEN) return;
  curSet(cur + k); render();
}

function submitSecret() {
  const s = G.setupCur;
  const chk = checkEquation(s);
  if (!chk.ok) { toast(chk.reason); shake(); return; }
  if (G.mode === 'online') return onlineSecret(s);
  G.secrets[G.setupIdx] = s; G.setupCur = ''; G.mask = true;
  if (G.setupIdx === 0) { G.setupIdx = 1; render(); handoff(1, true); }
  else {
    G.phase = 'play';
    G.boards = [newBoard(G.secrets[1]), newBoard(G.secrets[0])];
    G.turn = 0; render(); handoff(0, false);
  }
}

function submitGuess() {
  const b = board(), s = b.cur;
  if ([...s].length < LEN) { toast('9칸을 모두 채워주세요'); shake(); return; }
  if (STRICT()) { const chk = checkEquation(s); if (!chk.ok) { toast(chk.reason); shake(); return; } }
  if (G.mode === 'online') return onlineGuess(s);
  const c = score(s, b.answer);
  b.rows.push({ g: s, c, p: G.turn }); b.cur = ''; b.anim = b.rows.length - 1;
  if (c.every(x => x === 'g')) b.solved = true;
  else if (b.rows.length >= T()) b.out = true;

  if (G.mode === 'daily') {
    const done = b.solved || b.out;
    ls.set('sudle-daily', { d: G.day.d, a: b.answer, rows: b.rows.map(r => ({ g: r.g })), done, solved: b.solved });
    if (done) recordStats(b);
  }
  if (G.mode === 'solo' || G.mode === 'daily') {
    render();
    if (b.solved || b.out) finishSolo(false);
    return;
  }
  if (G.mode === 'shared') {
    if (b.solved) { render(); finish(`${esc(names[G.turn])} 승리`, `${b.rows.length}번째 줄에서 맞혔어요.`); return; }
    if (b.out) { render(); finish('무승부', '아무도 맞히지 못했어요.'); return; }
    G.turn ^= 1; render(); return;
  }
  // 대결 B: 라운드마다 P1 → P2
  if (G.turn === 0 && !(G.boards[1].solved || G.boards[1].out)) {
    const done0 = b.solved;
    render();
    setTimeout(() => { G.turn = 1; render(); if (done0) toast(`${names[0]} 정답! ${names[1]}에게 같은 횟수의 기회가 남아 있어요`); }, 700);
    return;
  }
  render();
  setTimeout(endRound, 700);
}

function endRound() {
  const [a, b] = G.boards;
  G.winner = a.solved && b.solved ? 'draw' : a.solved ? 0 : b.solved ? 1 : a.out && b.out ? 'draw' : null;
  if (a.solved && b.solved) return finish('무승부', `둘 다 ${a.rows.length}번 만에 맞혔어요.`);
  if (a.solved) return finish(`${esc(names[0])} 승리`, `${a.rows.length}번 만에 맞혔어요.`);
  if (b.solved) return finish(`${esc(names[1])} 승리`, `${b.rows.length}번 만에 맞혔어요.`);
  if (a.out && b.out) return finish('무승부', '둘 다 기회를 모두 썼어요.');
  G.turn = a.out ? 1 : 0; render();
}

function recordStats(b) {
  const st = Object.assign(emptyStats(), ls.get('sudle-stats', {}));
  if (st.lastPlayed === G.day.d) return;
  st.lastPlayed = G.day.d;
  st.played++;
  if (b.solved) {
    st.wins++;
    st.dist[b.rows.length - 1]++;
    st.cur = st.last === dayBefore(G.day.d) ? st.cur + 1 : 1;
    st.last = G.day.d;
    st.max = Math.max(st.max, st.cur);
  } else st.cur = 0;
  ls.set('sudle-stats', st);
}

/* ---------- 그리기 ---------- */
const PC = ['var(--p1)', 'var(--p2)'];
function rowHtml(str, cls, opts = {}) {
  const ch = [...str];
  const lab = opts.lab != null ? `<span class="lab" style="background:${opts.lab}"></span>` : (opts.labSpace ? '<span></span>' : '');
  const tiles = Array.from({ length: LEN }, (_, i) => {
    const c = ch[i];
    const col = cls ? cls[i] : (c ? 'f' : '');
    const txt = c ? (opts.mask ? '•' : show(c)) : '';
    const an = cls && opts.anim ? ` rev" style="animation-delay:${i * 70}ms` : '';
    return `<div class="t ${col}${an}">${esc(txt)}</div>`;
  }).join('');
  return `<div class="row${opts.labSpace || opts.lab != null ? '' : ' nolab'}${opts.cur ? ' cur' : ''}">${lab}${tiles}</div>`;
}
function boardHtml(b, live, labels) {
  let h = '';
  b.rows.forEach((r, i) => { h += rowHtml(r.g, r.c, { anim: i === b.anim, lab: labels ? PC[r.p] : null }); });
  const total = Math.max(T(), b.rows.length);
  for (let i = b.rows.length; i < total; i++) {
    const isCur = live && i === b.rows.length;
    h += rowHtml(isCur ? b.cur : '', null, { cur: isCur, lab: labels && isCur ? PC[G.turn] : null, labSpace: labels });
  }
  b.anim = -1;
  return h;
}

function render() {
  if (!G) return;
  const st = $('status'), tn = $('turn'), bd = $('board'), tl = $('tools');
  tl.innerHTML = '';
  if (G.mode === 'online') return renderOnline(st, tn, bd, tl);
  if (G.phase === 'setup') {
    const p = G.setupIdx;
    st.innerHTML = `<span class="pill on" style="color:${PC[p]}"><span class="d" style="background:${PC[p]}"></span>${esc(names[p])}</span>`;
    tn.textContent = `${names[1 - p]}에게 낼 수식을 입력하세요`;
    bd.innerHTML = rowHtml(G.setupCur, null, { cur: true, mask: G.mask }) +
      `<p style="text-align:center;color:var(--mute);font-size:14px;margin:10px 0 0">성립하는 수식만 낼 수 있어요</p>`;
    tl.innerHTML = `<button id="maskBtn">${G.mask ? '보기' : '숨기기'}</button><button id="randBtn">랜덤 수식</button>`;
    $('maskBtn').onclick = () => { G.mask = !G.mask; render(); };
    $('randBtn').onclick = () => { G.setupCur = genAnswer(); G.mask = true; render(); toast('랜덤 수식을 넣었어요. 보기로 확인할 수 있어요'); };
    paintKeys([]);
    return;
  }
  const b = board();
  if (G.mode === 'solo' || G.mode === 'daily') {
    const tag = G.mode === 'daily' ? `<span class="pill" style="color:var(--gold)">오늘의 문제 #${G.day.n}</span>` : '<span class="pill">혼자 연습</span>';
    st.innerHTML = `${tag}<span class="pill">${b.rows.length} / ${T()}</span>`;
    tn.textContent = '';
    bd.innerHTML = boardHtml(b, !G.over, false);
    if (G.over) {
      tl.innerHTML = '<button id="resBtn">결과 보기</button>';
      $('resBtn').onclick = () => finishSolo(true);
    }
  } else if (G.mode === 'shared') {
    st.innerHTML = names.map((n, i) => `<span class="pill${G.turn === i ? ' on' : ''}" style="color:${G.turn === i ? PC[i] : 'inherit'}"><span class="d" style="background:${PC[i]}"></span>${esc(n)}</span>`).join('') + `<span class="pill">${b.rows.length} / ${T()}</span>`;
    tn.innerHTML = G.over ? '' : `<span style="color:${PC[G.turn]}">${esc(names[G.turn])}</span> 차례`;
    bd.innerHTML = boardHtml(b, !G.over, true);
  } else {
    st.innerHTML = G.boards.map((x, i) => {
      const mark = x.solved ? ' ✓' : x.out ? ' ✕' : '';
      return `<span class="pill${G.turn === i ? ' on' : ''}" style="color:${G.turn === i ? PC[i] : 'inherit'}"><span class="d" style="background:${PC[i]}"></span>${esc(names[i])} ${x.rows.length}/${T()}${mark}</span>`;
    }).join('');
    tn.innerHTML = G.over ? '' : `<span style="color:${PC[G.turn]}">${esc(names[G.turn])}</span> 차례 · ${esc(names[1 - G.turn])}의 문제`;
    bd.innerHTML = boardHtml(b, !G.over, false);
  }
  paintKeys(b.rows);
  const cur = bd.querySelector('.row.cur'); if (cur) cur.scrollIntoView({ block: 'nearest' });
}

function paintKeys(rows) {
  const best = {}, rank = { g: 3, y: 2, r: 1 };
  rows.forEach(r => [...r.g].forEach((ch, i) => { if ((rank[r.c[i]] || 0) > (rank[best[ch]] || 0)) best[ch] = r.c[i]; }));
  document.querySelectorAll('.k[data-k]').forEach(k => {
    k.classList.remove('g', 'y', 'r');
    const v = best[k.dataset.k]; if (v) k.classList.add(v);
  });
}

function shake() {
  const r = $('board').querySelector('.row.cur'); if (!r) return;
  r.classList.remove('shake'); void r.offsetWidth; r.classList.add('shake');
}
let tt;
function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 1900); }

/* ---------- 오버레이 ---------- */
function openOv(html) { $('ovCard').innerHTML = html; $('ov').classList.add('on'); }
function closeOv() { $('ov').classList.remove('on'); clearInterval(cdTimer); }

function handoff(p, setup) {
  const msg = setup
    ? `<h2>${esc(names[p])} 차례</h2><p>상대는 화면을 보지 마세요. ${esc(names[1 - p])}에게 낼 9칸 수식을 몰래 입력합니다.</p>`
    : `<h2>문제 준비 완료</h2><p>이제 번갈아 추측합니다. ${esc(names[0])}부터 시작해요. 같은 라운드 안에서 둘 다 맞히면 무승부예요.</p>`;
  openOv(`${msg}<button class="cta" id="ovGo">준비됐어요</button>`);
  $('ovGo').onclick = () => { closeOv(); render(); };
}

const ansRow = s => rowHtml(s, Array(LEN).fill('g'));

/* 대결 결과 */
function finish(title, sub) {
  if (G.mode === 'online') return finishOnline();
  G.over = true; render();
  let ans;
  if (G.mode === 'versus') ans = G.boards.map((b, i) => `<div class="cap">${esc(names[i])} · 풀던 문제</div><div class="board">${ansRow(b.answer)}</div>`).join('');
  else ans = `<div class="cap">정답</div><div class="board">${ansRow(G.boards[0].answer)}</div>`;
  setTimeout(() => {
    openOv(`<h2>${title}</h2><p>${sub}</p>${ans}<button class="cta" id="again">다시 하기</button><button class="ghost" id="toHome">설정으로</button><button class="ghost" id="viewB" style="margin-top:8px">보드 보기</button>`);
    $('again').onclick = () => { closeOv(); start(); };
    $('toHome').onclick = goHome;
    $('viewB').onclick = () => {
      closeOv();
      if (G.mode === 'versus') $('board').innerHTML = G.boards.map((b, i) => `<div class="cap" style="color:var(--mute);font-size:13px;margin-top:8px">${esc(names[i])}</div>` + boardHtml(b, false, false)).join('');
      $('tools').innerHTML = '<button id="again2">다시 하기</button><button id="home2">설정으로</button>';
      $('again2').onclick = start; $('home2').onclick = goHome;
    };
  }, 750);
}

/* 혼자·오늘의 문제 결과 */
function finishSolo(instant) {
  G.over = true; render();
  const b = G.boards[0], daily = G.mode === 'daily';
  const title = b.solved ? ['천재!', '대단해요', '훌륭해요', '잘했어요', '좋아요', '괜찮아요', '아슬아슬', '휴, 성공'][Math.min(b.rows.length, 8) - 1] || '성공' : '아쉬워요';
  const sub = b.solved ? `${b.rows.length}번 만에 맞혔어요.` : '기회를 모두 썼어요.';
  let extra = '';
  if (daily) {
    const st = Object.assign(emptyStats(), ls.get('sudle-stats', {}));
    const mx = Math.max(1, ...st.dist);
    extra = `<div class="stats">
      <div><b>${st.played}</b><span>플레이</span></div>
      <div><b>${st.played ? Math.round(st.wins / st.played * 100) : 0}</b><span>승률 %</span></div>
      <div><b>${st.cur}</b><span>연속</span></div>
      <div><b>${st.max}</b><span>최고 연속</span></div>
    </div>
    <div class="dist">${st.dist.map((v, i) => `<div class="dr"><span>${i + 1}</span><i class="${b.solved && b.rows.length === i + 1 ? 'me' : ''}" style="width:${Math.max(8, v / mx * 100)}%">${v}</i></div>`).join('')}</div>
    <div class="cd">다음 문제까지<b id="cd">${hms(msToNext())}</b></div>`;
  }
  const html = `<h2>${title}</h2><p>${daily ? `오늘의 문제 #${G.day.n} · ` : ''}${sub}</p>
    <div class="cap">정답</div><div class="board">${ansRow(b.answer)}</div>${extra}
    <button class="cta" id="shareBtn">결과 공유하기</button>
    ${daily ? '<button class="ghost" id="practice">혼자 연습하기</button>' : '<button class="ghost" id="again">다시 하기</button>'}
    <button class="ghost" id="toHome" style="margin-top:8px">처음으로</button>
    <button class="ghost" id="viewB" style="margin-top:8px">보드 보기</button>`;
  setTimeout(() => {
    openOv(html);
    $('shareBtn').onclick = share;
    if (daily) $('practice').onclick = () => { S.mode = 'solo'; saveS(); closeOv(); paintModes(); start(); };
    else $('again').onclick = () => { closeOv(); start(); };
    $('toHome').onclick = goHome;
    $('viewB').onclick = closeOv;
    if (daily) {
      clearInterval(cdTimer);
      cdTimer = setInterval(() => { const el = $('cd'); if (el) el.textContent = hms(msToNext()); }, 1000);
    }
  }, instant ? 0 : 900);
}

/* ---------- 공유 ---------- */
function shareText() {
  const b = G.boards[0];
  const res = b.solved ? b.rows.length : 'X';
  const head = G.mode === 'daily' ? `수들 #${G.day.n} ${res}/${T()}` : `수들 연습 ${res}/${T()}`;
  const grid = b.rows.map(r => r.c.map(x => ({ g: '🟩', y: '🟨', r: '🟥' })[x]).join('')).join('\n');
  return `${head}\n\n${grid}\n\n${SITE}`;
}
async function share() {
  const text = shareText();
  const touch = matchMedia('(pointer:coarse)').matches;
  if (touch && navigator.share) {
    try { await navigator.share({ text }); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(text); toast('결과를 복사했어요. 붙여넣기로 공유하세요'); return; } catch {}
  openOv(`<h2>결과 복사</h2><p>아래 내용을 길게 눌러 복사하세요.</p><textarea class="copybox" id="cb" readonly>${esc(text)}</textarea><button class="cta" id="cbClose">닫기</button>`);
  $('cb').select();
  $('cbClose').onclick = () => finishSolo(true);
}

function help() {
  openOv(`<h2>규칙</h2>
  <ul>
    <li>9칸짜리 수식을 맞혀요. 숫자 0–9와 <b>+ − × ÷ ^ =</b>를 쓰고 괄호는 없어요.</li>
    <li>정답은 등호가 하나 있는 성립하는 수식이에요. 예: <b>12×3+4=40</b>, <b>8+2=1+8+1</b></li>
    <li>계산 순서는 일반 수학 규칙을 따라요.</li>
    <li>추측은 아무 9칸이나 입력할 수 있어요.</li>
    <li><span class="sw" style="background:var(--g)"></span>자리와 문자 모두 맞음 <span class="sw" style="background:var(--y);margin-left:8px"></span>다른 자리에 있음 <span class="sw" style="background:var(--r);margin-left:8px"></span>없음</li>
    <li>같은 문자가 여러 번 나오면 정답에 있는 개수만큼만 초록·노랑으로 표시돼요.</li>
    <li><b>오늘의 문제</b>: 매일 자정(한국 시간) 모두에게 같은 수식이 나와요. 8번.</li>
    <li><b>온라인 대결</b>: 랜덤 매칭으로 모르는 사람과 붙거나, 방을 만들어 친구를 초대해요. 서로 문제를 2분 안에 내고, 매 라운드 동시에 한 줄씩 제출해요. 둘 다 내거나 1분이 지나면 결과가 함께 공개돼요. 1분 안에 못 내면 입력한 칸은 그대로 두고 남은 칸을 자동으로 채워서 내요. 먼저 맞힌 라운드가 빠른 사람이 이기고, 같은 라운드면 더 빨리 낸 사람이 이겨요. 상대 보드는 공개된 라운드까지만 보여요.</li>
  </ul>
  <p class="note" style="margin:0 0 10px">버전 ${APP_VER}</p>
  <button class="cta" id="ovClose">닫기</button>
  <button class="ghost" id="dbgBtn" style="margin-top:8px">연결 로그</button>`);
  $('ovClose').onclick = closeOv;
  $('dbgBtn').onclick = showDbg;
}

function showDbg() {
  openOv(`<h2>연결 로그</h2><p>버전 ${APP_VER} · 내 id ${ON.id.slice(0, 4)}</p>
    <pre id="dbgLog" style="background:#0f0f13;border:1px solid var(--line);border-radius:12px;padding:10px;font-size:12px;line-height:1.45;max-height:50dvh;overflow:auto;white-space:pre-wrap;margin:0">${esc(DBG.join('\n') || '(아직 기록 없음)')}</pre>
    <button class="cta" id="dbgCopy">복사</button><button class="ghost" id="dbgClose">닫기</button>`);
  $('dbgCopy').onclick = async () => { try { await navigator.clipboard.writeText(`${APP_VER} ${ON.id}\n` + DBG.join('\n')); toast('로그를 복사했어요'); } catch { toast('복사가 안 돼요. 화면을 캡처해 주세요'); } };
  $('dbgClose').onclick = closeOv;
}

/* ---------- 연결 ---------- */
$('kd').innerHTML = [...'1234567890'].map(c => `<button class="k" data-k="${c}">${c}</button>`).join('');
$('ko').innerHTML = ['+', '-', '×', '÷', '^', '='].map(c => `<button class="k op" data-k="${c}" aria-label="${c}">${show(c)}</button>`).join('');
$('pad').addEventListener('click', e => { const k = e.target.closest('.k'); if (k) press(k.dataset.k); });
document.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  if (e.key === 'Escape' && $('ov').classList.contains('on')) { closeOv(); return; }
  const m = { '*': '×', 'x': '×', '/': '÷', 'Backspace': 'DEL', 'Enter': 'ENT', '-': '-', '+': '+', '^': '^', '=': '=' };
  const k = /^[0-9]$/.test(e.key) ? e.key : m[e.key];
  if (k && G) { e.preventDefault(); press(k); }
});
$('ov').addEventListener('click', e => { if (e.target.id === 'ov' && !G?.over && G?.phase !== 'setup') closeOv(); });
$('startBtn').onclick = start;
$('helpBtn').onclick = help;
$('homeBtn').onclick = () => {
  if (ON.ch && (!G || G.over)) return leaveOnline();
  if (!G) return goHome();
  if (G.over || G.mode === 'daily') return goHome();
  if (Date.now() - homeArmed < 2500) return G.mode === 'online' ? leaveOnline() : goHome();
  homeArmed = Date.now(); toast('한 번 더 누르면 게임을 끝내고 나가요');
};
let paintModes = () => {};
{
  const box = $('modeOpts');
  paintModes = () => box.querySelectorAll('.opt').forEach(b => b.classList.toggle('sel', b.dataset.v === S.mode));
}
bindOpts('modeOpts', 'mode', v => v);
bindOpts('triesOpts', 'tries', v => +v);
homeExtras(); demo();
$('pad').style.display = 'none';
setInterval(() => { if (!G) homeExtras(); }, 30000);


/* ================= 온라인 대결 (Supabase Realtime) ================= */
const SB_URL = 'https://jftjdzrhuxvqbxsnuxky.supabase.co';
const SB_KEY = 'sb_publishable_nvYsR8i-ONL2Mhdk9sbF-w_iziMiSvd';
const SB_SRC = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/dist/umd/supabase.js';
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const ON = { client: null, ch: null, code: null, host: false, id: Math.random().toString(36).slice(2, 10), name: '', at: 0, opp: null, settings: null, joinTimer: null,
  lobby: null, lobbyReady: null, queued: false, qAt: 0, matched: false, qTimer: null, hbTimer: null, hb: 0, peer: null, seen: {}, offers: new Map() };
const MATCH_TRIES = 8;
const PROTO = 2; // 매칭 프로토콜 버전: 다른 버전끼리는 짝짓지 않음
const APP_VER = 'v12';
/* 연결 진단 로그: 규칙(?) 창의 '연결 로그'에서 확인 */
const DBG = [];
const dbg = (...m) => {
  const t = new Date(); const ts = `${String(t.getMinutes()).padStart(2, '0')}:${String(t.getSeconds()).padStart(2, '0')}.${String(Math.floor(t.getMilliseconds() / 100))}`;
  DBG.push(`${ts} ${m.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ')}`);
  if (DBG.length > 150) DBG.shift();
  const el = document.getElementById('dbgLog'); if (el) el.textContent = DBG.join('\n');
};

/* 닉네임 필터 (모르는 사람과 매칭되니 기본적인 욕설만 가림) */
const BAD = ['시발', '씨발', '씨빨', 'ㅅㅂ', 'ㅆㅂ', '병신', 'ㅂㅅ', '븅신', '좆', 'ㅈ같', '존나', 'ㅈㄴ', '개새', '새끼', 'ㅅㄲ', '지랄', 'ㅈㄹ', '미친', '썅', '닥쳐', '애미', '애비', '느금', '니미', '섹스', 'fuck', 'shit', 'bitch', 'sex', 'dick', 'pussy', 'asshole'];
const cleanName = n => {
  const s = String(n || '').trim().slice(0, 8);
  const flat = s.toLowerCase().replace(/[\s._\-*0-9]/g, '');
  return !s ? '상대' : BAD.some(w => flat.includes(w)) ? '익명' : s;
};

function loadSb() {
  if (window.supabase) return Promise.resolve();
  return new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = SB_SRC; s.onload = ok; s.onerror = () => no(new Error('load'));
    document.head.appendChild(s);
  });
}
const newCode = () => Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
const roomLink = code => `${SITE}#${code}`;
const myName = () => cleanName((S.myName || '').trim() || '나') === '익명' ? '익명' : ((S.myName || '').trim() || '나');

function goLobby(prefill = '', auto = false) {
  G = null; closeOv(); screen('lobby'); $('pad').style.display = 'none';
  lobbyChoose(prefill);
  if (auto && prefill) joinRoom(prefill);
  else watchLobby();
}
function lobbyChoose(prefill = '', err = '') {
  $('lobbyBody').innerHTML = `
    <div class="sec"><h3>내 이름</h3><div class="names one"><input id="myName" maxlength="8" value="${esc(myName())}" aria-label="내 이름"></div></div>
    <button class="cta" id="randMatch">랜덤 매칭</button>
    <p class="note" id="waitCount" style="margin:0 0 6px">대기 인원 확인 중</p>
    <div class="sec"><h3>친구와 하기</h3>
      <button class="ghost" id="mkRoom">방 만들기</button>
    </div>
    <div class="sec"><h3>코드로 입장</h3>
      <div class="joinrow"><input id="codeIn" maxlength="4" autocomplete="off" autocapitalize="characters" placeholder="ABCD" value="${esc(prefill)}" aria-label="방 코드"><button class="ghost" id="joinBtn">입장</button></div>
    </div>
    ${err ? `<p class="err">${esc(err)}</p>` : ''}
    <p class="note">랜덤 매칭은 ${MATCH_TRIES}라운드, 방 만들기는 방장 설정(${S.tries}라운드)으로 진행돼요. 매 라운드 둘이 동시에 제출하고, 둘 다 내거나 1분이 지나면 결과가 공개돼요.</p>`;
  const saveName = () => { S.myName = $('myName').value.trim(); saveS(); };
  $('myName').onchange = saveName;
  $('mkRoom').onclick = () => { saveName(); leaveLobby(); createRoom(); };
  $('randMatch').onclick = () => { saveName(); startQueue(); };
  paintWaitCount();
  $('joinBtn').onclick = () => { saveName(); leaveLobby(); const c = $('codeIn').value.trim().toUpperCase(); if (!/^[A-Z0-9]{4}$/.test(c)) { toast('4자리 코드를 입력하세요'); return; } joinRoom(c); };
  $('codeIn').addEventListener('keydown', e => { if (e.key === 'Enter') $('joinBtn').click(); });
}
function lobbyWait(html) {
  $('lobbyBody').innerHTML = `${html}<button class="ghost" id="cancelRoom" style="margin-top:16px">취소</button>`;
  $('cancelRoom').onclick = () => leaveOnline(true);
}
function showHostWait() {
  lobbyWait(`<p class="center" style="color:var(--mute);margin:0">이 코드를 상대에게 알려주세요</p>
    <div class="roomcode">${[...ON.code].map(c => `<div class="t">${c}</div>`).join('')}</div>
    <button class="cta" id="shareRoom" style="margin-top:4px">초대 링크 보내기</button>
    <p class="wait"><i></i>상대를 기다리는 중</p>`);
  $('shareRoom').onclick = async () => {
    const url = roomLink(ON.code), text = `수들 온라인 대결 초대! 방 코드 ${ON.code}`;
    if (matchMedia('(pointer:coarse)').matches && navigator.share) { try { await navigator.share({ text, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(`${text}\n${url}`); toast('초대 링크를 복사했어요'); } catch { toast(url); }
  };
}

async function connect(code, host) {
  await leaveChannel();
  ON.code = code; ON.host = host; ON.name = cleanName(myName()); ON.at = Date.now(); ON.opp = null;
  try { await loadSb(); } catch { lobbyChoose(code, '온라인 기능을 불러오지 못했어요. 인터넷 연결을 확인해 주세요'); return; }
  if (!ON.client) ON.client = window.supabase.createClient(SB_URL, SB_KEY);
  const ch = ON.client.channel(`sudle-${code}`, { config: { broadcast: { self: false, ack: true }, presence: { key: ON.id, enabled: true } } });
  ON.ch = ch;
  ch.on('broadcast', { event: 'm' }, ({ payload }) => onMsg(payload));
  ch.on('presence', { event: 'sync' }, () => onPresence(ch));
  dbg('room: subscribe', code.length > 6 ? code.slice(0, 6) + '…' : code, host ? '방장' : '참가');
  ch.subscribe(async (status, err) => {
    dbg('room status', status, err ? String(err.message || err) : '');
    if (ch !== ON.ch) return;
    if (status === 'SUBSCRIBED') {
      const r = await ch.track({ name: ON.name, host: ON.host, at: ON.at, tries: ON.matched ? MATCH_TRIES : S.tries });
      dbg('room track', r);
    } else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') && !G) {
      leaveChannel(); lobbyChoose(ON.matched ? '' : code, '서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요'); watchLobby();
    }
  });
}
function createRoom() {
  ON.matched = false;
  const code = newCode();
  ON.code = code; showHostWait();
  connect(code, true);
}
function joinRoom(code) {
  ON.matched = false;
  lobbyWait(`<div class="roomcode">${[...code].map(c => `<div class="t">${esc(c)}</div>`).join('')}</div><p class="wait"><i></i>방에 연결하는 중</p>`);
  connect(code, false);
  clearTimeout(ON.joinTimer);
  ON.joinTimer = setTimeout(() => {
    if (!ON.opp && !G && ON.ch && !ON.host) { leaveChannel(); lobbyChoose(code, '방을 찾을 수 없어요. 코드를 확인해 주세요'); }
  }, 6000);
}
async function leaveChannel() {
  clearTimeout(ON.joinTimer);
  const ch = ON.ch; ON.ch = null; ON.opp = null;
  if (ch && ON.client) { try { await ON.client.removeChannel(ch); } catch {} }
}
function leaveOnline(toLobby) {
  if (G && G.mode === 'online') send({ t: 'bye' });
  ON.matched = false; leaveLobby();
  setTimeout(leaveChannel, 150);
  if (location.hash) history.replaceState(null, '', location.pathname);
  if (toLobby) goLobby(); else goHome();
}


/* ---------- 랜덤 매칭 ----------
   sudle-lobby 채널: Presence로 대기열, 4초마다 hb(심장박동)를 갱신하고 12초 넘게 안 바뀐 사람은 제외.
   먼저 온 순서대로 둘씩 짝을 계산하고, 서로 'pair' 신호를 주고받아 양쪽이 확인됐을 때만 방으로 이동. */
const HB_MS = 4000, STALE_MS = 12000;
async function watchLobby() {
  try { await loadSb(); } catch { ON.lobbyFail = true; paintWaitCount(); return; }
  if (!ON.client) ON.client = window.supabase.createClient(SB_URL, SB_KEY);
  if (ON.lobby) { paintWaitCount(); return; }
  const ch = ON.client.channel('sudle-lobby', { config: { broadcast: { self: false }, presence: { key: ON.id, enabled: true } } });
  ON.lobby = ch; ON.lobbyFail = false; ON.seen = {}; ON.offers = new Map();
  // 핸들러는 subscribe 전에 등록해야 presence가 켜져요
  ch.on('presence', { event: 'sync' }, () => onLobbyPresence(ch));
  ch.on('broadcast', { event: 'pair' }, ({ payload }) => {
    if (ch !== ON.lobby || !payload || payload.to !== ON.id) return;
    if (!ON.offers.has(payload.from)) dbg('pair 받음 from', payload.from);
    ON.offers.set(payload.from, Date.now());
    evalMatch();
  });
  dbg('lobby: subscribe', 'me=' + ON.id);
  ON.lobbyReady = new Promise(res => ch.subscribe((st, err) => {
    dbg('lobby status', st, err ? String(err.message || err) : '');
    if (st === 'SUBSCRIBED') { res(true); paintWaitCount(); }
    else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') { ON.lobbyFail = true; paintWaitCount(); res(false); }
  }));
}
function leaveLobby() {
  clearInterval(ON.qTimer); clearInterval(ON.hbTimer);
  ON.queued = false; ON.qAt = 0;
  const ch = ON.lobby; ON.lobby = null; ON.lobbyReady = null;
  if (ch && ON.client) { try { ch.untrack?.(); } catch {} ON.client.removeChannel(ch).catch?.(() => {}); }
}
// 같은 사람의 presence가 여러 개 남아 있으면 hb가 가장 큰 최신 것을 씀
const latestMeta = arr => (arr || []).reduce((m, x) => (!m || (x.hb || 0) > (m.hb || 0) ? x : m), null) || {};
function queueList(ch) {
  const now = Date.now();
  return Object.entries(ch.presenceState()).map(([id, arr]) => ({ id, ...latestMeta(arr) }))
    .filter(x => x.q && x.v === PROTO && (x.id === ON.id || (ON.seen[x.id] && now - ON.seen[x.id].t < STALE_MS)))
    .sort((a, b) => (a.at - b.at) || (a.id < b.id ? -1 : 1));
}
function paintWaitCount() {
  const el = $('waitCount'); if (!el) return;
  if (!ON.lobby || ON.lobbyFail) { el.textContent = ON.lobbyFail ? '대기 인원을 불러오지 못했어요' : '대기 인원 확인 중'; return; }
  const n = queueList(ON.lobby).filter(x => x.id !== ON.id).length;
  if (ON.queued) el.textContent = n ? `대기 중 ${n + 1}명` : '아직 다른 대기자가 없어요';
  else el.textContent = n ? `지금 ${n}명이 상대를 기다리고 있어요` : '지금 기다리는 사람이 없어요. 먼저 기다리면 다음 사람과 바로 붙어요';
}
async function startQueue() {
  await leaveChannel();
  await watchLobby();
  if (!ON.lobby || !(await ON.lobbyReady)) { lobbyChoose('', '서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요'); return; }
  ON.queued = true; ON.matched = false; ON.peer = null;
  if (!ON.qAt) ON.qAt = Date.now();
  const t0 = Date.now();
  $('lobbyBody').innerHTML = `<p class="wait" style="font-size:18px;margin:20px 0 6px"><i></i>상대를 찾는 중 <b id="qSec" style="font-family:'Chakra Petch',sans-serif">0초</b></p>
    <p class="note" id="waitCount" style="margin:0"></p>
    <p class="note" id="qHint" style="display:none">사람이 적은 시간이면 오래 걸릴 수 있어요. 친구에게 방 코드를 보내보세요.</p>
    <button class="ghost" id="cancelQ" style="margin-top:18px">취소</button>`;
  $('cancelQ').onclick = () => { leaveLobby(); lobbyChoose(); watchLobby(); };
  clearInterval(ON.qTimer);
  ON.qTimer = setInterval(() => {
    const s = Math.floor((Date.now() - t0) / 1000);
    const el = $('qSec'); if (el) el.textContent = `${s}초`;
    const h = $('qHint'); if (h && s >= 40) h.style.display = '';
  }, 1000);
  ON.hb = 0;
  const beat = () => {
    if (!ON.queued || !ON.lobby) return;
    const n = ++ON.hb;
    ON.lobby.track({ q: true, v: PROTO, at: ON.qAt, hb: n, name: cleanName(myName()) }).then(r => { if (r !== 'ok' || n <= 2) dbg('lobby track', n, r); }, e => dbg('lobby track 오류', String(e)));
    paintWaitCount(); evalMatch();
  };
  clearInterval(ON.hbTimer);
  ON.hbTimer = setInterval(beat, HB_MS);
  beat();
}
function onLobbyPresence(ch) {
  if (ch !== ON.lobby) return;
  const now = Date.now();
  const ids = [];
  for (const [id, arr] of Object.entries(ch.presenceState())) {
    const m = latestMeta(arr), hb = m.hb, prev = ON.seen[id];
    if (!prev || prev.hb !== hb) ON.seen[id] = { hb, t: now };
    ids.push(`${id === ON.id ? '나' : id.slice(0, 4)}${m.q ? '(대기,v' + m.v + ',hb' + hb + ')' : ''}`);
  }
  const sig = ids.sort().join(' ');
  if (sig.replace(/hb\d+/g, '') !== ON.lastSig) { ON.lastSig = sig.replace(/hb\d+/g, ''); dbg('lobby 접속자', sig || '(없음)'); }
  paintWaitCount();
  evalMatch();
}
function evalMatch() {
  if (!ON.queued || !ON.lobby) return;
  const list = queueList(ON.lobby);
  const i = list.findIndex(x => x.id === ON.id);
  if (i < 0) return;
  const j = i % 2 === 0 ? i + 1 : i - 1;
  const p = list[j];
  if (!p) { if (ON.peer) dbg('짝 없음'); ON.peer = null; return; }
  if (ON.peer !== p.id) { ON.peer = p.id; dbg('짝 후보', p.id.slice(0, 4), i < j ? '(내가 방장)' : '(상대가 방장)', 'pair 보냄'); }
  ON.lobby.send({ type: 'broadcast', event: 'pair', payload: { from: ON.id, to: p.id } }).catch?.(() => {});
  const t = ON.offers.get(p.id);
  if (t && Date.now() - t < STALE_MS) matchWith(p, i < j);
}
function matchWith(p, host) {
  dbg('매칭 확정', p.id.slice(0, 4), host ? '방장' : '참가');
  // 상대가 확인 신호를 늦게 받을 수 있으니 한 번 더 보내고 대기실을 떠나요
  try { ON.lobby?.send({ type: 'broadcast', event: 'pair', payload: { from: ON.id, to: p.id } }); } catch {}
  ON.queued = false; ON.matched = true; ON.peer = p.id;
  clearInterval(ON.qTimer); clearInterval(ON.hbTimer);
  const code = 'M' + [ON.id, p.id].sort().join('');
  const lobby = ON.lobby; ON.lobby = null; ON.lobbyReady = null;
  setTimeout(() => { if (lobby && ON.client) { try { lobby.untrack?.(); } catch {} ON.client.removeChannel(lobby).catch?.(() => {}); } }, 300);
  $('lobbyBody').innerHTML = `<p class="wait" style="font-size:18px;margin:20px 0 6px"><i></i>${esc(cleanName(p.name))}님과 연결하는 중</p>`;
  connect(code, host);
  clearTimeout(ON.joinTimer);
  ON.joinTimer = setTimeout(() => {
    if (!G && ON.matched) { dbg('방 연결 10초 초과 → 다시 대기'); leaveChannel(); toast('연결이 안 돼서 다시 찾을게요'); startQueue(); }
  }, 10000);
}

function send(p) {
  if (!ON.ch) return;
  ON.ch.send({ type: 'broadcast', event: 'm', payload: { ...p, r: G ? G.round : 0, from: ON.id } }).catch?.(() => {});
}

function onPresence(ch) {
  if (ch !== ON.ch) return;
  const list = Object.entries(ch.presenceState()).map(([id, arr]) => ({ id, ...(arr[0] || {}) }));
  dbg('room 접속자', list.map(x => `${x.id === ON.id ? '나' : x.id.slice(0, 4)}${x.host ? '(방장)' : ''}`).join(' ') || '(없음)');
  const others = list.filter(x => x.id !== ON.id);
  const hosts = others.filter(x => x.host);
  if (!ON.matched && ON.host && hosts.length && !G) { createRoom(); return; } // 코드 충돌: 새 코드로
  const guests = list.filter(x => !x.host).sort((a, b) => (a.at - b.at) || (a.id < b.id ? -1 : 1));
  if (!ON.host && guests[0] && guests[0].id !== ON.id && !G) { leaveChannel(); lobbyChoose(ON.code, '방이 가득 찼어요'); return; }
  const opp = ON.host ? guests.find(x => x.id !== ON.id) : hosts[0];
  const had = ON.opp;
  if (opp) {
    ON.opp = { id: opp.id, name: cleanName(opp.name) };
    if (!ON.host) ON.settings = { tries: +opp.tries || 8 };
    if (!G || G.mode !== 'online') beginOnline();
    else if (!had || !G.oppOnline) { G.oppOnline = true; if (had) toast('상대가 다시 연결됐어요'); render(); sendState(); }
  } else {
    ON.opp = null;
    if (G && G.mode === 'online' && G.oppOnline) { G.oppOnline = false; toast('상대 연결이 끊겼어요. 다시 들어오면 이어서 해요'); render(); }
  }
}

/* ---------- 온라인: 라운드제 동시 제출 + 1분 제한 ---------- */
const TURN_MS = 60000, SETUP_MS = 120000;
let tickTimer = null;

function freshOnline(round) {
  const me = ON.host ? 0 : 1;
  G = {
    mode: 'online', me, round, phase: 'setup', setupCur: '', mask: true, mySecret: null, myReady: false, oppReady: false,
    boards: [newBoard(null), newBoard(null)], view: me, over: false, oppOnline: true,
    cfg: ON.matched ? { tries: MATCH_TRIES } : ON.host ? { tries: S.tries } : ON.settings, winner: null, reason: '', cheat: false,
    rematch: [false, false], showing: false,
    k: 0, mySub: null, myRes: null, oppSub: null, oppC: null, future: {},
    deadline: Date.now() + SETUP_MS, roundAt: 0
  };
  names = me === 0 ? [ON.name, ON.opp.name] : [ON.opp.name, ON.name];
  startTick();
}
function beginOnline() {
  clearTimeout(ON.joinTimer);
  freshOnline(1);
  goGame();
  toast(`${ON.opp.name}와 연결됐어요. 2분 안에 문제를 내세요`);
  sendState();
}
const OPP = () => 1 - G.me;
const isDone = b => b.solved || b.out;

/* 타이머 */
function startTick() { clearInterval(tickTimer); tickTimer = setInterval(tick, 250); }
function tick() {
  if (!G || G.mode !== 'online' || G.over) { clearInterval(tickTimer); paintTimer(); return; }
  paintTimer();
  if (!G.deadline || Date.now() < G.deadline) return;
  if (G.phase === 'setup' && !G.myReady) {
    toast('시간이 지나 랜덤 수식으로 냈어요');
    onlineSecret(genAnswer());
  } else if (G.phase === 'play' && !G.mySub) {
    const typed = [...G.boards[G.me].cur].length;
    toast(typed ? '시간 초과! 남은 칸을 자동으로 채워서 냈어요' : '시간 초과! 자동으로 채워서 냈어요');
    sendGuess(autoFill());
  }
}
function paintTimer() {
  const el = $('timer'); if (!el) return;
  const active = G && G.mode === 'online' && !G.over && G.deadline &&
    ((G.phase === 'setup' && !G.myReady) || (G.phase === 'play' && !G.mySub));
  if (!active) { el.style.visibility = 'hidden'; return; }
  const left = Math.max(0, G.deadline - Date.now());
  el.style.visibility = '';
  el.classList.toggle('low', left < 10000);
  el.querySelector('i').style.width = `${left / (G.phase === 'setup' ? SETUP_MS : TURN_MS) * 100}%`;
  el.querySelector('span').textContent = `${Math.ceil(left / 1000)}초`;
}

/* 시간 초과 시: 입력한 칸은 그대로, 나머지는 초록(그 자리) → 초록·노랑 문자 → 빨강 아닌 문자 순으로 채움 */
function autoFill() {
  const b = G.boards[G.me], cur = [...b.cur];
  const greenAt = Array(LEN).fill(null), known = { g: new Set(), y: new Set(), r: new Set() };
  b.rows.filter(r => !r.skip).forEach(r => [...r.g].forEach((ch, i) => {
    known[r.c[i]].add(ch);
    if (r.c[i] === 'g') greenAt[i] = ch;
  }));
  const good = [...new Set([...known.g, ...known.y])];
  const notRed = [...CHARS].filter(ch => !known.r.has(ch) || good.includes(ch));
  const pool = good.length ? good : notRed.length ? notRed : [...CHARS];
  const pickOne = arr => arr[Math.floor(Math.random() * arr.length)];
  for (let i = cur.length; i < LEN; i++) cur.push(greenAt[i] || pickOne(pool));
  return cur.join('');
}
function onlineSecret(s) {
  G.mySecret = s; G.boards[OPP()].answer = s; G.myReady = true; G.setupCur = ''; G.deadline = null;
  send({ t: 'ready' });
  maybePlay(); render();
}
function maybePlay() {
  if (G.phase === 'setup' && G.myReady && G.oppReady) {
    G.phase = 'play'; newRound(); G.view = G.me;
    render(); toast('시작! 매 라운드 둘이 동시에 제출해요');
  }
}
function newRound() {
  G.mySub = null; G.myRes = null; G.oppSub = null; G.oppC = null;
  G.roundAt = Date.now(); G.deadline = G.roundAt + TURN_MS;
}
function onlineGuess(s) { sendGuess(s); }
function sendGuess(g) {
  if (G.mySub) return;
  const n = G.k, ms = Date.now() - G.roundAt;
  G.mySub = { g, ms }; G.deadline = null; G.boards[G.me].cur = g;
  send({ t: 'guess', n, g, ms });
  render();
  const retry = () => setTimeout(() => {
    if (G && G.mode === 'online' && !G.over && G.k === n && G.mySub && !G.myRes) { send({ t: 'guess', n, g, ms }); retry(); }
  }, 4000);
  retry();
}
function onGuess(n, g, ms) {
  if (G.phase !== 'play' || !G.mySecret || typeof g !== 'string' || (g !== '' && [...g].length !== LEN)) return;
  const ob = G.boards[OPP()];
  if (n < G.k) { if (ob.rows[n]) send({ t: 'result', n, c: ob.rows[n].c }); return; }
  if (n > G.k) { G.future[n] = { g, ms }; return; }
  if (!G.oppSub) {
    G.oppSub = { g, ms: +ms || 0 };
    G.oppC = g === '' ? Array(LEN).fill('r') : score(g, G.mySecret);
  }
  send({ t: 'result', n, c: G.oppC });
  render(); tryReveal();
}
function onResult(n, c) {
  if (n !== G.k || !G.mySub || G.myRes || !Array.isArray(c)) return;
  G.myRes = c; tryReveal();
}
function addRow(b, g, c, p, ms) {
  b.rows.push({ g, c, p, ms, skip: g === '' }); b.anim = b.rows.length - 1;
  if (c.every(x => x === 'g')) { b.solved = true; b.solvedMs = ms; }
  else if (b.rows.length >= T()) b.out = true;
}
function tryReveal() {
  if (G.over || !G.mySub || !G.myRes || !G.oppSub) return;
  addRow(G.boards[G.me], G.mySub.g, G.myRes, G.me, G.mySub.ms);
  addRow(G.boards[OPP()], G.oppSub.g, G.oppC, OPP(), G.oppSub.ms);
  G.boards[G.me].cur = '';
  G.k++;
  newRound();
  render();
  if (decide()) return;
  const nx = G.future[G.k]; delete G.future[G.k];
  if (nx) onGuess(G.k, nx.g, nx.ms);
}

/* 승패: 먼저 맞힌 라운드가 빠른 사람, 같은 라운드면 더 빨리 낸 사람 */
function decide() {
  const [a, b] = G.boards;
  let r = null;
  if (a.solved && b.solved) r = a.solvedMs === b.solvedMs ? { w: 'draw' } : { w: a.solvedMs < b.solvedMs ? 0 : 1, why: 'time' };
  else if (a.solved || b.solved) r = { w: a.solved ? 0 : 1 };
  else if (a.out && b.out) r = { w: 'draw' };
  if (!r) return false;
  G.winner = r.w; G.reason = r.why || ''; G.deadline = null;
  setTimeout(() => { if (G && G.mode === 'online' && !G.over) finishOnline(); }, 1200);
  return true;
}

function sendState() {
  if (!G || G.mode !== 'online') return;
  const mine = G.boards[G.me].rows.map(r => ({ g: r.g, ms: r.ms }));
  const res = G.boards[OPP()].rows.map(r => r.c);
  send({
    t: 'state', ready: G.myReady,
    guesses: G.mySub ? [...mine, G.mySub] : mine,
    results: G.oppSub ? [...res, G.oppC] : res,
    s: G.over ? G.mySecret : undefined
  });
}
function onMsg(p) {
  if (!G || G.mode !== 'online' || !p || p.from !== ON.opp?.id || p.r !== G.round) return;
  switch (p.t) {
    case 'ready': G.oppReady = true; maybePlay(); render(); break;
    case 'guess': onGuess(p.n, p.g, p.ms); break;
    case 'result': onResult(p.n, p.c); break;
    case 'reveal': onReveal(p.s); break;
    case 'state':
      if (p.ready && !G.oppReady) { G.oppReady = true; maybePlay(); }
      (p.guesses || []).forEach((x, i) => onGuess(i, x.g, x.ms));
      (p.results || []).forEach((c, i) => onResult(i, c));
      if (p.s) onReveal(p.s);
      render(); break;
    case 'rematch': G.rematch[OPP()] = true; if (!G.rematch[G.me]) toast(`${ON.opp.name}가 한 판 더 하고 싶어해요`); maybeRematch(); break;
    case 'bye': G.oppOnline = false; toast('상대가 나갔어요'); render(); break;
  }
}
function onReveal(s) {
  const b = G.boards[G.me];
  if (b.answer || typeof s !== 'string') return;
  b.answer = s;
  G.cheat = !checkEquation(s).ok || b.rows.some(r => !r.skip && score(r.g, s).join('') !== r.c.join(''));
  if (G.showing) showOnlineResult();
}
function finishOnline() {
  G.over = true; G.deadline = null; render();
  send({ t: 'reveal', s: G.mySecret });
  setTimeout(showOnlineResult, 300);
}
const secs = ms => `${(ms / 1000).toFixed(1)}초`;
function showOnlineResult() {
  if (!G || G.mode !== 'online') return;
  G.showing = true;
  const me = G.me, op = OPP(), mb = G.boards[me], obd = G.boards[op], w = G.winner;
  const title = w === 'draw' ? '무승부' : w === me ? '승리!' : '패배';
  let sub;
  if (w === 'draw') sub = mb.solved ? `둘 다 ${mb.rows.length}라운드에 같은 시간에 맞혔어요.` : '둘 다 기회를 모두 썼어요.';
  else {
    const wb = G.boards[w], who = w === me ? '내가' : `${esc(names[op])}가`;
    sub = `${who} ${wb.rows.length}라운드에 맞혔어요` + (G.reason === 'time' ? ` · 같은 라운드지만 ${secs(wb.solvedMs)} 만에 내서 더 빨랐어요.` : '.');
  }
  const rec = b => b.solved ? `${b.rows.length}라운드, ${secs(b.solvedMs)}` : '못 맞힘';
  const theirs = mb.answer ? `<div class="board">${ansRow(mb.answer)}</div>` : '<p class="wait"><i></i>상대 정답을 받는 중</p>';
  const waitingRematch = G.rematch[me] && !G.rematch[op];
  openOv(`<h2>${title}</h2><p>${sub}</p>
    <div class="cap">${esc(names[op])}가 낸 문제 · 내 기록 ${rec(mb)}</div>${theirs}
    <div class="cap">내가 낸 문제 · ${esc(names[op])} 기록 ${rec(obd)}</div><div class="board">${ansRow(G.mySecret)}</div>
    ${G.cheat ? '<div class="warn">상대가 보낸 판정이 정답과 맞지 않아요. 판정이 조작됐을 수 있어요.</div>' : ''}
    <button class="cta" id="rematchBtn" ${waitingRematch ? 'disabled style="opacity:.6"' : ''}>${waitingRematch ? '상대 수락 기다리는 중' : G.rematch[op] ? '한 판 더 (상대 대기 중)' : '한 판 더'}</button>
    <button class="ghost" id="leaveBtn">나가기</button>
    <button class="ghost" id="viewB" style="margin-top:8px">보드 보기</button>`);
  $('rematchBtn').onclick = () => {
    if (!G.oppOnline) { toast('상대가 연결되어 있지 않아요'); return; }
    G.rematch[me] = true; send({ t: 'rematch' }); maybeRematch(); if (G.showing) showOnlineResult();
  };
  $('leaveBtn').onclick = () => leaveOnline(false);
  $('viewB').onclick = () => { G.showing = false; closeOv(); render(); };
}
function maybeRematch() {
  if (G.rematch[0] && G.rematch[1]) {
    closeOv(); freshOnline(G.round + 1); render(); toast('새 판 시작! 2분 안에 문제를 내세요');
  } else if (G.showing) showOnlineResult();
}

function renderOnline(st, tn, bd, tl) {
  const me = G.me, op = OPP(), play = G.phase === 'play';
  const pill = i => {
    const x = G.boards[i], on = play && G.view === i;
    const sub = play && !G.over ? ((i === me ? G.mySub : G.oppSub) ? ' · 제출' : '') : '';
    const mark = x.solved ? ' ✓' : '';
    return `<button class="pill${on ? ' on' : ''}" data-view="${i}" style="color:${on ? PC[i] : 'inherit'}"><span class="d" style="background:${PC[i]}"></span>${i === me ? '내 보드' : esc(names[i])}${play ? ` ${x.rows.length}/${T()}${mark}${sub}` : ''}</button>`;
  };
  st.innerHTML = pill(me) + pill(op) + (G.oppOnline ? '' : '<span class="pill" style="color:#ff8a80">상대 연결 끊김</span>');
  st.querySelectorAll('[data-view]').forEach(b => b.onclick = () => { if (G.phase === 'play') { G.view = +b.dataset.view; render(); } });
  tl.innerHTML = '';
  if (G.phase === 'setup') {
    if (!G.myReady) {
      tn.textContent = `${names[op]}에게 낼 수식을 입력하세요`;
      bd.innerHTML = rowHtml(G.setupCur, null, { cur: true, mask: G.mask }) + `<p class="note" style="margin-top:10px">성립하는 수식만 낼 수 있어요 · 2분 안에 내기 · 라운드마다 1분</p>`;
      tl.innerHTML = `<button id="maskBtn">${G.mask ? '보기' : '숨기기'}</button><button id="randBtn">랜덤 수식</button>`;
      $('randBtn').onclick = () => { G.setupCur = genAnswer(); G.mask = true; render(); toast('랜덤 수식을 넣었어요. 보기로 확인할 수 있어요'); };
    } else {
      tn.textContent = '내가 낸 문제';
      bd.innerHTML = rowHtml(G.mySecret, null, { mask: G.mask }) + `<p class="wait" style="margin-top:12px"><i></i>${esc(names[op])}가 문제를 내는 중</p>`;
      tl.innerHTML = `<button id="maskBtn">${G.mask ? '보기' : '숨기기'}</button>`;
    }
    $('maskBtn').onclick = () => { G.mask = !G.mask; render(); };
    paintKeys([]); paintTimer();
    return;
  }
  const v = G.view, b = G.boards[v], mine = v === me, live = !G.over && !isDone(b);
  const round = `<span style="color:var(--mute)">${Math.min(G.k + 1, T())}라운드</span>`;
  if (G.over) tn.textContent = mine ? '내 추측' : `${names[op]}의 추측`;
  else if (mine) tn.innerHTML = G.mySub ? `${round} · <span class="wait"><i></i>제출 완료, ${esc(names[op])} 기다리는 중</span>` : `${round} · ${esc(names[op])}의 문제`;
  else tn.innerHTML = `${round} · ${esc(names[op])}의 보드 ${G.oppSub ? '· 이번 라운드 제출함' : '· 아직 고민 중'}`;
  let html;
  if (mine) html = boardHtml(b, live, false);
  else {
    const hold = b.cur; b.cur = G.oppSub && live ? '?'.repeat(LEN) : '';
    html = boardHtml(b, live && !!G.oppSub, false).replace(/>\?</g, '>•<');
    b.cur = hold;
  }
  bd.innerHTML = html.replace(/<div class="t r( rev)?"( style="[^"]*")?><\/div>/g, '<div class="t r$1"$2>·</div>');
  if (G.over) {
    tl.innerHTML = '<button id="resBtn">결과 보기</button>';
    $('resBtn').onclick = showOnlineResult;
  }
  paintKeys(G.boards[me].rows.filter(r => !r.skip));
  paintTimer();
  const cur = bd.querySelector('.row.cur'); if (cur) cur.scrollIntoView({ block: 'nearest' });
}

window.addEventListener('pagehide', () => { if (ON.ch) { send({ t: 'bye' }); leaveChannel(); } });

/* 링크로 들어온 경우: #ABCD */
{
  const m = location.hash.match(/^#([A-Z0-9]{4})$/i);
  if (m) { S.mode = 'online'; saveS(); paintModes(); homeExtras(); goLobby(m[1].toUpperCase(), true); }
}

if ('serviceWorker' in navigator && /github\.io$|^localhost$/.test(location.hostname)) {
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  // 새 버전이 설치되면 게임 중이 아닐 때 바로 새로고침해서 최신 코드로 맞춤
  const tryReload = () => {
    if (reloading) return;
    if (G && !G.over) { setTimeout(tryReload, 3000); return; }
    if (ON.queued || ON.ch) { setTimeout(tryReload, 3000); return; }
    reloading = true; location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) tryReload(); });
  navigator.serviceWorker.register('./sw.js').then(r => { r.update?.(); }).catch(() => {});
}
}
