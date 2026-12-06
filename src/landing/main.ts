/**
 * ECLIPSE PROTOCOL — presentation website (presentazione/index.html).
 * Star field with parallax, reveal-on-scroll and the v1.2 / v1.3 comparison slider.
 * Everything degrades gracefully: without JS the page is fully readable, and
 * `prefers-reduced-motion` gets a static star field and no reveal animations.
 */
import './landing.css';

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

document.documentElement.classList.add('js');

// ---------------------------------------------------------------------------
// Hero star field
// ---------------------------------------------------------------------------

/** x / y are normalised (0-1), so a resize only rescales the field instead of reshuffling it. */
type Star = { x: number; y: number; z: number; r: number; tw: number; hue: number };

/** Most stars ever drawn; a smaller canvas simply draws the first N of the same field. */
const MAX_STARS = 260;

function initStars(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const stars: Star[] = [];
  let w = 0;
  let h = 0;
  let dpr = 1;
  let px = 0;
  let py = 0;
  let tx = 0;
  let ty = 0;
  let visible = true;
  let raf = 0;

  let count = 0;
  // Generated once: mobile browsers fire 'resize' whenever the address bar shows / hides, and
  // the field must not jump each time.
  for (let i = 0; i < MAX_STARS; i++) {
    const z = Math.random();
    stars.push({
      x: Math.random(),
      y: Math.random(),
      z,
      r: 0.4 + z * 1.4,
      tw: Math.random() * Math.PI * 2,
      hue: Math.random() < 0.12 ? (Math.random() < 0.5 ? 340 : 172) : 220,
    });
  }

  const resize = (force = false): void => {
    const rect = canvas.getBoundingClientRect();
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
    const nw = Math.max(1, Math.round(rect.width));
    const nh = Math.max(1, Math.round(rect.height));
    if (!force && nw === w && nh === h && nextDpr === dpr) return;
    dpr = nextDpr;
    w = nw;
    h = nh;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    count = Math.round(Math.min(MAX_STARS, (w * h) / 5200));
    if (reducedMotion.matches) draw(0);
  };

  const draw = (t: number): void => {
    ctx.clearRect(0, 0, w, h);
    px += (tx - px) * 0.05;
    py += (ty - py) * 0.05;
    const scroll = Math.min(window.scrollY, h);
    for (let i = 0; i < count; i++) {
      const s = stars[i]!;
      const depth = 0.25 + s.z * 0.75;
      const drift = reducedMotion.matches ? 0 : t * 0.004 * depth;
      let x = (s.x * w + drift - px * 26 * depth) % w;
      if (x < 0) x += w;
      const y = s.y * h - py * 18 * depth - scroll * 0.25 * depth;
      const yy = ((y % h) + h) % h;
      const twinkle = reducedMotion.matches ? 0.8 : 0.55 + 0.45 * Math.sin(s.tw + t * 0.0018 * (0.5 + s.z));
      const sat = s.hue === 220 ? 30 : 100;
      ctx.fillStyle = `hsla(${s.hue}, ${sat}%, ${s.hue === 220 ? 92 : 70}%, ${(0.25 + 0.6 * s.z) * twinkle})`;
      ctx.fillRect(Math.round(x), Math.round(yy), s.r, s.r);
    }
  };

  const loop = (t: number): void => {
    raf = 0;
    if (!visible || document.hidden || reducedMotion.matches) return;
    draw(t);
    raf = requestAnimationFrame(loop);
  };
  const start = (): void => {
    if (!raf && visible && !document.hidden && !reducedMotion.matches) raf = requestAnimationFrame(loop);
  };

  resize(true);
  window.addEventListener('resize', () => resize(), { passive: true });
  window.addEventListener(
    'pointermove',
    (e) => {
      tx = e.clientX / window.innerWidth - 0.5;
      ty = e.clientY / window.innerHeight - 0.5;
    },
    { passive: true },
  );
  document.addEventListener('visibilitychange', start);
  reducedMotion.addEventListener('change', () => {
    resize(true);
    start();
  });
  new IntersectionObserver((entries) => {
    visible = entries.some((en) => en.isIntersecting);
    start();
  }).observe(canvas);
  start();
}

// ---------------------------------------------------------------------------
// Reveal on scroll (only for content below the first screen, so nothing flashes)
// ---------------------------------------------------------------------------

function initReveal(): void {
  if (reducedMotion.matches || !('IntersectionObserver' in window)) return;
  const targets = document.querySelectorAll<HTMLElement>(
    '.sec-head, .faction, .loop, .shot, .station, .role, .presets li, .armory-stats, .steps li, .controls, .mp-card, .phone, .numbers > *, .tech li, .compare-block, .timeline, .finale__in',
  );
  const io = new IntersectionObserver(
    (entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        en.target.classList.add('is-in');
        io.unobserve(en.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
  );
  for (const el of targets) {
    if (el.getBoundingClientRect().top < window.innerHeight) continue;
    el.classList.add('reveal');
    io.observe(el);
  }
}

// ---------------------------------------------------------------------------
// v1.2 / v1.3 comparison slider
// ---------------------------------------------------------------------------

function initCompare(): void {
  const fig = document.querySelector<HTMLElement>('.compare');
  const range = fig?.querySelector<HTMLInputElement>('.compare__range');
  const stage = fig?.querySelector<HTMLElement>('.compare__stage');
  const before = fig?.querySelector<HTMLImageElement>('.compare__before');
  const after = fig?.querySelector<HTMLImageElement>('.compare__after');
  if (!fig || !range || !stage || !before || !after) return;

  const setPos = (v: number): void => {
    fig.style.setProperty('--pos', `${v}%`);
    range.setAttribute('aria-valuetext', `${Math.round(v)}% versione 1.2, ${Math.round(100 - v)}% versione 1.3`);
  };
  range.addEventListener('input', () => setPos(Number(range.value)));
  setPos(Number(range.value));

  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('.compare-tabs [role="tab"]'));
  const select = (tab: HTMLButtonElement): void => {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
    }
    const { before: b, after: a, w, h, label } = tab.dataset;
    if (!b || !a || !w || !h) return;
    stage.style.aspectRatio = `${w} / ${h}`;
    before.src = b;
    after.src = a;
    for (const img of [before, after]) {
      img.width = Number(w);
      img.height = Number(h);
    }
    before.alt = `Versione 1.2: ${label ?? ''}`;
    after.alt = `Versione 1.3: ${label ?? ''}`;
    range.value = '50';
    setPos(50);
  };
  tabs.forEach((tab, i) => {
    tab.tabIndex = tab.getAttribute('aria-selected') === 'true' ? 0 : -1;
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (e) => {
      const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!dir) return;
      e.preventDefault();
      const next = tabs[(i + dir + tabs.length) % tabs.length];
      if (next) {
        select(next);
        next.focus();
      }
    });
  });
}

const stars = document.querySelector<HTMLCanvasElement>('.hero__stars');
if (stars) initStars(stars);
initReveal();
initCompare();
