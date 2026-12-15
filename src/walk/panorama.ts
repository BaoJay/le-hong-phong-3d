import {
  LinearFilter, MathUtils, Mesh, MeshBasicMaterial, PerspectiveCamera,
  RepeatWrapping, Scene, SphereGeometry, SRGBColorSpace, TextureLoader,
} from "three";
import type { WebGLRenderer } from "three";
import classroom4K from "./assets/classroom-4096.webp";
import classroom8K from "./assets/classroom-8192.webp";

const ZOOM_DEGREES_PER_PIXEL = 0.15;

export interface Panorama {
  render(renderer: WebGLRenderer): void;
  dispose(): void;
}

export function createPanorama(dialog: HTMLDialogElement, status: HTMLElement): Panorama {
  const scene = new Scene();
  const camera = new PerspectiveCamera(72, 1, 0.1, 20);
  const geometry = new SphereGeometry(10, 96, 64);
  geometry.scale(-1, 1, 1);
  const material = new MeshBasicMaterial({ toneMapped: false });
  scene.add(new Mesh(geometry, material));

  const events = new AbortController();
  const options = { signal: events.signal };
  let started = false;
  let ready = false;
  // Bảng lớp nằm ở 1/4 chiều ngang ảnh.
  let yaw = Math.PI - 0.08;
  let pitch = -0.035;
  let drag: { id: number; x: number; y: number } | null = null;

  status.hidden = false;
  status.textContent = "Đang tải phòng học…";

  function load(renderer: WebGLRenderer) {
    const use8K = renderer.capabilities.maxTextureSize >= 8192 &&
      !matchMedia("(pointer: coarse)").matches;
    const url = use8K ? classroom8K : classroom4K;
    material.map = new TextureLoader().load(url, texture => {
      if (events.signal.aborted) return;
      texture.colorSpace = SRGBColorSpace;
      texture.wrapS = RepeatWrapping;
      texture.generateMipmaps = false;
      texture.minFilter = LinearFilter;
      ready = true;
      status.hidden = true;
    }, undefined, () => {
      if (!events.signal.aborted) status.textContent = "Không tải được ảnh toàn cảnh.";
    });
  }

  function rotate(dx: number, dy: number) {
    yaw += dx;
    pitch = MathUtils.clamp(pitch + dy, -Math.PI / 2, Math.PI / 2);
  }

  dialog.addEventListener("pointerdown", e => {
    if (!e.isPrimary || e.button !== 0 || e.target !== dialog) return;
    dialog.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }, options);
  dialog.addEventListener("pointermove", e => {
    if (!drag || drag.id !== e.pointerId) return;
    const scale = MathUtils.degToRad(camera.fov) / dialog.clientHeight;
    rotate((e.clientX - drag.x) * scale, (e.clientY - drag.y) * scale);
    drag.x = e.clientX;
    drag.y = e.clientY;
  }, options);
  dialog.addEventListener("lostpointercapture", () => { drag = null; }, options);
  dialog.addEventListener("keydown", e => {
    switch (e.key) {
      case "ArrowLeft": rotate(0.08, 0); break;
      case "ArrowRight": rotate(-0.08, 0); break;
      case "ArrowUp": rotate(0, 0.08); break;
      case "ArrowDown": rotate(0, -0.08); break;
      default: return;
    }
    e.preventDefault();
  }, options);
  dialog.addEventListener("wheel", e => {
    e.preventDefault();
    // Chuẩn hoá đơn vị scroll và tránh việc scroll bị nhảy.
    const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 32
      : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? dialog.clientHeight : 1;
    const step = MathUtils.clamp(e.deltaY * unit * ZOOM_DEGREES_PER_PIXEL, -10, 10);
    camera.fov = MathUtils.clamp(camera.fov + step, 35, 90);
    camera.updateProjectionMatrix();
  }, { ...options, passive: false });

  return {
    render(renderer) {
      if (!started) {
        started = true;
        load(renderer);
      }
      if (!ready) return;
      const aspect = dialog.clientWidth / dialog.clientHeight;
      if (camera.aspect !== aspect) {
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
      }
      camera.rotation.set(pitch, yaw, 0, "YXZ");
      renderer.render(scene, camera);
    },
    dispose() {
      events.abort();
      material.map?.dispose();
      material.dispose();
      geometry.dispose();
    },
  };
}
