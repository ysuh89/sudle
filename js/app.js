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

const T = () => G && G.mode === 'daily' ? DAILY_TRIES : S.tries;
const STRICT = () => G && G.mode === 'daily' ? true : S.strict;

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
  $('nameSec').style.display = S.mode === 'solo' || daily ? 'none' : '';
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
function goGame() {
  $('home').classList.remove('on'); $('game').classList.add('on');
  $('pad').style.display = ''; render();
}
function goHome() {
  G = null; closeOv();
  $('game').classList.remove('on'); $('home').classList.add('on');
  $('pad').style.display = 'none'; homeExtras();
}

/* ---------- 입력 ---------- */
function board() { return G.mode === 'versus' ? G.boards[G.turn] : G.boards[0]; }
function curGet() { return G.phase === 'setup' ? G.setupCur : board().cur; }
function curSet(v) { if (G.phase === 'setup') G.setupCur = v; else board().cur = v; }

function press(k) {
  if (!G || G.over || $('ov').classList.contains('on')) return;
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
  if (!G || G.over || G.mode === 'daily') return goHome();
  if (Date.now() - homeArmed < 2500) return goHome();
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

if ('serviceWorker' in navigator && /github\.io$|^localhost$/.test(location.hostname)) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
}
