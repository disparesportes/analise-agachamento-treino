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
const ALT = 0.875;            // distância maléolo–nariz em fração da altura

// Pontos guardados (índices do MediaPipe) e sua posição no vetor compacto
const KEEP = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
const P = { nose: 0, lsh: 1, rsh: 2, lel: 3, rel: 4, lwr: 5, rwr: 6, lhip: 7, rhip: 8, lkn: 9, rkn: 10, lank: 11, rank: 12, lhe: 13, rhe: 14, lft: 15, rft: 16 };
const PNAME = ['nariz', 'ombro E', 'ombro D', 'cotovelo E', 'cotovelo D', 'punho E', 'punho D', 'quadril E', 'quadril D', 'joelho E', 'joelho D', 'maléolo E', 'maléolo D', 'calcanhar E', 'calcanhar D', 'ponta do pé E', 'ponta do pé D'];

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
  { id: 3, nome: 'Barra ou centro de massa sobre o meio do pé', vista: 'lateral', peso: 15, g: 5, y: 10, un: 'cm' },
  { id: 4, nome: 'Retroversão da pelve no fundo', vista: 'lateral', peso: 10, g: 10, y: 20, un: '°', baixa: true },
  { id: 5, nome: 'Calcanhar no chão', vista: 'lateral', peso: 10, g: 2, y: 3.5, un: 'cm' },   // limites acima do ruído medido do maléolo (desvio padrão 0,5 a 0,8 cm)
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
  cur: null, etapa: null, rep: 0,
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

// Tempos da repetição pela altura do quadril: descida, pausa no fundo, subida e velocidade de subida
const r2 = n => Math.round(n * 100) / 100;
function tempos(y, base, reps, ri, s, frames) {
  const r = reps[ri], n = frames.length, dep = y[r.b] - base;
  if (!(dep > 0)) return null;
  const d = i => (y[i] - base) / dep, t = i => frames[clamp(i, 0, n - 1)].t;
  const lo = ri ? reps[ri - 1].b : 0, hi = ri < reps.length - 1 ? reps[ri + 1].b : n - 1;
  let i0 = r.b; while (i0 > lo && d(i0 - 1) > 0.05) i0--;
  let i1 = r.b; while (i1 < hi && d(i1 + 1) > 0.05) i1++;
  let p0 = r.b, p1 = r.b; while (p0 > i0 && d(p0 - 1) > 0.97) p0--; while (p1 < i1 && d(p1 + 1) > 0.97) p1++;
  const sub = t(i1 + 1) - t(p1), desc = t(p0) - t(i0 - 1), pausa = t(p1) - t(p0);
  let vp = 0; for (let i = Math.max(1, p1); i <= Math.min(n - 2, i1); i++) vp = Math.max(vp, (y[i - 1] - y[i + 1]) / (t(i + 1) - t(i - 1) || 1));
  return { desc: r1(desc), pausa: r1(pausa), sub: r1(sub), vm: r2(dep * 0.92 * s / 100 / (sub || 1)), vp: r2(vp * s / 100), desl: r0(dep * s) };
}
function resumoVel(reps) {
  const v = reps.map(r => r.tempo).filter(Boolean); if (!v.length) return null;
  const m = k => r1(v.reduce((x, y) => x + y[k], 0) / v.length);
  const best = Math.max(...v.map(x => x.vm)), last = v[v.length - 1].vm;
  return { desc: m('desc'), pausa: m('pausa'), sub: m('sub'), vm: r2(v.reduce((x, y) => x + y.vm, 0) / v.length), perda: v.length > 1 && best > 0 ? r0((best - last) / best * 100) : 0 };
}

function zone(val, g, y) { return val <= g ? 0 : val <= y ? 1 : 2; }
function zscore(val, g, y) {
  if (val <= g) return g > 0 ? 100 - 10 * (val / g) : 100;
  if (val <= y) return 89 - 29 * ((val - g) / (y - g));
  return Math.max(0, 59 - 59 * ((val - y) / Math.max(y, 1)));
}
const crit = (id, val, g, y, extra = {}) => (val = Number.isFinite(val) ? Math.max(0, val) : 0, { id, val: r1(val), zone: zone(val, g, y), score: r0(zscore(val, g, y)), g, y, ...extra });

// ---------- checklist ----------
function checklist(view, expected) {
  const F = view.frames, n = F.length, det = F.filter(f => f.p);
  const items = [];
  const add = (nome, st, msg) => items.push({ nome, st, msg });
  const dr = det.length / n;
  add('Aluno detectado', dr > 0.9 ? 'ok' : dr > 0.6 ? 'aviso' : 'falha', `${r0(dr * 100)}% dos quadros`);
  const vis = f => k => f.p[k * 3 + 2];
  const fullOk = det.filter(f => { const v = vis(f); return v(P.nose) > 0.5 && Math.max(v(P.lank), v(P.rank), v(P.lft), v(P.rft)) > 0.5 && f.p.filter((_, i) => i % 3 === 1).every(y => y > 0.005 && y < 0.995); }).length / (det.length || 1);
  add('Corpo inteiro visível', fullOk > 0.9 ? 'ok' : fullOk > 0.7 ? 'aviso' : 'falha', fullOk > 0.9 ? 'cabeça e pés aparecem' : 'cabeça ou pés saem do quadro em parte do vídeo');
  const multi = F.filter(f => f.n > 1).length / n;
  add('Uma pessoa só', multi < 0.1 ? 'ok' : 'aviso', multi < 0.1 ? 'nenhuma outra pessoa ou reflexo' : `outra pessoa ou reflexo em ${r0(multi * 100)}% dos quadros; o app seguiu a pessoa maior`);
  const ratios = det.map(f => { const x = k => f.p[k * 3] * view.w, y = k => f.p[k * 3 + 1] * view.h; const tor = Math.hypot((x(P.lsh) + x(P.rsh)) / 2 - (x(P.lhip) + x(P.rhip)) / 2, (y(P.lsh) + y(P.rsh)) / 2 - (y(P.lhip) + y(P.rhip)) / 2); return Math.abs(x(P.lsh) - x(P.rsh)) / (tor || 1); });
  const rt = med(ratios), got = rt < 0.3 ? 'lateral' : rt > 0.45 ? 'frontal' : 'diagonal';
  add('Ângulo da câmera', got === expected ? 'ok' : 'falha', got === expected ? `vista ${expected} confirmada` : `parece vista ${got}; esta gravação deveria ser ${expected}`);
  const hs = det.map(f => (Math.max(f.p[P.lank * 3 + 1], f.p[P.rank * 3 + 1]) - f.p[P.nose * 3 + 1]) / ALT);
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
  const K = { sh: P[sd + 'sh'], hip: P[sd + 'hip'], kn: P[sd + 'kn'], ank: P[sd + 'ank'], ft: P[sd + 'ft'] };
  const hipY = T[K.hip].y;
  const hgtPx = med(view.frames.map((_, i) => (T[K.ank].y[i] - T[P.nose].y[i]))) / ALT;
  const reps = findReps(hipY, hgtPx);
  const st = standingIdx(reps, n);
  const stand = sel => med(st.map(sel));
  const hPx = stand(i => T[K.ank].y[i] - T[P.nose].y[i]) / ALT || hgtPx;
  const s = (Number(a.altura) || 165) / (Math.abs(hPx) || 1);   // cm por pixel
  const knee = [], hip = [], trunk = [], tibia = [], heel = [], barDx = [], barra = a.carga === 'barra';
  for (let i = 0; i < n; i++) {
    const sh = pt(T, K.sh, i), hp = pt(T, K.hip, i), kn = pt(T, K.kn, i), an = pt(T, K.ank, i), ft = pt(T, K.ft, i);
    knee.push(180 - angAt(hp, kn, an));
    hip.push(180 - angAt(sh, hp, kn));
    trunk.push(incl(hp, sh));
    tibia.push(incl(an, kn));
    heel.push(ft[1] - an[1]);                     // subida do maléolo em relação à ponta do pé
    const meio = an[0] + 0.35 * (ft[0] - an[0]);  // meio do pé estimado a partir do maléolo
    if (barra) barDx.push(sh[0] - meio);          // com barra nas costas: barra ≈ ombro
    else {                                        // sem barra: centro de massa estimado (frações de Winter)
      const L = (p, q, t) => p[0] + (q[0] - p[0]) * t, no = pt(T, P.nose, i), el = pt(T, P[sd + 'el'], i), wr = pt(T, P[sd + 'wr'], i);
      barDx.push(L(no, sh, 0.5) * 0.081 + L(sh, hp, 0.5) * 0.497 + L(sh, el, 0.436) * 0.056 + L(el, wr, 0.5) * 0.044 + L(hp, kn, 0.433) * 0.2 + L(kn, an, 0.433) * 0.093 + L(an, ft, 0.5) * 0.029 - meio);
    }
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
    C[3] = barra ? crit(3, Math.max(...barCm.slice(i0, i1 + 1)), 5, 10, { un: 'cm', info: 'deslocamento do ombro (barra) em relação ao meio do pé' })
      : crit(3, Math.max(...barCm.slice(i0, i1 + 1)), 4, 7, { un: 'cm', info: 'sem barra: deslocamento do centro de massa estimado em relação ao meio do pé' });
    C[4] = crit(4, dTr, 10, 20, { un: '°' });
    C[5] = crit(5, Math.max(...heelCm.slice(i0, i1 + 1)), CR[5].g, CR[5].y, { un: 'cm', info: 'subida do maléolo em relação à ponta do pé' });
    for (let i = i0; i <= i1; i++) {
      const tz = zone(Math.abs(trunk[i] - tibia[i]), 10 + allow, 20 + allow);
      zones[i] = { trunk: Math.max(tz, i >= i85 && i <= b ? zone(Math.max(0, trunk[i] - trunk[i85]), 10, 20) : 0), shin: tz, foot: zone(heelCm[i], CR[5].g, CR[5].y) };
    }
    return { idx: ri, s: i0, b, e: i1, t: [view.frames[i0].t, view.frames[b].t, view.frames[i1].t], kneeMax: r0(knee[b]), hipMax: r0(hip[b]), kneeSC: r0(knee[sc]), tSC: view.frames[sc].t, C, tempo: tempos(hipY, hipStand, reps, ri, s, view.frames) };
  });
  return { reps: out, side: sd, scale: s, zones, series: { knee, hipY }, allow };
}

function analyzeFrontal(view, a) {
  const T = track(view), n = view.frames.length;
  const midHipX = i => (T[P.lhip].x[i] + T[P.rhip].x[i]) / 2;
  const hipY = T[P.lhip].y.map((y, i) => (y + T[P.rhip].y[i]) / 2);
  const hgtPx = med(view.frames.map((_, i) => ((T[P.lank].y[i] + T[P.rank].y[i]) / 2 - T[P.nose].y[i]))) / ALT;
  const reps = findReps(hipY, hgtPx);
  const st = standingIdx(reps, n);
  const hPx = med(st.map(i => ((T[P.lank].y[i] + T[P.rank].y[i]) / 2 - T[P.nose].y[i]))) / ALT || hgtPx;
  const s = (Number(a.altura) || 165) / (Math.abs(hPx) || 1);
  const valg = (i, sd) => { const m = midHipX(i); return Math.max(0, (Math.abs(T[P[sd + 'ft']].x[i] - m) - Math.abs(T[P[sd + 'kn']].x[i] - m)) * s); };
  const shift = i => midHipX(i) - (T[P.lank].x[i] + T[P.rank].x[i]) / 2;
  const sh0 = med(st.map(shift)), hipStand = med(st.map(i => hipY[i]));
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
    return { idx: ri, s: r.s, b: r.b, e: r.e, t: [view.frames[r.s].t, view.frames[r.b].t, view.frames[r.e].t], C, L: r1(L), R: r1(R), tempo: tempos(hipY, hipStand, reps, ri, s, view.frames) };
  });
  return { reps: out, scale: s, zones };
}

// Nota por vista: cada vista é uma gravação separada, com as suas próprias repetições.
// Nota final = média ponderada das vistas pelo peso dos critérios disponíveis em cada uma (lateral 70, frontal 30).
function analyze(a) {
  const R = { lat: null, fro: null, V: {}, faltam: [] };
  if (a.views?.lateral?.frames?.length) R.lat = analyzeLateral(a.views.lateral, a); else R.faltam.push('vista lateral');
  if (a.views?.frontal?.frames?.length) R.fro = analyzeFrontal(a.views.frontal, a); else R.faltam.push('vista frontal');
  if (a.objetivo === 'dor') R.faltam.push('critério 1, que fica com o professor em caso de dor ou adaptação');
  else if (!(OBJ[a.objetivo]?.min || a.objetivo === 'forca')) R.faltam.push('objetivo do agachamento (critério 1)');
  let sw = 0, ss = 0;
  for (const [k, src] of [['lateral', R.lat], ['frontal', R.fro]]) {
    if (!src) continue;
    const reps = src.reps.map((x, i) => {
      let w = 0, t = 0; for (const c of Object.values(x.C)) { w += CR[c.id].peso; t += CR[c.id].peso * c.score; }
      const auto = w ? r0(t / w) : null, ov = a.ajustes?.[k + '-' + i];
      return { i, vista: k, C: x.C, auto, nota: ov?.nota ?? auto, ajuste: ov || null, src: x, tempo: x.tempo };
    });
    const ns = reps.map(r => r.nota).filter(Number.isFinite);
    const peso = CRIT.filter(c => c.vista === k && reps.some(r => r.C[c.id])).reduce((x, c) => x + c.peso, 0);
    const nota = ns.length ? r0(ns.reduce((x, y) => x + y, 0) / ns.length) : null;
    R.V[k] = { reps, nota, peso, queda: ns.length > 1 ? ns[0] - ns[ns.length - 1] : 0, vel: resumoVel(reps) };
    if (nota != null && peso) { sw += peso; ss += peso * nota; }
  }
  const ks = Object.keys(R.V).filter(k => R.V[k].nota != null && R.V[k].peso);
  ks.forEach((k, j) => { R.V[k].pct = j < ks.length - 1 ? r0(R.V[k].peso / sw * 100) : 100 - ks.slice(0, -1).reduce((x, q) => x + R.V[q].pct, 0); });
  for (const k in R.V) R.V[k].pct ??= 0;
  R.media = sw ? r0(ss / sw) : null;
  R.nreps = Math.max(0, ...Object.values(R.V).map(v => v.reps.length));
  R.media_crit = {};
  for (const c of CRIT) { const v = (R.V[c.vista]?.reps || []).map(r => r.C[c.id]).filter(Boolean); if (v.length) R.media_crit[c.id] = { score: r0(v.reduce((x, y) => x + y.score, 0) / v.length), zone: Math.max(...v.map(x => x.zone)) }; }
  R.achados = CRIT.filter(c => R.media_crit[c.id] && R.media_crit[c.id].score < 90).map(c => c.id);
  R.velV = R.V.lateral?.vel ? 'lateral' : R.V.frontal?.vel ? 'frontal' : null;
  return R;
}
const rv = (R, k) => R.V[k]?.reps || [];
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
  sincronizar();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') agendarSync(500); });
}
async function salvar(a, manter, semSync) {
  if (!manter) a.alterado = Date.now();
  S.analises[a.id] = a;
  if (!semSync) agendarSync();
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
  if (tipo === 'relatorio') delete dados.pend;
  return new File([JSON.stringify({ formato: FMT, tipo, analise: dados })], `${tipo}-${slug(a.nome)}-${new Date(a.criado).toISOString().slice(0, 10)}.json`, { type: 'application/json' });
}
// Cópia completa (com etapas, notas e plano) para abrir a mesma análise em outro aparelho do professor
async function arquivosCopia(list) {
  const dados = list.map(a => { const { dono, ...d } = a; return d; });
  const nome = list.length === 1 ? `copia-${slug(list[0].nome)}-${new Date(list[0].criado).toISOString().slice(0, 10)}.json` : `copia-${list.length}-analises-${new Date().toISOString().slice(0, 10)}.json`;
  const files = [new File([JSON.stringify({ formato: FMT, tipo: 'copia', analises: dados })], nome, { type: 'application/json' })];
  for (const a of list) for (const k of ['lateral', 'frontal']) { try { const v = await IDB.getVideo(a.id + ':' + k); if (v) files.push(new File([v], `${a.id}-${k}${extDe(v)}`, { type: v.type || 'video/mp4' })); } catch (e) {} }
  return files;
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
      if (o?.formato === FMT && o.tipo === 'copia' && Array.isArray(o.analises)) {
        if (S.mode !== 'prof') { msgs.push(f.name + ': cópia de análises é para o modo professor.'); continue; }
        for (const a of o.analises) {
          const old = S.analises[a.id];
          if (old && (old.alterado || 0) >= (a.alterado || 0)) { msgs.push(`${a.nome || 'Análise'}: este aparelho já tinha a versão mais recente.`); continue; }
          a.dono = 'prof'; await salvar(a, true); n++;
          for (const k of ['lateral', 'frontal']) { const v = vids.find(x => x.name.includes(a.id + '-' + k)); if (v) await IDB.putVideo(a.id + ':' + k, v).catch(() => {}); }
        }
        continue;
      }
      if (o?.formato !== FMT || !o.analise?.id) { msgs.push(f.name + ': arquivo não reconhecido.'); continue; }
      if (S.mode === 'prof' && o.tipo !== 'envio') { msgs.push(f.name + ': este arquivo é um relatório para o aluno.'); continue; }
      if (S.mode === 'aluno' && o.tipo !== 'relatorio') { msgs.push(f.name + ': este arquivo é para o professor.'); continue; }
      const a = o.analise;
      a.dono = S.mode;
      if (S.mode === 'prof') { if (S.analises[a.id]?.dono === 'prof') { msgs.push('Esta gravação já tinha sido importada.'); continue; } a.status = 'revisar'; a.etapas = {}; }
      await salvar(a); n++;
      for (const k of ['lateral', 'frontal']) { const v = vids.find(x => x.name.includes(a.id + '-' + k)); if (v) await IDB.putVideo(a.id + ':' + k, v).catch(() => {}); }
    } catch (e) { msgs.push(f.name + ': ' + (e?.message || e)); }
  }
  S.msg = [n ? (S.mode === 'prof' ? `${n} análise(s) importada(s).` : 'Relatório importado.') : '', ...msgs].filter(Boolean).join(' ');
  render();
}
// ---------- sincronização entre aparelhos do professor (Cloudflare Worker + R2) ----------
const SYNC_URL = 'https://agachamento-sync.analise-agachamento.workers.dev';
const SY = (() => { try { return JSON.parse(localStorage.getItem('agach-sync') || 'null'); } catch (e) { return null; } })() || {};
SY.url ||= SYNC_URL;
{ const q = new URLSearchParams(location.search).get('sync'); if (q && /^http:\/\/localhost:\d+$/.test(q)) SY.url = q; }   // só para testes locais
S.sync = { st: SY.senha ? 'pronto' : 'off', msg: '' };
const syncSalvar = () => { try { localStorage.setItem('agach-sync', JSON.stringify({ url: SY.url, senha: SY.senha })); } catch (e) {} };
async function api(path, opts = {}) {
  const r = await fetch(SY.url.replace(/\/$/, '') + path, { ...opts, headers: { Authorization: 'Bearer ' + SY.senha, ...(opts.headers || {}) } });
  if (r.status === 401) throw Object.assign(new Error('senha de sincronização errada'), { code: 401 });
  return r;
}
function syncStatus(st, msg) {
  S.sync = { st, msg, t: st === 'ok' ? Date.now() : S.sync.t };
  const el = document.getElementById('syncst'); if (el) el.innerHTML = syncTxt();
  const w = document.getElementById('who'); if (w) w.textContent = (S.mode === 'aluno' ? 'Modo aluno' : 'Modo professor') + (S.mode === 'prof' && SY.senha ? ' · ' + ({ ok: 'sincronizado', sinc: 'sincronizando…', erro: 'sem sincronizar' }[st] || '') : '');
}
function syncTxt() {
  const s = S.sync;
  if (s.st === 'sinc') return `<b>Sincronizando…</b> ${esc(s.msg || '')}`;
  if (s.st === 'erro') return `<b style="color:var(--r)">Não sincronizou:</b> ${esc(s.msg)}`;
  if (s.st === 'ok') return `Sincronizado às ${new Date(s.t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. ${esc(s.msg || '')}`;
  return 'Aguardando a primeira sincronização.';
}
let syncRodando = null, syncDe = 0, syncTimer = null;
S.nuvemVideos = new Set();
function agendarSync(ms = 4000) { if (!SY.senha || S.mode !== 'prof') return; clearTimeout(syncTimer); syncTimer = setTimeout(sincronizar, ms); }
async function sincronizar() {
  if (!SY.senha || S.mode !== 'prof' || !syncPronto()) return;
  if (syncRodando) { syncDe++; return syncRodando; }
  syncRodando = (async () => {
    let baixadas = 0, enviadas = 0, erroVideo = '';
    try {
      syncStatus('sinc', 'Conferindo a nuvem…');
      const L = await (await api('/lista')).json();
      const remoto = Object.fromEntries(L.analises.map(x => [x.id, x]));
      S.nuvemVideos = new Set(L.videos);
      const locais = Object.values(S.analises).filter(a => (a.dono || 'prof') === 'prof');
      for (const a of locais) {
        const r = remoto[a.id];
        if (r && r.alterado >= (a.alterado || 0)) continue;
        const { dono, ...d } = a;
        const resp = await api('/a/' + a.id, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Alterado': String(a.alterado || 1), 'X-Nome': encodeURIComponent(a.nome || '') }, body: JSON.stringify(d) });
        if (resp.ok) enviadas++;
      }
      for (const r of L.analises) {
        const a = S.analises[r.id];
        if (a && (a.alterado || 0) >= r.alterado) continue;
        syncStatus('sinc', `Baixando ${r.nome || 'análise'}…`);
        const resp = await api('/a/' + r.id); if (!resp.ok) continue;
        const novo = await resp.json(); novo.dono = 'prof';
        await salvar(novo, true, true); baixadas++;
        if (S.cur?.id === novo.id && S.view === 'analise') S.desatualizada = true;
      }
      const pend = [];
      for (const a of locais) for (const k of ['lateral', 'frontal']) if (a.views?.[k] && !S.nuvemVideos.has(a.id + '/' + k)) pend.push([a, k]);
      let n = 0;
      for (const [a, k] of pend) {
        n++;
        const v = await IDB.getVideo(a.id + ':' + k).catch(() => null); if (!v) continue;
        if (v.size > 95 * 1024 * 1024) { erroVideo = `vídeo ${k} de ${a.nome || 'aluno'} tem mais de 95 MB e ficou só neste aparelho`; continue; }
        syncStatus('sinc', `Enviando vídeo ${n} de ${pend.length}…`);
        const resp = await api(`/v/${a.id}/${k}`, { method: 'PUT', headers: { 'Content-Type': v.type || 'video/mp4' }, body: v });
        if (resp.ok) S.nuvemVideos.add(a.id + '/' + k);
      }
      syncStatus('ok', [baixadas ? `${baixadas} análise(s) recebida(s).` : '', enviadas ? `${enviadas} enviada(s).` : '', erroVideo ? `Atenção: ${erroVideo}.` : ''].filter(Boolean).join(' '));
      if (baixadas && S.view === 'home') render();
    } catch (e) {
      syncStatus('erro', e.code === 401 ? 'a senha não confere com a da nuvem. Desconecte e entre de novo.' : navigator.onLine === false ? 'sem internet; tenta de novo quando voltar.' : (e?.message || String(e)));
    } finally {
      syncRodando = null;
      if (syncDe) { syncDe = 0; agendarSync(1000); }
    }
  })();
  return syncRodando;
}
async function baixarVideos(a) {
  if (!SY.senha) return;
  for (const k of ['lateral', 'frontal']) {
    if (!a.views?.[k] || S.sess[a.id]?.[k]) continue;
    try {
      const resp = await api(`/v/${a.id}/${k}`); if (!resp.ok) continue;
      const b = await resp.blob();
      await IDB.putVideo(a.id + ':' + k, b).catch(() => {});
      S.sess[a.id] ??= {}; S.sess[a.id][k] = { url: URL.createObjectURL(b) };
    } catch (e) {}
  }
}
async function ativarSync(senha) {
  SY.senha = senha;
  try {
    const r = await api('/iniciar', { method: 'POST' });
    const o = await r.json();
    if (!r.ok) throw new Error(o.erro || 'falhou');
    syncSalvar();
    S.msg = o.nova ? 'Sincronização ativada e senha criada. Use a mesma senha no notebook.' : 'Sincronização ativada neste aparelho.';
    render(); sincronizar();
  } catch (e) { SY.senha = null; S.msg = 'Não foi possível ativar: ' + (e.code === 401 ? 'senha diferente da que já foi criada.' : e.message); render(); }
}
const syncPronto = () => !SY.url.includes('SUBDOMINIO');
function cardSync() {
  if (!syncPronto()) return '';
  if (!SY.senha) return `<section class="card"><h3>Sincronizar celular e notebook</h3><p class="small">Ative com uma senha (mínimo 8 caracteres). Use a mesma senha em todos os seus aparelhos: as análises e os vídeos passam a aparecer em todos eles. A primeira vez que você ativar, a senha é criada.</p>
  <div class="row"><input id="sync-senha" type="password" autocomplete="new-password" placeholder="Senha de sincronização" style="max-width:280px"><button class="pri" data-act="sync-on">Ativar</button></div></section>`;
  return `<section class="card small"><div class="row" style="justify-content:space-between"><span id="syncst">${syncTxt()}</span><div class="row"><button data-act="sync-agora">Sincronizar agora</button><button data-act="sync-off">Desligar neste aparelho</button></div></div></section>`;
}

const extDe = f => (f.name.match(/\.\w+$/)?.[0] || (f.type.includes('quicktime') ? '.mov' : '.mp4')).toLowerCase();

// ---------- telas ----------
function render() {
  const who = document.getElementById('who');
  who.textContent = (S.mode === 'aluno' ? 'Modo aluno' : 'Modo professor') + (S.mode === 'prof' && SY.senha ? ' · ' + ({ ok: 'sincronizado', sinc: 'sincronizando…', erro: 'sem sincronizar' }[S.sync.st] || '') : '');
  const v = S.view;
  app.innerHTML = v === 'nova' ? telaNova() : v === 'enviar' ? telaEnviar() : v === 'analise' ? telaAnalise() : S.mode === 'aluno' ? telaAluno() : telaProf();
  after();
}

function aviso() {
  return (S.desatualizada && S.view === 'analise' ? '<p class="note small">Esta análise foi alterada em outro aparelho. Toque em Sair e abra de novo para ver a versão mais nova.</p>' : '') + (S.dbErro ? `<p class="note small">${esc(S.dbErro)}</p>` : '') + (S.msg ? `<p class="note small">${esc(S.msg)}</p>` : '');
}
function trocaModo() {
  return `<button data-act="modo">${S.mode === 'aluno' ? 'Usar como professor' : 'Usar como aluno'}</button>`;
}

function telaProf() {
  const L = lista();
  const rev = L.filter(a => a.status === 'revisar');
  const row = a => { const R = safeAnalyze(a); return `<li><div><b>${esc(a.nome || 'Aluno sem nome')}</b><br><span class="muted small">${new Date(a.criado).toLocaleString('pt-BR')} · ${a.origem === 'aluno' ? 'gravado pelo aluno' : 'gravado pelo professor'} · ${a.status === 'aprovada' ? 'aprovada' : 'aguardando revisão'}</span></div><div class="row"><span class="pill ${zc(R?.media)}">${R?.media ?? '–'}</span><button data-act="abrir" data-id="${esc(a.id)}">Abrir</button></div></li>`; };
  return `<section class="card"><div class="row" style="justify-content:space-between"><div><h1>Análises</h1><p class="muted">Agachamento livre · duas vistas por análise</p></div><div class="row"><button class="pri" data-act="nova">Nova análise</button><label class="btn" style="margin:0">Importar arquivo<input type="file" id="imp" accept=".json,application/json,video/*" multiple hidden></label>${L.length ? '<button data-act="copiar">Levar tudo para outro aparelho</button>' : ''}${trocaModo()}</div></div>${aviso()}
  ${rev.length ? `<p class="note"><b>${rev.length} análise${rev.length > 1 ? 's' : ''} para revisar.</b> Confira a detecção, responda às pendências e aprove o relatório do aluno.</p>` : ''}
  ${L.length ? `<ul class="list">${L.map(row).join('')}</ul>` : '<p>Nenhuma análise ainda. Toque em <b>Nova análise</b> e grave as vistas lateral e frontal.</p>'}</section>
  ${cardSync()}
  <section class="card small muted"><h3>Como testar</h3><ol class="steps"><li>Nova análise: preencha nome, altura e objetivo.</li><li>Grave a vista lateral e depois a frontal, seguindo o guia de cada uma.</li><li>Antes de ver a nota do app, anote a sua nota para cada repetição.</li><li>Compare, corrija pontos se precisar e responda às pendências.</li><li>Para testar o modo aluno, abra esta mesma página no celular dela e toque em <b>Usar como aluno</b>.</li></ol>
  <h3>Celular e notebook</h3><p>Os dados ficam no aparelho onde foram gravados. Para continuar no notebook: toque em <b>Levar para outro aparelho</b>, envie os arquivos para você mesmo (WhatsApp Web, Google Drive ou e-mail) e, no notebook, use <b>Importar arquivo</b> selecionando o .json e os vídeos juntos. Para voltar ao celular, faça o mesmo no sentido contrário: a versão mais recente prevalece.</p></section>`;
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
    ${d.busy?.slot === k ? `<div class="busy" role="status"><p><b>${esc(d.busy.msg)}</b></p><div class="bar"><i style="width:${r0(d.busy.p * 100)}%"></i></div><p class="small muted">Não feche a página. Um vídeo de 15 s leva cerca de 30 s a 1 min no celular.</p></div>` : ''}
    ${d.erroSlot === k && d.erro ? `<p class="note">${esc(d.erro)}</p>` : ''}
    <div class="row" style="margin-top:10px"><label class="btn pri ${d.busy ? 'off' : ''}" style="margin:0">${v ? 'Gravar de novo' : 'Gravar vídeo'}<input type="file" accept="video/*" capture="environment" data-slot="${k}" hidden ${d.busy ? 'disabled' : ''}></label><label class="btn ${d.busy ? 'off' : ''}" style="margin:0">Escolher da galeria<input type="file" accept="video/*" data-slot="${k}" hidden ${d.busy ? 'disabled' : ''}></label></div></div>`;
  };
  const pronto = d.views.lateral || d.views.frontal;
  return `<section class="card"><div class="row" style="justify-content:space-between"><h1>${al ? 'Gravar agachamento' : 'Nova análise'}</h1><button data-act="home">Cancelar</button></div>
  <div class="grid2"><div><label for="f-nome">Nome do aluno</label><input id="f-nome" value="${esc(d.nome)}" autocomplete="off"></div>
  <div><label for="f-altura">Altura (cm)</label><input id="f-altura" type="number" inputmode="numeric" min="100" max="230" value="${esc(d.altura)}"></div>
  ${al ? '' : `<div><label for="f-obj">Objetivo do agachamento</label><select id="f-obj">${Object.entries(OBJ).map(([k, o]) => `<option value="${k}" ${d.objetivo === k ? 'selected' : ''}>${esc(o.nome)}</option>`).join('')}</select></div>`}
  <div><label for="f-hist">Dor ou lesão (opcional)</label><input id="f-hist" value="${esc(d.historico)}" autocomplete="off"></div></div></section>
  <div class="grid2">${slot('lateral')}${slot('frontal')}</div>
  ${d.erro && !d.erroSlot ? `<p class="note" role="alert">${esc(d.erro)}</p>` : ''}<div class="card row"><button class="pri" data-act="concluir" ${pronto && !d.busy ? '' : 'disabled'}>${al ? 'Enviar ao professor' : 'Ver análise'}</button><span class="muted small">${!d.views.lateral || !d.views.frontal ? 'Com uma vista só, a nota sai parcial.' : 'As duas vistas estão prontas.'}</span></div>`;
}

// ---------- revisão em etapas ----------
const ETAPAS = [['pontos', 'Conferir pontos'], ['notas', 'Objetivo e notas'], ['pend', 'Pendências'], ['plano', 'Plano de treino'], ['rel', 'Relatórios']];
const OBJ_OK = ['gluteo', 'quadriceps', 'forca', 'dor'];
const CARGA = { sem: 'Sem carga (peso do corpo)', barra: 'Barra nas costas', frente: 'Carga à frente (halter, kettlebell ou barra na frente)' };
const NOME_SIMPLES = { 1: 'Profundidade sem compensar', 2: 'Postura do tronco', 3: 'Equilíbrio sobre o pé', 4: 'Quadril no fundo', 5: 'Calcanhar no chão', 6: 'Joelhos alinhados', 7: 'Quadril centralizado' };
const FORTE = {
  1: 'Você desce na profundidade ideal para o seu objetivo sem compensar.',
  2: 'Seu tronco fica bem posicionado durante a descida.',
  3: 'Você mantém o peso equilibrado no meio do pé.',
  4: 'Seu quadril fica estável no fundo do agachamento.',
  5: 'Seus calcanhares ficam firmes no chão.',
  6: 'Seus joelhos acompanham a direção dos pés.',
  7: 'Seu quadril desce centralizado, sem pender para um lado.'
};
const PORQUE = {
  1: 'Descer até a amplitude certa, sem compensar, é o que faz o exercício trabalhar os músculos que queremos.',
  2: 'Com o tronco muito inclinado, o esforço vai para a lombar e sai das pernas.',
  3: 'Com o peso fora do meio do pé, você perde equilíbrio e força.',
  4: 'Quando a pelve encaixa para baixo no fundo, a lombar perde a posição neutra com carga.',
  5: 'Calcanhar fora do chão tira sua base e joga mais carga nos joelhos.',
  6: 'Joelho para dentro sobrecarrega a parte interna do joelho ao longo do tempo.',
  7: 'Pender para um lado faz uma perna trabalhar mais que a outra.'
};
const DICA = {
  1: 'Desça só até onde consegue manter a postura; a profundidade aumenta com o treino.',
  2: 'Mantenha o peito aberto e o olhar à frente.',
  3: 'Sinta o pé inteiro apoiado: calcanhar, base do dedão e lateral do pé.',
  4: 'Pare a descida um pouco antes do ponto em que o quadril "encaixa".',
  5: 'Empurre o chão com o calcanhar ao subir.',
  6: 'Pense em levar os joelhos na direção dos dedos dos pés.',
  7: 'Distribua o peso igual nas duas pernas.'
};
const MUSC_SIMPLES = {
  1: 'glúteos, frente e parte interna da coxa; panturrilha (mobilidade do tornozelo)',
  2: 'frente da coxa, músculos das costas e panturrilha',
  3: 'abdômen e músculos das costas',
  4: 'abdômen, parte de trás da coxa e mobilidade do quadril',
  5: 'panturrilha e mobilidade do tornozelo',
  6: 'lateral do quadril (glúteo médio) e glúteos',
  7: 'lateral do quadril e lombar'
};
const STLAB = { conf: 'Confirmada', desc: 'Descartada', nao: 'Não testada' };
const faixa = n => n == null ? 'sem nota' : n >= 90 ? 'ótima execução' : n >= 60 ? 'boa, com ajustes' : 'precisa de ajustes';
const dataBR = t => new Date(t).toLocaleDateString('pt-BR');

function etapaAberta(a) { const e = a.etapas || {}; const i = ETAPAS.findIndex(([k]) => !e[k]); return i < 0 ? ETAPAS.length - 1 : i; }
function planoDe(a) { a.plano ??= { ex: [], extra: '', fisio: null, msg: '', reav: 6 }; return a.plano; }
function exerciciosDe(a) { const p = planoDe(a); return [...p.ex, ...String(p.extra || '').split('\n').map(s => s.trim()).filter(Boolean)]; }
function opcoesPlano(R) { const o = []; for (const id of R.achados) for (const t of HIP[id].estr) if (!/^Nenhum teste/.test(t) && !o.includes(t)) o.push(t); return o; }

function faltaEtapa(a, R, k) {
  if (k === 'pontos') return R.nreps ? [] : ['nenhuma repetição foi detectada; grave de novo'];
  if (k === 'notas') return [!OBJ_OK.includes(a.objetivo) && 'escolha o objetivo do agachamento', !CARGA[a.carga] && 'informe como o aluno segurou a carga'].filter(Boolean);
  if (k === 'pend') { const n = pendAbertas(a, R); return n ? [`marque ${n} hipótese${n > 1 ? 's' : ''} como confirmada, descartada ou não testada`] : []; }
  if (k === 'plano') {
    const p = planoDe(a), f = [];
    if (R.achados.length && !exerciciosDe(a).length) f.push('escolha ao menos uma estratégia ou exercício');
    if (!p.fisio) f.push('responda se encaminha ao fisioterapeuta');
    return f;
  }
  return [];
}

function telaAnalise() {
  const a = S.cur; if (!a) { S.view = 'home'; return telaProf(); }
  const R = analyze(a);
  if (S.mode === 'aluno') return `<section class="card row" style="justify-content:space-between"><button data-act="home">Voltar</button><div class="row"><button class="pri" data-act="pdf" data-qual="aluno">Baixar PDF</button><span class="small muted" id="pdfmsg"></span></div></section>${relAluno(a, R)}`;
  const aberta = etapaAberta(a);
  S.etapa = clamp(S.etapa ?? aberta, 0, aberta);
  const k = ETAPAS[S.etapa][0];
  const stepper = `<nav class="stepper" aria-label="Etapas da revisão">${ETAPAS.map(([id, t], i) => `<button data-act="etapa" data-i="${i}" ${i > aberta ? 'disabled' : ''} class="${a.etapas?.[id] ? 'done' : ''}" ${i === S.etapa ? 'aria-current="step"' : ''}><span class="n">${a.etapas?.[id] ? '✓' : i + 1}</span>${t}</button>`).join('')}</nav>`;
  const body = k === 'pontos' ? etapaPontos(a, R) : k === 'notas' ? etapaNotas(a, R) : k === 'pend' ? etapaPend(a, R) : k === 'plano' ? etapaPlano(a, R) : etapaRel(a, R);
  const foot = k === 'rel' ? '' : `<div class="card row foot"><button data-act="etapa" data-i="${S.etapa - 1}" ${S.etapa ? '' : 'disabled'}>Etapa anterior</button><button class="pri" data-act="confirmar" data-k="${k}">Confirmar e seguir</button><span class="small muted">${a.etapas?.[k] ? 'Etapa já confirmada; confirme de novo se mudou algo.' : `Etapa ${S.etapa + 1} de ${ETAPAS.length}. Só avança com tudo preenchido.`}</span></div>${S.faltou ? `<p class="note" role="alert">Falta: ${esc(S.faltou)}.</p>` : ''}`;
  return `<section class="card"><div class="row" style="justify-content:space-between;align-items:flex-start"><div><h1>${esc(a.nome || 'Aluno')}</h1><p class="muted">${new Date(a.criado).toLocaleString('pt-BR')} · ${esc(a.altura)} cm · ${a.origem === 'aluno' ? 'gravado pelo aluno' : 'gravado pelo professor'}${a.status === 'aprovada' ? ' · <b>aprovada</b>' : ''}</p></div>
  <div class="row" style="align-items:flex-start"><div style="text-align:right"><div class="big">${R.media ?? '–'}</div><span class="pill ${zc(R.media)}">${R.faltam.length ? 'nota final parcial' : 'nota final'}</span><p class="small muted" style="margin:4px 0 0;max-width:260px">${notaComposta(R)}</p></div><div class="row"><button data-act="copiar" data-id="${esc(a.id)}">Levar para outro aparelho</button><button data-act="home">Sair</button></div></div></div>${aviso()}</section>
  ${stepper}${body}${foot}`;
}

function vistaAtual(a) { const has = x => a.views?.[x]; const k = S.vista && has(S.vista) ? S.vista : has('lateral') ? 'lateral' : 'frontal'; S.vista = k; return k; }
function vistaTabs(a, k) { return `<div class="tabs" style="margin:0">${['lateral', 'frontal'].filter(x => a.views?.[x]).map(x => `<button aria-selected="${x === k}" data-act="vista" data-v="${x}">Vista ${x}</button>`).join('')}</div>`; }
function repButtons(R, k) {
  const rr = rv(R, k);
  if (!rr.length) return `<p class="note">Nenhuma repetição detectada na vista ${k}. Confira se o aluno agachou de verdade e se o corpo inteiro aparece.</p>`;
  return `<div class="reps">${rr.map(r => `<button data-act="rep" data-rep="${r.i}" aria-pressed="${S.rep === r.i}" style="${S.rep === r.i ? 'outline:3px solid var(--ink)' : ''}">Rep ${r.i + 1} <span class="pill ${zc(r.nota)}">${r.nota ?? '–'}</span></button>`).join('')}</div>`;
}
function notaComposta(R) {
  const L = R.V.lateral, F = R.V.frontal;
  return [L && `lateral <b>${L.nota ?? '–'}</b> (peso ${L.pct}%, média de ${L.reps.length} rep.)`, F && `frontal <b>${F.nota ?? '–'}</b> (peso ${F.pct}%, média de ${F.reps.length} rep.)`].filter(Boolean).join(' + ');
}
function velTxt(t) { return t ? `descida ${fmt(t.desc)} s · pausa ${fmt(t.pausa)} s · subida ${fmt(t.sub)} s · velocidade média de subida ${fmt(t.vm)} m/s (pico ${fmt(t.vp)})` : 'sem dados de tempo'; }
const fmt = n => String(n).replace('.', ',');

function etapaPontos(a, R) {
  const k = vistaAtual(a);
  const chk = a.views[k]?.check || [];
  return `<section class="card"><h2>1. Confira se os pontos estão nas articulações</h2>
  <p class="small muted">Assista à série. Se um ponto sair da articulação, toque em <b>Corrigir pontos</b> e arraste-o no quadro mais baixo da repetição.</p>
  <div class="row" style="justify-content:space-between">${vistaTabs(a, k)}
  <div class="row"><label class="row small" style="margin:0;font-weight:500"><input type="checkbox" id="soesq" style="width:auto;min-height:0" ${S.soEsq ? 'checked' : ''}> Só esqueleto (com grade)</label><button data-act="zoom" aria-pressed="${!!S.zoom}">${S.zoom ? 'Tirar zoom' : 'Zoom no corpo'}</button><button data-act="comp" aria-pressed="${!!S.comp}">${S.comp ? 'Voltar a assistir' : 'Comparar repetições'}</button><button data-act="fix" aria-pressed="${!!S.fix}">${S.fix ? 'Voltar a assistir' : 'Corrigir pontos'}</button></div></div>
  ${S.comp ? compHtml(a, R, k) : `<div class="stage" id="stage" style="margin-top:10px"><div class="frame"><video id="vid" playsinline muted></video><canvas class="ov" id="ov"></canvas>${S.fix ? '<canvas id="lupa" class="lupa" aria-hidden="true"></canvas>' : ''}</div></div>`}
  ${S.comp ? '' : S.fix ? `<p class="small" style="margin-top:10px">Quadro mais baixo da repetição ${Math.min(S.rep, Math.max(0, rv(R, k).length - 1)) + 1} da vista ${k}. Ao arrastar, uma lupa mostra a região ampliada com uma mira: solte quando a mira estiver sobre a articulação. A correção vale para 0,4 s antes e depois, e a nota é recalculada.</p><p class="small muted" id="fixmsg">${a.correcoes ? `${a.correcoes} correção(ões) feitas nesta análise.` : 'Nenhuma correção feita.'}</p>`
    : `<div class="row" style="margin-top:10px"><button id="playbtn">Reproduzir</button><button data-act="lento">Velocidade ${S.lento ? '0,5x' : '1x'}</button><input type="range" id="seek" min="0" max="1000" value="0" style="flex:1" aria-label="Posição no vídeo"></div>`}
  ${S.comp ? '' : repButtons(R, k)}<p class="small muted">Cada vista é uma gravação separada, com as suas próprias repetições e a sua própria nota. Verde: dentro do ideal. Amarelo: aceitável. Vermelho: fora do padrão. Na vista lateral aparecem só os pontos do lado voltado para a câmera.</p>
  ${chk.length ? `<h3>Qualidade da gravação (vista ${k})</h3><div class="row">${chk.map(i => `<span class="pill ${i.st === 'ok' ? 'z0' : i.st === 'aviso' ? 'z1' : 'z2'}">${esc(i.nome)}</span>`).join('')}</div>` : ''}</section>`;
}

function etapaNotas(a, R) {
  const sel = `<label for="a-obj">Objetivo do agachamento (obrigatório)</label><select id="a-obj"><option value="" ${OBJ_OK.includes(a.objetivo) ? '' : 'selected'} disabled>Escolha o objetivo…</option>${OBJ_OK.map(k => `<option value="${k}" ${a.objetivo === k ? 'selected' : ''}>${esc(OBJ[k].nome)}</option>`).join('')}</select>
  <label for="a-carga">Carga (obrigatório)</label><select id="a-carga"><option value="" ${CARGA[a.carga] ? '' : 'selected'} disabled>Como o aluno segurou?</option>${Object.entries(CARGA).map(([k, t]) => `<option value="${k}" ${a.carga === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
  <p class="small muted">Com barra nas costas, o critério 3 olha a barra (ombro) sobre o meio do pé. Sem barra, olha o centro de massa estimado do corpo, porque o ombro naturalmente vai à frente para equilibrar o quadril.</p>`;
  const k = vistaAtual(a), rr = rv(R, k), V = R.V[k];
  const comp = `<div class="composta"><p style="margin:0"><b>Nota final ${R.media ?? '–'}</b> = ${notaComposta(R)}</p><p class="small muted" style="margin:4px 0 0">Cada vista tem a sua nota (média das repetições daquela gravação). O peso de cada vista é a soma dos pesos dos seus critérios.</p></div>`;
  if (!rr.length) return `<section class="card"><h2>2. Objetivo e notas</h2>${sel}${comp}${vistaTabs(a, k)}${repButtons(R, k)}</section>`;
  const r = rr[Math.min(S.rep, rr.length - 1)], lr = k === 'lateral' ? r.src : null;
  return `<section class="card"><h2>2. Objetivo e notas</h2><div class="grid2"><div>${sel}<p class="small muted">${OBJ_OK.includes(a.objetivo) ? `Faixa de amplitude: ${esc(OBJ[a.objetivo].txt)}.` : 'O objetivo define a amplitude ideal (critério 1).'}</p>${comp}</div>
  <div>${vistaTabs(a, k)}<h3 style="margin-top:10px">Vista ${k}: nota ${V.nota ?? '–'}</h3>${svgReps(rr)}</div></div>
  ${R.faltam.length ? `<p class="small muted">Faltou: ${esc(R.faltam.join(', '))}. A nota usa só os critérios disponíveis.</p>` : ''}
  ${repButtons(R, k)}
  <div class="grid2"><div><h3>Vista ${k}, repetição ${r.i + 1}: ${r.nota ?? '–'} pontos</h3>${lr ? `<p>Amplitude máxima: <b>${lr.kneeMax}°</b> de flexão de joelho<br>Amplitude sem compensação: <b>${lr.kneeSC}°</b>${lr.kneeMax - lr.kneeSC > 8 ? ' <span class="pill z1">ganha amplitude compensando</span>' : ''}</p>` : ''}
  <p><b>Velocidade:</b> ${velTxt(r.tempo)}${r.tempo ? `; o quadril desceu ${r.tempo.desl} cm` : ''}.</p>
  <p class="small muted">Queda da primeira para a última repetição nesta vista: ${V.queda > 0 ? V.queda + ' pontos' : 'sem queda'}.${V.vel?.perda ? ` Perda de velocidade de subida: ${V.vel.perda}%.` : ''}</p></div>
  <div><label for="ov-nota">Corrigir a nota desta repetição (opcional)</label><div class="row"><input id="ov-nota" type="number" min="0" max="100" style="max-width:110px" value="${r.ajuste?.nota ?? ''}" placeholder="${r.auto ?? ''}"><input id="ov-motivo" placeholder="Motivo" value="${esc(r.ajuste?.motivo || '')}"><button data-act="ajuste" data-rep="${r.i}" data-v="${k}">Salvar</button></div></div></div>
  <div class="scroll"><table class="notas"><thead><tr><th>Critério</th><th>Medida</th><th>Faixa verde / amarela</th><th>Peso</th><th>Nota</th></tr></thead><tbody>
  ${CRIT.filter(c => c.vista === k).map(c => { const x = r.C[c.id]; return `<tr><td>${esc(c.nome)}${c.baixa ? ' <span class="small muted">(confiança baixa)</span>' : ''}${x?.info ? `<br><span class="small muted">${esc(x.info)}</span>` : ''}</td><td>${x ? `${x.val} ${x.un}` : '–'}</td><td class="small">${x ? `até ${r1(x.g)} / até ${r1(x.y)} ${x.un}` : c.id === 1 ? 'informe o objetivo' : '–'}</td><td>${c.peso}</td><td>${x ? `<span class="pill z${x.zone}">${x.score}</span>` : '–'}</td></tr>`; }).join('')}
  </tbody></table></div><p class="small muted">Velocidade e tempos são informativos e não entram na nota. Medidos a 15 quadros por segundo: margem de cerca de 0,1 s em cada fase.</p></section>`;
}

function pendAbertas(a, R) { let n = 0; for (const id of R.achados) HIP[id].hip.forEach((_, j) => { if (!a.pend?.[id + '-' + j]?.st) n++; }); return n; }
function etapaPend(a, R) {
  if (!R.achados.length) return '<section class="card"><h2>3. Pendências</h2><h3>Nenhuma compensação relevante</h3><p>Todos os critérios ficaram no verde, na média das repetições. Confirme para seguir.</p></section>';
  return `<section class="card"><h2>3. Pendências</h2><p class="small muted">Para cada critério abaixo do verde, marque cada hipótese de causa. Use os testes sugeridos para confirmar.</p></section>` + R.achados.map(id => { const h = HIP[id], m = R.media_crit[id]; return `<section class="card"><div class="row" style="justify-content:space-between"><h3>${esc(CR[id].nome)}</h3><span class="pill ${zc(m.score)}">${m.score}</span></div>
  <p class="small"><b>Músculos envolvidos:</b> ${esc(MUSC[id])}</p>
  <h4>Hipóteses para confirmar</h4>${h.hip.map((t, j) => { const p = a.pend?.[id + '-' + j] || {}; return `<div class="hyp ${p.st ? '' : 'aberta'}"><b>${esc(t)}</b><div class="row" style="margin-top:8px">${[['conf', 'Confirmada'], ['desc', 'Descartada'], ['nao', 'Não testei']].map(([k, l]) => `<button data-act="pend" data-k="${id}-${j}" data-st="${k}" aria-pressed="${p.st === k}">${l}</button>`).join('')}</div><input data-pendnota="${id}-${j}" placeholder="Anotação (opcional)" value="${esc(p.nota || '')}" style="margin-top:8px"></div>`; }).join('')}
  <h4>Como confirmar</h4><ul>${h.teste.map(t => `<li>${esc(t)}</li>`).join('')}</ul></section>`; }).join('');
}

function etapaPlano(a, R) {
  const p = planoDe(a), op = opcoesPlano(R);
  return `<section class="card"><h2>4. Plano de treino</h2>
  ${op.length ? `<h3>Estratégias e exercícios sugeridos pelos achados</h3><div class="opts">${op.map(t => `<label class="opt"><input type="checkbox" data-planoex="${esc(t)}" ${p.ex.includes(t) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</div>` : '<p>Sem achados: o plano pode seguir a progressão normal.</p>'}
  <label for="p-extra">Outros exercícios (um por linha)</label><textarea id="p-extra" placeholder="Ex.: Agachamento búlgaro 3x10">${esc(p.extra || '')}</textarea>
  <fieldset class="opts" style="border:0;padding:0;margin:12px 0"><legend style="font-weight:600">Encaminhar ao fisioterapeuta? (obrigatório)</legend><div class="row">${[['nao', 'Não'], ['sim', 'Sim']].map(([v, l]) => `<label class="opt"><input type="radio" name="fisio" value="${v}" ${p.fisio === v ? 'checked' : ''}> ${l}</label>`).join('')}</div>
  <p class="small muted">Encaminhe se houver dor, perda súbita de força ou se a compensação não melhorar após 4 a 6 semanas de trabalho corretivo.</p></fieldset>
  <div class="grid2"><div><label for="p-reav">Reavaliar em</label><select id="p-reav">${[2, 4, 6, 8, 12].map(w => `<option value="${w}" ${Number(p.reav) === w ? 'selected' : ''}>${w} semanas</option>`).join('')}</select></div></div>
  <label for="p-msg">Mensagem para o aluno (aparece no relatório dele)</label><textarea id="p-msg" placeholder="Ex.: Muito bom! Nas próximas semanas vamos focar em manter os joelhos alinhados.">${esc(p.msg || '')}</textarea></section>`;
}

function etapaRel(a, R) {
  return `<section class="card"><h2>5. Relatórios</h2><p class="small muted">Confira os dois relatórios. Baixe os PDFs ou aprove para enviar ao aluno.</p>
  <div class="row">${a.status === 'aprovada' ? `<span class="pill z0">Aprovada em ${dataBR(a.aprovadoEm || Date.now())}</span>${a.origem === 'aluno' ? '<button data-act="relatorio">Enviar de novo ao aluno</button>' : ''}` : `<button class="pri" data-act="aprovar">Aprovar${a.origem === 'aluno' ? ' e enviar ao aluno' : ''}</button>`}
  <button data-act="pdf" data-qual="prof">PDF do professor</button><button data-act="pdf" data-qual="aluno">PDF do aluno</button><span class="small muted" id="pdfmsg"></span></div></section>
  <div class="tabs">${[['prof', 'Relatório do professor'], ['aluno', 'Relatório do aluno']].map(([q, t]) => `<button aria-selected="${(S.relQual || 'prof') === q}" data-act="relqual" data-q="${q}">${t}</button>`).join('')}</div>
  ${(S.relQual || 'prof') === 'prof' ? relProf(a, R) : relAluno(a, R)}`;
}

// ---------- gráficos (SVG) ----------
const HEX = ['#1fa35b', '#e8a400', '#e0352b'];
const zi = n => n == null ? null : n >= 90 ? 0 : n >= 60 ? 1 : 2;
function svgReps(reps, alt = 200) {
  const n = reps.length; if (!n) return '';
  const W = 560, H = alt, L = 34, B = 26, T = 18, bw = Math.min(70, (W - L - 10) / n * 0.6), gap = (W - L - 10) / n;
  const y = v => T + (H - T - B) * (1 - v / 100);
  const ln = v => `<line x1="${L}" x2="${W - 6}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" stroke-opacity=".25" stroke-dasharray="4 4"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="currentColor" fill-opacity=".6">${v}</text>`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Nota de cada repetição">${[0, 60, 90, 100].map(ln).join('')}
  ${reps.map((r, i) => { const x = L + gap * i + (gap - bw) / 2, v = r.nota ?? 0; return `<rect x="${x}" y="${y(v)}" width="${bw}" height="${y(0) - y(v)}" rx="4" fill="${HEX[zi(r.nota) ?? 0]}"/><text x="${x + bw / 2}" y="${y(v) - 5}" text-anchor="middle" font-size="14" font-weight="600" fill="currentColor">${r.nota ?? '–'}</text><text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle" font-size="12" fill="currentColor" fill-opacity=".7">Rep ${i + 1}</text>`; }).join('')}</svg>`;
}
function svgGauge(v) {
  const cx = 110, cy = 105, r = 86;
  const p = t => [cx - r * Math.cos(Math.PI * t), cy - r * Math.sin(Math.PI * t)];
  const arc = (t0, t1, c) => { const [x0, y0] = p(t0), [x1, y1] = p(t1); return `<path d="M${r1(x0)} ${r1(y0)} A${r} ${r} 0 0 1 ${r1(x1)} ${r1(y1)}" stroke="${c}" stroke-width="16" fill="none"/>`; };
  const [mx, my] = p(clamp((v ?? 0) / 100, 0, 1));
  return `<svg class="gauge" viewBox="0 0 220 130" role="img" aria-label="Nota ${v ?? 'sem nota'} de 100">${arc(0, 0.6, HEX[2])}${arc(0.6, 0.9, HEX[1])}${arc(0.9, 1, HEX[0])}
  ${v != null ? `<circle cx="${r1(mx)}" cy="${r1(my)}" r="11" fill="#fff" stroke="#151a16" stroke-width="3"/>` : ''}<text x="${cx}" y="${cy - 8}" text-anchor="middle" font-size="44" font-weight="700" fill="currentColor" font-family="Barlow Condensed, sans-serif">${v ?? '–'}</text><text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="12" fill="currentColor" fill-opacity=".7">de 100</text></svg>`;
}
function svgAmp(max, sc, obj) {
  const W = 560, H = 120, L = 120, R0 = W - 16, M = 150, x = d => L + (R0 - L) * clamp(d, 0, M) / M;
  const zona = obj?.min ? `<rect x="${x(obj.min)}" y="14" width="${x(M) - x(obj.min)}" height="70" fill="${HEX[0]}" fill-opacity=".16"/><text x="${x(obj.min) + 4}" y="12" font-size="11" fill="currentColor" fill-opacity=".75">faixa do objetivo</text>` : '';
  const bar = (yy, d, lab, c) => `<text x="0" y="${yy + 15}" font-size="13" fill="currentColor">${lab}</text><rect x="${L}" y="${yy}" width="${x(d) - L}" height="22" rx="5" fill="${c}"/><text x="${x(d) + 6}" y="${yy + 16}" font-size="13" font-weight="600" fill="currentColor">${d}°</text>`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Amplitude de flexão do joelho">${zona}
  ${bar(22, max, 'Até onde desceu', '#7b8a80')}${bar(54, sc, 'Sem compensar', obj?.min ? HEX[sc >= obj.min ? 0 : sc >= obj.min - 10 ? 1 : 2] : '#0f5f3a')}
  ${[0, 30, 60, 90, 120, 150].map(d => `<line x1="${x(d)}" x2="${x(d)}" y1="86" y2="92" stroke="currentColor" stroke-opacity=".4"/><text x="${x(d)}" y="106" text-anchor="middle" font-size="11" fill="currentColor" fill-opacity=".65">${d}°</text>`).join('')}</svg>`;
}
function svgEvol(pts) {
  if (pts.length < 2) return '';
  const W = 560, H = 170, L = 34, B = 26, T = 14, n = pts.length;
  const xx = i => L + 20 + (W - L - 50) * (n === 1 ? 0.5 : i / (n - 1)), y = v => T + (H - T - B) * (1 - v / 100);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolução da nota">${[0, 60, 90].map(v => `<line x1="${L}" x2="${W - 6}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" stroke-opacity=".2" stroke-dasharray="4 4"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="currentColor" fill-opacity=".6">${v}</text>`).join('')}
  <polyline points="${pts.map((p, i) => `${xx(i)},${y(p.v)}`).join(' ')}" fill="none" stroke="#0f5f3a" stroke-width="3"/>
  ${pts.map((p, i) => `<circle cx="${xx(i)}" cy="${y(p.v)}" r="6" fill="${HEX[zi(p.v)]}"/><text x="${xx(i)}" y="${y(p.v) - 10}" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">${p.v}</text><text x="${xx(i)}" y="${H - 8}" text-anchor="middle" font-size="11" fill="currentColor" fill-opacity=".7">${dataBR(p.t)}</text>`).join('')}</svg>`;
}
function svgVel(reps, alt = 170) {
  const v = reps.filter(r => r.tempo); if (!v.length) return '';
  const W = 560, H = alt, L = 44, B = 26, T = 18, n = v.length, gap = (W - L - 10) / n, bw = Math.min(70, gap * 0.6);
  const mx = Math.max(0.3, ...v.map(r => r.tempo.vm)) * 1.2, y = x => T + (H - T - B) * (1 - x / mx);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Velocidade média de subida por repetição">
  <line x1="${L}" x2="${W - 6}" y1="${y(0)}" y2="${y(0)}" stroke="currentColor" stroke-opacity=".3"/><text x="${L - 6}" y="${T + 4}" text-anchor="end" font-size="11" fill="currentColor" fill-opacity=".6">m/s</text>
  ${v.map((r, i) => { const x = L + gap * i + (gap - bw) / 2; return `<rect x="${x}" y="${y(r.tempo.vm)}" width="${bw}" height="${y(0) - y(r.tempo.vm)}" rx="4" fill="#2f6f9f"/><text x="${x + bw / 2}" y="${y(r.tempo.vm) - 5}" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">${fmt(r.tempo.vm)}</text><text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle" font-size="12" fill="currentColor" fill-opacity=".7">Rep ${r.i + 1}</text>`; }).join('')}</svg>`;
}
const barra = (lab, v, max, txt, cor) => `<div class="hbar"><span>${esc(lab)}</span><div class="bar"><i style="width:${clamp(v / max * 100, 2, 100)}%;background:${cor}"></i></div><b>${txt}</b></div>`;

function dadosAmp(R) { const lat = R.lat?.reps || []; return lat.length ? { max: Math.max(...lat.map(r => r.kneeMax)), sc: Math.max(...lat.map(r => r.kneeSC)) } : null; }
function dadosLR(R) { const fro = R.fro?.reps || []; return fro.length ? { L: r1(fro.reduce((s, r) => s + r.L, 0) / fro.length), R: r1(fro.reduce((s, r) => s + r.R, 0) / fro.length) } : null; }
function historico(a) {
  const nome = (a.nome || '').trim().toLowerCase();
  const xs = Object.values(S.analises).filter(x => x.id !== a.id && (x.dono || 'prof') === (S.mode) && x.status === 'aprovada' && (x.nome || '').trim().toLowerCase() === nome && x.criado < a.criado);
  const pts = xs.map(x => ({ t: x.criado, v: safeAnalyze(x)?.media })).filter(p => Number.isFinite(p.v)).sort((p, q) => p.t - q.t).slice(-5);
  const v = analyze(a).media; if (Number.isFinite(v)) pts.push({ t: a.criado, v });
  return pts;
}
function reavData(a) { const p = planoDe(a); return dataBR((a.aprovadoEm || Date.now()) + Number(p.reav || 6) * 7 * 864e5); }

// ---------- relatório do professor ----------
function resumoProf(a, R) {
  const p = planoDe(a), ex = exerciciosDe(a), vk = R.velV, vel = vk && R.V[vk].vel;
  const achados = R.achados.map(id => `${CR[id].nome.toLowerCase()} (${R.media_crit[id].score})`);
  const conf = []; for (const id of R.achados) HIP[id].hip.forEach((t, j) => { if (a.pend?.[id + '-' + j]?.st === 'conf') conf.push(t.toLowerCase()); });
  return `${esc(a.nome || 'O aluno')} foi passível de nota <b>${R.media ?? '–'}</b> (${faixa(R.media)})${R.faltam.length ? ', nota parcial' : ''}: ${notaComposta(R)}. `
    + (achados.length ? `Os pontos que baixaram a nota foram: ${esc(achados.join('; '))}. ` : 'Todos os critérios ficaram no verde. ')
    + (conf.length ? `Causas confirmadas: ${esc(conf.join('; '))}. ` : '')
    + (vel ? `Cadência média ${fmt(vel.desc)} s de descida, ${fmt(vel.pausa)} s de pausa e ${fmt(vel.sub)} s de subida (${fmt(vel.vm)} m/s)${vel.perda >= 10 ? `, com perda de ${vel.perda}% da velocidade de subida ao longo da série` : ''}. ` : '')
    + (ex.length ? `Com isso, vamos trabalhar com: <b>${esc(ex.join('; '))}</b>. ` : '')
    + `Reavaliação em ${esc(p.reav)} semanas (${reavData(a)}). ${p.fisio === 'sim' ? '<b>Encaminhar ao fisioterapeuta.</b>' : p.fisio === 'nao' ? 'Sem encaminhamento ao fisioterapeuta.' : ''}`;
}
function tabelaVista(R, k) {
  const V = R.V[k]; if (!V) return '';
  const cell = x => x ? `<td><span class="pill z${x.zone}">${x.score}</span><br><span class="small muted">${x.val} ${x.un}</span></td>` : '<td>–</td>';
  return `<div class="blk"><h3>Vista ${k}: nota ${V.nota ?? '–'} <span class="small muted">(peso ${V.pct}% na nota final)</span></h3>${svgReps(V.reps, 170)}
  <div class="scroll"><table class="notas"><thead><tr><th>Critério</th><th>Peso</th>${V.reps.map(r => `<th>Rep ${r.i + 1}</th>`).join('')}<th>Média</th></tr></thead><tbody>
  ${CRIT.filter(c => c.vista === k).map(c => `<tr><td>${esc(c.nome)}</td><td>${c.peso}</td>${V.reps.map(r => cell(r.C[c.id])).join('')}<td>${R.media_crit[c.id] ? `<b>${R.media_crit[c.id].score}</b>` : '–'}</td></tr>`).join('')}
  <tr><td><b>Nota da repetição</b></td><td></td>${V.reps.map(r => `<td><b>${r.nota ?? '–'}</b>${r.ajuste ? '<br><span class="small muted">ajustada</span>' : ''}</td>`).join('')}<td><b>${V.nota ?? '–'}</b></td></tr></tbody></table></div>
  <p class="small muted">Queda da primeira para a última repetição: ${V.queda > 0 ? V.queda + ' pontos' : 'sem queda'}.</p></div>`;
}
function blocoVel(R, aluno) {
  const k = R.velV; if (!k) return '';
  const V = R.V[k], v = V.vel;
  if (aluno) return `<div class="blk"><h3>Ritmo do movimento</h3><div class="tempos"><div><b>${fmt(v.desc)} s</b><span>para descer</span></div><div><b>${fmt(v.pausa)} s</b><span>parado no fundo</span></div><div><b>${fmt(v.sub)} s</b><span>para subir</span></div></div>
  <p class="small muted" style="margin-top:10px">Velocidade de subida em cada repetição (metros por segundo)</p>${svgVel(V.reps, 150)}
  <p class="small">${v.perda >= 20 ? `Sua subida ficou ${v.perda}% mais lenta no fim da série: sinal de que o cansaço chegou.` : v.perda >= 10 ? `Sua subida ficou ${v.perda}% mais lenta no fim da série: um pouco de cansaço, normal.` : 'Você manteve a velocidade de subida do começo ao fim.'} ${v.desc < 1 ? 'Tente descer um pouco mais devagar, com controle.' : ''}</p></div>`;
  return `<div class="blk"><h3>Velocidade e cadência <span class="small muted">(vista ${k}; informativo, não entra na nota)</span></h3>${svgVel(V.reps)}
  <div class="scroll"><table class="notas"><thead><tr><th>Rep</th><th>Descida</th><th>Pausa</th><th>Subida</th><th>Vel. média subida</th><th>Pico</th><th>Deslocamento</th></tr></thead><tbody>
  ${V.reps.filter(r => r.tempo).map(r => `<tr><td>${r.i + 1}</td><td>${fmt(r.tempo.desc)} s</td><td>${fmt(r.tempo.pausa)} s</td><td>${fmt(r.tempo.sub)} s</td><td>${fmt(r.tempo.vm)} m/s</td><td>${fmt(r.tempo.vp)} m/s</td><td>${r.tempo.desl} cm</td></tr>`).join('')}
  <tr><td><b>Média</b></td><td><b>${fmt(v.desc)} s</b></td><td><b>${fmt(v.pausa)} s</b></td><td><b>${fmt(v.sub)} s</b></td><td><b>${fmt(v.vm)} m/s</b></td><td></td><td></td></tr></tbody></table></div>
  <p class="small muted">Perda de velocidade de subida (melhor repetição → última): <b>${v.perda}%</b>. Medida pelo quadril a 15 quadros/s; margem de cerca de 0,1 s por fase. Não substitui um encoder linear.</p></div>`;
}
function relProf(a, R) {
  const p = planoDe(a), amp = dadosAmp(R), lr = dadosLR(R), ex = exerciciosDe(a);
  return `<article class="rel"><div class="blk relhead"><div><p class="small muted" style="margin:0">Relatório do professor · Agachamento livre</p><h2>${esc(a.nome || 'Aluno')}</h2><p class="small">${dataBR(a.criado)} · ${esc(a.altura)} cm · ${a.origem === 'aluno' ? 'gravado pelo aluno' : 'gravado pelo professor'} · objetivo: ${esc(OBJ[a.objetivo]?.nome || '–')}${a.historico ? ` · dor/lesão: ${esc(a.historico)}` : ''}</p></div>${svgGauge(R.media)}</div>
  <div class="blk resumo"><h3>Resumo</h3><p>${resumoProf(a, R)}</p>${R.faltam.length ? `<p class="small muted">Faltou: ${esc(R.faltam.join(', '))}.</p>` : ''}</div>
  ${tabelaVista(R, 'lateral')}${tabelaVista(R, 'frontal')}${blocoVel(R, false)}
  ${amp || lr ? `<div class="blk"><h3>Medidas</h3>${amp ? svgAmp(amp.max, amp.sc, OBJ[a.objetivo]) : ''}${amp && amp.max - amp.sc > 8 ? '<p class="small">Ganha amplitude compensando: diferença de ' + (amp.max - amp.sc) + '° entre a amplitude máxima e a sem compensação.</p>' : ''}
  ${lr ? `<p class="small muted" style="margin-bottom:4px">Joelho para dentro da ponta do pé (média das repetições)</p>${barra('Esquerdo', lr.L, 6, lr.L + ' cm', HEX[zi(lr.L <= 1.5 ? 95 : lr.L <= 3.5 ? 70 : 30)])}${barra('Direito', lr.R, 6, lr.R + ' cm', HEX[zi(lr.R <= 1.5 ? 95 : lr.R <= 3.5 ? 70 : 30)])}` : ''}</div>` : ''}
  <div class="blk"><h3>Achados e causas</h3>${R.achados.length ? R.achados.map(id => `<div class="achado"><p><b>${esc(CR[id].nome)}</b> <span class="small muted">(vista ${CR[id].vista})</span> <span class="pill ${zc(R.media_crit[id].score)}">${R.media_crit[id].score}</span><br><span class="small">Músculos: ${esc(MUSC[id])}</span></p><ul class="small">${HIP[id].hip.map((t, j) => { const q = a.pend?.[id + '-' + j] || {}; return `<li>${esc(t)}: <b>${STLAB[q.st] || 'sem resposta'}</b>${q.nota ? ` · ${esc(q.nota)}` : ''}</li>`; }).join('')}</ul></div>`).join('') : '<p>Nenhuma compensação relevante.</p>'}</div>
  <div class="blk"><h3>Plano de treino</h3>${ex.length ? `<ol>${ex.map(t => `<li>${esc(t)}</li>`).join('')}</ol>` : '<p>Seguir a progressão normal.</p>'}<p>Fisioterapeuta: <b>${p.fisio === 'sim' ? 'encaminhar' : p.fisio === 'nao' ? 'não' : 'não respondido'}</b> · Reavaliação: <b>${esc(p.reav)} semanas (${reavData(a)})</b></p>${p.msg ? `<p class="small">Mensagem ao aluno: “${esc(p.msg)}”</p>` : ''}</div>
  <div class="blk"><h3>Qualidade da captura e ajustes</h3>${['lateral', 'frontal'].filter(k => a.views?.[k]).map(k => `<p class="small"><b>Vista ${k}</b> (${a.views[k].dur}s): ${(a.views[k].check || []).map(i => `${esc(i.nome)} ${i.st === 'ok' ? '✓' : i.st === 'aviso' ? '(atenção)' : '(refazer)'}`).join(' · ')}</p>`).join('')}
  <p class="small">Pontos corrigidos à mão: ${a.correcoes || 0}. Notas ajustadas: ${Object.keys(a.ajustes || {}).length ? Object.entries(a.ajustes).map(([i, o]) => `${i.includes('-') ? i.replace(/-(\d+)$/, (_, n) => ' rep ' + (Number(n) + 1)) : 'rep ' + (Number(i) + 1)} → ${o.nota}${o.motivo ? ` (${esc(o.motivo)})` : ''}`).join('; ') : 'nenhuma'}.</p>
  <p class="small muted">Critérios e faixas: especificação do app. As causas são hipóteses confirmadas ou descartadas pelo professor.</p></div></article>`;
}

// ---------- relatório do aluno ----------
function relAluno(a, R) {
  const amp = dadosAmp(R), lr = dadosLR(R), p = planoDe(a), obj = OBJ[a.objetivo];
  const fortes = CRIT.filter(c => R.media_crit[c.id] && R.media_crit[c.id].score >= 90).map(c => c.id);
  const melhorar = R.achados.slice().sort((x, y) => R.media_crit[x].score - R.media_crit[y].score);
  const evo = historico(a);
  const prev = S.mode !== 'aluno' && a.status !== 'aprovada' ? '<p class="note small">Prévia: o aluno só recebe depois que você aprovar.</p>' : '';
  const NV = { lateral: 'Filmado de lado', frontal: 'Filmado de frente' };
  const queda = Math.max(0, ...Object.values(R.V).map(v => v.queda));
  return `${prev}<article class="rel"><div class="blk relhead"><div><p class="small muted" style="margin:0">Seu relatório de agachamento</p><h2>${esc(a.nome ? 'Olá, ' + a.nome.split(' ')[0] + '!' : 'Olá!')}</h2><p>Análise de ${dataBR(a.criado)}. Sua nota foi <b>${R.media ?? '–'}</b>: <b>${faixa(R.media)}</b>.</p>
  <p class="small">${Object.entries(R.V).map(([k, v]) => `${NV[k]}: <b>${v.nota ?? '–'}</b>`).join(' · ')}</p></div>${svgGauge(R.media)}</div>
  <div class="blk"><h3>Como ler a nota</h3><div class="legenda"><span><i style="background:${HEX[0]}"></i><b>90 a 100</b> ótima execução</span><span><i style="background:${HEX[1]}"></i><b>60 a 89</b> boa, com ajustes</span><span><i style="background:${HEX[2]}"></i><b>0 a 59</b> precisa de ajustes</span></div>
  <p class="small muted">Você foi filmado de lado e de frente. Cada vídeo tem a sua nota, e a nota final junta as duas, com mais peso para a vista de lado, que mostra mais pontos.</p></div>
  <div class="blk"><h3>Cada repetição</h3>${Object.entries(R.V).map(([k, v]) => `<p class="small" style="margin-bottom:0"><b>${NV[k]}</b></p>${svgReps(v.reps, 160)}`).join('')}<p class="small muted">${queda >= 10 ? `Sua nota caiu ${queda} pontos da primeira para a última repetição: o cansaço pesa no final da série.` : 'Você manteve a qualidade do começo ao fim da série.'}</p></div>
  <div class="blk"><h3>Seu resultado em cada ponto</h3>${CRIT.filter(c => R.media_crit[c.id]).map(c => barra(NOME_SIMPLES[c.id], R.media_crit[c.id].score, 100, R.media_crit[c.id].score, HEX[zi(R.media_crit[c.id].score)])).join('')}</div>
  ${blocoVel(R, true)}
  ${fortes.length ? `<div class="blk"><h3>O que você já faz bem</h3><ul class="ok">${fortes.map(id => `<li>${esc(FORTE[id])}</li>`).join('')}</ul></div>` : ''}
  <div class="blk"><h3>O que vamos melhorar</h3>${melhorar.length ? melhorar.map(id => `<div class="melhor"><p><b>${esc(SIMPLES[id])}</b></p><p class="small"><b>Por que importa:</b> ${esc(PORQUE[id])}</p><p class="small"><b>Dica:</b> ${esc(DICA[id])}</p><p class="small muted">Músculos envolvidos: ${esc(MUSC_SIMPLES[id])}</p></div>`).join('') : '<p>Nada a corrigir agora: sua execução ficou dentro do ideal em todos os pontos avaliados.</p>'}</div>
  ${amp ? `<div class="blk"><h3>Profundidade</h3>${svgAmp(amp.max, amp.sc, obj)}<p class="small">Você desceu até <b>${amp.max}°</b> de flexão do joelho, e até <b>${amp.sc}°</b> mantendo a postura.${obj?.min ? (amp.sc >= obj.min ? ' Isso já está na faixa ideal para o seu objetivo.' : ` Para o seu objetivo, o ideal é a partir de ${obj.min}° sem compensar.`) : ''}</p></div>` : ''}
  ${lr ? `<div class="blk"><h3>Lado esquerdo e direito</h3><p class="small muted" style="margin-bottom:4px">Quanto o joelho vai para dentro (menor é melhor)</p>${barra('Esquerdo', lr.L, 6, lr.L + ' cm', HEX[zi(lr.L <= 1.5 ? 95 : lr.L <= 3.5 ? 70 : 30)])}${barra('Direito', lr.R, 6, lr.R + ' cm', HEX[zi(lr.R <= 1.5 ? 95 : lr.R <= 3.5 ? 70 : 30)])}<p class="small">${Math.abs(lr.L - lr.R) >= 1.5 ? `O joelho ${lr.L > lr.R ? 'esquerdo' : 'direito'} entra mais que o outro.` : 'Os dois lados estão parecidos.'}</p></div>` : ''}
  ${evo.length >= 2 ? `<div class="blk"><h3>Sua evolução</h3>${svgEvol(evo)}</div>` : ''}
  <div class="blk msg"><h3>Recado do professor</h3><p>${p.msg ? esc(p.msg) : 'Vamos conversar sobre os ajustes no próximo treino.'}</p><p class="small"><b>Próxima avaliação:</b> em ${esc(p.reav)} semanas (por volta de ${reavData(a)}).</p></div></article>`;
}

// ---------- PDF ----------
let pdfLib = null;
function carregaPdf() {
  pdfLib ??= new Promise((res, rej) => { const s = document.createElement('script'); s.src = './vendor/html2pdf.bundle.min.js'; s.onload = () => res(window.html2pdf); s.onerror = () => { pdfLib = null; rej(new Error('não carregou o gerador de PDF')); }; document.head.append(s); });
  return pdfLib;
}
async function gerarPdf(a, qual) {
  const R = analyze(a);
  const lib = await carregaPdf();
  const wrap = document.createElement('div'), box = document.createElement('div');
  wrap.className = 'pdfwrap'; box.className = 'pdfbox'; wrap.append(box);
  box.innerHTML = (qual === 'prof' ? relProf(a, R) : relAluno(a, R).replace(/^<p class="note[^]*?<\/p>/, '')) + `<p class="pdfrod">Gerado em ${new Date().toLocaleString('pt-BR')} · protótipo de análise de agachamento</p>`;
  document.body.append(wrap);
  try {
    await document.fonts?.ready;
    const nome = `${qual === 'prof' ? 'relatorio-professor' : 'relatorio-aluno'}-${slug(a.nome)}-${new Date(a.criado).toISOString().slice(0, 10)}.pdf`;
    const blob = await lib().set({ margin: [10, 10, 12, 10], image: { type: 'jpeg', quality: 0.92 }, html2canvas: { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false }, jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }, pagebreak: { mode: ['css', 'legacy'], avoid: ['.blk', '.achado', '.melhor', 'tr'] } }).from(box).outputPdf('blob');
    return new File([blob], nome, { type: 'application/pdf' });
  } finally { wrap.remove(); }
}

// ---------- player e correção ----------
let loop = null;
const COL = ['#1fa35b', '#e8a400', '#e0352b'], NEU = 'rgba(255,255,255,.75)';
function segsLateral(a, R, i) {
  const z = R.lat?.zones[i], sd = R.lat?.side || 'l';
  const c = q => q == null ? COL[0] : COL[q];
  return [[P[sd + 'sh'], P[sd + 'hip'], c(z?.trunk)], [P[sd + 'hip'], P[sd + 'kn'], c(null)], [P[sd + 'kn'], P[sd + 'ank'], c(z?.shin)], [P[sd + 'ank'], P[sd + 'ft'], c(z?.foot)]];
}
function segsFrontal(a, R, i) {
  const z = R.fro?.zones[i];
  const c = q => q == null ? COL[0] : COL[q];
  return [[P.lhip, P.rhip, c(z?.hip)], [P.lhip, P.lkn, c(z?.l)], [P.lkn, P.lank, c(z?.l)], [P.rhip, P.rkn, c(z?.r)], [P.rkn, P.rank, c(z?.r)], [P.lank, P.lft, c(z?.l)], [P.rank, P.rft, c(z?.r)]];
}
function visiveis(R, k) {
  // só os pontos que entram no cálculo dos critérios
  if (k !== 'lateral') return [P.lhip, P.rhip, P.lkn, P.rkn, P.lank, P.rank, P.lft, P.rft];
  const sd = R.lat?.side || 'l';
  return ['sh', 'hip', 'kn', 'ank', 'ft'].map(n => P[sd + n]);
}
// Grade de fundo. Com zoom (Z), a grade acompanha o corpo e ganha linhas intermediárias.
function fundo(ctx, W, H, Z = Z1) {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#0b0d0c'; ctx.fillRect(0, 0, W, H);
  ctx.setTransform(Z.s, 0, 0, Z.s, -Z.ox * Z.s, -Z.oy * Z.s);
  const q = W / 16, x0 = Z.ox, x1 = Z.ox + W / Z.s, y0 = Z.oy, y1 = Z.oy + H / Z.s, fino = Z.s >= 1.8;
  ctx.lineWidth = 1 / Z.s;
  const linha = (n, sub) => sub ? 'rgba(255,255,255,.07)' : n % 4 ? 'rgba(255,255,255,.13)' : 'rgba(255,255,255,.26)';
  const passo = fino ? q / 2 : q;
  for (let n = Math.floor(x0 / passo); n * passo <= x1; n++) { const sub = fino && n % 2 !== 0; ctx.strokeStyle = linha(fino ? n / 2 : n, sub); ctx.beginPath(); ctx.moveTo(n * passo, y0); ctx.lineTo(n * passo, y1); ctx.stroke(); }
  for (let n = Math.floor((H - y1) / passo); H - n * passo >= y0; n++) { const sub = fino && n % 2 !== 0; const y = H - n * passo; ctx.strokeStyle = linha(fino ? n / 2 : n, sub); ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke(); }
}
const Z1 = { s: 1, ox: 0, oy: 0 };
// Zoom: enquadra a área por onde os pontos passam na série inteira (fixa, para a imagem não "dançar")
const zcache = new WeakMap();
function zoomDe(a, R, k, W, H) {
  if (!S.zoom) return Z1;
  const V = a.views[k], key = V.frames;
  if (zcache.has(key)) return zcache.get(key);
  const xs = [], ys = [], js = visiveis(R, k);
  for (const f of V.frames) if (f.p) for (const j of js) { xs.push(f.p[j * 3] * W); ys.push(f.p[j * 3 + 1] * H); }
  if (!xs.length) return Z1;
  xs.sort((p, q) => p - q); ys.sort((p, q) => p - q);
  const pc = (v, t) => v[Math.floor((v.length - 1) * t)];
  const Z = enquadrar(clamp(pc(xs, 0.01), 0, W), clamp(pc(xs, 0.99), 0, W), clamp(pc(ys, 0.01), 0, H), clamp(pc(ys, 0.99), 0, H), W, H);
  Z.ox = clamp(Z.ox, 0, W - W / Z.s); Z.oy = clamp(Z.oy, 0, H - H / Z.s);   // nunca mostra área fora do vídeo
  zcache.set(key, Z); return Z;
}
function enquadrar(x0, x1, y0, y1, W, H, folga = 0.18) {
  const bw = Math.max(x1 - x0, W * 0.05), bh = Math.max(y1 - y0, H * 0.05);
  const s = clamp(Math.min(W / (bw * (1 + 2 * folga)), H / (bh * (1 + 2 * folga))), 1, 4);
  return { s, ox: (x0 + x1) / 2 - W / (2 * s), oy: (y0 + y1) / 2 - H / (2 * s) };
}
// Pinta um quadro: fundo (grade ou vídeo ampliado) e esqueleto, com o zoom aplicado
function pintar(ctx, a, R, k, i, W, H, hi, vid) {
  const Z = zoomDe(a, R, k, W, H);
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
  if (!vid || S.soEsq) fundo(ctx, W, H, Z);
  else if (Z !== Z1 && vid.readyState >= 2) { ctx.setTransform(Z.s, 0, 0, Z.s, -Z.ox * Z.s, -Z.oy * Z.s); ctx.drawImage(vid, 0, 0, W, H); }
  ctx.setTransform(Z.s, 0, 0, Z.s, -Z.ox * Z.s, -Z.oy * Z.s);
  drawSkel(ctx, a, R, k, i, W, H, hi, Z.s);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return Z;
}
// quadro mais próximo com pose detectada (até 0,4 s), para o esqueleto não piscar
function perto(V, i, max = 6) { for (let d = 0; d <= max; d++) { if (V.frames[i - d]?.p) return i - d; if (V.frames[i + d]?.p) return i + d; } return i; }
function drawSkel(ctx, a, R, k, i, W, H, hi, zs = 1) {
  i = perto(a.views[k], i); const f = a.views[k].frames[i]; if (!f?.p) return;
  const X = j => f.p[j * 3] * W, Y = j => f.p[j * 3 + 1] * H;
  ctx.lineCap = 'round'; ctx.lineWidth = Math.max(3, W / 160) / Math.sqrt(zs);
  for (const [p1, p2, col] of (k === 'lateral' ? segsLateral : segsFrontal)(a, R, i)) { ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(X(p1), Y(p1)); ctx.lineTo(X(p2), Y(p2)); ctx.stroke(); }
  const rad = Math.max(4, W / 110) / Math.sqrt(zs);
  for (const j of visiveis(R, k)) { ctx.beginPath(); ctx.arc(X(j), Y(j), hi === j ? rad * 1.6 : rad, 0, 7); if (hi === j) { ctx.strokeStyle = '#ffd400'; ctx.lineWidth = Math.max(2, W / 400) / zs; ctx.stroke(); } else { ctx.fillStyle = '#fff'; ctx.fill(); } }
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
  const vis = () => { vid.style.visibility = S.soEsq || S.zoom ? 'hidden' : 'visible'; };
  if (useVid) { vid.src = src; vis(); } else { vid.style.display = 'none'; ov.style.position = 'static'; }
  if (useVid) vid.onerror = () => { vid.style.display = 'none'; ov.style.position = 'static'; };
  const dur = V.dur;
  const tNow = () => useVid && vid.readyState >= 1 ? vid.currentTime : clock;
  const go = t => { t = clamp(t, 0, dur); clock = t; if (useVid) vid.currentTime = t; };
  const rr = rv(R, k), t0 = rr.length ? rr[Math.min(S.rep, rr.length - 1)].src.t[1] : 0;
  go(t0);
  if (useVid) vid.onloadedmetadata = () => go(t0);
  function frame(ts) {
    if (playing && !useVid) { clock += (ts - last) / 1000 * (S.lento ? 0.5 : 1); if (clock > dur) { clock = dur; playing = false; btn.textContent = 'Reproduzir'; } }
    last = ts;
    const t = tNow(), i = clamp(Math.round(t / STEP), 0, V.frames.length - 1);
    pintar(ctx, a, R, k, i, W, H, null, useVid && vid.style.display !== 'none' ? vid : null);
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
  so.onchange = () => { S.soEsq = so.checked; if (useVid) vis(); };
}

function setupFix(a, R) {
  const k = S.vista, V = a.views[k], vid = document.getElementById('vid'), ov = document.getElementById('ov');
  const rr = rv(R, k); if (!rr.length) return;
  const rep = rr[Math.min(S.rep, rr.length - 1)].src;
  const i = perto(V, rep.b), W = V.w, H = V.h;
  ov.width = W; ov.height = H;
  const ctx = ov.getContext('2d');
  const src = videoSrc(a, k);
  let drag = null, hi = null;
  let Z = Z1;
  const draw = () => { Z = pintar(ctx, a, R, k, i, W, H, hi, src && vid.style.display !== 'none' ? vid : null); };
  if (src) { vid.src = src; vid.onloadeddata = () => { vid.currentTime = V.frames[i].t; }; vid.onseeked = draw; vid.onerror = () => { vid.style.display = 'none'; ov.style.position = 'static'; draw(); }; }
  else { vid.style.display = 'none'; ov.style.position = 'static'; }
  const vis = () => { if (src) vid.style.visibility = S.soEsq || S.zoom ? 'hidden' : 'visible'; };
  vis(); draw();
  const so = document.getElementById('soesq');
  if (so) so.onchange = () => { S.soEsq = so.checked; vis(); draw(); };
  // posição do dedo convertida para coordenadas do vídeo (desfaz o zoom)
  const pos = e => { const b = ov.getBoundingClientRect(); const sx = (e.clientX - b.left) / b.width * W, sy = (e.clientY - b.top) / b.height * H; return [(Z.ox + sx / Z.s) / W, (Z.oy + sy / Z.s) / H]; };
  ov.onpointerdown = e => {
    const [x, y] = pos(e), f = V.frames[i]; if (!f.p) return;
    let best = -1, bd = 1e9;
    for (const j of visiveis(R, k)) { const d = Math.hypot((f.p[j * 3] - x) * W, (f.p[j * 3 + 1] - y) * H); if (d < bd) { bd = d; best = j; } }
    if (bd > W / 12 / Z.s) return;
    drag = { j: best, x0: f.p[best * 3], y0: f.p[best * 3 + 1] }; hi = best; ov.setPointerCapture(e.pointerId); draw(); lupa(drag.x0, drag.y0);
  };
  ov.onpointermove = e => { if (!drag) return; const [x, y] = pos(e), f = V.frames[i]; f.p[drag.j * 3] = clamp(x, 0, 1); f.p[drag.j * 3 + 1] = clamp(y, 0, 1); draw(); lupa(f.p[drag.j * 3], f.p[drag.j * 3 + 1]); document.getElementById('fixmsg').textContent = `Movendo: ${PNAME[drag.j]}`; };
  // Lupa: mostra ampliada (3x) a região em volta do ponto, acima do dedo, com uma mira no centro
  const lp = document.getElementById('lupa'), lctx = lp?.getContext('2d');
  function lupa(x, y) {
    if (!lp) return;
    const b = ov.getBoundingClientRect(), C = 150, ZL = 3, dpr = 2;
    lp.width = lp.height = C * dpr; lp.style.display = 'block';
    const half = C / ZL / 2 * (W / b.width);         // meia janela da região, em pixels da tela do vídeo
    const cx = (x * W - Z.ox) * Z.s, cy = (y * H - Z.oy) * Z.s;   // ponto na tela (com zoom)
    lctx.save(); lctx.beginPath(); lctx.arc(C, C, C - 2, 0, 7); lctx.clip();
    lctx.fillStyle = '#0b0d0c'; lctx.fillRect(0, 0, C * dpr, C * dpr);
    if (src && !S.soEsq && Z === Z1 && vid.videoWidth) { const fx = vid.videoWidth / W; lctx.drawImage(vid, (cx - half) * fx, (cy - half) * fx, 2 * half * fx, 2 * half * fx, 0, 0, C * dpr, C * dpr); }
    lctx.drawImage(ov, cx - half, cy - half, 2 * half, 2 * half, 0, 0, C * dpr, C * dpr);
    lctx.strokeStyle = '#ffd400'; lctx.lineWidth = 2;
    lctx.beginPath(); lctx.moveTo(C, C - 26); lctx.lineTo(C, C - 8); lctx.moveTo(C, C + 8); lctx.lineTo(C, C + 26); lctx.moveTo(C - 26, C); lctx.lineTo(C - 8, C); lctx.moveTo(C + 8, C); lctx.lineTo(C + 26, C); lctx.stroke();
    lctx.restore();
    lctx.strokeStyle = '#fff'; lctx.lineWidth = 4; lctx.beginPath(); lctx.arc(C, C, C - 2, 0, 7); lctx.stroke();
    const px = cx / W * b.width, py = cy / H * b.height;
    lp.style.left = clamp(px - C / 2, 0, b.width - C) + 'px';
    lp.style.top = (py - C - 40 >= 0 ? py - C - 40 : Math.min(py + 40, b.height - C)) + 'px';
  }
  ov.onpointerup = ov.onpointercancel = async () => {
    if (lp) lp.style.display = 'none';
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

// ---------- comparar repetições (modo esqueleto) ----------
const CCOR = ['#4ea1ff', '#ff5fd2', '#ffffff'];
function compSel(R, k) {
  const n = rv(R, k).length;
  S.compSel = (S.compSel || []).filter(i => i < n);
  if (!S.compSel.length && n) S.compSel = n > 1 ? [0, n - 1] : [0];
  return S.compSel;
}
// pontos do quadro mais baixo de cada repetição, alinhados pelo pé (lateral) ou pelo meio dos pés (frontal)
function compPontos(a, R, k) {
  const V = a.views[k], W = V.w, H = V.h, rr = rv(R, k), sd = R.lat?.side || 'l';
  const anc = f => k === 'lateral' ? [f.p[P[sd + 'ank'] * 3] * W, f.p[P[sd + 'ank'] * 3 + 1] * H] : [(f.p[P.lank * 3] + f.p[P.rank * 3]) / 2 * W, (f.p[P.lank * 3 + 1] + f.p[P.rank * 3 + 1]) / 2 * H];
  let base = null;
  return compSel(R, k).map((ri, n) => {
    const f = V.frames[perto(V, rr[ri].src.b)]; if (!f?.p) return null;
    const [ax, ay] = anc(f); base ??= [ax, ay];
    const pt = j => [f.p[j * 3] * W - ax + base[0], f.p[j * 3 + 1] * H - ay + base[1]];
    return { ri, cor: CCOR[n], pt, rep: rr[ri] };
  }).filter(Boolean);
}
// Medidas no ponto mais baixo, com a faixa de referência de cada uma (z: 0 verde, 1 amarelo, 2 vermelho, null sem faixa)
function compMedidas(a, R, k, c) {
  const sd = R.lat?.side || 'l', s = R[k === 'lateral' ? 'lat' : 'fro']?.scale || 0, obj = a.objetivo;
  const nota = { nome: 'Nota da repetição', txt: c.rep.nota ?? '–', z: c.rep.nota == null ? null : zi(c.rep.nota), ref: 'verde 90–100 · amarelo 60–89 · vermelho 0–59' };
  if (k === 'lateral') {
    const g = n => c.pt(P[sd + n]), sh = g('sh'), hp = g('hip'), kn = g('kn'), an = g('ank');
    const fj = r0(180 - angAt(hp, kn, an)), fq = r0(180 - angAt(sh, hp, kn)), tr = r0(incl(hp, sh)), tb = r0(incl(an, kn));
    const al = R.lat?.allow || 0, dif = Math.abs(tr - tb), d = r1((hp[1] - kn[1]) * s);
    const min = OBJ[obj]?.min;
    return [
      { nome: 'Flexão do joelho', txt: fj + '°', z: min ? zone(Math.max(0, min - fj), 0, 10) : null, ref: min ? `objetivo ${OBJ[obj].nome.toLowerCase()}: ideal ≥ ${min}° · aceitável ${min - 10}–${min - 1}°` : obj === 'forca' ? 'força: a referência é o quadril na linha do joelho (abaixo)' : obj === 'dor' ? 'dor ou adaptação: até onde não há dor (avaliação do professor)' : 'escolha o objetivo para ver a faixa' },
      { nome: 'Flexão do quadril', txt: fq + '°', z: null, ref: 'sem valor ideal: acompanha a profundidade e a inclinação do tronco' },
      { nome: 'Inclinação do tronco', txt: tr + '°', z: null, ref: 'sem valor ideal isolado: depende das proporções e da posição da barra; compare com a tíbia' },
      { nome: 'Inclinação da tíbia', txt: tb + '°', z: null, ref: 'sem valor ideal isolado: joelho passar da ponta do pé é aceitável; compare com o tronco' },
      { nome: 'Diferença tronco × tíbia', txt: dif + '°', z: zone(dif, 10 + al, 20 + al), ref: `ideal ≤ ${r0(10 + al)}° (tronco paralelo à tíbia) · aceitável ≤ ${r0(20 + al)}°${al > 0.5 ? ` (inclui +${r0(al)}° pelas proporções)` : ''}` },
      { nome: 'Quadril em relação ao joelho', txt: d >= 0 ? d + ' cm abaixo' : -d + ' cm acima', z: obj === 'forca' ? zone(Math.max(0, -d), 0, 5) : null, ref: obj === 'forca' ? 'força: ideal na linha ou abaixo do joelho (paralelo) · aceitável até 5 cm acima' : 'paralelo = quadril na linha do joelho; vale como faixa só no objetivo força' },
      nota];
  }
  const L = c.rep.src.L, Rr = c.rep.src.R, g = j => c.pt(j);
  const jk = Math.abs(g(P.lkn)[0] - g(P.rkn)[0]), jt = Math.abs(g(P.lank)[0] - g(P.rank)[0]), ab = jt ? r1(jk / jt) : null, dq = c.rep.C[7]?.val;
  return [
    { nome: 'Joelho E para dentro da ponta do pé', txt: L + ' cm', z: zone(L, 1.5, 3.5), ref: 'ideal ≤ 1,5 cm · aceitável ≤ 3,5 cm' },
    { nome: 'Joelho D para dentro da ponta do pé', txt: Rr + ' cm', z: zone(Rr, 1.5, 3.5), ref: 'ideal ≤ 1,5 cm · aceitável ≤ 3,5 cm' },
    { nome: 'Desvio lateral do quadril', txt: (dq ?? '–') + ' cm', z: dq == null ? null : zone(dq, 2, 4), ref: 'ideal ≤ 2 cm · aceitável ≤ 4 cm' },
    { nome: 'Abertura joelhos ÷ tornozelos', txt: ab != null ? fmt(ab) + 'x' : '–', z: ab == null ? null : ab >= 1 ? 0 : ab >= 0.9 ? 1 : 2, ref: 'ideal ≥ 1,0 (joelhos pelo menos tão abertos quanto os tornozelos) · aceitável 0,9–1,0' },
    nota];
}
function compHtml(a, R, k) {
  const rr = rv(R, k); if (rr.length < 2) return `<p class="note">É preciso ao menos 2 repetições na vista ${k} para comparar.</p>`;
  const sel = compSel(R, k), cs = compPontos(a, R, k);
  const med = cs.map(c => compMedidas(a, R, k, c));
  return `<p class="small" style="margin-top:10px">Escolha até 3 repetições. Cada uma aparece no seu ponto mais baixo, com uma cor, sobreposta e alinhada pelo ${k === 'lateral' ? 'tornozelo' : 'meio dos pés'}.</p>
  <div class="reps">${rr.map(r => { const n = sel.indexOf(r.i); return `<button data-act="compsel" data-rep="${r.i}" aria-pressed="${n >= 0}" style="${n >= 0 ? `border:3px solid ${CCOR[n] === '#ffffff' ? '#151a16' : CCOR[n]}` : ''}">Rep ${r.i + 1} <span class="pill ${zc(r.nota)}">${r.nota ?? '–'}</span></button>`; }).join('')}</div>
  <div class="stage" id="stage"><div class="frame"><canvas id="compcv"></canvas></div></div>
  <div class="scroll"><table class="notas comp"><thead><tr><th>Medida no ponto mais baixo</th>${cs.map(c => `<th><span class="dot" style="background:${c.cor}"></span>Rep ${c.ri + 1}</th>`).join('')}<th>Referência</th></tr></thead><tbody>
  ${(med[0] || []).map((m, j) => `<tr><td>${m.nome}</td>${med.map(x => `<td>${x[j].z != null ? `<span class="pill z${x[j].z}">${x[j].txt}</span>` : `<b>${x[j].txt}</b>`}</td>`).join('')}<td class="small muted">${esc(m.ref)}</td></tr>`).join('')}</tbody></table></div>
  <details class="legenda-ref"><summary>De onde vêm as referências</summary><ul class="small">
  ${k === 'lateral' ? `<li><b>Flexão do joelho:</b> a amplitude ideal depende do objetivo. Agachamento profundo (cerca de 140°) desenvolve mais glúteo máximo e adutores que o parcial (cerca de 90°), com ganho parecido de quadríceps (Kubo e colegas, 2019; Bloomquist e colegas, 2013).</li>
  <li><b>Tronco × tíbia:</b> tronco aproximadamente paralelo à tíbia é um dos critérios técnicos de avaliação do agachamento (Myer e colegas, 2014). Os limites de 10° e 20° são do app, com tolerância extra para quem tem fêmur longo.</li>
  <li><b>Tíbia e joelho à frente:</b> impedir o joelho de passar da ponta do pé aumenta a inclinação do tronco e a carga no quadril e na lombar (Fry e colegas, 2003). Por isso a tíbia não tem limite próprio.</li>
  <li><b>Quadril em relação ao joelho:</b> o "paralelo" das regras de powerlifting é o quadril na altura do topo do joelho. O app compara o centro do quadril com o centro do joelho, o que é uma aproximação.</li>
  <li><b>Flexão do quadril:</b> não há valor ideal publicado. Ela acompanha a profundidade e a inclinação do tronco.</li>`
  : `<li><b>Joelho para dentro (valgo) e desvio do quadril:</b> fazem parte dos critérios de avaliação do agachamento (Myer e colegas, 2014). Os limites em centímetros são do app e estão em calibração.</li>
  <li><b>Abertura joelhos ÷ tornozelos:</b> referência do app. Abaixo de 1,0, os joelhos ficam mais fechados que os tornozelos no fundo.</li>`}
  <li>Verde, amarelo e vermelho só aparecem nas medidas que têm faixa de referência.</li></ul></details>
  <p class="small muted">As medidas são calculadas no quadro mostrado, com os pontos como estão (inclusive os corrigidos por você).</p>`;
}
function setupComp(a, R) {
  const k = S.vista, V = a.views[k], cv = document.getElementById('compcv'); if (!cv) return;
  const W = V.w, H = V.h; cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'), cs = compPontos(a, R, k);
  const sd = R.lat?.side || 'l';
  const segs = k === 'lateral' ? [['sh', 'hip'], ['hip', 'kn'], ['kn', 'ank'], ['ank', 'ft']].map(([p, q]) => [P[sd + p], P[sd + q]]) : [[P.lhip, P.rhip], [P.lhip, P.lkn], [P.lkn, P.lank], [P.rhip, P.rkn], [P.rkn, P.rank], [P.lank, P.lft], [P.rank, P.rft]];
  const js = visiveis(R, k), xs = [], ys = [];
  for (const c of cs) for (const j of js) { const [x, y] = c.pt(j); xs.push(x); ys.push(y); }
  const Z = S.zoom && xs.length ? enquadrar(Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys), W, H, 0.15) : Z1;
  fundo(ctx, W, H, Z);
  ctx.setTransform(Z.s, 0, 0, Z.s, -Z.ox * Z.s, -Z.oy * Z.s);
  ctx.lineCap = 'round';
  cs.forEach(c => {
    ctx.strokeStyle = c.cor; ctx.fillStyle = c.cor; ctx.lineWidth = Math.max(3, W / 170) / Math.sqrt(Z.s); ctx.globalAlpha = 0.9;
    for (const [p, q] of segs) { const [x1, y1] = c.pt(p), [x2, y2] = c.pt(q); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
    for (const j of js) { const [x, y] = c.pt(j); ctx.beginPath(); ctx.arc(x, y, Math.max(4, W / 120) / Math.sqrt(Z.s), 0, 7); ctx.fill(); }
  });
  ctx.globalAlpha = 1; ctx.setTransform(1, 0, 0, 1, 0, 0);
}
function after() {
  if (loop) { cancelAnimationFrame(loop); loop = null; }
  if (S.view === 'analise' && S.cur && S.mode !== 'aluno') {
    const R = analyze(S.cur);
    if (S.comp) setupComp(S.cur, R);
    else if (document.getElementById('ov')) (S.fix ? setupFix : setupPlayer)(S.cur, R);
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
  else if (act === 'abrir') { const doc = S.analises[b.dataset.id]; if (!doc) return; S.cur = carregar(doc); await videosDe(S.cur); S.desatualizada = false;
    if (SY.senha && ['lateral', 'frontal'].some(k => S.cur.views?.[k] && !S.sess[S.cur.id]?.[k])) { b.textContent = 'Baixando vídeos…'; b.disabled = true; await baixarVideos(S.cur); }
    S.msg = null; S.view = 'analise'; S.etapa = null; S.fix = false; S.comp = false; S.compSel = null; S.faltou = null; S.relQual = 'prof'; S.rep = 0; S.vista = null; render(); }
  else if (act === 'reenviar') { S.cur = carregar(S.analises[b.dataset.id]); await videosDe(S.cur); S.view = 'enviar'; render(); }
  else if (act === 'enviar') {
    const a = S.cur, files = [pacote(a, 'envio')];
    if (document.getElementById('comvideo')?.checked) for (const k of ['lateral', 'frontal']) { try { const v = await IDB.getVideo(a.id + ':' + k); if (v) files.push(new File([v], `${a.id}-${k}${extDe(v)}`, { type: v.type || 'video/mp4' })); } catch (e) {} }
    const r = await compartilhar(files, 'Agachamento de ' + (a.nome || 'aluno'));
    S.msg = r === 'ok' ? 'Enviado. Quando o professor revisar, ele manda o relatório para você importar aqui.' : r === 'baixado' ? 'Os arquivos foram baixados; envie-os ao professor pelo WhatsApp como documento.' : 'Envio cancelado.';
    render();
  } else if (act === 'relatorio') {
    const files = [pacote(S.cur, 'relatorio')]; try { files.push(await gerarPdf(S.cur, 'aluno')); } catch (e) {}
    const r = await compartilhar(files, 'Relatório de agachamento');
    S.msg = r === 'ok' ? 'Relatório enviado. O aluno importa o arquivo no modo aluno.' : r === 'baixado' ? 'Arquivo baixado; envie ao aluno pelo WhatsApp como documento.' : 'Envio cancelado.';
    render();
  }
  else if (act === 'etapa') { S.etapa = Number(b.dataset.i); S.faltou = null; S.fix = false; S.comp = false; render(); scrollTo(0, 0); }
  else if (act === 'confirmar') {
    const a = S.cur, k = b.dataset.k, R = analyze(a);
    lerPlano();
    const f = faltaEtapa(a, R, k);
    if (f.length) { S.faltou = f.join('; '); render(); document.querySelector('[role=alert]')?.scrollIntoView({ block: 'center' }); return; }
    a.etapas ??= {}; a.etapas[k] = true; S.faltou = null; S.fix = false;
    await salvar(a); S.etapa = Math.min(S.etapa + 1, ETAPAS.length - 1); render(); scrollTo(0, 0);
  }
  else if (act === 'sync-on') { const v = document.getElementById('sync-senha')?.value || ''; if (v.length < 8) { S.msg = 'A senha precisa ter ao menos 8 caracteres.'; render(); return; } b.disabled = true; await ativarSync(v); }
  else if (act === 'sync-agora') { sincronizar(); }
  else if (act === 'sync-off') { SY.senha = null; syncSalvar(); S.sync = { st: 'off' }; S.msg = 'Sincronização desligada neste aparelho. Os dados continuam aqui e na nuvem.'; render(); }
  else if (act === 'copiar') {
    const list = b.dataset.id ? [S.analises[b.dataset.id]] : lista();
    const r = await compartilhar(await arquivosCopia(list), 'Análises de agachamento');
    S.msg = r === 'ok' ? 'Arquivos enviados. No outro aparelho, use Importar arquivo e selecione o .json e os vídeos juntos.' : r === 'baixado' ? 'Arquivos baixados. No outro aparelho, use Importar arquivo e selecione o .json e os vídeos juntos.' : 'Cancelado.';
    render();
  }
  else if (act === 'fix') { S.fix = !S.fix; S.comp = false; render(); }
  else if (act === 'zoom') { S.zoom = !S.zoom; render(); }
  else if (act === 'comp') { S.comp = !S.comp; S.fix = false; render(); }
  else if (act === 'compsel') { const i = Number(b.dataset.rep), sel = S.compSel || []; S.compSel = sel.includes(i) ? sel.filter(x => x !== i) : [...sel, i].slice(-3); if (!S.compSel.length) S.compSel = [i]; render(); }
  else if (act === 'relqual') { S.relQual = b.dataset.q; render(); }
  else if (act === 'pdf') {
    const out = document.getElementById('pdfmsg'), a = S.cur;
    b.disabled = true; if (out) out.textContent = 'Gerando o PDF…';
    try { const f = await gerarPdf(a, b.dataset.qual); const r = await compartilhar([f], f.name); if (out) out.textContent = r === 'ok' ? 'PDF compartilhado.' : r === 'baixado' ? 'PDF baixado.' : 'Cancelado.'; }
    catch (err) { if (out) out.textContent = 'Não foi possível gerar o PDF: ' + (err?.message || err); }
    b.disabled = false;
  }
  else if (act === 'vista') { S.vista = b.dataset.v; S.rep = 0; S.compSel = null; render(); }
  else if (act === 'rep') { S.rep = Number(b.dataset.rep); render(); }
  else if (act === 'lento') { S.lento = !S.lento; render(); }
  else if (act === 'concluir') concluir();
  else if (act === 'aprovar') { S.cur.status = 'aprovada'; S.cur.aprovadoEm = Date.now(); await salvar(S.cur); if (S.cur.origem === 'aluno') { const out = document.getElementById('pdfmsg'); if (out) out.textContent = 'Gerando o PDF do aluno…'; const files = [pacote(S.cur, 'relatorio')]; try { files.push(await gerarPdf(S.cur, 'aluno')); } catch (e) {} const r = await compartilhar(files, 'Relatório de agachamento'); S.msg = r === 'ok' ? 'Relatório enviado ao aluno.' : r === 'baixado' ? 'Arquivo do relatório baixado; envie ao aluno pelo WhatsApp como documento.' : 'Aprovada. Use "Enviar relatório ao aluno" quando quiser mandar.'; } render(); }
  else if (act === 'pend') {
    const a = S.cur; a.pend ??= {};
    const k = b.dataset.k, cur = a.pend[k] || {};
    a.pend[k] = { ...cur, st: cur.st === b.dataset.st ? null : b.dataset.st };
    await salvar(a); render();
  } else if (act === 'ajuste') {
    const a = S.cur, i = b.dataset.v + '-' + b.dataset.rep, n = document.getElementById('ov-nota').value, m = document.getElementById('ov-motivo').value;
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
    d.erro = null; d.erroSlot = null; d.busy = { slot: k, p: 0, msg: 'Preparando…' }; render();
    document.querySelector('.busy')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    try {
      let lastR = 0;
      const v = await processVideo(file, (p, msg) => { d.busy = { slot: k, p, msg: `Vista ${k}: ${msg}` }; const now = Date.now(); if (now - lastR > 300) { lastR = now; render(); } });
      v.check = checklist(v, k);
      v.file = file;
      d.views[k] = v;
    } catch (err) { d.erro = 'Não foi possível analisar o vídeo: ' + (err?.message || err); d.erroSlot = k; }
    d.busy = null; render();
  } else if (t.id === 'imp') { if (t.files?.length) await importar(t.files);
  } else if (t.id === 'comvideo') { S.comVideo = t.checked;
  } else if (t.id === 'a-obj') { S.cur.objetivo = t.value; S.faltou = null; await salvar(S.cur); render(); }
  else if (t.id === 'a-carga') { S.cur.carga = t.value; S.faltou = null; await salvar(S.cur); render(); }
  else if (t.dataset.planoex != null || t.name === 'fisio' || ['p-extra', 'p-msg', 'p-reav'].includes(t.id)) { lerPlano(); await salvar(S.cur); }
  else if (t.dataset.pendnota) { const a = S.cur; a.pend ??= {}; a.pend[t.dataset.pendnota] = { ...(a.pend[t.dataset.pendnota] || {}), nota: t.value }; await salvar(a); }
});

function lerPlano() {
  const a = S.cur; if (!a || S.view !== 'analise') return;
  const p = planoDe(a), g = id => document.getElementById(id);
  if (g('p-extra')) p.extra = g('p-extra').value;
  if (g('p-msg')) p.msg = g('p-msg').value;
  if (g('p-reav')) p.reav = Number(g('p-reav').value);
  const fi = document.querySelector('input[name=fisio]:checked'); if (fi) p.fisio = fi.value;
  const ex = [...document.querySelectorAll('[data-planoex]')]; if (ex.length) p.ex = ex.filter(x => x.checked).map(x => x.dataset.planoex);
}
async function concluir() {
  lerForm();
  const d = S.draft;
  if (!d.nome || !(Number(d.altura) > 100)) { d.erroSlot = null; d.erro = 'Preencha o nome e a altura em centímetros (a altura é usada para converter medidas em cm).'; render(); return; }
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
  S.view = 'analise'; S.etapa = null; S.fix = false; S.comp = false; S.compSel = null; S.faltou = null; S.relQual = 'prof'; S.rep = 0; S.vista = null; render();
}
function alertBox(msg) { const p = document.createElement('p'); p.className = 'note'; p.textContent = msg; app.prepend(p); }

render();
connect();
}
