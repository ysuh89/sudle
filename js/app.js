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
const S = Object.assign({ mode: 'daily', strict: true, tries: 8 }, ls.get('eqwordle', {}));
const saveS = () => ls.set('eqwordle', S);
let names = ['플레이어 1', '플레이어 2'];
let G = null;
let homeArmed = 0;
let cdTimer = null;

const T = () => !G ? S.tries : G.mode === 'daily' ? DAILY_TRIES : G.mode === 'online' ? G.cfg.tries : S.tries;
const STRICT = () => !G ? S.strict : G.mode === 'daily' ? true : G.mode === 'online' ? G.cfg.strict : S.strict;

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
  $('nameSec').style.display = S.mode === 'solo' || daily || S.mode === 'online' ? 'none' : '';
  $('secStrict').style.display = daily ? 'none' : '';
  $('secTries').style.display = daily ? 'none' : '';
  $('triesLabel').textContent = S.mode === 'shared' ? '기회 (두 사람 합쳐서)' : S.mode === 'versus' ? '기회 (각자)' : '기회';
  const t = today(), sv = ls.get('sudle-daily', {});
  $('dailyNo').innerHTML = `<span class="tag">#${t.n}</span>`;
  if (sv.d === t.d && sv.done) {
    $('dailySub').textContent = `완료 · ${sv.solved ? sv.rows.length : 'X'}/${DAILY_TRIES} · 다음 문제까지 ${hms(msToNext()).slice(0, 5)}`;
  } else if (sv.d === t.d && sv.rows?.length) {
    $('dailySub').textContent = `진행 중 · ${sv.rows.length}/${DAILY_TRIES}`;
  } else {
    $('dailySub').textContent = `하루 한 문제, 모두 같은 수식 · 엄격 · ${DAILY_TRIES}번`;
  }
  $('startBtn').textContent = daily && sv.d === t.d && sv.done ? '결과 보기' : '시작하기';
}

/* ---------- 게임 시작 ---------- */
const newBoard = answer => ({ answer, rows: [], cur: '', solved: false, out: false, anim: -1 });

function start() {
  names = [$('n1').value.trim() || '플레이어 1', $('n2').value.trim() || '플레이어 2'];
  homeArmed = 0;
  if (S.mode === 'online') { goLobby(); return; }
  if (S.mode === 'daily') {
    const day = today();
    const b = newBoard(genSeeded(day.d));
    const sv = ls.get('sudle-daily', {});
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
    if (G.phase === 'setup' ? G.myReady : (G.pending || isDone(G.boards[G.me]))) return;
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
    ls.set('sudle-daily', { d: G.day.d, rows: b.rows.map(r => ({ g: r.g })), done, solved: b.solved });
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
    const tag = G.mode === 'daily' ? `<span class="pill" style="color:var(--gold)">오늘의 문제 #${G.day.n}</span>` : `<span class="pill">${STRICT() ? '엄격' : '자유'}</span>`;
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
  const head = G.mode === 'daily' ? `수들 #${G.day.n} ${res}/${T()}` : `수들 연습 ${res}/${T()}${STRICT() ? '' : ' (자유)'}`;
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
    <li>등호는 하나, 위치는 자유예요. 예: <b>12×3+4=40</b>, <b>8+2=1+8+1</b></li>
    <li>계산 순서: 지수 → 곱셈·나눗셈 → 덧셈·뺄셈. 지수는 오른쪽부터 계산해요 (2^3^2 = 2^9).</li>
    <li>0으로 시작하는 여러 자리 숫자(05 등)와 음수 기호는 쓸 수 없어요.</li>
    <li><span class="sw" style="background:var(--g)"></span>자리와 문자 모두 맞음 <span class="sw" style="background:var(--y);margin-left:8px"></span>다른 자리에 있음 <span class="sw" style="background:var(--r);margin-left:8px"></span>없음</li>
    <li>같은 문자가 여러 번 나오면 정답에 있는 개수만큼만 초록·노랑으로 표시돼요.</li>
    <li><b>오늘의 문제</b>: 매일 자정(한국 시간) 모두에게 같은 수식이 나와요. 엄격 규칙, 8번.</li>
    <li><b>엄격</b>: 성립하는 수식만 추측 가능 · <b>자유</b>: 아무 9칸이나 가능</li>
    <li><b>대결 A</b>: 한 보드에서 번갈아 한 줄씩. 먼저 맞히면 승리.</li>
    <li><b>온라인 대결</b>: 방 코드나 링크로 친구와 서로 문제를 내고 <b>동시에</b> 풀어요. 추측마다 1분 제한(넘기면 기회 1번 소모), 문제 내기도 1분. 적은 횟수로 맞힌 사람이 이기고, 같으면 더 빨리 낸 사람이 이겨요. 위쪽 버튼으로 상대 보드를 볼 수 있어요.</li>
    <li><b>대결 B</b>: 서로 문제를 내고 번갈아 풀어요. 더 적은 횟수로 맞히면 승리, 같은 라운드에 둘 다 맞히면 무승부.</li>
  </ul>
  <button class="cta" id="ovClose">닫기</button>`);
  $('ovClose').onclick = closeOv;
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
bindOpts('strictOpts', 'strict', v => v === '1');
bindOpts('triesOpts', 'tries', v => +v);
homeExtras(); demo();
$('pad').style.display = 'none';
setInterval(() => { if (!G) homeExtras(); }, 30000);


/* ================= 온라인 대결 (Supabase Realtime) ================= */
const SB_URL = 'https://jftjdzrhuxvqbxsnuxky.supabase.co';
const SB_KEY = 'sb_publishable_nvYsR8i-ONL2Mhdk9sbF-w_iziMiSvd';
const SB_SRC = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/dist/umd/supabase.js';
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const ON = { client: null, ch: null, code: null, host: false, id: Math.random().toString(36).slice(2, 10), name: '', at: 0, opp: null, settings: null, joinTimer: null };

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
const myName = () => (S.myName || $('n1').value || '').trim() || '나';

function goLobby(prefill = '', auto = false) {
  G = null; closeOv(); screen('lobby'); $('pad').style.display = 'none';
  lobbyChoose(prefill);
  if (auto && prefill) joinRoom(prefill);
}
function lobbyChoose(prefill = '', err = '') {
  $('lobbyBody').innerHTML = `
    <div class="sec"><h3>내 이름</h3><div class="names one"><input id="myName" maxlength="8" value="${esc(myName())}" aria-label="내 이름"></div></div>
    <button class="cta" id="mkRoom">방 만들기</button>
    <div class="sec"><h3>코드로 입장</h3>
      <div class="joinrow"><input id="codeIn" maxlength="4" autocomplete="off" autocapitalize="characters" placeholder="ABCD" value="${esc(prefill)}" aria-label="방 코드"><button class="ghost" id="joinBtn">입장</button></div>
    </div>
    ${err ? `<p class="err">${esc(err)}</p>` : ''}
    <p class="note">방을 만든 사람의 설정(${S.strict ? '엄격' : '자유'} · ${S.tries}번)으로 진행돼요. 둘이 동시에 풀고, 추측마다 1분 제한이 있어요.</p>`;
  const saveName = () => { S.myName = $('myName').value.trim(); saveS(); };
  $('myName').onchange = saveName;
  $('mkRoom').onclick = () => { saveName(); createRoom(); };
  $('joinBtn').onclick = () => { saveName(); const c = $('codeIn').value.trim().toUpperCase(); if (!/^[A-Z0-9]{4}$/.test(c)) { toast('4자리 코드를 입력하세요'); return; } joinRoom(c); };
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
  ON.code = code; ON.host = host; ON.name = myName(); ON.at = Date.now(); ON.opp = null;
  try { await loadSb(); } catch { lobbyChoose(code, '온라인 기능을 불러오지 못했어요. 인터넷 연결을 확인해 주세요'); return; }
  if (!ON.client) ON.client = window.supabase.createClient(SB_URL, SB_KEY);
  const ch = ON.client.channel(`sudle-${code}`, { config: { broadcast: { self: false, ack: true }, presence: { key: ON.id } } });
  ON.ch = ch;
  ch.on('broadcast', { event: 'm' }, ({ payload }) => onMsg(payload));
  ch.on('presence', { event: 'sync' }, () => onPresence(ch));
  ch.subscribe(async status => {
    if (ch !== ON.ch) return;
    if (status === 'SUBSCRIBED') {
      await ch.track({ name: ON.name, host: ON.host, at: ON.at, strict: S.strict, tries: S.tries });
    } else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') && !G) {
      leaveChannel(); lobbyChoose(code, '서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요');
    }
  });
}
function createRoom() {
  const code = newCode();
  ON.code = code; showHostWait();
  connect(code, true);
}
function joinRoom(code) {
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
  setTimeout(leaveChannel, 150);
  if (location.hash) history.replaceState(null, '', location.pathname);
  if (toLobby) goLobby(); else goHome();
}

function send(p) {
  if (!ON.ch) return;
  ON.ch.send({ type: 'broadcast', event: 'm', payload: { ...p, r: G ? G.round : 0, from: ON.id } }).catch?.(() => {});
}

function onPresence(ch) {
  if (ch !== ON.ch) return;
  const list = Object.entries(ch.presenceState()).map(([id, arr]) => ({ id, ...(arr[0] || {}) }));
  const others = list.filter(x => x.id !== ON.id);
  const hosts = others.filter(x => x.host);
  if (ON.host && hosts.length && !G) { createRoom(); return; } // 코드 충돌: 새 코드로
  const guests = list.filter(x => !x.host).sort((a, b) => (a.at - b.at) || (a.id < b.id ? -1 : 1));
  if (!ON.host && guests[0] && guests[0].id !== ON.id && !G) { leaveChannel(); lobbyChoose(ON.code, '방이 가득 찼어요'); return; }
  const opp = ON.host ? guests.find(x => x.id !== ON.id) : hosts[0];
  const had = ON.opp;
  if (opp) {
    ON.opp = { id: opp.id, name: opp.name || '상대' };
    if (!ON.host) ON.settings = { strict: !!opp.strict, tries: +opp.tries || 8 };
    if (!G || G.mode !== 'online') beginOnline();
    else if (!had || !G.oppOnline) { G.oppOnline = true; if (had) toast('상대가 다시 연결됐어요'); render(); sendState(); }
  } else {
    ON.opp = null;
    if (G && G.mode === 'online' && G.oppOnline) { G.oppOnline = false; toast('상대 연결이 끊겼어요. 다시 들어오면 이어서 해요'); render(); }
  }
}

/* ---------- 온라인: 동시 진행 + 1분 제한 ---------- */
const TURN_MS = 60000;
let tickTimer = null;

function freshOnline(round) {
  const me = ON.host ? 0 : 1;
  G = {
    mode: 'online', me, round, phase: 'setup', setupCur: '', mask: true, mySecret: null, myReady: false, oppReady: false,
    boards: [newBoard(null), newBoard(null)], turn: me, view: me, over: false, pending: null, oppOnline: true,
    cfg: ON.host ? { strict: S.strict, tries: S.tries } : ON.settings, winner: null, reason: '', cheat: false,
    rematch: [false, false], showing: false, viewAll: false,
    deadline: Date.now() + TURN_MS, startAt: 0
  };
  names = me === 0 ? [ON.name, ON.opp.name] : [ON.opp.name, ON.name];
  startTick();
}
function beginOnline() {
  clearTimeout(ON.joinTimer);
  freshOnline(1);
  goGame();
  toast(`${ON.opp.name}와 연결됐어요. 1분 안에 문제를 내세요`);
  sendState();
}
const OPP = () => 1 - G.me;
const isDone = b => b.solved || b.out;

/* 타이머 */
function startTick() {
  clearInterval(tickTimer);
  tickTimer = setInterval(tick, 250);
}
function tick() {
  if (!G || G.mode !== 'online' || G.over) { clearInterval(tickTimer); paintTimer(); return; }
  paintTimer();
  if (!G.deadline || Date.now() < G.deadline) return;
  if (G.phase === 'setup' && !G.myReady) {
    toast('시간이 지나 랜덤 수식으로 냈어요');
    onlineSecret(genAnswer());
  } else if (G.phase === 'play' && !G.pending && !isDone(G.boards[G.me])) {
    toast('시간 초과! 기회 1번이 사라졌어요');
    G.boards[G.me].cur = '';
    sendGuess('');
  }
}
function paintTimer() {
  const el = $('timer'); if (!el) return;
  const active = G && G.mode === 'online' && !G.over && G.deadline &&
    ((G.phase === 'setup' && !G.myReady) || (G.phase === 'play' && !G.pending && !isDone(G.boards[G.me])));
  if (!active) { el.style.visibility = 'hidden'; return; }
  const left = Math.max(0, G.deadline - Date.now());
  el.style.visibility = '';
  el.classList.toggle('low', left < 10000);
  el.querySelector('i').style.width = `${left / TURN_MS * 100}%`;
  el.querySelector('span').textContent = `${Math.ceil(left / 1000)}초`;
}

function onlineSecret(s) {
  G.mySecret = s; G.boards[OPP()].answer = s; G.myReady = true; G.setupCur = ''; G.deadline = null;
  send({ t: 'ready' });
  maybePlay(); render();
}
function maybePlay() {
  if (G.phase === 'setup' && G.myReady && G.oppReady) {
    G.phase = 'play'; G.startAt = Date.now(); G.deadline = G.startAt + TURN_MS; G.view = G.me;
    render(); toast('시작! 둘이 동시에 풀어요');
  }
}
function onlineGuess(s) {
  sendGuess(s);
}
function sendGuess(g) {
  const n = G.boards[G.me].rows.length, ms = Date.now() - G.startAt;
  G.pending = { g, ms }; G.deadline = null; G.boards[G.me].cur = g;
  send({ t: 'guess', n, g, ms });
  render();
  const retry = () => setTimeout(() => {
    if (G && G.mode === 'online' && G.pending && G.pending.g === g && G.boards[G.me].rows.length === n) {
      send({ t: 'guess', n, g, ms }); retry();
    }
  }, 4000);
  retry();
}
function addRow(b, g, c, p, ms) {
  b.rows.push({ g, c, p, ms, skip: g === '' }); b.anim = b.rows.length - 1;
  if (c.every(x => x === 'g')) { b.solved = true; b.solvedMs = ms; }
  else if (b.rows.length >= T()) b.out = true;
}
function onGuess(n, g, ms) {
  if (G.phase !== 'play' || !G.mySecret || typeof g !== 'string' || (g !== '' && [...g].length !== LEN)) return;
  const ob = G.boards[OPP()];
  if (n < ob.rows.length) { send({ t: 'result', n, c: ob.rows[n].c }); return; }
  if (n !== ob.rows.length || isDone(ob)) return;
  const c = g === '' ? Array(LEN).fill('r') : score(g, G.mySecret);
  addRow(ob, g, c, OPP(), +ms || 0);
  send({ t: 'result', n, c });
  if (ob.solved && G.view === G.me) toast(`${names[OPP()]}가 ${ob.rows.length}번 만에 맞혔어요!`);
  render(); decide();
}
function onResult(n, c) {
  const b = G.boards[G.me];
  if (!G.pending || n !== b.rows.length || !Array.isArray(c)) return;
  const { g, ms } = G.pending;
  G.pending = null; b.cur = '';
  addRow(b, g, c, G.me, ms);
  G.deadline = isDone(b) ? null : Date.now() + TURN_MS;
  if (isDone(b) && !G.over) setTimeout(() => { if (G && !G.over && decideResult() == null) toast(b.solved ? '정답! 상대 결과를 기다리는 중이에요' : '기회를 모두 썼어요. 상대 결과를 기다리는 중이에요'); }, 900);
  render(); decide();
}

/* 승패: 적은 횟수 우선, 같으면 먼저 낸 사람 */
function decideResult() {
  const [a, b] = G.boards;
  if (a.solved && b.solved) {
    if (a.rows.length !== b.rows.length) return { w: a.rows.length < b.rows.length ? 0 : 1, why: 'count' };
    if (a.solvedMs !== b.solvedMs) return { w: a.solvedMs < b.solvedMs ? 0 : 1, why: 'time' };
    return { w: 'draw' };
  }
  if (a.solved && (b.out || b.rows.length >= a.rows.length)) return { w: 0, why: b.solved ? 'count' : b.out ? 'out' : 'count' };
  if (b.solved && (a.out || a.rows.length >= b.rows.length)) return { w: 1, why: a.out ? 'out' : 'count' };
  if (a.out && b.out) return { w: 'draw' };
  return null;
}
function decide() {
  if (G.over) return;
  const r = decideResult(); if (!r) return;
  G.winner = r.w; G.reason = r.why || '';
  setTimeout(() => { if (G && G.mode === 'online' && !G.over) finishOnline(); }, 800);
}

function sendState() {
  if (!G || G.mode !== 'online') return;
  const mine = G.boards[G.me].rows.map(r => ({ g: r.g, ms: r.ms }));
  send({ t: 'state', ready: G.myReady, guesses: G.pending ? [...mine, G.pending] : mine, results: G.boards[OPP()].rows.map(r => r.c), s: G.over ? G.mySecret : undefined });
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
      (p.results || []).forEach((c, i) => onResult(i, c));
      (p.guesses || []).forEach((x, i) => onGuess(i, x.g, x.ms));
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
const secs = ms => `${Math.round(ms / 1000)}초`;
function showOnlineResult() {
  if (!G || G.mode !== 'online') return;
  G.showing = true;
  const me = G.me, op = OPP(), mb = G.boards[me], obd = G.boards[op], w = G.winner;
  const title = w === 'draw' ? '무승부' : w === me ? '승리!' : '패배';
  let sub;
  if (w === 'draw') sub = mb.solved ? `둘 다 ${mb.rows.length}번 만에, 같은 시간에 맞혔어요.` : '둘 다 기회를 모두 썼어요.';
  else {
    const wb = G.boards[w], who = w === me ? '내가' : `${esc(names[op])}가`;
    sub = `${who} ${wb.rows.length}번 만에 맞혔어요` + (G.reason === 'time' ? ` · 같은 횟수지만 ${secs(wb.solvedMs)}로 더 빨랐어요.` : '.');
  }
  const theirs = mb.answer ? `<div class="board">${ansRow(mb.answer)}</div>` : '<p class="wait"><i></i>상대 정답을 받는 중</p>';
  const waitingRematch = G.rematch[me] && !G.rematch[op];
  openOv(`<h2>${title}</h2><p>${sub}</p>
    <div class="cap">${esc(names[op])}가 낸 문제 · 내 기록 ${mb.solved ? `${mb.rows.length}번, ${secs(mb.solvedMs)}` : `${mb.rows.length}번 시도, 못 맞힘`}</div>${theirs}
    <div class="cap">내가 낸 문제 · ${esc(names[op])} 기록 ${obd.solved ? `${obd.rows.length}번, ${secs(obd.solvedMs)}` : `${obd.rows.length}번 시도, 못 맞힘`}</div><div class="board">${ansRow(G.mySecret)}</div>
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
    closeOv(); freshOnline(G.round + 1); render(); toast('새 판 시작! 1분 안에 문제를 내세요');
  } else if (G.showing) showOnlineResult();
}

function renderOnline(st, tn, bd, tl) {
  const me = G.me, op = OPP(), play = G.phase === 'play';
  const pill = i => {
    const x = G.boards[i], on = play && G.view === i;
    const mark = x.solved ? ' ✓' : x.out ? ' ✕' : '';
    return `<button class="pill${on ? ' on' : ''}" data-view="${i}" style="color:${on ? PC[i] : 'inherit'}"><span class="d" style="background:${PC[i]}"></span>${i === me ? '내 보드' : esc(names[i])}${play ? ` ${x.rows.length}/${T()}${mark}` : ''}</button>`;
  };
  st.innerHTML = pill(me) + pill(op) + (G.oppOnline ? '' : '<span class="pill" style="color:#ff8a80">상대 연결 끊김</span>');
  st.querySelectorAll('[data-view]').forEach(b => b.onclick = () => { if (G.phase === 'play') { G.view = +b.dataset.view; render(); } });
  tl.innerHTML = '';
  if (G.phase === 'setup') {
    if (!G.myReady) {
      tn.textContent = `${names[op]}에게 낼 수식을 입력하세요`;
      bd.innerHTML = rowHtml(G.setupCur, null, { cur: true, mask: G.mask }) + `<p class="note" style="margin-top:10px">성립하는 수식만 낼 수 있어요 · ${STRICT() ? '엄격' : '자유'} · ${T()}번 · 추측마다 1분</p>`;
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
  const v = G.view, b = G.boards[v], mine = v === me;
  if (G.over) tn.textContent = mine ? '내 추측' : `${names[op]}의 추측`;
  else if (mine) tn.innerHTML = G.pending ? '<span class="wait"><i></i>판정 기다리는 중</span>'
    : isDone(b) ? '<span class="wait"><i></i>상대 결과를 기다리는 중</span>'
    : `<span style="color:${PC[me]}">내 보드</span> · ${esc(names[op])}의 문제`;
  else tn.innerHTML = `<span style="color:${PC[op]}">${esc(names[op])}</span>의 보드 · 내 문제를 푸는 중`;
  bd.innerHTML = boardHtml(b, mine && !G.over && !isDone(b), false).replace(/<div class="t r( rev)?"( style="[^"]*")?><\/div>/g, '<div class="t r$1"$2>·</div>');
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
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
}
