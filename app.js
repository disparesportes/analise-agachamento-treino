// Protótipo de análise de agachamento livre.
// Detecção de pose: MediaPipe Pose Landmarker (arquivos em ./vendor).
// Regras, faixas e pesos: especificação "Modelo completo: agachamento livre".
import { FilesetResolver, PoseLandmarker } from './vendor/vision_bundle.js';

{
const app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r1 = n => Math.round(n * 10) / 10;
const r0 = n => Math.round(n);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const STEP = 1 / 15;          // 15 quadros analisados por segundo
const MAXDUR = 30;            // até 30 s por gravação

// Pontos guardados (índices do MediaPipe) e sua posição no vetor compacto
const KEEP = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
const P = { nose: 0, lsh: 1, rsh: 2, lel: 3, rel: 4, lwr: 5, rwr: 6, lhip: 7, rhip: 8, lkn: 9, rkn: 10, lank: 11, rank: 12, lhe: 13, rhe: 14, lft: 15, rft: 16 };
const PNAME = ['nariz', 'ombro E', 'ombro D', 'cotovelo E', 'cotovelo D', 'punho E', 'punho D', 'quadril E', 'quadril D', 'joelho E', 'joelho D', 'tornozelo E', 'tornozelo D', 'calcanhar E', 'calcanhar D', 'ponta do pé E', 'ponta do pé D'];

const OBJ = {
  nenhum: { nome: 'Sem objetivo informado' },
  gluteo: { nome: 'Ênfase em glúteo máximo e adutores', min: 130, txt: 'completa, cerca de 140° de flexão de joelho' },
  quadriceps: { nome: 'Ênfase em quadríceps', min: 90, txt: 'a partir de 90° de flexão de joelho' },
  forca: { nome: 'Força máxima no agachamento', txt: 'quadril abaixo do topo do joelho' },
  dor: { nome: 'Dor no joelho ou fase de adaptação', txt: 'parcial, até onde não há dor (avaliada pelo professor)' }
};

// Critérios da especificação. g = limite do verde, y = limite do amarelo
const CRIT = [
  { id: 1, nome: 'Amplitude sem compensação em relação ao objetivo', vista: 'lateral', peso: 20 },
  { id: 2, nome: 'Tronco em relação à tíbia', vista: 'lateral', peso: 15, g: 10, y: 20, un: '°' },
  { id: 3, nome: 'Barra sobre o meio do pé', vista: 'lateral', peso: 15, g: 5, y: 10, un: 'cm' },
  { id: 4, nome: 'Retroversão da pelve no fundo', vista: 'lateral', peso: 10, g: 10, y: 20, un: '°', baixa: true },
  { id: 5, nome: 'Calcanhar no chão', vista: 'lateral', peso: 10, g: 1, y: 2, un: 'cm' },
  { id: 6, nome: 'Alinhamento do joelho (valgo)', vista: 'frontal', peso: 20, g: 1.5, y: 3.5, un: 'cm' },
  { id: 7, nome: 'Simetria do quadril', vista: 'frontal', peso: 10, g: 2, y: 4, un: 'cm' }
];
const CR = Object.fromEntries(CRIT.map(c => [c.id, c]));

// Textos do relatório (base de regras curada pelo professor)
const SIMPLES = {
  1: 'Sua amplitude sem compensar ainda está abaixo do ideal para o objetivo do treino.',
  2: 'Seu tronco inclina mais à frente do que o ideal.',
  3: 'O peso está saindo do meio do pé durante a descida.',
  4: 'No fundo do agachamento, sua pelve tende a encaixar para baixo.',
  5: 'Seu calcanhar sai do chão em algum momento.',
  6: 'Seus joelhos tendem a ir para dentro.',
  7: 'Seu quadril desloca para um dos lados.'
};
const MUSC = {
  1: 'glúteo máximo, quadríceps, adutores; tríceps sural (mobilidade de tornozelo)',
  2: 'quadríceps, eretores da espinha, sóleo e gastrocnêmio',
  3: 'core (reto abdominal, oblíquos), eretores da espinha',
  4: 'core, isquiotibiais, mobilidade de quadril',
  5: 'sóleo e gastrocnêmio (dorsiflexão do tornozelo)',
  6: 'glúteo médio, glúteo máximo, rotadores externos do quadril',
  7: 'glúteo médio, quadrado lombar, diferença de força entre os lados'
};
const HIP = {
  1: { hip: ['Dorsiflexão do tornozelo limitada', 'Força ou controle insuficientes para a amplitude', 'Mobilidade de quadril limitada ou fator estrutural'],
       teste: ['Calço de 2 a 3 cm sob o calcanhar: se a amplitude aumenta, a limitação é do tornozelo (confirmar com teste joelho na parede)', 'Agachar segurando um apoio (TRX ou suporte): se a amplitude aumenta, é força ou controle', 'Recuo em quatro apoios (rockback): se o quadril também trava sem carga, é mobilidade de quadril ou estrutural'],
       estr: ['Tornozelo: mobilidade de tornozelo e calço temporário', 'Força: agachamento assistido, agachamento no banco baixando a altura aos poucos, goblet squat', 'Quadril: mobilidade de quadril e amplitude limitada até o ponto sem compensação', 'Nenhum teste muda a amplitude ou há dor: considerar fisioterapeuta'] },
  2: { hip: ['Dorsiflexão limitada', 'Quadríceps fraco para a carga', 'Carga excessiva'],
       teste: ['Agachar com calço no calcanhar: se melhora, a limitação é do tornozelo', 'Teste joelho na parede'],
       estr: ['Calço temporário', 'Goblet ou front squat', 'Agachamento com pausa e cadência controlada', 'Mobilidade de tornozelo', 'Reduzir carga'] },
  3: { hip: ['Peso deslocado para a frente', 'Tronco inclinado', 'Perda de tensão no core'],
       teste: ['Ver tronco/tíbia e calcanhar na mesma repetição'],
       estr: ['Dica "barra sobre o meio do pé"', 'Agachamento com pausa', 'Reforço de core'] },
  4: { hip: ['Profundidade além da mobilidade atual de quadril', 'Déficit de controle lombopélvico', 'Fator estrutural do quadril'],
       teste: ['Recuo em quatro apoios (rockback): se retroverte também, a limitação é de mobilidade ou estrutural'],
       estr: ['Limitar a profundidade ao ponto antes da retroversão', 'Agachamento no banco (box squat)', 'Mobilidade de quadril', 'Reforço de core'] },
  5: { hip: ['Dorsiflexão limitada', 'Peso deslocado para a frente'],
       teste: ['Teste joelho na parede'],
       estr: ['Mobilidade de tornozelo', 'Dica "peso no meio do pé"', 'Calço temporário'] },
  6: { hip: ['Fraqueza de abdutores e rotadores externos do quadril', 'Dorsiflexão limitada', 'Déficit de controle motor'],
       teste: ['Teste joelho na parede (dorsiflexão)', 'Agachamento com miniband nos joelhos'],
       estr: ['Agachamento com miniband', 'Goblet squat', 'Step-down', 'Abdução de quadril', 'Dica "joelhos na direção dos pés"'] },
  7: { hip: ['Assimetria de força ou mobilidade entre os lados', 'Dor evitada'],
       teste: ['Búlgaro comparando os lados', 'Dorsiflexão e mobilidade de quadril dos dois lados'],
       estr: ['Trabalho unilateral começando pelo lado mais fraco', 'Reduzir carga', 'Checar dor'] }
};

const GUIA = {
  lateral: ['Celular em pé (vertical), apoiado, na altura do quadril', 'Aluno de lado para a câmera, corpo inteiro no quadro, com os pés aparecendo', 'Corpo ocupando de 60% a 80% da altura da imagem', 'Sem outra pessoa ou espelho no fundo, sem janela atrás', 'Roupa justa; de 3 a 6 repetições'],
  frontal: ['Celular em pé, apoiado, na altura do quadril', 'Aluno de frente para a câmera, corpo inteiro no quadro', 'Corpo ocupando de 60% a 80% da altura da imagem', 'Sem outra pessoa ou espelho no fundo, sem janela atrás', 'Roupa justa; de 3 a 6 repetições']
};

// ---------- estado ----------
const S = {
  cap: { ready: false },
  mode: 'prof',          // 'prof' | 'aluno'
  view: 'home',
  analises: {},          // id -> documento
  sess: {},              // id -> { lateral: {url}, frontal: {url} } vídeos desta sessão
  cur: null, tab: 'video', rep: 0,
  draft: null            // nova gravação em andamento
};
try { const p = JSON.parse(localStorage.getItem('agach-perfil') || 'null'); if (p) S.perfil = p; } catch (e) {}
S.perfil ??= { nome: '', altura: '' };
try { if (localStorage.getItem('agach-modo') === 'aluno') S.mode = 'aluno'; } catch (e) {}

// ---------- motor de pose ----------
let engineP = null, tsBase = 0;
function engine() {
  engineP ??= (async () => {
    const base = new URL('./vendor', location.href).href;
    const fs = await FilesetResolver.forVisionTasks(base);
    const opts = d => ({ baseOptions: { modelAssetPath: base + '/pose_landmarker_full.task', delegate: d }, runningMode: 'VIDEO', numPoses: 2, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
    try { return await PoseLandmarker.createFromOptions(fs, opts('GPU')); }
    catch (e) { return await PoseLandmarker.createFromOptions(fs, opts('CPU')); }
  })();
  engineP.catch(() => { engineP = null; });
  return engineP;
}
const wait = (el, ev, ms = 4000) => new Promise((res, rej) => {
  const t = setTimeout(() => { el.removeEventListener(ev, ok); res(false); }, ms);
  function ok() { clearTimeout(t); res(true); }
  el.addEventListener(ev, ok, { once: true });
});

async function processVideo(file, onProg) {
  onProg(0, 'Carregando o detector de pose…');
  const lm = await engine();
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  const okLoad = await new Promise(res => { const to = setTimeout(() => res(v.readyState >= 1), 15000); v.onloadeddata = () => { clearTimeout(to); res(true); }; v.onerror = () => { clearTimeout(to); res(false); }; });
  if (!okLoad) throw new Error('Não foi possível abrir este vídeo neste navegador.');
  try { await v.play(); } catch (e) {}
  v.pause();
  let dur = v.duration;
  if (!isFinite(dur)) { v.currentTime = 1e6; await wait(v, 'seeked'); dur = v.duration; v.currentTime = 0; await wait(v, 'seeked'); }
  dur = Math.min(dur || 0, MAXDUR);
  if (!(dur > 1)) throw new Error('O vídeo é curto demais.');
  const W = v.videoWidth, H = v.videoHeight;
  const pw = 64, ph = Math.max(16, Math.round(64 * H / W));
  const pc = Object.assign(document.createElement('canvas'), { width: pw, height: ph }).getContext('2d', { willReadFrequently: true });
  const frames = [], light = [], shake = [];
  let prev = null, prevCorners = null;
  const N = Math.floor(dur / STEP);
  for (let i = 0; i <= N; i++) {
    const t = i * STEP;
    v.currentTime = t;
    await wait(v, 'seeked', 3000);
    const res = lm.detectForVideo(v, tsBase + Math.round(t * 1000));
    const poses = res.landmarks || [];
    let pick = null;
    if (poses.length) {
      const score = q => { const cx = (q[23].x + q[24].x) / 2, cy = (q[23].y + q[24].y) / 2; return prev ? -Math.hypot(cx - prev[0], cy - prev[1]) : (Math.max(...q.map(a => a.y)) - Math.min(...q.map(a => a.y))); };
      pick = poses.reduce((a, b) => score(b) > score(a) ? b : a);
      prev = [(pick[23].x + pick[24].x) / 2, (pick[23].y + pick[24].y) / 2];
    }
    frames.push({ t: r1(t * 100) / 100, n: poses.length, p: pick ? KEEP.flatMap(k => [Math.round(pick[k].x * 1e4) / 1e4, Math.round(pick[k].y * 1e4) / 1e4, Math.round((pick[k].visibility ?? 0) * 10) / 10]) : null });
    if (i % 5 === 0) {
      pc.drawImage(v, 0, 0, pw, ph);
      const d = pc.getImageData(0, 0, pw, ph).data;
      const lum = (x, y) => { const o = (y * pw + x) * 4; return 0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2]; };
      let all = 0, inS = 0, inN = 0, outS = 0, outN = 0;
      let bx0 = 1, bx1 = 0, by0 = 1, by1 = 0;
      if (pick) for (const a of pick) { bx0 = Math.min(bx0, a.x); bx1 = Math.max(bx1, a.x); by0 = Math.min(by0, a.y); by1 = Math.max(by1, a.y); }
      for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
        const l = lum(x, y); all += l;
        const nx = x / pw, ny = y / ph;
        if (pick && nx >= bx0 && nx <= bx1 && ny >= by0 && ny <= by1) { inS += l; inN++; } else { outS += l; outN++; }
      }
      light.push({ all: all / (pw * ph), inn: inN ? inS / inN : null, out: outN ? outS / outN : null });
      const cs = 6, corners = [];
      for (const [x0, y0] of [[0, 0], [pw - cs, 0], [0, ph - cs], [pw - cs, ph - cs]]) { let s = 0; for (let y = y0; y < y0 + cs; y++) for (let x = x0; x < x0 + cs; x++) s += lum(x, y); corners.push(s / (cs * cs)); }
      if (prevCorners) shake.push(corners.reduce((s, c, k) => s + Math.abs(c - prevCorners[k]), 0) / 4);
      prevCorners = corners;
    }
    if (i % 3 === 0) { onProg(i / N, `Analisando quadro ${i} de ${N}…`); await new Promise(r => setTimeout(r, 0)); }
  }
  tsBase += Math.round(dur * 1000) + 1000;
  return { w: W, h: H, dur: r1(dur), frames, light, shake, url, size: file.size, type: file.type };
}

// ---------- sinais ----------
function interp(a) {
  const out = a.slice(); let last = -1;
  for (let i = 0; i < out.length; i++) {
    if (Number.isFinite(out[i])) {
      if (last === -1) for (let k = 0; k < i; k++) out[k] = out[i];
      else for (let k = last + 1; k < i; k++) out[k] = out[last] + (out[i] - out[last]) * (k - last) / (i - last);
      last = i;
    }
  }
  if (last === -1) return out.fill(0);
  for (let k = last + 1; k < out.length; k++) out[k] = out[last];
  return out;
}
function smooth(a) {
  const m = a.map((_, i) => { const w = a.slice(Math.max(0, i - 2), i + 3).sort((x, y) => x - y); return w[w.length >> 1]; });
  return m.map((_, i) => { const w = m.slice(Math.max(0, i - 1), i + 2); return w.reduce((s, x) => s + x, 0) / w.length; });
}
const med = a => { const b = a.filter(Number.isFinite).sort((x, y) => x - y); return b.length ? b[b.length >> 1] : NaN; };

function track(view) {
  const F = view.frames, T = {};
  for (let k = 0; k < KEEP.length; k++) {
    T[k] = {
      x: smooth(interp(F.map(f => f.p ? f.p[k * 3] * view.w : NaN))),
      y: smooth(interp(F.map(f => f.p ? f.p[k * 3 + 1] * view.h : NaN))),
      v: F.map(f => f.p ? f.p[k * 3 + 2] : 0)
    };
  }
  return T;
}
const pt = (T, k, i) => [T[k].x[i], T[k].y[i]];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function angAt(a, b, c) {
  const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
  const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) || 1);
  return Math.acos(clamp(cos, -1, 1)) * 180 / Math.PI;
}
const incl = (lo, hi) => Math.atan2(Math.abs(hi[0] - lo[0]), lo[1] - hi[1]) * 180 / Math.PI;

function findReps(y, hgt) {
  const mn = Math.min(...y), mx = Math.max(...y), rg = mx - mn;
  if (!(rg > 0.08 * hgt)) return [];
  const hi = mn + 0.5 * rg, lo = mn + 0.2 * rg, reps = [];
  let st = 0, s = 0, lastLow = 0;
  for (let i = 0; i < y.length; i++) {
    if (st === 0) { if (y[i] < lo) lastLow = i; if (y[i] > hi) { st = 1; s = lastLow; } }
    else if (y[i] < lo) {
      let b = s; for (let k = s; k <= i; k++) if (y[k] > y[b]) b = k;
      reps.push({ s, b, e: i }); st = 0; lastLow = i;
    }
  }
  return reps;
}

function zone(val, g, y) { return val <= g ? 0 : val <= y ? 1 : 2; }
function zscore(val, g, y) {
  if (val <= g) return g > 0 ? 100 - 10 * (val / g) : 100;
  if (val <= y) return 89 - 29 * ((val - g) / (y - g));
  return Math.max(0, 59 - 59 * ((val - y) / Math.max(y, 1)));
}
const crit = (id, val, g, y, extra = {}) => ({ id, val: r1(val), zone: zone(val, g, y), score: r0(zscore(val, g, y)), g, y, ...extra });

// ---------- checklist ----------
function checklist(view, expected) {
  const F = view.frames, n = F.length, det = F.filter(f => f.p);
  const items = [];
  const add = (nome, st, msg) => items.push({ nome, st, msg });
  const dr = det.length / n;
  add('Aluno detectado', dr > 0.9 ? 'ok' : dr > 0.6 ? 'aviso' : 'falha', `${r0(dr * 100)}% dos quadros`);
  const vis = f => k => f.p[k * 3 + 2];
  const fullOk = det.filter(f => { const v = vis(f); return v(P.nose) > 0.5 && Math.max(v(P.lhe), v(P.rhe), v(P.lft), v(P.rft)) > 0.5 && f.p.filter((_, i) => i % 3 === 1).every(y => y > 0.005 && y < 0.995); }).length / (det.length || 1);
  add('Corpo inteiro visível', fullOk > 0.9 ? 'ok' : fullOk > 0.7 ? 'aviso' : 'falha', fullOk > 0.9 ? 'cabeça e pés aparecem' : 'cabeça ou pés saem do quadro em parte do vídeo');
  const multi = F.filter(f => f.n > 1).length / n;
  add('Uma pessoa só', multi < 0.1 ? 'ok' : 'aviso', multi < 0.1 ? 'nenhuma outra pessoa ou reflexo' : `outra pessoa ou reflexo em ${r0(multi * 100)}% dos quadros; o app seguiu a pessoa maior`);
  const ratios = det.map(f => { const x = k => f.p[k * 3] * view.w, y = k => f.p[k * 3 + 1] * view.h; const tor = Math.hypot((x(P.lsh) + x(P.rsh)) / 2 - (x(P.lhip) + x(P.rhip)) / 2, (y(P.lsh) + y(P.rsh)) / 2 - (y(P.lhip) + y(P.rhip)) / 2); return Math.abs(x(P.lsh) - x(P.rsh)) / (tor || 1); });
  const rt = med(ratios), got = rt < 0.3 ? 'lateral' : rt > 0.45 ? 'frontal' : 'diagonal';
  add('Ângulo da câmera', got === expected ? 'ok' : 'falha', got === expected ? `vista ${expected} confirmada` : `parece vista ${got}; esta gravação deveria ser ${expected}`);
  const hs = det.map(f => (Math.max(f.p[P.lhe * 3 + 1], f.p[P.rhe * 3 + 1]) - f.p[P.nose * 3 + 1]) / 0.91);
  const fr = med(hs);
  add('Enquadramento', fr >= 0.55 && fr <= 0.9 ? 'ok' : 'aviso', `corpo ocupa ${r0(fr * 100)}% da altura${fr < 0.55 ? ': aproxime' : fr > 0.9 ? ': afaste' : ''}`);
  const L = med(view.light.map(l => l.all)), back = med(view.light.map(l => l.out != null && l.inn != null ? l.out - l.inn : NaN));
  add('Luz', L < 50 ? 'aviso' : back > 60 ? 'aviso' : 'ok', L < 50 ? 'pouca luz' : back > 60 ? 'contraluz: fundo bem mais claro que o aluno' : 'luz suficiente');
  const sh = med(view.shake);
  add('Câmera parada', !(sh > 12) ? 'ok' : 'aviso', !(sh > 12) ? 'fundo estável' : 'a câmera parece ter se mexido');
  return { items, ok: !items.some(i => i.st === 'falha'), vista: got };
}

// ---------- análise ----------
function standingIdx(reps, n) {
  const idx = [];
  for (let i = 0; i < n; i++) if (!reps.some(r => i >= r.s && i <= r.e)) idx.push(i);
  return idx.length ? idx : [0, 1, 2].filter(i => i < n);
}

function analyzeLateral(view, a) {
  const T = track(view), n = view.frames.length;
  const vs = s => [P[s + 'hip'], P[s + 'kn'], P[s + 'ank']].reduce((t, k) => t + T[k].v.reduce((x, y) => x + y, 0), 0);
  const sd = vs('l') >= vs('r') ? 'l' : 'r';
  const K = { sh: P[sd + 'sh'], hip: P[sd + 'hip'], kn: P[sd + 'kn'], ank: P[sd + 'ank'], he: P[sd + 'he'], ft: P[sd + 'ft'] };
  const hipY = T[K.hip].y;
  const hgtPx = med(view.frames.map((_, i) => (T[K.he].y[i] - T[P.nose].y[i]))) / 0.91;
  const reps = findReps(hipY, hgtPx);
  const st = standingIdx(reps, n);
  const stand = sel => med(st.map(sel));
  const hPx = stand(i => T[K.he].y[i] - T[P.nose].y[i]) / 0.91 || hgtPx;
  const s = (Number(a.altura) || 165) / hPx;   // cm por pixel
  const knee = [], hip = [], trunk = [], tibia = [], heel = [], barDx = [];
  for (let i = 0; i < n; i++) {
    const sh = pt(T, K.sh, i), hp = pt(T, K.hip, i), kn = pt(T, K.kn, i), an = pt(T, K.ank, i), he = pt(T, K.he, i), ft = pt(T, K.ft, i);
    knee.push(180 - angAt(hp, kn, an));
    hip.push(180 - angAt(sh, hp, kn));
    trunk.push(incl(hp, sh));
    tibia.push(incl(an, kn));
    heel.push(ft[1] - he[1]);
    barDx.push(sh[0] - (he[0] + ft[0]) / 2);
  }
  const heelBase = stand(i => heel[i]), barBase = stand(i => barDx[i]), hipStand = stand(i => hipY[i]);
  const heelCm = heel.map(h => Math.max(0, (h - heelBase) * s));
  const barCm = barDx.map(d => Math.abs(d - barBase) * s);
  const thigh = stand(i => dist(pt(T, K.hip, i), pt(T, K.kn, i))), trk = stand(i => dist(pt(T, K.hip, i), pt(T, K.sh, i)));
  const allow = clamp((thigh / trk - 0.9) * 30, 0, 10);
  const obj = OBJ[a.objetivo] || OBJ.nenhum;
  const zones = new Array(n).fill(null);
  const out = reps.map((r, ri) => {
    const { s: i0, e: i1 } = r;
    let b = i0; for (let i = i0; i <= r.b; i++) if (knee[i] > knee[b]) b = i;
    const depth = i => (hipY[i] - hipStand) / ((hipY[r.b] - hipStand) || 1);
    let i85 = i0; for (let i = i0; i <= r.b; i++) if (depth(i) <= 0.85) i85 = i;
    const dTr = Math.max(0, trunk[b] - trunk[i85]);
    let stop = b + 1;
    for (let i = i0; i <= b; i++) { if (heelCm[i] > CR[5].g || (i >= i85 && trunk[i] - trunk[i85] > CR[4].g)) { stop = i; break; } }
    let sc = i0; for (let i = i0; i < Math.max(stop, i0 + 1); i++) if (knee[i] > knee[sc]) sc = i;
    const C = {};
    if (obj.min) C[1] = crit(1, Math.max(0, obj.min - knee[sc]), 0, 10, { un: '°', info: `sem compensação ${r0(knee[sc])}°, máxima ${r0(knee[b])}°; faixa ${obj.txt}` });
    else if (a.objetivo === 'forca') { const d = (hipY[sc] - T[K.kn].y[sc]) * s; C[1] = crit(1, Math.max(0, -d), 0, 5, { un: 'cm', info: `quadril ${d >= 0 ? r1(d) + ' cm abaixo' : r1(-d) + ' cm acima'} do joelho sem compensação` }); }
    C[2] = crit(2, Math.abs(trunk[b] - tibia[b]), 10 + allow, 20 + allow, { un: '°', info: `tronco ${r0(trunk[b])}°, tíbia ${r0(tibia[b])}°${allow > 0.5 ? `; tolerância +${r0(allow)}° pelas proporções` : ''}` });
    C[3] = crit(3, Math.max(...barCm.slice(i0, i1 + 1)), 5, 10, { un: 'cm' });
    C[4] = crit(4, dTr, 10, 20, { un: '°' });
    C[5] = crit(5, Math.max(...heelCm.slice(i0, i1 + 1)), 1, 2, { un: 'cm' });
    for (let i = i0; i <= i1; i++) {
      const tz = zone(Math.abs(trunk[i] - tibia[i]), 10 + allow, 20 + allow);
      zones[i] = { trunk: Math.max(tz, i >= i85 && i <= b ? zone(Math.max(0, trunk[i] - trunk[i85]), 10, 20) : 0), shin: tz, foot: zone(heelCm[i], 1, 2) };
    }
    return { idx: ri, s: i0, b, e: i1, t: [view.frames[i0].t, view.frames[b].t, view.frames[i1].t], kneeMax: r0(knee[b]), hipMax: r0(hip[b]), kneeSC: r0(knee[sc]), tSC: view.frames[sc].t, C };
  });
  return { reps: out, side: sd, scale: s, zones, series: { knee, hipY }, allow };
}

function analyzeFrontal(view, a) {
  const T = track(view), n = view.frames.length;
  const midHipX = i => (T[P.lhip].x[i] + T[P.rhip].x[i]) / 2;
  const hipY = T[P.lhip].y.map((y, i) => (y + T[P.rhip].y[i]) / 2);
  const hgtPx = med(view.frames.map((_, i) => ((T[P.lhe].y[i] + T[P.rhe].y[i]) / 2 - T[P.nose].y[i]))) / 0.91;
  const reps = findReps(hipY, hgtPx);
  const st = standingIdx(reps, n);
  const hPx = med(st.map(i => ((T[P.lhe].y[i] + T[P.rhe].y[i]) / 2 - T[P.nose].y[i]))) / 0.91 || hgtPx;
  const s = (Number(a.altura) || 165) / hPx;
  const valg = (i, sd) => { const m = midHipX(i); return Math.max(0, (Math.abs(T[P[sd + 'ft']].x[i] - m) - Math.abs(T[P[sd + 'kn']].x[i] - m)) * s); };
  const shift = i => midHipX(i) - (T[P.lank].x[i] + T[P.rank].x[i]) / 2;
  const sh0 = med(st.map(shift));
  const zones = new Array(n).fill(null);
  const out = reps.map((r, ri) => {
    const w = []; for (let i = Math.max(r.s, r.b - 3); i <= Math.min(r.e, r.b + 3); i++) w.push(i);
    const L = Math.max(...w.map(i => valg(i, 'l'))), R = Math.max(...w.map(i => valg(i, 'r')));
    const hs = Math.max(...w.map(i => Math.abs(shift(i) - sh0) * s));
    const C = {
      6: crit(6, Math.max(L, R), 1.5, 3.5, { un: 'cm', info: `joelho para dentro da ponta do pé: esquerdo ${r1(L)} cm, direito ${r1(R)} cm` }),
      7: crit(7, hs, 2, 4, { un: 'cm', info: `quadril desloca para a ${shift(r.b) - sh0 > 0 ? 'direita da imagem' : 'esquerda da imagem'}` })
    };
    for (let i = r.s; i <= r.e; i++) zones[i] = { l: zone(valg(i, 'l'), 1.5, 3.5), r: zone(valg(i, 'r'), 1.5, 3.5), hip: zone(Math.abs(shift(i) - sh0) * s, 2, 4) };
    return { idx: ri, s: r.s, b: r.b, e: r.e, t: [view.frames[r.s].t, view.frames[r.b].t, view.frames[r.e].t], C, L: r1(L), R: r1(R) };
  });
  return { reps: out, scale: s, zones };
}

function analyze(a) {
  const R = { lat: null, fro: null, reps: [], faltam: [] };
  if (a.views?.lateral?.frames?.length) R.lat = analyzeLateral(a.views.lateral, a); else R.faltam.push('vista lateral');
  if (a.views?.frontal?.frames?.length) R.fro = analyzeFrontal(a.views.frontal, a); else R.faltam.push('vista frontal');
  if (a.objetivo === 'dor') R.faltam.push('critério 1, que fica com o professor em caso de dor ou adaptação');
  else if (!(OBJ[a.objetivo]?.min || a.objetivo === 'forca')) R.faltam.push('objetivo do agachamento (critério 1)');
  const nl = R.lat?.reps.length || 0, nf = R.fro?.reps.length || 0, nr = Math.max(nl, nf);
  for (let i = 0; i < nr; i++) {
    const C = {};
    if (nl) Object.assign(C, R.lat.reps[Math.min(i, nl - 1)].C);
    if (nf) Object.assign(C, R.fro.reps[Math.min(i, nf - 1)].C);
    let sw = 0, ss = 0;
    for (const c of Object.values(C)) { sw += CR[c.id].peso; ss += CR[c.id].peso * c.score; }
    const auto = sw ? r0(ss / sw) : null;
    const ov = a.ajustes?.[i];
    R.reps.push({ i, C, auto, nota: ov?.nota ?? auto, ajuste: ov || null, parcial: R.faltam.length > 0, lat: nl ? R.lat.reps[Math.min(i, nl - 1)] : null, fro: nf ? R.fro.reps[Math.min(i, nf - 1)] : null });
  }
  const ns = R.reps.map(r => r.nota).filter(Number.isFinite);
  R.media = ns.length ? r0(ns.reduce((x, y) => x + y, 0) / ns.length) : null;
  R.queda = ns.length > 1 ? ns[0] - ns[ns.length - 1] : 0;
  R.media_crit = {};
  for (const c of CRIT) { const v = R.reps.map(r => r.C[c.id]).filter(Boolean); if (v.length) R.media_crit[c.id] = { score: r0(v.reduce((x, y) => x + y.score, 0) / v.length), zone: Math.max(...v.map(x => x.zone)) }; }
  R.achados = CRIT.filter(c => R.media_crit[c.id] && R.media_crit[c.id].score < 90).map(c => c.id);
  return R;
}
const zc = n => n == null ? 'zn' : n >= 90 ? 'z0' : n >= 60 ? 'z1' : 'z2';

// ---------- dados (guardados neste aparelho) ----------
const IDB = (() => {
  let p = null;
  const open = () => p ??= new Promise((res, rej) => { const r = indexedDB.open('agachamento', 1); r.onupgradeneeded = () => { r.result.createObjectStore('analises', { keyPath: 'id' }); r.result.createObjectStore('videos'); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const tx = async (store, mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction(store, mode); const q = fn(t.objectStore(store)); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); }); };
  return { all: () => tx('analises', 'readonly', s => s.getAll()), put: a => tx('analises', 'readwrite', s => s.put(a)), putVideo: (k, b) => tx('videos', 'readwrite', s => s.put(b, k)), getVideo: k => tx('videos', 'readonly', s => s.get(k)) };
})();
async function connect() {
  try { for (const a of await IDB.all()) S.analises[a.id] = a; }
  catch (e) { S.dbErro = 'Este navegador não deixou guardar dados: as análises somem ao recarregar a página.'; }
  S.cap.ready = true; render();
}
async function salvar(a) {
  S.analises[a.id] = a;
  try { await IDB.put(JSON.parse(JSON.stringify(a))); return true; }
  catch (e) { S.dbErro = 'Não foi possível guardar: ' + (e?.message || e); return false; }
}
const carregar = doc => JSON.parse(JSON.stringify(doc));
function lista() { return Object.values(S.analises).filter(a => (a.dono || 'prof') === S.mode).sort((x, y) => (y.criado || 0) - (x.criado || 0)); }
async function videosDe(a) {
  S.sess[a.id] ??= {};
  for (const k of ['lateral', 'frontal']) if (a.views?.[k] && !S.sess[a.id][k]) {
    try { const b = await IDB.getVideo(a.id + ':' + k); if (b) S.sess[a.id][k] = { url: URL.createObjectURL(b) }; } catch (e) {}
  }
}
const FMT = 'agachamento-v1';
const slug = t => (t || 'aluno').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').toLowerCase();
function pacote(a, tipo) {
  const { dono, ...dados } = a;
  return new File([JSON.stringify({ formato: FMT, tipo, analise: dados })], `${tipo}-${slug(a.nome)}-${new Date(a.criado).toISOString().slice(0, 10)}.json`, { type: 'application/json' });
}
async function compartilhar(files, titulo) {
  try { if (navigator.canShare?.({ files })) { await navigator.share({ files, title: titulo }); return 'ok'; } }
  catch (e) { if (e?.name === 'AbortError') return 'cancelado'; }
  for (const f of files) { const l = document.createElement('a'); l.href = URL.createObjectURL(f); l.download = f.name; document.body.append(l); l.click(); l.remove(); }
  return 'baixado';
}
async function importar(files) {
  const all = [...files];
  const js = all.filter(f => /\.json$/i.test(f.name) || f.type === 'application/json');
  const vids = all.filter(f => f.type.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(f.name));
  let n = 0; const msgs = [];
  if (!js.length) msgs.push('Selecione o arquivo .json recebido (os vídeos são opcionais, junto com ele).');
  for (const f of js) {
    try {
      const o = JSON.parse(await f.text());
      if (o?.formato !== FMT || !o.analise?.id) { msgs.push(f.name + ': arquivo não reconhecido.'); continue; }
      if (S.mode === 'prof' && o.tipo !== 'envio') { msgs.push(f.name + ': este arquivo é um relatório para o aluno.'); continue; }
      if (S.mode === 'aluno' && o.tipo !== 'relatorio') { msgs.push(f.name + ': este arquivo é para o professor.'); continue; }
      const a = o.analise;
      a.dono = S.mode;
      if (S.mode === 'prof') { if (S.analises[a.id]?.dono === 'prof') { msgs.push('Esta gravação já tinha sido importada.'); continue; } a.status = 'revisar'; }
      await salvar(a); n++;
      for (const k of ['lateral', 'frontal']) { const v = vids.find(x => x.name.includes(a.id + '-' + k)); if (v) await IDB.putVideo(a.id + ':' + k, v).catch(() => {}); }
    } catch (e) { msgs.push(f.name + ': ' + (e?.message || e)); }
  }
  S.msg = [n ? (S.mode === 'prof' ? `${n} gravação(ões) do aluno importada(s), pronta(s) para revisar.` : 'Relatório importado.') : '', ...msgs].filter(Boolean).join(' ');
  render();
}
const extDe = f => (f.name.match(/\.\w+$/)?.[0] || (f.type.includes('quicktime') ? '.mov' : '.mp4')).toLowerCase();

// ---------- telas ----------
function render() {
  const who = document.getElementById('who');
  who.textContent = S.mode === 'aluno' ? 'Modo aluno' : 'Modo professor';
  const v = S.view;
  app.innerHTML = v === 'nova' ? telaNova() : v === 'enviar' ? telaEnviar() : v === 'analise' ? telaAnalise() : S.mode === 'aluno' ? telaAluno() : telaProf();
  after();
}

function aviso() {
  return (S.dbErro ? `<p class="note small">${esc(S.dbErro)}</p>` : '') + (S.msg ? `<p class="note small">${esc(S.msg)}</p>` : '');
}
function trocaModo() {
  return `<button data-act="modo">${S.mode === 'aluno' ? 'Usar como professor' : 'Usar como aluno'}</button>`;
}

function telaProf() {
  const L = lista();
  const rev = L.filter(a => a.status === 'revisar');
  const row = a => { const R = safeAnalyze(a); return `<li><div><b>${esc(a.nome || 'Aluno sem nome')}</b><br><span class="muted small">${new Date(a.criado).toLocaleString('pt-BR')} · ${a.origem === 'aluno' ? 'gravado pelo aluno' : 'gravado pelo professor'} · ${a.status === 'aprovada' ? 'aprovada' : 'aguardando revisão'}</span></div><div class="row"><span class="pill ${zc(R?.media)}">${R?.media ?? '–'}</span><button data-act="abrir" data-id="${esc(a.id)}">Abrir</button></div></li>`; };
  return `<section class="card"><div class="row" style="justify-content:space-between"><div><h1>Análises</h1><p class="muted">Agachamento livre · duas vistas por análise</p></div><div class="row"><button class="pri" data-act="nova">Nova análise</button><label class="btn" style="margin:0">Importar arquivo do aluno<input type="file" id="imp" accept=".json,application/json,video/*" multiple hidden></label>${trocaModo()}</div></div>${aviso()}
  ${rev.length ? `<p class="note"><b>${rev.length} análise${rev.length > 1 ? 's' : ''} para revisar.</b> Confira a detecção, responda às pendências e aprove o relatório do aluno.</p>` : ''}
  ${L.length ? `<ul class="list">${L.map(row).join('')}</ul>` : '<p>Nenhuma análise ainda. Toque em <b>Nova análise</b> e grave as vistas lateral e frontal.</p>'}</section>
  <section class="card small muted"><h3>Como testar</h3><ol class="steps"><li>Nova análise: preencha nome, altura e objetivo.</li><li>Grave a vista lateral e depois a frontal, seguindo o guia de cada uma.</li><li>Antes de ver a nota do app, anote a sua nota para cada repetição.</li><li>Compare, corrija pontos se precisar e responda às pendências.</li><li>Para testar o modo aluno, abra esta mesma página no celular dela e toque em <b>Usar como aluno</b>.</li></ol></section>`;
}

function telaAluno() {
  const meus = lista();
  return `<section class="card"><div class="row" style="justify-content:space-between"><div><h1>Olá${S.perfil.nome ? ', ' + esc(S.perfil.nome) : ''}</h1><p class="muted">Grave seu agachamento e envie ao professor. Quando ele revisar, importe aqui o relatório que ele mandar.</p></div><div class="row"><button class="pri" data-act="nova">Gravar agachamento</button><label class="btn" style="margin:0">Importar relatório do professor<input type="file" id="imp" accept=".json,application/json" hidden></label>${trocaModo()}</div></div>${aviso()}
  ${meus.length ? `<ul class="list">${meus.map(a => { const R = a.status === 'aprovada' ? safeAnalyze(a) : null; return `<li><div><b>${new Date(a.criado).toLocaleDateString('pt-BR')}</b><br><span class="muted small">${a.status === 'aprovada' ? 'relatório do professor' : 'enviado; aguardando o professor'}</span></div><div class="row">${R ? `<span class="pill ${zc(R.media)}">${R.media ?? '–'}</span><button data-act="abrir" data-id="${esc(a.id)}">Ver relatório</button>` : `<button data-act="reenviar" data-id="${esc(a.id)}">Enviar de novo</button>`}</div></li>`; }).join('')}</ul>` : '<p class="muted">Você ainda não gravou nenhum agachamento.</p>'}</section>`;
}
function telaEnviar() {
  const a = S.cur;
  return `<section class="card"><h1>Enviar ao professor</h1><p>Gravação pronta. Toque em <b>Compartilhar</b> e escolha a conversa do professor no WhatsApp (ou outro app).</p>
  <label class="row" style="font-weight:500"><input type="checkbox" id="comvideo" style="width:auto;min-height:0" ${S.comVideo !== false ? 'checked' : ''}> Incluir os vídeos (o professor vê a imagem; sem eles, vê só o esqueleto)</label>
  <div class="row" style="margin-top:12px"><button class="pri" data-act="enviar" data-id="${esc(a.id)}">Compartilhar</button><button data-act="home">Concluir</button></div>${aviso()}
  <p class="small muted">No WhatsApp, os arquivos vão como documento, sem perder qualidade.</p></section>`;
}
const memo = new WeakMap();
function safeAnalyze(a) { if (memo.has(a)) return memo.get(a); let R = null; try { R = analyze(carregar(a)); } catch (e) {} memo.set(a, R); return R; }

function telaNova() {
  const d = S.draft, al = S.mode === 'aluno';
  const slot = k => {
    const v = d.views[k], c = v?.check;
    return `<div class="card"><h3>Vista ${k}</h3><ul class="small">${GUIA[k].map(g => `<li>${esc(g)}</li>`).join('')}</ul>
    ${v ? `<p><b>${c.ok ? 'Vídeo aprovado' : 'Vídeo com problema'}</b> · ${v.dur}s</p><ul class="list check small">${c.items.map(i => `<li><span class="pill ${i.st === 'ok' ? 'z0' : i.st === 'aviso' ? 'z1' : 'z2'}">${i.st === 'ok' ? 'ok' : i.st === 'aviso' ? 'atenção' : 'refazer'}</span> <span><b>${esc(i.nome)}:</b> ${esc(i.msg)}</span></li>`).join('')}</ul>` : ''}
    <div class="row" style="margin-top:10px"><label class="btn pri" style="margin:0">${v ? 'Gravar de novo' : 'Gravar vídeo'}<input type="file" accept="video/*" capture="environment" data-slot="${k}" hidden></label><label class="btn" style="margin:0">Escolher da galeria<input type="file" accept="video/*" data-slot="${k}" hidden></label></div></div>`;
  };
  const busy = d.busy ? `<div class="card"><p><b>${esc(d.busy.msg)}</b></p><div class="bar"><i style="width:${r0(d.busy.p * 100)}%"></i></div><p class="small muted">Não feche a página. Um vídeo de 15 s leva cerca de 30 s a 1 min no celular.</p></div>` : '';
  const pronto = d.views.lateral || d.views.frontal;
  return `<section class="card"><div class="row" style="justify-content:space-between"><h1>${al ? 'Gravar agachamento' : 'Nova análise'}</h1><button data-act="home">Cancelar</button></div>
  <div class="grid2"><div><label for="f-nome">Nome do aluno</label><input id="f-nome" value="${esc(d.nome)}" autocomplete="off"></div>
  <div><label for="f-altura">Altura (cm)</label><input id="f-altura" type="number" inputmode="numeric" min="100" max="230" value="${esc(d.altura)}"></div>
  ${al ? '' : `<div><label for="f-obj">Objetivo do agachamento</label><select id="f-obj">${Object.entries(OBJ).map(([k, o]) => `<option value="${k}" ${d.objetivo === k ? 'selected' : ''}>${esc(o.nome)}</option>`).join('')}</select></div>`}
  <div><label for="f-hist">Dor ou lesão (opcional)</label><input id="f-hist" value="${esc(d.historico)}" autocomplete="off"></div></div></section>
  ${busy}${d.erro ? `<p class="note">${esc(d.erro)}</p>` : ''}
  <div class="grid2">${slot('lateral')}${slot('frontal')}</div>
  <div class="card row"><button class="pri" data-act="concluir" ${pronto && !d.busy ? '' : 'disabled'}>${al ? 'Enviar ao professor' : 'Ver análise'}</button><span class="muted small">${!d.views.lateral || !d.views.frontal ? 'Com uma vista só, a nota sai parcial.' : 'As duas vistas estão prontas.'}</span></div>`;
}

function telaAnalise() {
  const a = S.cur; if (!a) { S.view = 'home'; return telaProf(); }
  const R = analyze(a);
  const al = S.mode === 'aluno';
  if (al) return relAluno(a, R, true);
  const tabs = [['video', 'Vídeo'], ['notas', 'Notas'], ['pend', `Pendências (${pendAbertas(a, R)})`], ['corrigir', 'Corrigir pontos'], ['aluno', 'Relatório do aluno']];
  const body = S.tab === 'notas' ? tabNotas(a, R) : S.tab === 'pend' ? tabPend(a, R) : S.tab === 'corrigir' ? tabCorrigir(a, R) : S.tab === 'aluno' ? relAluno(a, R, false) : tabVideo(a, R);
  return `<section class="card"><div class="row" style="justify-content:space-between;align-items:flex-start"><div><h1>${esc(a.nome || 'Aluno')}</h1><p class="muted">${new Date(a.criado).toLocaleString('pt-BR')} · ${esc(a.altura)} cm · ${a.origem === 'aluno' ? 'gravado pelo aluno' : 'gravado pelo professor'}</p></div>
  <div style="text-align:right"><div class="big">${R.media ?? '–'}</div><span class="pill ${zc(R.media)}">${R.parcial || R.faltam.length ? 'nota parcial' : 'nota da série'}</span></div></div>
  <div class="grid2"><div><label for="a-obj">Objetivo do agachamento</label><select id="a-obj" data-act="obj">${Object.entries(OBJ).map(([k, o]) => `<option value="${k}" ${a.objetivo === k ? 'selected' : ''}>${esc(o.nome)}</option>`).join('')}</select></div>
  <div class="row" style="align-items:flex-end;justify-content:flex-end"><button data-act="home">Voltar</button>${a.status === 'aprovada' ? `<span class="pill z0">Aprovada</span>${a.origem === 'aluno' ? '<button class="pri" data-act="relatorio">Enviar relatório ao aluno</button>' : ''}` : `<button class="pri" data-act="aprovar">Aprovar${a.origem === 'aluno' ? ' e enviar ao aluno' : ''}</button>`}</div></div>
  ${R.faltam.length ? `<p class="small muted">Faltou: ${esc(R.faltam.join(', '))}. A nota usa só os critérios disponíveis.</p>` : ''}${aviso()}</section>
  <div class="tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" aria-selected="${S.tab === k}" data-act="tab" data-tab="${k}">${t}</button>`).join('')}</div>${body}`;
}

function repButtons(R) {
  if (!R.reps.length) return '<p class="note">Nenhuma repetição detectada. Confira se o aluno agachou de verdade e se o corpo inteiro aparece.</p>';
  return `<div class="reps">${R.reps.map(r => `<button data-act="rep" data-rep="${r.i}" aria-pressed="${S.rep === r.i}" style="${S.rep === r.i ? 'outline:3px solid var(--ink)' : ''}">Rep ${r.i + 1} <span class="pill ${zc(r.nota)}">${r.nota ?? '–'}</span></button>`).join('')}</div>`;
}

function tabVideo(a, R) {
  const has = k => a.views?.[k];
  const k = S.vista && has(S.vista) ? S.vista : has('lateral') ? 'lateral' : 'frontal';
  S.vista = k;
  return `<section class="card"><div class="row" style="justify-content:space-between"><div class="tabs" style="margin:0">${['lateral', 'frontal'].filter(has).map(x => `<button aria-selected="${x === k}" data-act="vista" data-v="${x}">Vista ${x}</button>`).join('')}</div>
  <label class="row small" style="margin:0;font-weight:500"><input type="checkbox" id="soesq" style="width:auto;min-height:0" ${S.soEsq ? 'checked' : ''}> Só esqueleto</label></div>
  <div class="stage" id="stage"><video id="vid" playsinline muted></video><canvas class="ov" id="ov"></canvas></div>
  <div class="row" style="margin-top:10px"><button data-act="play" id="playbtn">Reproduzir</button><button data-act="lento">Velocidade ${S.lento ? '0,5x' : '1x'}</button><input type="range" id="seek" min="0" max="1000" value="0" style="flex:1" aria-label="Posição no vídeo"></div>
  ${repButtons(R)}<p class="small muted">Verde: dentro do ideal. Amarelo: aceitável. Vermelho: fora do padrão. Toque numa repetição para ir ao ponto mais baixo dela.</p></section>`;
}

function tabNotas(a, R) {
  if (!R.reps.length) return `<section class="card">${repButtons(R)}</section>`;
  const r = R.reps[Math.min(S.rep, R.reps.length - 1)];
  const lr = r.lat;
  return `<section class="card">${repButtons(R)}
  <div class="grid2"><div><h3>Repetição ${r.i + 1}: ${r.nota ?? '–'} pontos</h3>${lr ? `<p>Amplitude máxima: <b>${lr.kneeMax}°</b> de flexão de joelho<br>Amplitude sem compensação: <b>${lr.kneeSC}°</b>${lr.kneeMax - lr.kneeSC > 8 ? ' <span class="pill z1">ganha amplitude compensando</span>' : ''}</p>` : ''}
  <p class="small muted">Queda da primeira para a última repetição: ${R.queda > 0 ? R.queda + ' pontos' : 'sem queda'}.</p></div>
  <div><label for="ov-nota">Corrigir a nota desta repetição</label><div class="row"><input id="ov-nota" type="number" min="0" max="100" style="max-width:110px" value="${r.ajuste?.nota ?? ''}" placeholder="${r.auto ?? ''}"><input id="ov-motivo" placeholder="Motivo" value="${esc(r.ajuste?.motivo || '')}"><button data-act="ajuste" data-rep="${r.i}">Salvar</button></div></div></div>
  <div class="scroll"><table class="notas"><thead><tr><th>Critério</th><th>Vista</th><th>Medida</th><th>Faixa verde / amarela</th><th>Peso</th><th>Nota</th></tr></thead><tbody>
  ${CRIT.map(c => { const x = r.C[c.id]; return `<tr><td>${esc(c.nome)}${c.baixa ? ' <span class="small muted">(confiança baixa)</span>' : ''}${x?.info ? `<br><span class="small muted">${esc(x.info)}</span>` : ''}</td><td>${c.vista}</td><td>${x ? `${x.val} ${x.un}` : '–'}</td><td class="small">${x ? `até ${r1(x.g)} / até ${r1(x.y)} ${x.un}` : c.id === 1 ? 'informe o objetivo' : 'grave a vista ' + c.vista}</td><td>${c.peso}</td><td>${x ? `<span class="pill z${x.zone}">${x.score}</span>` : '–'}</td></tr>`; }).join('')}
  </tbody></table></div></section>`;
}

function pendAbertas(a, R) { let n = 0; for (const id of R.achados) HIP[id].hip.forEach((_, j) => { if (!a.pend?.[id + '-' + j]?.st) n++; }); return n; }
function tabPend(a, R) {
  if (!R.achados.length) return '<section class="card"><h3>Nenhuma compensação relevante</h3><p>Todos os critérios ficaram no verde, na média das repetições.</p></section>';
  return R.achados.map(id => { const h = HIP[id], m = R.media_crit[id]; return `<section class="card"><div class="row" style="justify-content:space-between"><h3>${esc(CR[id].nome)}</h3><span class="pill ${zc(m.score)}">${m.score}</span></div>
  <p class="small"><b>Músculos envolvidos:</b> ${esc(MUSC[id])}</p>
  <h4>Hipóteses para confirmar</h4>${h.hip.map((t, j) => { const p = a.pend?.[id + '-' + j] || {}; return `<div class="hyp"><b>${esc(t)}</b><div class="row" style="margin-top:8px">${[['conf', 'Confirmada'], ['desc', 'Descartada'], ['nao', 'Não testei']].map(([k, l]) => `<button data-act="pend" data-k="${id}-${j}" data-st="${k}" aria-pressed="${p.st === k}">${l}</button>`).join('')}</div><input data-pendnota="${id}-${j}" placeholder="Anotação" value="${esc(p.nota || '')}" style="margin-top:8px"></div>`; }).join('')}
  <h4>Como confirmar</h4><ul>${h.teste.map(t => `<li>${esc(t)}</li>`).join('')}</ul><h4>Estratégias</h4><ul>${h.estr.map(t => `<li>${esc(t)}</li>`).join('')}</ul></section>`; }).join('') +
  '<p class="small muted">Encaminhe ao fisioterapeuta se houver dor, perda súbita de força ou se a compensação não melhorar após 4 a 6 semanas de trabalho corretivo.</p>';
}

function tabCorrigir(a, R) {
  if (!R.reps.length) return `<section class="card">${repButtons(R)}</section>`;
  const k = S.vista && a.views?.[S.vista] ? S.vista : a.views?.lateral ? 'lateral' : 'frontal';
  S.vista = k;
  return `<section class="card"><div class="tabs">${['lateral', 'frontal'].filter(x => a.views?.[x]).map(x => `<button aria-selected="${x === k}" data-act="vista" data-v="${x}">Vista ${x}</button>`).join('')}</div>${repButtons(R)}
  <p class="small">Quadro do ponto mais baixo da repetição ${Math.min(S.rep, R.reps.length - 1) + 1}. Arraste um ponto que esteja fora da articulação; a correção vale para 0,4 s antes e depois e a nota é recalculada.</p>
  <div class="stage" id="stage"><video id="vid" playsinline muted></video><canvas class="ov" id="ov"></canvas></div>
  <p class="small muted" id="fixmsg">${a.correcoes ? `${a.correcoes} correção(ões) feitas nesta análise.` : 'Nenhuma correção feita.'}</p></section>`;
}

function relAluno(a, R, sozinho) {
  const aprov = a.status === 'aprovada';
  const pts = R.achados.slice(0, 3);
  const lat = R.lat?.reps || [];
  const amp = lat.length ? { max: Math.max(...lat.map(r => r.kneeMax)), sc: Math.max(...lat.map(r => r.kneeSC)) } : null;
  const fro = R.fro?.reps || [];
  const sim = fro.length ? { L: r1(fro.reduce((s, r) => s + r.L, 0) / fro.length), R: r1(fro.reduce((s, r) => s + r.R, 0) / fro.length) } : null;
  return `<section class="card">${sozinho ? '<div class="row" style="justify-content:flex-end"><button data-act="home">Voltar</button></div>' : `<p class="note small">${aprov ? 'Este é o relatório que o aluno vê.' : 'Prévia: o aluno só vê depois que você aprovar.'}</p>`}
  <h2>Seu agachamento em ${new Date(a.criado).toLocaleDateString('pt-BR')}</h2>
  <div class="row"><div class="big">${R.media ?? '–'}</div><div><span class="pill ${zc(R.media)}">${R.media >= 90 ? 'Ótima execução' : R.media >= 60 ? 'Boa, com ajustes' : 'Precisa de ajustes'}</span><p class="small muted">Nota média de ${R.reps.length} repetições</p></div></div>
  <div class="reps">${R.reps.map(r => `<span class="pill ${zc(r.nota)}">Rep ${r.i + 1}: ${r.nota}</span>`).join('')}</div>
  ${amp ? `<h3>Amplitude</h3><p>Você desceu até <b>${amp.max}°</b> de flexão de joelho, e até <b>${amp.sc}°</b> sem compensar.</p>` : ''}
  ${sim ? `<h3>Lado esquerdo e direito</h3><p class="small muted">Quanto o joelho entra para dentro da ponta do pé (menor é melhor)</p>${[['Esquerdo', sim.L], ['Direito', sim.R]].map(([n, v]) => `<div class="row" style="flex-wrap:nowrap"><span style="width:80px">${n}</span><div class="bar" style="flex:1"><i style="width:${clamp(v / 6 * 100, 2, 100)}%;background:var(--${v <= 1.5 ? 'g' : v <= 3.5 ? 'y' : 'r'})"></i></div><span style="width:60px;text-align:right">${v} cm</span></div>`).join('')}` : ''}
  <h3>O que observar</h3>${pts.length ? `<ul>${pts.map(id => `<li>${esc(SIMPLES[id])}<br><span class="small muted">Músculos envolvidos: ${esc(MUSC[id])}</span></li>`).join('')}</ul>` : '<p>Execução dentro do ideal em todos os pontos avaliados.</p>'}
  <p class="small muted">Seu professor vai conversar com você sobre os ajustes.</p></section>`;
}

// ---------- player e correção ----------
let loop = null;
const COL = ['#1fa35b', '#e8a400', '#e0352b'], NEU = 'rgba(255,255,255,.75)';
function segsLateral(a, R, i) {
  const z = R.lat?.zones[i], sd = R.lat?.side || 'l';
  const c = q => q == null ? COL[0] : COL[q];
  return [[P[sd + 'sh'], P[sd + 'hip'], c(z?.trunk)], [P[sd + 'hip'], P[sd + 'kn'], c(null)], [P[sd + 'kn'], P[sd + 'ank'], c(z?.shin)], [P[sd + 'he'], P[sd + 'ft'], c(z?.foot)], [P[sd + 'ank'], P[sd + 'he'], c(z?.foot)], [P[sd + 'sh'], P[sd + 'el'], NEU], [P[sd + 'el'], P[sd + 'wr'], NEU], [P.nose, P[sd + 'sh'], NEU]];
}
function segsFrontal(a, R, i) {
  const z = R.fro?.zones[i];
  const c = q => q == null ? COL[0] : COL[q];
  return [[P.lsh, P.rsh, NEU], [P.lhip, P.rhip, c(z?.hip)], [P.lsh, P.lhip, NEU], [P.rsh, P.rhip, NEU], [P.lhip, P.lkn, c(z?.l)], [P.lkn, P.lank, c(z?.l)], [P.rhip, P.rkn, c(z?.r)], [P.rkn, P.rank, c(z?.r)], [P.lank, P.lft, NEU], [P.rank, P.rft, NEU], [P.lsh, P.lel, NEU], [P.lel, P.lwr, NEU], [P.rsh, P.rel, NEU], [P.rel, P.rwr, NEU]];
}
function drawSkel(ctx, a, R, k, i, W, H, hi) {
  const f = a.views[k].frames[i]; if (!f?.p) return;
  const X = j => f.p[j * 3] * W, Y = j => f.p[j * 3 + 1] * H;
  ctx.lineCap = 'round'; ctx.lineWidth = Math.max(3, W / 160);
  for (const [p1, p2, col] of (k === 'lateral' ? segsLateral : segsFrontal)(a, R, i)) { ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(X(p1), Y(p1)); ctx.lineTo(X(p2), Y(p2)); ctx.stroke(); }
  const rad = Math.max(4, W / 110);
  for (let j = 0; j < KEEP.length; j++) { ctx.fillStyle = hi === j ? '#ffd400' : '#fff'; ctx.beginPath(); ctx.arc(X(j), Y(j), hi === j ? rad * 1.8 : rad, 0, 7); ctx.fill(); }
}
function videoSrc(a, k) { return S.sess[a.id]?.[k]?.url || null; }

function setupPlayer(a, R) {
  const k = S.vista, V = a.views[k], vid = document.getElementById('vid'), ov = document.getElementById('ov'), seek = document.getElementById('seek'), btn = document.getElementById('playbtn');
  const src = videoSrc(a, k);
  const W = V.w, H = V.h;
  ov.width = W; ov.height = H;
  const ctx = ov.getContext('2d');
  let clock = 0, playing = false, last = 0;
  const useVid = !!src;
  if (useVid) { vid.src = src; vid.style.visibility = S.soEsq ? 'hidden' : 'visible'; } else { vid.style.display = 'none'; ov.style.position = 'static'; ov.style.width = '100%'; }
  if (useVid) vid.onerror = () => { vid.style.display = 'none'; ov.style.position = 'static'; };
  const dur = V.dur;
  const tNow = () => useVid && vid.readyState >= 1 ? vid.currentTime : clock;
  const go = t => { t = clamp(t, 0, dur); clock = t; if (useVid) vid.currentTime = t; };
  const t0 = R.reps.length ? (R.reps[Math.min(S.rep, R.reps.length - 1)][k === 'lateral' ? 'lat' : 'fro']?.t[1] ?? 0) : 0;
  go(t0);
  if (useVid) vid.onloadedmetadata = () => go(t0);
  function frame(ts) {
    if (playing && !useVid) { clock += (ts - last) / 1000 * (S.lento ? 0.5 : 1); if (clock > dur) { clock = dur; playing = false; btn.textContent = 'Reproduzir'; } }
    last = ts;
    const t = tNow(), i = clamp(Math.round(t / STEP), 0, V.frames.length - 1);
    ctx.clearRect(0, 0, W, H);
    if (!useVid || S.soEsq) { ctx.fillStyle = '#0b0d0c'; ctx.fillRect(0, 0, W, H); }
    drawSkel(ctx, a, R, k, i, W, H);
    seek.value = String(r0(t / dur * 1000));
    loop = requestAnimationFrame(frame);
  }
  loop = requestAnimationFrame(frame);
  btn.onclick = () => {
    if (useVid) { vid.playbackRate = S.lento ? 0.5 : 1; if (vid.paused) { vid.play(); btn.textContent = 'Pausar'; } else { vid.pause(); btn.textContent = 'Reproduzir'; } }
    else { playing = !playing; if (playing && clock >= dur) clock = 0; btn.textContent = playing ? 'Pausar' : 'Reproduzir'; }
  };
  if (useVid) vid.onended = () => { btn.textContent = 'Reproduzir'; };
  seek.oninput = () => go(seek.value / 1000 * dur);
  const so = document.getElementById('soesq');
  so.onchange = () => { S.soEsq = so.checked; if (useVid) vid.style.visibility = S.soEsq ? 'hidden' : 'visible'; };
}

function setupFix(a, R) {
  const k = S.vista, V = a.views[k], vid = document.getElementById('vid'), ov = document.getElementById('ov');
  const rep = R.reps[Math.min(S.rep, R.reps.length - 1)][k === 'lateral' ? 'lat' : 'fro'];
  if (!rep) return;
  const i = rep.b, W = V.w, H = V.h;
  ov.width = W; ov.height = H;
  const ctx = ov.getContext('2d');
  const src = videoSrc(a, k);
  let drag = null, hi = null;
  const draw = () => { ctx.clearRect(0, 0, W, H); if (!src || S.soEsq) { ctx.fillStyle = '#0b0d0c'; ctx.fillRect(0, 0, W, H); } drawSkel(ctx, a, R, k, i, W, H, hi); };
  if (src) { vid.src = src; vid.onloadeddata = () => { vid.currentTime = V.frames[i].t; }; vid.onseeked = draw; vid.onerror = () => { vid.style.display = 'none'; ov.style.position = 'static'; draw(); }; }
  else { vid.style.display = 'none'; ov.style.position = 'static'; ov.style.width = '100%'; }
  draw();
  const pos = e => { const b = ov.getBoundingClientRect(); return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]; };
  ov.onpointerdown = e => {
    const [x, y] = pos(e), f = V.frames[i]; if (!f.p) return;
    let best = -1, bd = 1e9;
    for (let j = 0; j < KEEP.length; j++) { const d = Math.hypot((f.p[j * 3] - x) * W, (f.p[j * 3 + 1] - y) * H); if (d < bd) { bd = d; best = j; } }
    if (bd > W / 12) return;
    drag = { j: best, x0: f.p[best * 3], y0: f.p[best * 3 + 1] }; hi = best; ov.setPointerCapture(e.pointerId); draw();
  };
  ov.onpointermove = e => { if (!drag) return; const [x, y] = pos(e), f = V.frames[i]; f.p[drag.j * 3] = x; f.p[drag.j * 3 + 1] = y; draw(); document.getElementById('fixmsg').textContent = `Movendo: ${PNAME[drag.j]}`; };
  ov.onpointerup = async () => {
    if (!drag) return;
    const f = V.frames[i], dx = f.p[drag.j * 3] - drag.x0, dy = f.p[drag.j * 3 + 1] - drag.y0, span = 0.4;
    for (let q = 0; q < V.frames.length; q++) {
      if (q === i || !V.frames[q].p) continue;
      const w = 1 - Math.abs(V.frames[q].t - V.frames[i].t) / span;
      if (w > 0) { V.frames[q].p[drag.j * 3] += dx * w; V.frames[q].p[drag.j * 3 + 1] += dy * w; }
    }
    drag = null; hi = null;
    a.correcoes = (a.correcoes || 0) + 1;
    await salvar(a);
    render();
  };
}

function after() {
  if (loop) { cancelAnimationFrame(loop); loop = null; }
  if (S.view === 'analise' && S.cur && S.mode !== 'aluno') {
    const R = analyze(S.cur);
    if (S.tab === 'video' && document.getElementById('ov')) setupPlayer(S.cur, R);
    if (S.tab === 'corrigir' && document.getElementById('ov')) setupFix(S.cur, R);
  }
}

// ---------- ações ----------
function lerForm() {
  const d = S.draft, g = id => document.getElementById(id)?.value;
  if (!d) return;
  d.nome = g('f-nome') ?? d.nome; d.altura = g('f-altura') ?? d.altura; d.objetivo = g('f-obj') ?? d.objetivo; d.historico = g('f-hist') ?? d.historico;
}
app.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b || b.tagName === 'SELECT') return;
  const act = b.dataset.act;
  if (act === 'nova') {
    S.draft = { nome: S.mode === 'aluno' ? S.perfil.nome : '', altura: S.mode === 'aluno' ? S.perfil.altura : '', objetivo: 'nenhum', historico: '', views: {} };
    S.view = 'nova'; render();
  } else if (act === 'home') { S.view = 'home'; S.draft = null; S.cur = null; render(); }
  else if (act === 'modo') { S.mode = S.mode === 'aluno' ? 'prof' : 'aluno'; S.msg = null; try { localStorage.setItem('agach-modo', S.mode); } catch (e) {} S.view = 'home'; render(); }
  else if (act === 'abrir') { const doc = S.analises[b.dataset.id]; if (!doc) return; S.cur = carregar(doc); await videosDe(S.cur); S.msg = null; S.view = 'analise'; S.tab = 'video'; S.rep = 0; S.vista = null; render(); }
  else if (act === 'reenviar') { S.cur = carregar(S.analises[b.dataset.id]); await videosDe(S.cur); S.view = 'enviar'; render(); }
  else if (act === 'enviar') {
    const a = S.cur, files = [pacote(a, 'envio')];
    if (document.getElementById('comvideo')?.checked) for (const k of ['lateral', 'frontal']) { try { const v = await IDB.getVideo(a.id + ':' + k); if (v) files.push(new File([v], `${a.id}-${k}${extDe(v)}`, { type: v.type || 'video/mp4' })); } catch (e) {} }
    const r = await compartilhar(files, 'Agachamento de ' + (a.nome || 'aluno'));
    S.msg = r === 'ok' ? 'Enviado. Quando o professor revisar, ele manda o relatório para você importar aqui.' : r === 'baixado' ? 'Os arquivos foram baixados; envie-os ao professor pelo WhatsApp como documento.' : 'Envio cancelado.';
    render();
  } else if (act === 'relatorio') {
    const r = await compartilhar([pacote(S.cur, 'relatorio')], 'Relatório de agachamento');
    S.msg = r === 'ok' ? 'Relatório enviado. O aluno importa o arquivo no modo aluno.' : r === 'baixado' ? 'Arquivo baixado; envie ao aluno pelo WhatsApp como documento.' : 'Envio cancelado.';
    render();
  }
  else if (act === 'tab') { S.tab = b.dataset.tab; render(); }
  else if (act === 'vista') { S.vista = b.dataset.v; render(); }
  else if (act === 'rep') { S.rep = Number(b.dataset.rep); render(); }
  else if (act === 'lento') { S.lento = !S.lento; render(); }
  else if (act === 'concluir') concluir();
  else if (act === 'aprovar') { S.cur.status = 'aprovada'; S.cur.aprovadoEm = Date.now(); await salvar(S.cur); if (S.cur.origem === 'aluno') { const r = await compartilhar([pacote(S.cur, 'relatorio')], 'Relatório de agachamento'); S.msg = r === 'ok' ? 'Relatório enviado ao aluno.' : r === 'baixado' ? 'Arquivo do relatório baixado; envie ao aluno pelo WhatsApp como documento.' : 'Aprovada. Use "Enviar relatório ao aluno" quando quiser mandar.'; } render(); }
  else if (act === 'pend') {
    const a = S.cur; a.pend ??= {};
    const k = b.dataset.k, cur = a.pend[k] || {};
    a.pend[k] = { ...cur, st: cur.st === b.dataset.st ? null : b.dataset.st };
    await salvar(a); render();
  } else if (act === 'ajuste') {
    const a = S.cur, i = Number(b.dataset.rep), n = document.getElementById('ov-nota').value, m = document.getElementById('ov-motivo').value;
    a.ajustes ??= {};
    if (n === '') delete a.ajustes[i]; else a.ajustes[i] = { nota: clamp(Number(n), 0, 100), motivo: m };
    await salvar(a); render();
  }
});
app.addEventListener('input', e => { if (S.view === 'nova' && e.target.id?.startsWith('f-')) lerForm(); });
app.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.slot) {
    const file = t.files?.[0]; if (!file) return;
    lerForm();
    const d = S.draft, k = t.dataset.slot;
    d.erro = null; d.busy = { p: 0, msg: 'Preparando…' }; render();
    try {
      let lastR = 0;
      const v = await processVideo(file, (p, msg) => { d.busy = { p, msg: `Vista ${k}: ${msg}` }; const now = Date.now(); if (now - lastR > 300) { lastR = now; render(); } });
      v.check = checklist(v, k);
      v.file = file;
      d.views[k] = v;
    } catch (err) { d.erro = 'Não foi possível analisar o vídeo: ' + (err?.message || err); }
    d.busy = null; render();
  } else if (t.id === 'imp') { if (t.files?.length) await importar(t.files);
  } else if (t.id === 'comvideo') { S.comVideo = t.checked;
  } else if (t.id === 'a-obj') { S.cur.objetivo = t.value; await salvar(S.cur); render(); }
  else if (t.dataset.pendnota) { const a = S.cur; a.pend ??= {}; a.pend[t.dataset.pendnota] = { ...(a.pend[t.dataset.pendnota] || {}), nota: t.value }; await salvar(a); }
});

async function concluir() {
  lerForm();
  const d = S.draft;
  if (!d.nome || !(Number(d.altura) > 100)) { d.erro = 'Preencha o nome e a altura em centímetros (a altura é usada para converter medidas em cm).'; render(); return; }
  if (S.mode === 'aluno') { S.perfil = { nome: d.nome, altura: d.altura }; try { localStorage.setItem('agach-perfil', JSON.stringify(S.perfil)); } catch (e) {} }
  const id = uid();
  const a = { id, nome: d.nome, altura: Number(d.altura), objetivo: d.objetivo || 'nenhum', historico: d.historico || '', criado: Date.now(), origem: S.mode === 'aluno' ? 'aluno' : 'professor', dono: S.mode, status: 'revisar', views: {}, pend: {}, ajustes: {} };
  S.sess[id] = {};
  for (const k of ['lateral', 'frontal']) {
    const v = d.views[k]; if (!v) continue;
    a.views[k] = { w: v.w, h: v.h, dur: v.dur, frames: v.frames, check: v.check.items.map(i => ({ nome: i.nome, st: i.st })) };
    S.sess[id][k] = { url: v.url };
    try { await IDB.putVideo(id + ':' + k, v.file); } catch (e) {}
  }
  await salvar(a);
  S.draft = null; S.msg = null; S.cur = a;
  if (S.mode === 'aluno') { S.view = 'enviar'; render(); return; }
  S.view = 'analise'; S.tab = 'video'; S.rep = 0; S.vista = null; render();
}
function alertBox(msg) { const p = document.createElement('p'); p.className = 'note'; p.textContent = msg; app.prepend(p); }

render();
connect();
}
