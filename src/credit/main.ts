// Trang Con Người: mỗi "bản" là một ban, gồm phù hiệu (WebGL) + danh sách thành viên (DOM).
// Cuộn chuột / vuốt / phím mũi tên để chuyển bản; bản cuối cuộn tiếp sẽ quay về bản đầu.
import "../styles.css";
import "./credit.css";
import { inject } from "@vercel/analytics";
import { CREDIT_GROUPS, type CreditGroup } from "./data";
import { clamp, ringOffset, smoothstep } from "./math";
import { createStamps, type StampMetrics } from "./stamps";

inject();

// Khớp với .member trong credit.css.
const LETTER_SPACING = -0.058;
const LINE_HEIGHT = 1.11;
const ROW_GAP = 0.86;
const ROW_SLIDE_PX = 26;
/** Cỡ chữ vai trò so với tên, khớp .member__role trong credit.css. */
const ROLE_SCALE = 0.72;
/** Lề ngang tối thiểu để chữ không đè lên pager ở mép phải. */
const PAGER_GUTTER = 64;

interface GroupEl {
  el: HTMLElement;
  rows: HTMLElement[];
  visible: boolean;
}

function memberList(g: CreditGroup) {
  const ul = document.createElement("ul");
  ul.className = "members";
  for (const [name, role] of g.members) {
    const li = document.createElement("li");
    li.className = "member";
    li.innerHTML = `<span class="member__name"></span><span class="member__role"></span>`;
    li.children[0].textContent = name;
    li.children[1].textContent = role;
    ul.appendChild(li);
  }
  return ul;
}

/** Bản trình diễn (aria-hidden): mỗi ban một section, chỉ hiện ban đang xem. */
function buildGroups(container: HTMLElement, groups: CreditGroup[]): GroupEl[] {
  return groups.map((g) => {
    const section = document.createElement("section");
    section.className = "group";
    const ul = memberList(g);
    section.appendChild(ul);
    container.appendChild(section);
    return { el: section, rows: [...ul.children] as HTMLElement[], visible: false };
  });
}

/** Danh sách đầy đủ cho trình đọc màn hình, không phụ thuộc vị trí cuộn. */
function buildScreenReaderList(container: HTMLElement, groups: CreditGroup[]) {
  for (const g of groups) {
    const h2 = document.createElement("h2");
    h2.textContent = g.title;
    const ul = memberList(g);
    ul.className = "";
    container.append(h2, ul);
  }
}

/** Hiện/ẩn chữ từng ban theo vị trí cuộn: từng dòng trượt lên và hiện dần, lệch nhịp nhau. */
function renderGroups(groups: GroupEl[], pos: number, reduced: boolean, wrap = true) {
  groups.forEach((g, i) => {
    const d = ringOffset(i, pos, groups.length, wrap);
    if (Math.abs(d) >= 0.999) {
      if (g.visible) {
        g.el.style.visibility = "hidden";
        g.visible = false;
      }
      return;
    }
    if (!g.visible) {
      g.el.style.visibility = "visible";
      g.visible = true;
    }
    g.rows.forEach((row, r) => {
      let opacity: number;
      let y = 0;
      if (reduced) {
        opacity = smoothstep(0.45, 1, 1 - Math.abs(d));
      } else if (d >= 0) {
        opacity = smoothstep(0.42 + r * 0.045, 0.86 + r * 0.045, 1 - Math.min(d, 1));
        y = (1 - opacity) * ROW_SLIDE_PX;
      } else {
        opacity = 1 - smoothstep(r * 0.04, 0.4 + r * 0.04, Math.min(-d, 1));
        y = -(1 - opacity) * ROW_SLIDE_PX;
      }
      const s = row.style;
      s.opacity = opacity >= 0.999 ? "" : opacity.toFixed(3);
      s.transform = y === 0 || opacity >= 0.999 ? "" : `translate3d(0, ${y.toFixed(2)}px, 0)`;
    });
  });
}

let measureCtx: CanvasRenderingContext2D | null = null;

/**
 * Chọn một cỡ chữ chung cho mọi ban, to nhất có thể mà không đè lên phù hiệu
 * và không chạm phần phù hiệu kế tiếp ló ở đáy. Màn hẹp thì cho xuống dòng.
 */
function fitText(
  stage: HTMLElement,
  groups: CreditGroup[],
  els: GroupEl[],
  m: Pick<StampMetrics, "W" | "H" | "peekVisible" | "boxes">,
) {
  const { W, H, peekVisible, boxes } = m;
  stage.style.setProperty("--peek", `${peekVisible}px`);
  measureCtx ??= document.createElement("canvas").getContext("2d")!;
  measureCtx.font = `400 100px "Libertinus Serif", "Times New Roman", serif`;
  // Bề rộng theo em, tính cả letter-spacing.
  const em = (s: string) => measureCtx!.measureText(s).width / 100 + s.length * LETTER_SPACING;

  const narrow = W < 720;
  const maxW = narrow ? W - 2 * Math.max(clamp(W * 0.07, 20, 60), PAGER_GUTTER) : Infinity;
  stage.classList.toggle("wrap", narrow);
  stage.style.setProperty("--max-w", narrow ? `${maxW}px` : "none");

  const info = groups.map((g) => ({
    rows: g.members.length,
    lines: g.members.map(([name, role]) => [em(name), em(role.toUpperCase()) * ROLE_SCALE]),
  }));
  const widest = Math.max(...info.flatMap((g) => g.lines.flat()));
  const lineCount = (w: number, size: number) =>
    narrow ? Math.max(1, Math.ceil((w * size) / maxW - 1e-6)) : 1;

  // Các dòng của một ban ở cỡ chữ size: bề rộng (px) và toạ độ y (đơn vị em).
  const block = (gi: number, size: number) => {
    const g = info[gi];
    const out: { w: number; y: number; lh: number }[] = [];
    let y = 0;
    g.lines.forEach((pair, r) => {
      pair.forEach((w, j) => {
        const lh = j ? LINE_HEIGHT * ROLE_SCALE : LINE_HEIGHT;
        const n = lineCount(w, size);
        const lw = Math.min(maxW, ((w * size) / n) * (n > 1 ? 1.1 : 1));
        for (let k = 0; k < n; k++) {
          out.push({ w: lw, y, lh });
          y += lh;
        }
      });
      if (r < g.rows - 1) y += ROW_GAP;
    });
    return { out, h: y };
  };

  const pad = clamp(W * 0.012, 8, 18);
  const hitsStamp = (gi: number, size: number, cy: number) => {
    const { out, h } = block(gi, size);
    const top = cy - (h * size) / 2;
    const b = boxes[gi];
    for (const line of out) {
      const y0 = top + (line.y + line.lh * 0.1) * size;
      const y1 = y0 + line.lh * 0.8 * size;
      const hw = line.w / 2;
      if (W / 2 - hw < b.x1 + pad && W / 2 + hw > b.x0 - pad && y0 < b.y1 + 10 && y1 > b.y0 - 10) {
        return true;
      }
    }
    return false;
  };
  const fitsVertically = (gi: number, size: number, cy: number) => {
    const half = (block(gi, size).h * size) / 2;
    return cy - half >= 14 && cy + half <= H - peekVisible - 14;
  };

  const target = narrow ? W * 0.062 : clamp(W * 0.05, 20, 110);
  const wideW = Math.min(W * 0.86, W - 2 * PAGER_GUTTER);
  const maxSize = Math.min(target, narrow ? (2 * maxW) / widest : wideW / widest);
  const fitsCentered = (s: number) =>
    info.every((_, gi) => !hitsStamp(gi, s, H / 2) && fitsVertically(gi, s, H / 2));

  let size: number;
  if (fitsCentered(maxSize)) {
    size = maxSize;
  } else {
    let lo = 0;
    let hi = maxSize;
    for (let k = 0; k < 28; k++) {
      const mid = (lo + hi) / 2;
      if (fitsCentered(mid)) lo = mid;
      else hi = mid;
    }
    size = lo;
  }

  // Quá nhỏ khi căn giữa: giữ cỡ chữ dễ đọc, đẩy khối chữ xuống dưới phù hiệu thay vì thu nhỏ.
  let centers = info.map(() => H / 2);
  if (size < Math.max(W * 0.0165, 15)) {
    size = Math.max(Math.min(maxSize, W * 0.0222), 15);
    for (;;) {
      centers = info.map((_, gi) => {
        let cy = H / 2;
        const half = (block(gi, size).h * size) / 2;
        while (cy + half <= H - peekVisible - 14 && hitsStamp(gi, size, cy)) cy += 4;
        return cy;
      });
      const ok = info.every(
        (_, gi) => fitsVertically(gi, size, centers[gi]) && !hitsStamp(gi, size, centers[gi]),
      );
      if (ok || size <= 15) break;
      size *= 0.95;
    }
  }

  size = Math.round(size * 2) / 2;
  stage.style.setProperty("--name-size", `${size}px`);
  stage.style.setProperty("--row-gap", `${(size * ROW_GAP).toFixed(2)}px`);
  els.forEach((g, i) => g.el.style.setProperty("--cy", `${centers[i].toFixed(1)}px`));
}

/**
 * Mỗi cử chỉ (một lần lăn chuột / vuốt trackpad / vuốt chạm / phím) chuyển đúng một bản.
 * Quán tính trackpad bị nuốt cho tới khi có cử chỉ mới (đổi chiều, khoảng lặng, hoặc lực tăng vọt).
 */
function bindInput(stage: HTMLElement, step: (dir: number) => void) {
  let acc = 0;
  let armed = true;
  let lastT = 0;
  let lastDir = 0;
  let lastFire = -1e9;
  let avg = 0;
  const fire = (dir: number) => {
    lastFire = performance.now();
    armed = false;
    acc = 0;
    step(dir);
  };

  window.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      const now = performance.now();
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 16;
      else if (e.deltaMode === 2) dy *= window.innerHeight;
      const mag = Math.abs(dy);
      if (mag < 4) return;
      const dir = Math.sign(dy);
      const gap = now - lastT;
      lastT = now;
      if (gap > 110) {
        armed = true;
        acc = 0;
      } else if (!armed) {
        const since = now - lastFire;
        const flipped = dir !== lastDir && mag >= 12 && since > 250;
        const surged = since > 450 && mag > avg * 2.2 + 30;
        if (flipped || surged) {
          armed = true;
          acc = 0;
        }
      }
      avg = gap > 110 ? mag : avg * 0.7 + mag * 0.3;
      lastDir = dir;
      if (!armed || now - lastFire < 340) return;
      acc += dy;
      if (Math.abs(acc) >= 20) fire(Math.sign(acc));
    },
    { passive: false },
  );

  let touchY: number | null = null;
  stage.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse") touchY = e.clientY;
  });
  stage.addEventListener("pointermove", (e) => {
    if (touchY === null || e.pointerType === "mouse") return;
    const dy = touchY - e.clientY;
    if (Math.abs(dy) > 28) {
      touchY = null;
      fire(Math.sign(dy));
    }
  });
  const endTouch = () => (touchY = null);
  stage.addEventListener("pointerup", endTouch);
  stage.addEventListener("pointercancel", endTouch);

  window.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    // Space trên nút / link đang focus là để bấm nó, không phải để cuộn.
    if (k === " " && (e.target as Element).closest?.("a, button")) return;
    let dir = 0;
    if (k === "ArrowDown" || k === "PageDown" || (k === " " && !e.shiftKey)) dir = 1;
    else if (k === "ArrowUp" || k === "PageUp" || (k === " " && e.shiftKey)) dir = -1;
    else if (k === "Home") dir = -Infinity;
    else if (k === "End") dir = Infinity;
    if (!dir) return;
    e.preventDefault();
    step(dir);
  });
}

// ── Main ─────────────────────────────────────────────────────────────────────
const stage = document.getElementById("stage")!;
const canvas = document.getElementById("gl") as HTMLCanvasElement;
const N = CREDIT_GROUPS.length;
const STIFFNESS = 3.9;
const STIFFNESS_REDUCED = 7;
const KICK = 0.25;
const TILT_STIFFNESS = 6;
const TILT_AMOUNT = 0.055;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");

// pos = -1: bản đầu còn nằm chờ dưới đáy, intro sẽ đưa nó lên.
let pos = -1;
let vel = 0;
let target = -1;
let intro = true;
const tilt = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0 };

const groupEls = buildGroups(document.getElementById("groups")!, CREDIT_GROUPS);
buildScreenReaderList(document.getElementById("sr-list")!, CREDIT_GROUPS);
const statusEl = document.getElementById("credit-status")!;
const countEl = document.getElementById("pager-cur")!;
const hintEl = document.getElementById("scroll-hint")!;
document.getElementById("pager-total")!.textContent = String(N).padStart(2, "0");
const loadingEl = document.getElementById("credit-loading")!;

// Không có WebGL thì vẫn hiện danh sách thành viên, chỉ thiếu phù hiệu.
function createStampsOrFallback() {
  try {
    return createStamps({
      canvas,
      stage,
      groups: CREDIT_GROUPS,
      onLayout: (m) => fitText(stage, CREDIT_GROUPS, groupEls, m),
    });
  } catch (err) {
    console.error("Credit: WebGL unavailable, showing names only.", err);
    const noBox = { x0: 0, x1: 0, y0: -1e4, y1: -1e4 };
    return {
      ready: Promise.resolve(),
      layout: () =>
        fitText(stage, CREDIT_GROUPS, groupEls, {
          W: stage.clientWidth,
          H: stage.clientHeight,
          peekVisible: 0,
          boxes: CREDIT_GROUPS.map(() => noBox),
        }),
      render: () => {},
    };
  }
}
const stamps = createStampsOrFallback();

/** Lò xo giảm chấn tới hạn, tích phân chính xác theo dt. */
function spring(x: number, v: number, to: number, k: number, dt: number): [number, number] {
  const decay = Math.exp(-k * dt);
  const d = x - to;
  const s = (v + k * d) * dt;
  return [to + (d + s) * decay, (v - k * s) * decay];
}

let raf = 0;
let lastFrame = 0;

function tick(t: number) {
  const dt = lastFrame ? Math.min(Math.max((t - lastFrame) / 1000, 0), 0.05) : 1 / 60;
  lastFrame = t;
  const reduced = reducedMotion.matches;
  [pos, vel] = spring(pos, vel, target, reduced ? STIFFNESS_REDUCED : STIFFNESS, dt);
  [tilt.x, tilt.vx] = spring(tilt.x, tilt.vx, tilt.tx, TILT_STIFFNESS, dt);
  [tilt.y, tilt.vy] = spring(tilt.y, tilt.vy, tilt.ty, TILT_STIFFNESS, dt);

  const moving =
    Math.abs(pos - target) > 4e-4 ||
    Math.abs(vel) > 0.004 ||
    Math.abs(tilt.x - tilt.tx) > 2e-4 ||
    Math.abs(tilt.y - tilt.ty) > 2e-4;
  if (intro && (pos >= 0 || !moving)) intro = false;
  if (!moving) {
    pos = target;
    vel = 0;
    tilt.x = tilt.tx;
    tilt.y = tilt.ty;
    if (!intro) {
      // Đưa về [0, N) để số không phình ra sau nhiều vòng.
      const wrapBy = Math.floor(pos / N) * N;
      pos -= wrapBy;
      target -= wrapBy;
    }
  }
  draw();
  raf = moving ? requestAnimationFrame(tick) : 0;
}

function draw() {
  const reduced = reducedMotion.matches;
  stamps.render(pos, vel, tilt, reduced, !intro);
  renderGroups(groupEls, pos, reduced, !intro);
}

function wake() {
  if (raf) return;
  lastFrame = 0;
  raf = requestAnimationFrame(tick);
}

const currentIndex = () => ((Math.round(target) % N) + N) % N;

/** Cập nhật bộ đếm và thông báo cho trình đọc màn hình khi đổi ban. */
function syncPager() {
  const i = currentIndex();
  const pad = (n: number) => String(n).padStart(2, "0");
  countEl.textContent = pad(i + 1);
  statusEl.textContent = `${CREDIT_GROUPS[i].title}, ${i + 1} trên ${N}`;
}

function step(dir: number) {
  const next = Math.round(target) + dir;
  if (intro && next < 0) return;
  vel += dir * KICK;
  target = next;
  syncPager();
  wake();
}

/** Đi tới bản idx theo đường vòng ngắn nhất. */
function goTo(idx: number) {
  const delta = Math.round(((idx - currentIndex() + N / 2 + N) % N) - N / 2);
  if (!delta) return;
  vel += Math.sign(delta) * KICK;
  target = Math.round(target) + delta;
  syncPager();
  wake();
}

/** Người dùng tự chuyển bản: gợi ý cuộn đã xong việc. */
function navigate(dir: number) {
  hintEl.classList.add("is-hidden");
  if (dir === Infinity) goTo(N - 1);
  else if (dir === -Infinity) goTo(0);
  else step(dir);
}

bindInput(stage, navigate);
document.getElementById("pager-prev")!.addEventListener("click", () => navigate(-1));
document.getElementById("pager-next")!.addEventListener("click", () => navigate(1));

if (finePointer.matches) {
  window.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const r = stage.getBoundingClientRect();
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
    const ny = ((e.clientY - r.top) / r.height) * 2 - 1;
    const amount = reducedMotion.matches ? 0 : TILT_AMOUNT;
    tilt.tx = ny * amount * 0.8;
    tilt.ty = nx * amount;
    wake();
  });
}

let resizeTimer = 0;
window.addEventListener("resize", () => {
  stamps.layout();
  draw();
  clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(wake, 60);
});

// Chờ font (tối đa 1.8s) vì fitText đo chữ bằng chính font này.
const fontsReady = Promise.race([
  Promise.all([
    document.fonts.load(`22px "Libertinus Serif"`, "ABCĐẬỆ"),
    document.fonts.load(`22px "Libertinus Serif"`, "ABC"),
  ]),
  new Promise((r) => setTimeout(r, 1800)),
]);

// Ảnh phù hiệu lỗi thì vẫn hiện chữ.
const stampsReady = stamps.ready.catch((err) => console.error("Credit: stamp images failed.", err));

void Promise.all([stampsReady, fontsReady]).then(() => {
  loadingEl.hidden = true;
  stamps.layout();
  draw();
  setTimeout(() => step(1), 380);
});
