// Phù hiệu từng ban vẽ bằng WebGL: thẻ giấy cong nhẹ khi bay, có bóng mờ bên dưới.
import {
  CanvasTexture,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  SRGBColorSpace,
  Scene,
  ShaderMaterial,
  TextureLoader,
  WebGLRenderer,
  type Texture,
} from "three";
import type { CreditGroup } from "./data";
import { clamp, ringOffset, smoothstep } from "./math";

const FOV = 26;
const STAMP_ASPECT = 2412 / 1019;

export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export interface StampMetrics {
  W: number;
  H: number;
  /** Kích thước phù hiệu (px). */
  w: number;
  h: number;
  slotY: number;
  peekY: number;
  exitY: number;
  shadowW: number;
  /** Phần phù hiệu kế tiếp ló lên ở đáy màn hình (px). */
  peekVisible: number;
  centers: number[];
  /** Khung bao của phù hiệu khi nằm yên, để chữ né ra. */
  boxes: Box[];
}

export interface Tilt {
  x: number;
  y: number;
}

/** Như clamp nhưng bo mềm ở hai đầu (bề rộng vùng bo = soft). */
function softClamp(v: number, lo: number, hi: number, soft: number) {
  const a = Math.max(soft - Math.abs(v - lo), 0) / soft;
  const low = Math.max(v, lo) + (a * a * soft) / 4;
  const b = Math.max(soft - Math.abs(low - hi), 0) / soft;
  return Math.min(low, hi) - (b * b * soft) / 4;
}

const vertexShader = /* glsl */ `
  uniform float uBow;
  uniform float uTwist;
  varying vec2 vUv;
  varying float vShade;

  void main() {
    vUv = uv;
    vec2 n = uv * 2.0 - 1.0;

    // Paper flex: the card bows and twists a little while it is moving, then relaxes flat.
    vec3 p = position;
    p.z += uBow * (1.0 - n.x * n.x) + uTwist * n.x * n.y;

    // Soft key light from the upper left, so a tilting card catches / loses light.
    vec3 nrm = normalize(mat3(modelMatrix) * normal);
    vec3 L = normalize(vec3(-0.35, 0.55, 0.75));
    vShade = mix(1.0, clamp(dot(nrm, L) / L.z, 0.82, 1.1), 0.7);

    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uOpacity;
  varying vec2 vUv;
  varying float vShade;

  void main() {
    vec4 c = texture2D(uMap, vUv);      // premultiplied
    c.rgb *= vShade;
    gl_FragColor = c * uOpacity;
    #include <colorspace_fragment>
  }
`;

/** Bóng đổ: hình chữ nhật đen làm mờ trên canvas 2D. */
function makeShadowTexture(aspect: number) {
  const pad = 64;
  const rectW = 384;
  const rectH = Math.round(rectW / aspect);
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = rectH + pad * 2;
  const ctx = canvas.getContext("2d")!;
  ctx.filter = "blur(14px)";
  ctx.fillStyle = "#000";
  ctx.fillRect(pad, pad, rectW, rectH);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return { tex, wFrac: rectW / canvas.width, hOverW: canvas.height / canvas.width };
}

interface Card {
  g: CreditGroup;
  i: number;
  mesh: Mesh<PlaneGeometry, ShaderMaterial> | null;
  shadow: Mesh<PlaneGeometry, MeshBasicMaterial> | null;
}

export function createStamps(opts: {
  canvas: HTMLCanvasElement;
  stage: HTMLElement;
  groups: CreditGroup[];
  onLayout?: (m: StampMetrics) => void;
}) {
  const { canvas, stage, groups, onLayout } = opts;
  const renderer = new WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setClearColor(0, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 10, 8000);
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const loader = new TextureLoader();
  const geometry = new PlaneGeometry(1, 1, 32, 12);
  let shadowTex: ReturnType<typeof makeShadowTexture> | null = null;

  const cards: Card[] = groups.map((g, i) => ({ g, i, mesh: null, shadow: null }));

  const m: StampMetrics = {
    W: 1, H: 1, w: 1, h: 1, slotY: 0, peekY: 0, exitY: 0, shadowW: 1, peekVisible: 0,
    centers: [], boxes: [],
  };

  const ready = Promise.all(
    groups.map((g) =>
      loader.loadAsync(g.stamp).then((t: Texture) => {
        t.colorSpace = SRGBColorSpace;
        t.anisotropy = maxAniso;
        t.premultiplyAlpha = true;
        t.needsUpdate = true;
        return t;
      }),
    ),
  ).then((maps) => {
    shadowTex = makeShadowTexture(STAMP_ASPECT);
    cards.forEach((card, n) => {
      const material = new ShaderMaterial({
        uniforms: {
          uMap: { value: maps[n] },
          uOpacity: { value: 1 },
          uBow: { value: 0 },
          uTwist: { value: 0 },
        },
        vertexShader,
        fragmentShader,
        transparent: true,
        premultipliedAlpha: true,
        depthTest: false,
        depthWrite: false,
      });
      card.mesh = new Mesh(geometry, material);
      card.mesh.renderOrder = n * 2 + 1;
      card.mesh.rotation.order = "YXZ";
      card.shadow = new Mesh(
        geometry,
        new MeshBasicMaterial({
          map: shadowTex!.tex,
          transparent: true,
          depthTest: false,
          depthWrite: false,
        }),
      );
      card.shadow.renderOrder = n * 2;
      scene.add(card.shadow, card.mesh);
    });
    layout();
  });

  function layout() {
    const W = stage.clientWidth;
    const H = stage.clientHeight;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    // Đặt camera sao cho 1 đơn vị thế giới = 1px tại z = 0.
    camera.position.z = H / 2 / Math.tan((FOV * Math.PI) / 360);
    camera.updateProjectionMatrix();

    const w = W < 720 ? W * 0.62 : W < 1100 ? W * 0.4 : clamp(W * 0.31, 280, 620);
    const h = w / STAMP_ASPECT;
    const top = Math.max(H * 0.09, 28);
    const peek = W < 720 ? clamp(H * 0.035, 22, 34) : clamp(H * 0.055, 30, 56);
    Object.assign(m, {
      W, H, w, h,
      slotY: top + h / 2,
      peekY: H - peek + h / 2,
      exitY: -h * 1.05,
      peekVisible: peek,
    });

    const margin = W * 0.04;
    m.centers = groups.map((g) => clamp(g.slot.x * W, w / 2 + margin, W - w / 2 - margin));
    m.boxes = groups.map((g, i) => {
      const rot = (g.slot.rot * Math.PI) / 180;
      const hx = (w * Math.abs(Math.cos(rot)) + h * Math.abs(Math.sin(rot))) / 2;
      const hy = (w * Math.abs(Math.sin(rot)) + h * Math.abs(Math.cos(rot))) / 2;
      return { x0: m.centers[i] - hx, x1: m.centers[i] + hx, y0: m.slotY - hy, y1: m.slotY + hy };
    });
    onLayout?.(m);

    if (shadowTex) {
      m.shadowW = w / shadowTex.wFrac;
      for (const c of cards) {
        c.mesh?.scale.set(w, h, 1);
        c.shadow?.scale.set(m.shadowW, m.shadowW * shadowTex.hOverW, 1);
      }
    }
  }

  /**
   * pos: vị trí cuộn (số thực, mỗi đơn vị = một ban). vel: vận tốc, dùng để uốn giấy.
   * wrap: cho phép cuộn vòng (tắt trong lúc intro).
   */
  function render(pos: number, vel: number, tilt: Tilt, reduced: boolean, wrap = true) {
    if (!shadowTex || !cards[0].mesh) return;
    const { W, H, w, slotY, peekY, exitY } = m;

    for (const card of cards) {
      const mesh = card.mesh!;
      const shadow = card.shadow!;
      const d = ringOffset(card.i, pos, cards.length, wrap);
      if (d > 2.2 || d < -1.25) {
        mesh.visible = shadow.visible = false;
        continue;
      }
      mesh.visible = shadow.visible = true;

      const { slot } = card.g;
      const side = slot.x < 0.5 ? 1 : -1;
      const dc = clamp(d, -1, 1);
      const baseRot = (slot.rot * Math.PI) / 180;
      let x = m.centers[card.i];
      let y: number;
      let lift = 0, rx = 0, ry = 0, rz = baseRot, opacity = 1, bow = 0, twist = 0;

      if (reduced) {
        y = slotY;
        opacity = smoothstep(0.45, 1, 1 - Math.abs(d));
      } else {
        const ease = (t: number) => t * t * (2 - t);
        if (d >= 0) {
          // Đang chờ phía dưới: trồi lên từ chỗ ló ở đáy màn hình.
          const t = Math.min(d, 1);
          y = slotY + (peekY - slotY) * (ease(t) + Math.max(d - 1, 0));
          const s = Math.sin(t ** 0.62 * Math.PI);
          lift = s * s;
        } else {
          // Đã qua: bay lên khỏi mép trên và mờ dần.
          const t = Math.min(-d, 1);
          y = slotY + (exitY - slotY) * ease(t);
          const s = Math.sin(t * Math.PI * 0.5);
          lift = s * s * 0.9;
          opacity = 1 - smoothstep(0.82, 1, t);
        }
        rx = -0.42 * dc;
        ry = 0.3 * dc * side;
        rz += dc * side * 0.11;
        const settle = 1 - smoothstep(0.9, 1.1, Math.abs(d));
        bow = clamp(-vel * 9, -14, 14) * settle;
        twist = clamp(vel * 7, -10, 10) * side * settle;
      }

      const focus = clamp(1 - Math.abs(d), 0, 1) ** 2;
      rx += tilt.x * focus;
      ry += tilt.y * focus;

      // Nhấc thẻ lại gần camera, rồi giữ hình chiếu của nó trong khung màn hình.
      const z = lift * w * 0.5;
      const persp = camera.position.z / (camera.position.z - z);
      const edge = (w / 2) * persp * 1.04 + W * 0.02;
      const screenX = softClamp(W / 2 + (x - W / 2) * persp, edge, W - edge, W * 0.012);
      x = W / 2 + (screenX - W / 2) / persp;
      if (!reduced) x -= side * smoothstep(0.55, 1, Math.abs(dc)) * W * 0.05;

      mesh.position.set(x - W / 2, H / 2 - y, z);
      mesh.rotation.set(rx, ry, rz);
      const u = mesh.material.uniforms;
      u.uOpacity.value = opacity;
      u.uBow.value = bow;
      u.uTwist.value = twist;

      const l = clamp(lift, 0, 1);
      shadow.position.set(x - W / 2 + l * w * 0.07, H / 2 - y - 4 - l * w * 0.16, -2);
      shadow.rotation.z = rz;
      const sc = 1 + l * 0.16;
      shadow.scale.set(m.shadowW * sc, m.shadowW * shadowTex.hOverW * sc, 1);
      const fade = d < 0 && !reduced ? smoothstep(0.3, 0.7, -d) : 0;
      shadow.material.opacity = opacity * (1 - fade) * (0.2 - l * 0.1);
    }
    renderer.render(scene, camera);
  }

  return { ready, layout, render };
}
