import "../styles/typography.css";
import "./walk.css";
import "./room.css";
import { createPanorama, type Panorama } from "./panorama";
import type { WalkModeConfig } from "./walk-session";
import { Box3, MathUtils, Ray, Vector3 } from "three";
import type { PerspectiveCamera } from "three";
import { createWalkInput } from "./walk-input";
import type { WalkInput } from "./walk-input";
import type { WalkPose } from "./walk-controller";

export interface WalkHudOptions {
  mount: HTMLElement;
  setPanorama: (next: Panorama | null) => void;
  classroomHotspot: WalkModeConfig["classroomHotspot"];
  onExit: () => void;
  /** Hiện toạ độ chân + hướng nhìn (bật bằng `?walkdebug`). */
  debug?: boolean;
}

export interface WalkHud {
  readonly input: WalkInput;
  readonly element: HTMLElement;
  /** Hiện HUD ở trạng thái "đang chuẩn bị" (dựng va chạm, bay camera xuống). */
  showPreparing(): void;
  /** Camera đã tới mặt đất: cho phép điều khiển. */
  activate(): void;
  hide(): void;
  setPose(pose: WalkPose, camera: PerspectiveCamera): void;
  dispose(): void;
}

const COARSE_POINTER = "(pointer: coarse)";

/**
 * Lớp giao diện của chế độ đi bộ: bề mặt nhận input, tâm ngắm, joystick ảo,
 * thẻ hướng dẫn / tạm dừng và nút rời khỏi. Không biết gì về Three.js scene.
 */
export function createWalkHud({ mount, setPanorama, classroomHotspot, onExit, debug = false }: WalkHudOptions): WalkHud {
  const root = document.createElement("div");
  root.className = "walk-hud";
  root.hidden = true;
  root.innerHTML = `
    <div class="walk-surface" aria-hidden="true"></div>
    <div class="walk-crosshair" aria-hidden="true"></div>
    <button class="room-tag t-ui-tag" type="button" aria-haspopup="dialog" aria-keyshortcuts="E" hidden>
      <span class="room-tag__label">Vào phòng<span class="walk-only-fine"> (E)</span></span>
    </button>
    <dialog class="room-preview" aria-label="Phòng học 360°">
      <p class="room-status t-body-m" role="status"></p>
      <button class="room-return t-ui-button" type="button" autofocus>Quay lại<kbd class="walk-kbd t-body-s">Esc</kbd></button>
    </dialog>
    <div class="walk-joystick" aria-hidden="true"><span class="walk-joystick__knob"></span></div>
    <button class="walk-jump t-ui-button" type="button">Nhảy</button>
    <div class="walk-topbar">
      <p class="walk-topbar__title t-body-m-strong">Đi bộ trong khuôn viên</p>
      <button class="walk-exit t-ui-button" type="button">
        <span>Rời khỏi</span><kbd class="walk-kbd t-body-s walk-only-fine">Esc</kbd>
      </button>
    </div>
    <p class="walk-toast t-body-m" role="status" aria-live="polite"></p>
    <div class="walk-card" role="dialog" aria-modal="false" aria-labelledby="walk-card-title">
      <h2 class="walk-card__title t-title-m" id="walk-card-title">Đi bộ trong khuôn viên</h2>
      <ul class="walk-card__keys t-body-m walk-only-fine">
        <li><span><kbd class="walk-kbd t-body-s">W</kbd><kbd class="walk-kbd t-body-s">A</kbd><kbd class="walk-kbd t-body-s">S</kbd><kbd class="walk-kbd t-body-s">D</kbd></span>Di chuyển</li>
        <li><span><kbd class="walk-kbd t-body-s">Chuột</kbd></span>Nhìn xung quanh</li>
        <li><span><kbd class="walk-kbd t-body-s">Shift</kbd></span>Đi nhanh</li>
        <li><span><kbd class="walk-kbd t-body-s">Space</kbd></span>Nhảy</li>
        <li><span><kbd class="walk-kbd t-body-s">R</kbd></span>Về điểm xuất phát</li>
        <li><span><kbd class="walk-kbd t-body-s">Esc</kbd></span>Tạm dừng, nhấn lần nữa để rời khỏi</li>
      </ul>
      <ul class="walk-card__keys t-body-m walk-only-coarse">
        <li><span class="t-body-m-strong">Trái</span>Kéo để di chuyển</li>
        <li><span class="t-body-m-strong">Phải</span>Kéo để nhìn xung quanh</li>
        <li><span class="t-body-m-strong">Nhảy</span>Chạm nút để nhảy qua gờ</li>
      </ul>
      <button class="walk-card__start t-ui-button" type="button">Bắt đầu</button>
    </div>
    <pre class="walk-debug t-body-s" hidden></pre>
  `;
  mount.appendChild(root);

  const tag = query<HTMLButtonElement>(".room-tag");
  const room = query<HTMLDialogElement>(".room-preview");
  const center = new Vector3(...classroomHotspot.position);
  // Bù sai số đẩy va chạm của capsule khi đứng sát ranh giới.
  const radiusSquared = (classroomHotspot.radius + 1e-5) ** 2;

  const marker = new Vector3(...classroomHotspot.marker);
  const wall = new Box3(
    new Vector3(...classroomHotspot.wall.min),
    new Vector3(...classroomHotspot.wall.max),
  );
  const corridor = new Box3(
    new Vector3(...classroomHotspot.corridor.min),
    new Vector3(...classroomHotspot.corridor.max),
  );
  const gaze = new Ray();
  const screen = new Vector3();

  const surface = query(".walk-surface");
  const card = query(".walk-card");
  const cardTitle = query(".walk-card__title");
  const startButton = query<HTMLButtonElement>(".walk-card__start");
  const exitButton = query<HTMLButtonElement>(".walk-exit");
  const toast = query(".walk-toast");
  const debugPanel = query<HTMLPreElement>(".walk-debug");
  const coarseQuery = window.matchMedia(COARSE_POINTER);

  let active = false;
  let hasStarted = false;
  let lastPose: WalkPose | null = null;
  let facingRoom = false;
  let toastTimer = 0;

  const input = createWalkInput({
    surface,
    joystickBase: query(".walk-joystick"),
    joystickKnob: query(".walk-joystick__knob"),
    onPointerLockChange(locked) {
      if (!active || room.open) return;
      root.classList.toggle("is-locked", locked);
      if (locked) {
        hasStarted = true;
        setCard(false);
      } else if (!coarseQuery.matches) {
        // Esc nhả khoá chuột: hiện thẻ tạm dừng; Esc lần nữa sẽ rời khỏi.
        pause();
      }
    },
    onEscape() {
      if (!active) return;
      // Chuột có thể chưa khoá (trình duyệt từ chối): Esc đầu tiên vẫn là tạm dừng.
      if (card.hidden) pause();
      else onExit();
    },
  });

  function updateTag() {
    const hidden = !active || !card.hidden || room.open || !facingRoom || !lastPose ||
      !corridor.containsPoint(lastPose.feet) || center.distanceToSquared(lastPose.feet) > radiusSquared;
    if (tag.hidden !== hidden) tag.hidden = hidden;
  }

  /** Đặt chấm lên tường; `facingRoom` = tâm nhìn trúng tường lớp và chấm đang nằm trong khung hình. */
  function trackMarker(camera: PerspectiveCamera) {
    camera.updateMatrixWorld();
    camera.getWorldDirection(gaze.direction);
    gaze.origin.copy(camera.position);
    screen.copy(marker).project(camera);
    facingRoom = gaze.intersectsBox(wall) &&
      Math.abs(screen.x) < 1 && Math.abs(screen.y) < 1 && screen.z < 1;
    if (!facingRoom) return;
    tag.style.left = `${(screen.x + 1) * 50}%`;
    tag.style.top = `${(1 - screen.y) * 50}%`;
  }

  let panorama: Panorama | null = null;

  function releaseRoom() {
    if (!panorama) return;
    setPanorama(null);
    panorama.dispose();
    panorama = null;
  }

  function enterRoom() {
    if (tag.hidden || panorama) return;
    room.showModal();
    panorama = createPanorama(room, query(".room-status"));
    setPanorama(panorama);
    input.setEnabled(false);
    root.classList.remove("is-locked");
    updateTag();
  }

  function onRoomKey(event: KeyboardEvent) {
    if (room.open && event.key === "Escape") {
      // Đóng ở keyup: khoá lại chuột khi Esc còn đang nhấn sẽ bị trình duyệt nhả khoá ngay.
      event.preventDefault();
      return;
    }
    if (event.repeat || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.code === "KeyE") enterRoom();
  }

  function onRoomKeyUp(event: KeyboardEvent) {
    if (room.open && event.key === "Escape") room.close();
  }

  tag.addEventListener("click", enterRoom);
  // Khi chuột chưa khoá, click chỉ để khoá lại chuột (xem walk-input).
  surface.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button === 0 && input.isPointerLocked()) enterRoom();
  });
  window.addEventListener("keydown", onRoomKey);
  window.addEventListener("keyup", onRoomKeyUp);
  query(".room-return").addEventListener("click", () => room.close());
  room.addEventListener("close", () => {
    if (room.open) return;
    releaseRoom();
    if (!active || !card.hidden) return;
    input.setEnabled(true);
    updateTag();
    if (!coarseQuery.matches) input.requestPointerLock();
  });

  startButton.addEventListener("click", () => {
    hasStarted = true;
    setCard(false);
    if (!coarseQuery.matches) input.requestPointerLock();
  });
  exitButton.addEventListener("click", () => onExit());
  // pointerdown thay vì click: nhảy ngay khi chạm, không chờ nhấc ngón tay.
  query(".walk-jump").addEventListener("pointerdown", (event) => {
    event.preventDefault();
    input.jump();
  });

  const onDebugKey = (event: KeyboardEvent) => {
    if (!debug || !active || room.open || event.code !== "KeyC" || !lastPose) return;
    const text = formatPoseSnippet(lastPose);
    void navigator.clipboard?.writeText(text).then(
      () => flash("Đã chép toạ độ vào clipboard"),
      () => flash(text),
    );
    console.info("[walk] pose", text);
  };
  window.addEventListener("keydown", onDebugKey);

  function query<T extends HTMLElement = HTMLElement>(selector: string): T {
    const el = root.querySelector<T>(selector);
    if (!el) throw new Error(`Walk HUD: missing ${selector}`);
    return el;
  }

  function pause() {
    cardTitle.textContent = "Đã tạm dừng";
    startButton.textContent = "Tiếp tục";
    setCard(true);
  }

  function setCard(visible: boolean) {
    card.hidden = !visible;
    root.classList.toggle("has-card", visible);
    input.setPaused(visible);
    updateTag();
  }

  function flash(message: string, durationMs = 2200) {
    toast.textContent = message;
    toast.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    if (durationMs > 0) {
      toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), durationMs);
    }
  }

  return {
    input,
    element: root,
    showPreparing() {
      root.hidden = false;
      root.classList.add("is-preparing");
      root.classList.remove("is-locked");
      setCard(false);
      debugPanel.hidden = true;
      flash("Đang chuẩn bị lối đi…", 0);
    },
    activate() {
      active = true;
      root.hidden = false;
      root.classList.remove("is-preparing");
      toast.classList.remove("is-visible");
      debugPanel.hidden = !debug;
      input.setEnabled(true);
      if (!hasStarted) {
        cardTitle.textContent = "Đi bộ trong khuôn viên";
        startButton.textContent = "Bắt đầu";
        setCard(true);
        startButton.focus({ preventScroll: true });
      } else if (coarseQuery.matches) {
        setCard(false);
      } else {
        cardTitle.textContent = "Đi bộ trong khuôn viên";
        startButton.textContent = "Tiếp tục";
        setCard(true);
      }
    },
    hide() {
      active = false;
      releaseRoom();
      room.close();
      lastPose = null;
      input.setEnabled(false);
      root.classList.remove("is-locked", "is-preparing");
      setCard(false);
      toast.classList.remove("is-visible");
      root.hidden = true;
    },
    setPose(pose, camera) {
      lastPose = pose;
      trackMarker(camera);
      updateTag();
      if (!debug) return;
      const { feet } = pose;
      debugPanel.textContent =
        `x ${feet.x.toFixed(2)}  y ${feet.y.toFixed(2)}  z ${feet.z.toFixed(2)}\n` +
        `yaw ${MathUtils.radToDeg(pose.yaw).toFixed(0)}°  pitch ${MathUtils.radToDeg(pose.pitch).toFixed(0)}°  ` +
        `${pose.onGround ? "trên sàn" : "đang rơi"}\n` +
        `C: chép toạ độ`;
    },
    dispose() {
      window.clearTimeout(toastTimer);
      window.removeEventListener("keydown", onDebugKey);
      window.removeEventListener("keydown", onRoomKey);
      window.removeEventListener("keyup", onRoomKeyUp);
      releaseRoom();
      input.dispose();
      root.remove();
    },
  };
}

function formatPoseSnippet(pose: WalkPose) {
  const { feet, yaw } = pose;
  const r = (n: number) => Number(n.toFixed(2));
  // Điểm nhìn cách 5 m theo hướng hiện tại, dán thẳng vào `walk.spawnLookAt`.
  const look = [r(feet.x - Math.sin(yaw) * 5), r(feet.y + 1.6), r(feet.z - Math.cos(yaw) * 5)];
  return `spawn: [${r(feet.x)}, ${r(feet.y)}, ${r(feet.z)}], spawnLookAt: [${look.join(", ")}]`;
}
