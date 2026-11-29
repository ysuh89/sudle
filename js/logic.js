const LEN = 9;
const OPS = ['+', '-', '×', '÷', '^'];
const CHARS = '0123456789+-×÷^=';
const LIMIT = 10n ** 15n;

const gcd = (a, b) => { a = a < 0n ? -a : a; while (b) [a, b] = [b, a % b]; return a || 1n; };
function fr(n, d = 1n) {
  if (d === 0n) throw 'div0';
  if (d < 0n) { n = -n; d = -d; }
  const g = gcd(n, d); n /= g; d /= g;
  if ((n < 0n ? -n : n) > LIMIT || d > LIMIT) throw 'big';
  return { n, d };
}
const fAdd = (a, b) => fr(a.n * b.d + b.n * a.d, a.d * b.d);
const fSub = (a, b) => fr(a.n * b.d - b.n * a.d, a.d * b.d);
const fMul = (a, b) => fr(a.n * b.n, a.d * b.d);
const fDiv = (a, b) => { if (b.n === 0n) throw 'div0'; return fr(a.n * b.d, a.d * b.n); };
function fPow(a, e) {
  if (e.d !== 1n || e.n < 0n) throw 'pow';
  if (a.n === 0n && e.n === 0n) throw 'pow';
  const absN = a.n < 0n ? -a.n : a.n;
  if ((absN > 1n || a.d > 1n) && e.n > 60n) throw 'big';
  let r = fr(1n);
  for (let i = 0n; i < e.n; i++) r = fMul(r, a);
  return r;
}

function tokenize(s) {
  const t = [];
  let num = '';
  for (const c of s) {
    if (c >= '0' && c <= '9') num += c;
    else {
      if (num) { t.push(num); num = ''; }
      if (!OPS.includes(c)) throw 'char';
      t.push(c);
    }
  }
  if (num) t.push(num);
  return t;
}

function evalSide(s) {
  const t = tokenize(s);
  if (!t.length) throw 'empty';
  t.forEach((x, i) => {
    const isNum = !OPS.includes(x);
    if (isNum !== (i % 2 === 0)) throw 'syntax';
    if (isNum && x.length > 1 && x[0] === '0') throw 'lead0';
  });
  if (t.length % 2 === 0) throw 'syntax';
  let i = 0;
  const num = () => fr(BigInt(t[i++]));
  const pow = () => { const b = num(); if (t[i] === '^') { i++; return fPow(b, pow()); } return b; };
  const term = () => {
    let v = pow();
    while (t[i] === '×' || t[i] === '÷') { const o = t[i++]; const r = pow(); v = o === '×' ? fMul(v, r) : fDiv(v, r); }
    return v;
  };
  let v = term();
  while (t[i] === '+' || t[i] === '-') { const o = t[i++]; const r = term(); v = o === '+' ? fAdd(v, r) : fSub(v, r); }
  return v;
}

const REASONS = {
  len: '9칸을 모두 채워주세요',
  eq: '등호(=)는 정확히 하나 있어야 해요',
  syntax: '숫자와 기호 배치가 올바르지 않아요',
  lead0: '0으로 시작하는 여러 자리 숫자는 쓸 수 없어요',
  div0: '0으로 나눌 수 없어요',
  pow: '계산할 수 없는 지수예요',
  big: '숫자가 너무 커요',
  empty: '등호 양쪽에 식이 있어야 해요',
  char: '쓸 수 없는 문자가 있어요',
  false: '수식이 성립하지 않아요'
};

function checkEquation(s) {
  if ([...s].length !== LEN) return { ok: false, reason: REASONS.len };
  const parts = s.split('=');
  if (parts.length !== 2) return { ok: false, reason: REASONS.eq };
  try {
    const a = evalSide(parts[0]), b = evalSide(parts[1]);
    if (a.n !== b.n || a.d !== b.d) return { ok: false, reason: REASONS.false };
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: REASONS[e] || REASONS.syntax };
  }
}

function score(guess, answer) {
  const g = [...guess], a = [...answer];
  const res = Array(LEN).fill('r');
  const left = {};
  for (let i = 0; i < LEN; i++) {
    if (g[i] === a[i]) res[i] = 'g';
    else left[a[i]] = (left[a[i]] || 0) + 1;
  }
  for (let i = 0; i < LEN; i++) {
    if (res[i] === 'g') continue;
    if (left[g[i]] > 0) { res[i] = 'y'; left[g[i]]--; }
  }
  return res;
}

let RNG = Math.random;
const rnd = n => Math.floor(RNG() * n);
const pick = a => a[rnd(a.length)];
const OP_BAG = ['+', '+', '+', '-', '-', '-', '×', '×', '×', '÷', '÷', '^'];

function randExpr(L, minNums = 2, bag = OP_BAG, legacy = false) {
  for (let t = 0; t < 100; t++) {
    const maxK = Math.floor((L + 1) / 2);
    const minK = Math.max(minNums, Math.ceil((L + 1) / 4));
    if (minK > maxK) return null;
    const k = minK + rnd(maxK - minK + 1);
    let digits = L - (k - 1);
    if (digits < k || digits > k * 3) continue;
    const lens = Array(k).fill(1);
    digits -= k;
    while (digits > 0) { const j = rnd(k); if (lens[j] < 3) { lens[j]++; digits--; } }
    const nums = lens.map(l => {
      if (l === 1) return String(RNG() < 0.1 ? 0 : 1 + rnd(9));
      let s = String(1 + rnd(9));
      for (let i = 1; i < l; i++) s += rnd(10);
      return s;
    });
    let s = nums[0];
    for (let i = 1; i < k; i++) {
      let op = pick(bag);
      if (legacy) {
        if (op === '^' && (nums[i].length > 1 || s.endsWith('^'))) op = pick(['+', '-', '×']);
        s += op + nums[i]; continue;
      }
      if (op === '^') {
        // 지수는 한 자리 밑 + 작은 지수(2~3) 위주로 만들어 길이에 맞게
        const prev = s.match(/(\d+)$/)[1];
        if (prev.length > 1 || s.endsWith('^') || /\^\d+$/.test(s)) op = pick(['+', '-', '×']);
        else { s += '^' + (nums[i].length === 1 ? String(2 + rnd(2)) : nums[i]); continue; }
      }
      if (op === '÷') {
        // 나누어떨어지게: 앞 숫자의 약수 중 하나로 나누기
        const prev = +s.match(/(\d+)$/)[1];
        const divs = [];
        for (let d = 2; d < 1000; d++) if (prev % d === 0 && d !== prev && String(d).length === nums[i].length) divs.push(d);
        if (divs.length) { s += '÷' + pick(divs); continue; }
      }
      s += op + nums[i];
    }
    return s;
  }
  return null;
}

function isInt(v) { return v.d === 1n; }

// ver 1: 예전 방식, ver 2: 연산자 고르게, ver 3: + 등호 양쪽을 50% 확률로 뒤집어 좌우 균형
function genAnswer(ver = 3) {
  const s = genCore(ver === 1);
  if (ver >= 3 && RNG() < 0.5) { const [l, r] = s.split('='); return `${r}=${l}`; }
  return s;
}

// 너무 뻔한 수식 거르기: 단독 0, ×1 ÷1 ^1 1^ 같은 항등 연산
function nice(s) {
  const t = tokenize(s.replace('=', '+'));
  for (let i = 0; i < t.length; i += 2) {
    if (t[i] === '0') return false;
    if (t[i] === '1' && ['×', '÷', '^'].some(o => t[i - 1] === o || t[i + 1] === o)) return false;
  }
  return true;
}

// 매 문제마다 꼭 들어갈 연산자를 하나 뽑아서 연산자가 고르게 나오게
const TARGET_BAG = ['+', '+', '-', '-', '×', '×', '×', '÷', '÷', '÷', '^', '^'];
// legacy: 2026-11-29(#1) 오늘의 문제를 그대로 유지하기 위한 예전 생성 방식
function genCore(legacy) {
  const target = legacy ? null : pick(TARGET_BAG);
  const bag = legacy ? OP_BAG : [...OP_BAG, target, target, target, target];
  for (let tries = 0; tries < 100000; tries++) {
    const want = !legacy && tries < 60000 ? target : null;
    if (RNG() < 0.7) {
      const n = pick([1, 2, 2, 3, 3]);
      const e = randExpr(LEN - 1 - n, 2, bag, legacy);
      if (!e) continue;
      let v;
      try { v = evalSide(e); } catch { continue; }
      if (!isInt(v) || v.n < 0n || String(v.n).length !== n) continue;
      const s = RNG() < 0.25 ? `${v.n}=${e}` : `${e}=${v.n}`;
      if ((!want || s.includes(want)) && nice(s) && checkEquation(s).ok) return s;
    } else {
      const a = pick([3, 4, 5]);
      const e1 = randExpr(a, 2, bag, legacy);
      if (!e1) continue;
      let v1;
      try { v1 = evalSide(e1); } catch { continue; }
      for (let j = 0; j < 400; j++) {
        const e2 = randExpr(LEN - 1 - a, 2, bag, legacy);
        if (!e2 || e2 === e1) continue;
        try {
          const v2 = evalSide(e2);
          if (v1.n === v2.n && v1.d === v2.d) {
            const s = `${e1}=${e2}`;
            if ((!want || s.includes(want)) && nice(s) && checkEquation(s).ok) return s;
          }
        } catch {}
      }
    }
  }
  return '12×3+4=40';
}

// 시드 기반 난수 (오늘의 문제용). 생성 로직을 바꾸면 이후 날짜의 문제도 바뀌니 주의.
function mulberry32(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function hashStr(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function genSeeded(seedStr) {
  const old = RNG; RNG = mulberry32(hashStr('sudle:' + seedStr));
  // 날짜별 생성 버전: 이미 나간 날의 문제가 바뀌지 않게 고정
  const ver = seedStr < '2026-11-30' ? 1 : seedStr < '2026-12-01' ? 2 : 3;
  try { return genAnswer(ver); } finally { RNG = old; }
}

if (typeof module !== 'undefined') module.exports = { checkEquation, score, genAnswer, genSeeded, evalSide };
