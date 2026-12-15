import type { Panorama } from "../walk/panorama";
import {
  AmbientLight,
  AxesHelper,
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  EdgesGeometry,
  Fog,
  GridHelper,
  Group,
  HemisphereLight,
  Line,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PCFSoftShadowMap,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Raycaster,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import type { InterleavedBufferAttribute, Material } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { loadProtectedModel, ModelKeyError } from "./protected-model";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { WalkSession } from "../walk/walk-session";
import type { WalkInputSource, WalkPose } from "../walk/walk-controller";
import { createContextLayer, smoothstep } from "./context-layer";
import { createGeoTransform } from "./geo";
import type {
  BasemapInfo,
  LoadingProgress,
  ModelFaceFilter,
  ViewerApi,
  ViewerConfig,
  ViewerStatus,
} from "./types";
import { distanceToZoom, zoomToDistance } from "./zoom-level";
import type { ZoomScale } from "./zoom-level";

interface ViewerCallbacks {
  onProgress?: (progress: LoadingProgress) => void;
  onStatusChange?: (status: ViewerStatus) => void;
  onError?: (message: string) => void;
  onAutoRotateChange?: (enabled: boolean) => void;
  onObjectClick?: (point: [number, number, number]) => void;
  onEmptyClick?: () => void;
  onZoomChange?: (zoom: number) => void;
  onBasemapChange?: (basemap: BasemapInfo | null) => void;
}

interface InitialViewState {
  position: Vector3;
  target: Vector3;
}

interface CreateViewerOptions extends ViewerCallbacks {
  mount: HTMLElement;
  canvas: HTMLCanvasElement;
  config: ViewerConfig;
}

// near/far và fog đi theo khoảng cách camera → tâm orbit, vì zoom z16.7–z20.2
// trải 11 lần khoảng cách.
const CAMERA_NEAR_DIVISOR = 100;
const CAMERA_FAR_MULTIPLIER = 40;
const CAMERA_CLIP_UPDATE_RATIO = 0.02;
const FOG_NEAR_MULTIPLIER = 1.6;
const FOG_FAR_MULTIPLIER = 9;
const ZOOM_CHANGE_EPSILON = 0.01;
const DEFAULT_FACE_FILTER_TOLERANCE = 0.01;
const DEFAULT_DEBUG_AXES_SIZE = 20;
const DEFAULT_DEBUG_AXES_COLORS: [string, string, string] = [
  "#2f72ff",
  "#2fbf5b",
  "#ff2f2f",
];
const DEFAULT_SHADOW_MAP_SIZE = 4096;
const MIN_SUN_DISTANCE = 20;
const MIN_SHADOW_EXTENT = 25;
const SHADOW_NORMAL_BIAS_TEXELS = 1.5;
const DEFAULT_EDGE_COLOR = "#231e15";
const DEFAULT_EDGE_OPACITY = 0.72;
const DEFAULT_EDGE_THRESHOLD_ANGLE = 24;
const MODEL_EDGE_NAME = "SketchUpStyleEdges";
const MERGED_MODEL_NAME = "MergedStaticModel";
const MERGED_MESH_NAME = "MergedStaticMesh";
const DISABLED_RAYCAST = () => undefined;
const MAX_RENDER_PIXEL_RATIO = 1.25;
const MAX_FRAME_DELTA_SECONDS = 1 / 30;
const DEFAULT_FRAME_DELTA_SECONDS = 1 / 60;
const CAMERA_ANIMATION_DURATION_SECONDS = 0.55;
/** Rơi thấp hơn đáy model bao nhiêu mét thì đưa người chơi về điểm xuất phát. */
const WALK_KILL_DEPTH = 25;
const MAX_WALK_FRAME_DELTA_SECONDS = 0.1;

interface FadeMaterial {
  material: Material;
  baseOpacity: number;
  /** Vật liệu đục mờ dần bằng alpha hash để khỏi phải sắp xếp mặt trong suốt. */
  useAlphaHash: boolean;
}

interface StaticMeshBucket {
  geometries: BufferGeometry[];
  material: Material;
  sourceMeshes: Mesh[];
}

const MAX_POLAR_ANGLE = Math.PI / 2.04;

export function createViewer({
  mount,
  canvas,
  config,
  onProgress,
  onStatusChange,
  onError,
  onAutoRotateChange,
  onObjectClick,
  onEmptyClick,
  onZoomChange,
  onBasemapChange,
}: CreateViewerOptions): ViewerApi {
  const scene = new Scene();
  scene.fog = new Fog(config.scene.fogColor, 20, 120);

  const camera = new PerspectiveCamera(
    config.camera.fov,
    1,
    config.camera.near,
    config.camera.far,
  );

  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
  });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.enabled = config.model.enableShadows;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio, MAX_RENDER_PIXEL_RATIO),
  );
  renderer.setClearColor(new Color("#000000"), 0);

  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = config.controls.enablePan;
  controls.enableDamping = true;
  controls.dampingFactor = config.controls.dampingFactor;
  controls.autoRotate = config.controls.autoRotate;
  controls.autoRotateSpeed = config.controls.autoRotateSpeed;
  controls.maxPolarAngle = MAX_POLAR_ANGLE;
  controls.minDistance = 2;
  controls.maxDistance = 400;
  controls.target.set(0, 0, 0);

  const ambientLight = new AmbientLight(
    "#ffffff",
    config.scene.lights.ambientIntensity,
  );
  const hemisphereLight = new HemisphereLight(
    "#fff4d2",
    config.scene.groundColor,
    config.scene.lights.hemisphereIntensity,
  );
  const directionalLight = new DirectionalLight(
    "#fff9ea",
    config.scene.lights.directionalIntensity,
  );
  directionalLight.position
    .copy(sketchUpSunDirectionToThree(config.scene.lights.sketchUpSunDirection))
    .multiplyScalar(MIN_SUN_DISTANCE);
  directionalLight.castShadow = config.model.enableShadows;
  directionalLight.shadow.mapSize.set(
    DEFAULT_SHADOW_MAP_SIZE,
    DEFAULT_SHADOW_MAP_SIZE,
  );
  directionalLight.shadow.bias = -0.00008;
  directionalLight.shadow.normalBias = 0.015;
  directionalLight.shadow.camera.near = 0.1;
  directionalLight.shadow.camera.far = 100;
  directionalLight.shadow.camera.left = -MIN_SHADOW_EXTENT;
  directionalLight.shadow.camera.right = MIN_SHADOW_EXTENT;
  directionalLight.shadow.camera.top = MIN_SHADOW_EXTENT;
  directionalLight.shadow.camera.bottom = -MIN_SHADOW_EXTENT;

  scene.add(
    ambientLight,
    hemisphereLight,
    directionalLight,
    directionalLight.target,
  );

  const worldAxes = new AxesHelper(
    config.debug?.worldAxesSize ?? DEFAULT_DEBUG_AXES_SIZE,
  );
  worldAxes.name = "DebugWorldAxes";
  worldAxes.setColors(
    ...(config.debug?.worldAxesColors ?? DEFAULT_DEBUG_AXES_COLORS),
  );
  worldAxes.position.set(...(config.debug?.worldAxesPosition ?? [0, 0, 0]));
  worldAxes.visible = config.debug?.showWorldAxes ?? false;
  scene.add(worldAxes);

  const ground = new Mesh(
    new PlaneGeometry(1, 1),
    new MeshStandardMaterial({
      color: new Color(config.scene.groundColor),
      roughness: 0.95,
      metalness: 0.02,
    }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = config.model.enableShadows;
  ground.visible = false;
  scene.add(ground);

  const geo = createGeoTransform(config.geo);
  console.info(
    `[geo] ${geo.source}: ${geo.metersPerUnit.toFixed(4)} m/đơn vị, ` +
      `xoay ${geo.rotationDeg.toFixed(2)}°, gốc ${geo.origin[1].toFixed(6)}, ${geo.origin[0].toFixed(6)}` +
      (geo.residualsMeters.length > 0
        ? `, sai số GCP ${geo.residualsMeters.map((r) => r.toFixed(2)).join(" / ")} m`
        : ""),
  );

  const contextLayer = createContextLayer({
    config: config.context,
    zoom: config.zoom,
    geo,
    onBasemapChange: (basemap) => {
      // Basemap thay cho mặt nền xám dưới chân model.
      ground.visible = config.model.enableGround && !basemap;
      onBasemapChange?.(basemap);
    },
  });
  scene.add(contextLayer.group);
  let contextLoad: Promise<void> | null = null;

  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath(config.draco.decoderPath);

  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);

  interface TrackedLabel {
    el: HTMLElement;
    worldPos: Vector3;
    screenX: number;
    screenY: number;
    visible: boolean;
  }
  let trackedLabels: TrackedLabel[] = [];

  function updateTrackedLabels() {
    if (trackedLabels.length === 0) return;
    const w = Math.max(mount.clientWidth, 1);
    const h = Math.max(mount.clientHeight, 1);
    const camDir = camera.getWorldDirection(new Vector3());
    for (const { el, worldPos } of trackedLabels) {
      // Kiểm tra nhãn nằm đằng sau camera bằng dot product
      const toPoint = worldPos.clone().sub(camera.position);
      const dot = toPoint.dot(camDir);

      const v = worldPos.clone().project(camera);
      if (dot < 0 || v.z > 1) {
        el.style.visibility = "hidden";
        continue;
      }
      el.style.visibility = "";
      el.style.left = `${(v.x * 0.5 + 0.5) * w}px`;
      el.style.top = `${(-v.y * 0.5 + 0.5) * h}px`;
    }
  }

  function setLabels(
    defs: { el: HTMLElement; pos: [number, number, number] }[],
  ) {
    trackedLabels = defs.map(({ el, pos }) => ({
      el,
      worldPos: new Vector3(...pos),
      screenX: Number.NaN,
      screenY: Number.NaN,
      visible: true,
    }));
  }

  // Debug only: ground grid (2 m cells, 10 m major lines) + vertical red rays,
  // all drawn on top of the model (depthTest off) so nothing hides them.
  function showDebugGuides(points: [number, number, number][]) {
    for (const [divisions, opacity] of [
      [300, 0.25],
      [60, 0.6],
    ] as const) {
      const grid = new GridHelper(600, divisions, 0x0066ff, 0x0066ff);
      const mat = grid.material as LineBasicMaterial;
      Object.assign(mat, { transparent: true, opacity, depthTest: false });
      grid.renderOrder = 998;
      scene.add(grid);
    }
    worldAxes.visible = true;
    const material = new LineBasicMaterial({
      color: 0xff0000,
      depthTest: false,
    });
    for (const [x, y, z] of points) {
      const line = new Line(
        new BufferGeometry().setFromPoints([
          new Vector3(x, y, z),
          new Vector3(x, y + 200, z),
        ]),
        material,
      );
      line.renderOrder = 999;
      scene.add(line);
    }
  }

  // ── Camera focus animation ───────────────────────────────────────────────
  interface CamAnim {
    startPos: Vector3;
    endPos: Vector3;
    startTarget: Vector3;
    endTarget: Vector3;
    progress: number;
    onComplete?: () => void;
  }
  let camAnim: CamAnim | null = null;

  function resetViewAnimated() {
    if (!initialViewState) return;
    camAnim = {
      startPos: camera.position.clone(),
      endPos: initialViewState.position.clone(),
      startTarget: controls.target.clone(),
      endTarget: initialViewState.target.clone(),
      progress: 0,
      onComplete: () => setAutoRotate(true),
    };
  }

  // 2D: bay lên nhìn thẳng xuống rồi khoá góc nghiêng. 3D: mở khoá, trả về góc nghiêng ban đầu.
  function setTopView(enabled: boolean) {
    const target = controls.target.clone();
    const distance = camera.position.distanceTo(target);
    if (!enabled) controls.maxPolarAngle = MAX_POLAR_ANGLE;
    const dir = enabled || !initialViewState
      ? new Vector3(0, 1, 0)
      : initialViewState.position.clone().sub(initialViewState.target).normalize();
    setAutoRotate(false);
    camAnim = {
      startPos: camera.position.clone(),
      endPos: target.clone().addScaledVector(dir, distance),
      startTarget: target.clone(),
      endTarget: target,
      progress: 0,
      // Khoá sau khi bay xong; khoá trước thì controls.update() giật thẳng lên.
      onComplete: enabled ? () => { controls.maxPolarAngle = 0; } : undefined,
    };
  }

  function focusOnPoint(
    centerArr: [number, number, number],
    panelWidthFraction = 0,
    zoomMax = false,
  ) {
    const target = new Vector3(...centerArr);
    // Use the animation destination if mid-flight, so direction/distance are consistent.
    const refPos = camAnim ? camAnim.endPos : camera.position;
    const refTarget = camAnim ? camAnim.endTarget : controls.target;
    const dir = new Vector3().subVectors(refPos, refTarget).normalize();
    const newDist = zoomMax
      ? controls.minDistance
      : zoomToUnits(config.zoom.focus);

    // Shift target rightward so the building stays centered in the viewport
    // area left of the info panel (panelWidthFraction = panel px / viewport px).
    if (panelWidthFraction > 0) {
      const lookDir = dir.clone().negate();
      const right = new Vector3().crossVectors(lookDir, camera.up).normalize();
      const halfWidthWorld =
        Math.tan(MathUtils.degToRad(camera.fov / 2)) * newDist * camera.aspect;
      target.addScaledVector(right, halfWidthWorld * panelWidthFraction);
    }

    camAnim = {
      startPos: camera.position.clone(),
      endPos: target.clone().addScaledVector(dir, newDist),
      startTarget: controls.target.clone(),
      endTarget: target,
      progress: 0,
    };
    setAutoRotate(false);
  }

  // ── Raycasting / click detection ─────────────────────────────────────────
  const raycaster = new Raycaster();
  // Mặt phẳng basemap trong không gian model (context layer giữ y = groundY).
  const basemapPlane = new Plane(new Vector3(0, 1, 0), -config.context.groundY);
  let modelHidden = false;
  const ndcPointer = new Vector2();
  let pointerDownX = 0;
  let pointerDownY = 0;

  canvas.addEventListener("pointerdown", (e) => {
    pointerDownX = e.clientX;
    pointerDownY = e.clientY;
  });

  canvas.addEventListener("pointerup", (e) => {
    const dx = e.clientX - pointerDownX;
    const dy = e.clientY - pointerDownY;
    if (Math.sqrt(dx * dx + dy * dy) > 5 || !onObjectClick) return;

    const rect = canvas.getBoundingClientRect();
    ndcPointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    ndcPointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    if (isWalkMode()) return;
    raycaster.setFromCamera(ndcPointer, camera);
    if (modelRoot && modelHidden) {
      // Chỉ dùng cho ?calibrate: model ẩn thì click thẳng xuống mặt basemap.
      const point = raycaster.ray.intersectPlane(basemapPlane, new Vector3());
      if (point) onObjectClick([point.x, point.y, point.z]);
    } else if (modelRoot) {
      // Khi GLB còn ẩn/mờ (zoom thấp), click vào trường thì bay về góc nhìn
      // chi tiết. Raycaster không xét `visible`, nên GLB ẩn vẫn bắt được.
      const showingDetail = modelFade >= 0.999;
      const targets = showingDetail
        ? [modelRoot]
        : [modelRoot, ...contextLayer.schoolPickables()];
      const hit = raycaster.intersectObjects(targets, true)[0];
      if (!showingDetail) {
        if (hit) resetViewAnimated();
        else onEmptyClick?.();
        return;
      }
      if (hit) onObjectClick([hit.point.x, hit.point.y, hit.point.z]);
      else onEmptyClick?.();
    } else {
      onEmptyClick?.();
    }
  });

  let initialViewState: InitialViewState | null = null;
  let modelRoot: Group | null = null;
  let fadeMaterials: FadeMaterial[] = [];
  let modelFade = 1;
  let lastEmittedZoom = Number.NaN;
  let modelBounds: Box3 | null = null;

  // ── Walk mode (first-person) ─────────────────────────────────────────────
  // Module đi bộ (kèm three-mesh-bvh) chỉ được tải khi người dùng bấm vào.
  let panorama: Panorama | null = null;
  let walkSession: WalkSession | null = null;
  let walkSessionPromise: Promise<WalkSession> | null = null;

  function isWalkMode() {
    return walkSession !== null && walkSession.state !== "idle";
  }

  async function loadWalkSession(): Promise<WalkSession> {
    const { createWalkSession } = await import("../walk/walk-session");
    return createWalkSession({
      camera,
      scene,
      config: config.walk,
      getWorld: () => {
        if (!modelRoot || !modelBounds) return null;
        return {
          root: modelRoot,
          // Mặt đất hiển thị cũng là mặt đất va chạm, và là giới hạn đi lại.
          ground: ground.visible
            ? { center: ground.position.clone(), halfSize: ground.scale.x / 2 }
            : undefined,
          killY: modelBounds.min.y - WALK_KILL_DEPTH,
        };
      },
      onControlChange: (walkHasControl) => {
        controls.enabled = !walkHasControl;
        if (walkHasControl) {
          camAnim = null;
          setAutoRotate(false);
          return;
        }
        if (initialViewState) controls.target.copy(initialViewState.target);
        controls.update();
      },
      reducedMotion: () =>
        window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    });
  }

  async function enterWalkMode(
    input: WalkInputSource,
    onPose?: (pose: WalkPose) => void,
  ): Promise<boolean> {
    walkSessionPromise ??= loadWalkSession().catch((error) => {
      walkSessionPromise = null;
      throw error;
    });
    const session = await walkSessionPromise;
    if (destroyed) return false;
    walkSession = session;
    await session.enter(input, onPose);
    return session.state === "walking";
  }

  async function exitWalkMode(): Promise<void> {
    if (!initialViewState) return;
    if (!walkSession) return;
    await walkSession.exit({
      position: initialViewState.position,
      target: initialViewState.target,
    });
  }

  let resizeObserver: ResizeObserver | null = null;
  let destroyed = false;
  let loadPromise: Promise<void> | null = null;

  const resize = () => {
    if (destroyed) {
      return;
    }

    const width = Math.max(mount.clientWidth, 1);
    const height = Math.max(mount.clientHeight, 1);

    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, MAX_RENDER_PIXEL_RATIO),
    );
    renderer.setSize(width, height, false);
    updateDistanceLimits();
  };

  function zoomScale(): ZoomScale {
    return {
      latitude: geo.origin[1],
      tileSize: config.zoom.tileSize,
      fovDeg: camera.fov,
      viewportHeight: Math.max(mount.clientHeight, 1),
    };
  }

  /** Khoảng cách camera theo đơn vị model ứng với một mức zoom. */
  function zoomToUnits(zoom: number) {
    return zoomToDistance(zoom, zoomScale()) / geo.metersPerUnit;
  }

  function unitsToZoom(distance: number) {
    return distanceToZoom(distance * geo.metersPerUnit, zoomScale());
  }

  function getZoom() {
    return unitsToZoom(camera.position.distanceTo(controls.target));
  }

  function updateDistanceLimits() {
    controls.minDistance = zoomToUnits(config.zoom.max);
    controls.maxDistance = zoomToUnits(config.zoom.min);
  }

  function updateZoomState() {
    clampPan();

    const distance = camera.position.distanceTo(controls.target);
    const nextNear = Math.max(distance / CAMERA_NEAR_DIVISOR, 0.01);
    if (
      Math.abs(nextNear - camera.near) >
      camera.near * CAMERA_CLIP_UPDATE_RATIO
    ) {
      camera.near = nextNear;
      camera.far = Math.max(
        distance * CAMERA_FAR_MULTIPLIER,
        config.camera.far,
      );
      camera.updateProjectionMatrix();
    }
    if (scene.fog instanceof Fog) {
      scene.fog.near = distance * FOG_NEAR_MULTIPLIER;
      scene.fog.far = distance * FOG_FAR_MULTIPLIER;
    }

    const zoom = unitsToZoom(distance);
    contextLayer.setZoom(zoom);
    setModelFade(
      smoothstep(config.zoom.modelFade[0], config.zoom.modelFade[1], zoom),
    );
    if (!(Math.abs(zoom - lastEmittedZoom) < ZOOM_CHANGE_EPSILON)) {
      lastEmittedZoom = zoom;
      onZoomChange?.(zoom);
    }
  }

  /** Giữ tâm orbit trong khu vực có dữ liệu, dời camera cùng tâm để khỏi giật. */
  function clampPan() {
    const center = geo.originInModel;
    const limit = config.zoom.maxPanMeters / geo.metersPerUnit;
    const dx = controls.target.x - center.x;
    const dz = controls.target.z - center.z;
    const distance = Math.hypot(dx, dz);
    if (distance <= limit) return;

    const scale = limit / distance;
    const shiftX = center.x + dx * scale - controls.target.x;
    const shiftZ = center.z + dz * scale - controls.target.z;
    controls.target.x += shiftX;
    controls.target.z += shiftZ;
    camera.position.x += shiftX;
    camera.position.z += shiftZ;
  }

  function setModelFade(fade: number) {
    if (!modelRoot || Math.abs(fade - modelFade) < 1e-3) return;
    modelFade = fade;

    const visible = fade > 0.001 && !modelHidden;
    if (modelRoot.visible !== visible) {
      modelRoot.visible = visible;
      requestShadowMapUpdate();
    }

    for (const entry of fadeMaterials) {
      if (entry.useAlphaHash) {
        const hashed = fade < 0.999;
        if (entry.material.alphaHash !== hashed) {
          entry.material.alphaHash = hashed;
          entry.material.needsUpdate = true;
        }
        entry.material.opacity = hashed ? fade : entry.baseOpacity;
      } else {
        entry.material.opacity = entry.baseOpacity * fade;
      }
    }
  }

  let lastFrameTime = 0;
  const animate = (time = 0) => {
    if (destroyed) return;

    const rawDeltaTime =
      lastFrameTime > 0
        ? (time - lastFrameTime) / 1000
        : DEFAULT_FRAME_DELTA_SECONDS;
    const deltaTime = Math.min(rawDeltaTime, MAX_FRAME_DELTA_SECONDS);
    lastFrameTime = time;
    if (panorama) return panorama.render(renderer);

    // Walk mode dùng giới hạn rộng hơn để máy yếu (~20fps) không bị đi chậm
    // lại; vật lý tự chia bước con nên vẫn không xuyên tường.
    const walkHasCamera =
      walkSession?.update(
        Math.min(rawDeltaTime, MAX_WALK_FRAME_DELTA_SECONDS),
      ) ?? false;
    if (walkHasCamera) {
      // Walk mode tự đặt vị trí + hướng camera.
    } else if (camAnim) {
      camAnim.progress = Math.min(
        camAnim.progress + deltaTime / CAMERA_ANIMATION_DURATION_SECONDS,
        1,
      );
      const t = easeInOutCubic(camAnim.progress);
      camera.position.lerpVectors(camAnim.startPos, camAnim.endPos, t);
      controls.target.lerpVectors(camAnim.startTarget, camAnim.endTarget, t);
      controls.update(deltaTime);
      if (camAnim.progress >= 1) {
        const cb = camAnim.onComplete;
        camAnim = null;
        cb?.();
      }
    } else {
      controls.update(deltaTime);
    }

    if (!walkHasCamera) {
      updateZoomState();
      updateTrackedLabels();
    }
    renderer.render(scene, camera);
  };

  renderer.setAnimationLoop(animate);
  resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(mount);
  resize();

  const stopAutoRotateOnInteract = () => {
    if (!config.controls.stopAutoRotateOnInteract || !controls.autoRotate) {
      return;
    }

    setAutoRotate(false);
  };

  controls.addEventListener("start", stopAutoRotateOnInteract);

  function setStatus(status: ViewerStatus) {
    onStatusChange?.(status);
  }

  function setAutoRotate(enabled: boolean) {
    controls.autoRotate = enabled;
    onAutoRotateChange?.(enabled);
  }

  function requestShadowMapUpdate() {
    if (!config.model.enableShadows) {
      return;
    }

    renderer.shadowMap.needsUpdate = true;
    directionalLight.shadow.needsUpdate = true;
  }

  async function load(): Promise<void> {
    if (loadPromise) {
      return loadPromise;
    }

    contextLoad ??= contextLayer.load().catch((error) => {
      console.warn("[context] Không tải được lớp bối cảnh.", error);
    });

    loadPromise = loadModel().catch((error) => {
      loadPromise = null;
      throw error;
    });

    return loadPromise;
  }

  async function loadModel() {
    setStatus("loading");
    onProgress?.({
      loaded: 0,
      total: 0,
      progress: 0,
    });

    try {
      const gltf = await loadGltfWithProgress((progressEvent) => {
        onProgress?.(progressEvent);
      });

      if (destroyed) {
        return;
      }

      if (modelRoot) {
        scene.remove(modelRoot);
        disposeObject(modelRoot);
      }

      walkSession?.invalidate();
      modelRoot = gltf.scene;
      modelRoot.name = "LeHongPhongCampus";

      applyModelTransform(modelRoot, config);
      removeFaces(modelRoot, config.model.removeFaces ?? []);
      const modelEdges = createMergedModelEdges(modelRoot, config);
      optimizeStaticMeshes(modelRoot);
      applyShadowSettings(modelRoot, config.model.enableShadows);
      if (modelEdges) {
        modelRoot.add(modelEdges);
      }
      fadeMaterials = collectFadeMaterials(modelRoot);
      modelFade = 1;

      scene.add(modelRoot);

      const bounds = new Box3().setFromObject(modelRoot);

      if (bounds.isEmpty()) {
        throw new Error("Model loaded but did not contain visible geometry.");
      }

      modelBounds = bounds;
      fitCameraToBounds(bounds);
      updateSunLight(bounds);
      updateGround(bounds);
      requestShadowMapUpdate();

      onProgress?.({
        loaded: 1,
        total: 1,
        progress: 1,
      });
      setStatus("ready");
    } catch (error) {
      const message = mapViewerError(error, config);
      setStatus("error");
      onError?.(message);
      throw error;
    }
  }

  function fitCameraToBounds(bounds: Box3) {
    // Đọc orbitTarget từ config hoặc dùng tâm bounding box làm fallback
    const orbitTarget = config.controls.orbitTarget
      ? new Vector3(...config.controls.orbitTarget)
      : bounds.getCenter(new Vector3());

    // Khoảng cách ban đầu theo zoom như web map. Màn hình dọc lùi thêm để bề
    // ngang vẫn chứa đủ khuôn viên như cách fit theo chiều ngang trước đây.
    const initialZoom =
      config.zoom.initial + Math.min(0, Math.log2(camera.aspect));
    const initialDistance = zoomToUnits(initialZoom);

    // Hướng đặt camera ban đầu so với tâm orbit, lấy từ config viewer-config.ts, fitDirection: [1.25, 0.72, 1.4]
    // .normalize() biến vector này thành vector đơn vị, nên độ lớn không quan trọng, chỉ quan trọng tỉ lệ giữa x/y/z
    const fitDirection = new Vector3(...config.camera.fitDirection).normalize();

    // nextPosition là vị trí camera ban đầu, thực tế trong world space
    // nextPosition = hướng * khoảng cách + tâm orbit
    const nextPosition = fitDirection
      .multiplyScalar(initialDistance)
      .add(orbitTarget);

    camera.position.copy(nextPosition);

    // Trục orbit thật nằm ở đây; giới hạn zoom và near/far cập nhật mỗi frame
    controls.target.copy(orbitTarget);
    updateDistanceLimits();
    controls.update();
    updateZoomState();

    // Lưu trạng thái view ban đầu để reset khi bấm button reset
    initialViewState = {
      position: nextPosition.clone(),
      target: orbitTarget.clone(),
    };
  }

  function updateSunLight(bounds: Box3) {
    const center = bounds.getCenter(new Vector3());
    const size = bounds.getSize(new Vector3());
    const maxDimension = Math.max(size.x, size.y, size.z);
    const sunDirection = sketchUpSunDirectionToThree(
      config.scene.lights.sketchUpSunDirection,
    );
    const lightDistance = Math.max(maxDimension * 2, MIN_SUN_DISTANCE);
    const shadowCamera = directionalLight.shadow.camera;

    directionalLight.position
      .copy(center)
      .addScaledVector(sunDirection, lightDistance);
    directionalLight.target.position.copy(center);
    directionalLight.target.updateMatrixWorld();

    // Ôm sát frustum shadow theo bounds của model trong không gian ánh sáng,
    // để mỗi texel của shadow map phủ diện tích nhỏ nhất có thể.
    const lightRotation = new Matrix4().lookAt(
      directionalLight.position,
      center,
      shadowCamera.up,
    );
    const worldToLight = new Matrix4()
      .makeTranslation(
        -directionalLight.position.x,
        -directionalLight.position.y,
        -directionalLight.position.z,
      )
      .premultiply(lightRotation.transpose());
    const lightBounds = bounds.clone().applyMatrix4(worldToLight);
    const halfWidth = Math.max(
      Math.abs(lightBounds.min.x),
      Math.abs(lightBounds.max.x),
      MIN_SHADOW_EXTENT,
    );
    const halfHeight = Math.max(
      Math.abs(lightBounds.min.y),
      Math.abs(lightBounds.max.y),
      MIN_SHADOW_EXTENT,
    );

    shadowCamera.near = Math.max(-lightBounds.max.z - 1, 0.1);
    shadowCamera.far = -lightBounds.min.z + 1;
    shadowCamera.left = -halfWidth;
    shadowCamera.right = halfWidth;
    shadowCamera.top = halfHeight;
    shadowCamera.bottom = -halfHeight;
    shadowCamera.updateProjectionMatrix();

    // Bias phải tỉ lệ với kích thước texel, nếu không bề mặt sẽ tự đổ bóng
    // lên chính nó thành các sọc chéo (shadow acne).
    const texelSize =
      (2 * Math.max(halfWidth, halfHeight)) / DEFAULT_SHADOW_MAP_SIZE;
    directionalLight.shadow.normalBias = texelSize * SHADOW_NORMAL_BIAS_TEXELS;
    directionalLight.shadow.bias = -0.0005;
    directionalLight.shadow.needsUpdate = true;
  }

  function updateGround(bounds: Box3) {
    if (!config.model.enableGround) {
      return;
    }

    const center = bounds.getCenter(new Vector3());
    const size = bounds.getSize(new Vector3());
    const diameter = Math.max(size.x, size.z) * 1.2;

    ground.scale.setScalar(Math.max(diameter, 12));
    // Tự động định vị ground ở tâm X, Z của mô hình, và dưới chân mô hình (bounds.min.y) một khoảng nhỏ
    ground.position.set(center.x, bounds.min.y - 0.02, center.z);
    ground.visible = config.model.enableGround && !contextLayer.hasBasemap();
  }

  function zoomIn() {
    zoomBy(1);
  }

  function zoomOut() {
    zoomBy(-1);
  }

  /** Nút +/- đổi đúng 1 mức zoom như web map, có animation. */
  function zoomBy(delta: number) {
    const refPos = camAnim ? camAnim.endPos : camera.position;
    const refTarget = camAnim ? camAnim.endTarget : controls.target;
    const offset = new Vector3().subVectors(refPos, refTarget);
    const nextZoom = MathUtils.clamp(
      unitsToZoom(offset.length()) + delta,
      config.zoom.min,
      config.zoom.max,
    );
    offset.setLength(zoomToUnits(nextZoom));

    camAnim = {
      startPos: camera.position.clone(),
      endPos: refTarget.clone().add(offset),
      startTarget: controls.target.clone(),
      endTarget: refTarget.clone(),
      progress: 0,
    };
  }

  function resetView() {
    if (!initialViewState) {
      return;
    }

    camera.position.copy(initialViewState.position);
    controls.target.copy(initialViewState.target);
    controls.update();
  }

  function destroy() {
    destroyed = true;
    renderer.setAnimationLoop(null);
    resizeObserver?.disconnect();
    resizeObserver = null;
    controls.removeEventListener("start", stopAutoRotateOnInteract);
    controls.dispose();
    walkSession?.dispose();

    if (modelRoot) {
      scene.remove(modelRoot);
      disposeObject(modelRoot);
      modelRoot = null;
    }

    scene.remove(contextLayer.group);
    contextLayer.dispose();
    ground.geometry.dispose();
    ground.material.dispose();
    dracoLoader.dispose();
    renderer.dispose();
  }

  return {
    load,
    resetView,
    resetViewAnimated,
    setAutoRotate,
    isAutoRotateEnabled: () => controls.autoRotate,
    zoomIn,
    zoomOut,
    getZoom,
    async setBasemap(id: string) {
      await contextLoad;
      return contextLayer.setBasemap(id);
    },
    modelToLngLat: ([x, , z]) => geo.modelToLngLat(x, z),
    setTopView,
    setBasemapTone: (tone) => contextLayer.setTone(tone),
    setModelHidden(hidden: boolean) {
      modelHidden = hidden;
      if (modelRoot) modelRoot.visible = !hidden && modelFade > 0.001;
    },
    setLabels,
    showDebugGuides,
    focusOnPoint,
    enterWalkMode,
    exitWalkMode,
    setPanorama(next) { panorama = next; },
    isWalkMode,
    destroy,
  };

  async function loadGltfWithProgress(
    handleProgress: (progress: LoadingProgress) => void,
  ): Promise<GLTF> {
    const glb = await loadProtectedModel(
      {
        src: config.model.src,
        keyEndpoint: config.model.keyEndpoint,
        expectedBytes: config.model.expectedBytes,
      },
      handleProgress,
    );

    return gltfLoader.parseAsync(glb, "");
  }
}

function applyModelTransform(modelRoot: Group, config: ViewerConfig) {
  if (config.model.initialScale) {
    modelRoot.scale.setScalar(config.model.initialScale);
  }

  if (config.model.initialRotation) {
    modelRoot.rotation.set(...config.model.initialRotation);
  }
}

function applyShadowSettings(root: Object3D, enableShadows: boolean) {
  root.traverse((child: Object3D) => {
    if (!(child instanceof Mesh)) {
      return;
    }

    child.castShadow = enableShadows;
    child.receiveShadow = enableShadows;
  });
}

/**
 * Bỏ các tam giác có UV khớp màu palette, rồi dồn lại vertex còn dùng để
 * bounding box (fit camera, shadow) không còn tính phần đã xoá.
 */
function removeFaces(root: Object3D, filters: ModelFaceFilter[]) {
  if (filters.length === 0) return;

  root.traverse((child: Object3D) => {
    if (!(child instanceof Mesh)) return;
    const filter = filters.find((entry) => entry.mesh === child.name);
    const uv = child.geometry.getAttribute("uv");
    const index = child.geometry.getIndex();
    if (!filter || !uv || !index) return;

    const tolerance = filter.tolerance ?? DEFAULT_FACE_FILTER_TOLERANCE;
    const matches = (vertex: number) =>
      Math.abs(uv.getX(vertex) - filter.uv[0]) <= tolerance &&
      Math.abs(uv.getY(vertex) - filter.uv[1]) <= tolerance;

    const vertexCount = child.geometry.getAttribute("position").count;
    const remap = new Int32Array(vertexCount).fill(-1);
    const keptIndex: number[] = [];
    let keptVertices = 0;
    let removed = 0;

    for (let i = 0; i < index.count; i += 3) {
      const triangle = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      if (triangle.every(matches)) {
        removed += 1;
        continue;
      }
      for (const vertex of triangle) {
        if (remap[vertex] < 0) remap[vertex] = keptVertices++;
        keptIndex.push(remap[vertex]);
      }
    }

    if (removed === 0) {
      console.warn(
        `[model] removeFaces: không có tam giác nào của "${child.name}" khớp UV ${filter.uv.join(", ")}.`,
      );
      return;
    }

    const source = child.geometry;
    const compacted = new BufferGeometry();
    for (const name of Object.keys(source.attributes)) {
      compacted.setAttribute(
        name,
        compactAttribute(source.getAttribute(name), remap, keptVertices),
      );
    }
    compacted.setIndex(keptIndex);
    child.geometry = compacted;
    source.dispose();
    console.info(
      `[model] removeFaces: bỏ ${removed} tam giác của "${child.name}".`,
    );
  });
}

function compactAttribute(
  attribute: BufferAttribute | InterleavedBufferAttribute,
  remap: Int32Array,
  count: number,
): BufferAttribute {
  const ArrayType = (attribute.array as Float32Array)
    .constructor as Float32ArrayConstructor;
  const result = new BufferAttribute(
    new ArrayType(count * attribute.itemSize),
    attribute.itemSize,
    attribute.normalized,
  );
  for (let vertex = 0; vertex < remap.length; vertex += 1) {
    const target = remap[vertex];
    if (target < 0) continue;
    for (let component = 0; component < attribute.itemSize; component += 1) {
      result.setComponent(
        target,
        component,
        attribute.getComponent(vertex, component),
      );
    }
  }
  return result;
}

function collectFadeMaterials(root: Object3D): FadeMaterial[] {
  const entries = new Map<Material, FadeMaterial>();
  root.traverse((child: Object3D) => {
    if (!(child instanceof Mesh) && !(child instanceof LineSegments)) return;
    const materials: Material[] = Array.isArray(child.material)
      ? child.material
      : [child.material];
    for (const material of materials) {
      if (entries.has(material)) continue;
      entries.set(material, {
        material,
        baseOpacity: material.opacity,
        useAlphaHash: child instanceof Mesh && !material.transparent,
      });
    }
  });
  return [...entries.values()];
}

function createMergedModelEdges(
  root: Object3D,
  config: ViewerConfig,
): LineSegments | null {
  const edgeConfig = config.model.edges;

  if (!edgeConfig?.enabled) {
    return null;
  }

  root.updateMatrixWorld(true);

  const rootInverse = new Matrix4().copy(root.matrixWorld).invert();
  const meshToRoot = new Matrix4();
  const edgeGeometries: BufferGeometry[] = [];

  root.traverse((child: Object3D) => {
    if (!(child instanceof Mesh) || !child.visible) {
      return;
    }

    const position = child.geometry.getAttribute("position");
    if (!position) {
      return;
    }

    const edges = new EdgesGeometry(
      child.geometry,
      edgeConfig.thresholdAngle ?? DEFAULT_EDGE_THRESHOLD_ANGLE,
    );

    meshToRoot.multiplyMatrices(rootInverse, child.matrixWorld);
    edges.applyMatrix4(meshToRoot);
    edgeGeometries.push(edges);
  });

  if (edgeGeometries.length === 0) {
    return null;
  }

  const geometry =
    edgeGeometries.length === 1
      ? edgeGeometries[0]
      : mergeGeometries(edgeGeometries, false);

  if (!geometry) {
    edgeGeometries.forEach((edgeGeometry) => edgeGeometry.dispose());
    return null;
  }

  if (edgeGeometries.length > 1) {
    edgeGeometries.forEach((edgeGeometry) => edgeGeometry.dispose());
  }

  const opacity = edgeConfig.opacity ?? DEFAULT_EDGE_OPACITY;
  const material = new LineBasicMaterial({
    color: new Color(edgeConfig.color ?? DEFAULT_EDGE_COLOR),
    transparent: opacity < 1,
    opacity,
    depthTest: true,
    depthWrite: false,
  });
  const edgeLines = new LineSegments(geometry, material);
  edgeLines.name = MODEL_EDGE_NAME;
  edgeLines.matrixAutoUpdate = false;
  edgeLines.renderOrder = 1;
  edgeLines.raycast = DISABLED_RAYCAST;

  return edgeLines;
}

function optimizeStaticMeshes(root: Object3D) {
  root.updateMatrixWorld(true);

  const rootInverse = new Matrix4().copy(root.matrixWorld).invert();
  const meshToRoot = new Matrix4();
  const buckets = new Map<string, StaticMeshBucket>();
  const renderableMeshes: Mesh[] = [];

  root.traverse((child: Object3D) => {
    if (!(child instanceof Mesh) || !child.visible) {
      return;
    }

    renderableMeshes.push(child);

    if (!isMergeableStaticMesh(child)) {
      return;
    }

    const material = child.material as Material;
    const key = `${material.uuid}:${getGeometryMergeSignature(child.geometry)}`;
    let bucket = buckets.get(key);

    if (!bucket) {
      bucket = {
        geometries: [],
        material,
        sourceMeshes: [],
      };
      buckets.set(key, bucket);
    }

    const geometry = child.geometry.clone();
    meshToRoot.multiplyMatrices(rootInverse, child.matrixWorld);
    geometry.applyMatrix4(meshToRoot);
    bucket.geometries.push(geometry);
    bucket.sourceMeshes.push(child);
  });

  if (buckets.size === 0) {
    return;
  }

  const optimizedRoot = new Group();
  optimizedRoot.name = MERGED_MODEL_NAME;
  optimizedRoot.matrixAutoUpdate = false;
  const mergedSourceMeshes = new Set<Mesh>();

  for (const bucket of buckets.values()) {
    const geometry =
      bucket.geometries.length === 1
        ? bucket.geometries[0]
        : mergeGeometries(bucket.geometries, false);

    if (!geometry) {
      bucket.geometries.forEach((bucketGeometry) => bucketGeometry.dispose());
      continue;
    }

    if (bucket.geometries.length > 1) {
      bucket.geometries.forEach((bucketGeometry) => bucketGeometry.dispose());
    }

    const mesh = new Mesh(geometry, bucket.material);
    mesh.name = MERGED_MESH_NAME;
    mesh.matrixAutoUpdate = false;
    optimizedRoot.add(mesh);
    bucket.sourceMeshes.forEach((sourceMesh) =>
      mergedSourceMeshes.add(sourceMesh),
    );
  }

  if (optimizedRoot.children.length === 0) {
    return;
  }

  const sourceGeometries = new Set<BufferGeometry>();
  for (const mesh of mergedSourceMeshes) {
    sourceGeometries.add(mesh.geometry);
  }

  if (mergedSourceMeshes.size === renderableMeshes.length) {
    root.clear();
  } else {
    for (const mesh of mergedSourceMeshes) {
      mesh.parent?.remove(mesh);
    }
    pruneEmptyBranches(root);
  }

  for (const geometry of sourceGeometries) {
    geometry.dispose();
  }

  root.add(optimizedRoot);
  root.updateMatrixWorld(true);
}

function isMergeableStaticMesh(mesh: Mesh): boolean {
  if (Array.isArray(mesh.material)) {
    return false;
  }

  if (mesh.material.transparent) {
    return false;
  }

  if ((mesh as any).isSkinnedMesh || mesh.morphTargetInfluences) {
    return false;
  }

  return Boolean(mesh.geometry.getAttribute("position"));
}

function getGeometryMergeSignature(geometry: BufferGeometry) {
  const attributes = Object.keys(geometry.attributes)
    .sort()
    .map((name) => {
      const attribute = geometry.getAttribute(name);
      const array = (attribute as any).array ?? (attribute as any).data?.array;
      const arrayName = array?.constructor.name ?? "unknown";
      return `${name}:${attribute.itemSize}:${attribute.normalized}:${arrayName}`;
    })
    .join("|");
  const morphAttributes = Object.keys(geometry.morphAttributes)
    .sort()
    .join(",");
  return [
    `indexed:${Boolean(geometry.index)}`,
    `attrs:${attributes}`,
    `morph:${morphAttributes}`,
  ].join("|");
}

function pruneEmptyBranches(root: Object3D) {
  for (let index = root.children.length - 1; index >= 0; index -= 1) {
    const child = root.children[index];
    pruneEmptyBranches(child);

    if (
      child.children.length === 0 &&
      !(child instanceof Mesh) &&
      !(child instanceof LineSegments)
    ) {
      root.remove(child);
    }
  }
}

function sketchUpSunDirectionToThree(
  sketchUpDirection: [number, number, number],
) {
  const [x, y, z] = sketchUpDirection;
  // SketchUp is Z-up; glTF/Three.js is Y-up.
  const direction = new Vector3(x, z, -y);

  if (direction.lengthSq() === 0) {
    return new Vector3(0, 1, 0);
  }

  return direction.normalize();
}

function disposeObject(root: Object3D) {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();

  root.traverse((child: Object3D) => {
    if (!(child instanceof Mesh) && !(child instanceof LineSegments)) {
      return;
    }

    geometries.add(child.geometry);

    if (Array.isArray(child.material)) {
      child.material.forEach((material) => materials.add(material));
      return;
    }

    materials.add(child.material);
  });

  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach(disposeMaterial);
}

function disposeMaterial(material: Material) {
  // Giải phóng các texture của material để tránh rò rỉ bộ nhớ GPU
  for (const key of Object.keys(material)) {
    const value = (material as any)[key];
    if (value && typeof value.dispose === "function" && value.isTexture) {
      value.dispose();
    }
  }
  material.dispose();
}

function mapViewerError(error: unknown, config: ViewerConfig) {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const normalized = rawMessage.toLowerCase();

  if (error instanceof ModelKeyError) {
    return `${config.ui.modelKeyError} (${rawMessage})`;
  }

  if (normalized.includes("draco") || normalized.includes("decoder")) {
    return `${config.ui.decoderLoadError} (${rawMessage})`;
  }

  return `${config.ui.modelLoadError} (${rawMessage})`;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}
