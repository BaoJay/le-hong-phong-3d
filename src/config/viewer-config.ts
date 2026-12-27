import type { ViewerConfig } from "../viewer/types";
import { modelAsset } from "./model-asset";

const baseUrl = import.meta.env.BASE_URL;

export const viewerConfig: ViewerConfig = {
  meta: {
    title: "Trường THPT Chuyên Lê Hồng Phong",
    subtitle: "Dự án kỉ niệm 100 năm LHP",
  },
  model: {
    // Model đã được tối ưu + mã hoá bởi `npm run protect:model` (xem docs/model-protection.md)
    src: `${baseUrl}${modelAsset.path}`,
    keyEndpoint: `${baseUrl}api/model-key`,
    expectedBytes: modelAsset.byteLength,
    fitPadding: 1.45,
    initialRotation: [0, 0, 0],
    // Model LHP100_20261005 xuất theo đơn vị decimet; ×0.1 để về mét như mọi toạ độ trong config.
    initialScale: 0.1,
    enableGround: true,
    enableShadows: true,
    edges: {
      enabled: true,
      color: "#231e15", // viền nâu đen kiểu minh hoạ Pocket City
      opacity: 0.5,
      thresholdAngle: 30,
    },
    // Mặt phẳng nền tạm trong file SketchUp (màu palette thứ 2 của Mesh80).
    // Xoá entry này khi export lại model đã bỏ mặt phẳng đó.
    removeFaces: [{ mesh: "Mesh80", uv: [0.09375, 0.09375] }],
  },
  draco: {
    decoderPath: `${baseUrl}draco/`,
  },
  scene: {
    // Tông giấy ngà theo src/tokens.css; fog trùng nền để mô hình chìm vào giấy.
    background: {
      top: "#f6f3e9",
      bottom: "#efebdf",
      accent: "#e4e0d2",
      glow: "#f6f3e9",
    },
    fogColor: "#f3f0e5",
    groundColor: "#dcd9d1",
    lights: {
      ambientIntensity: 1.45,
      hemisphereIntensity: 1.25,
      directionalIntensity: 2.4,
      sketchUpSunDirection: [-0.383216, -0.494039, 0.78043],
    },
  },
  camera: {
    fov: 42,
    near: 0.1,
    far: 2500,
    fitDirection: [1.25, 0.72, 1.4],
  },
  controls: {
    autoRotate: true,
    autoRotateSpeed: 0.8,
    enablePan: true,
    dampingFactor: 0.06,
    stopAutoRotateOnInteract: true,
    orbitTarget: [41, 0, -60], // Tâm xoay tại tim sân trường khu A
  },
  geo: {
    // Thêm >= 2 điểm (lấy toạ độ model bằng `?calibrate`) để thay cho estimate.
    controlPoints: [
      {
        model: [41.15, -30.52],
        lngLat: [106.68169067130356, 10.763862303042945],
      },
      {
        model: [40.94, -104.76],
        lngLat: [106.68105531873984, 10.763614606148563],
      },
      {
        model: [-44.01, -191.09],
        lngLat: [106.68057488971715, 10.762632190418541],
      },
      {
        model: [110.76, -5.42],
        lngLat: [106.68165993546063, 10.764544339172621],
      },
    ],
    // Ước lượng thô: vị trí trường ±200 m, hướng bắc chưa kiểm chứng.
    // initialScale 0.1 đã đưa scene về mét, nên 1 đơn vị = 1 m.
    estimate: {
      lngLat: [106.6825, 10.7612],
      model: [29, -80.7],
      metersPerUnit: 1,
      rotationDeg: 0,
    },
  },
  zoom: {
    tileSize: 512,
    min: 17,
    max: 20.5,
    initial: 18.5,
    focus: 20, // Mức zoom khi click vào một khu
    modelFade: [17.2, 18.2], // Mức zoom để model dần mờ đi khi ra xa
    contextGhost: [17.2, 18.2],
    ghostOpacity: 0.3,
    maxPanMeters: 1200,
  },
  context: {
    basemapManifest: `${baseUrl}context/basemaps.json`,
    defaultBasemap: "osm",
    blocks: `${baseUrl}context/blocks.geojson`,
    groundY: 0,
    blockColor: "#f4f2ed",
    blockEdgeColor: "#8c8c8c",
    defaultBlockHeight: 9,
    // Chỉnh bằng thanh kéo ở `?calibrate`, rồi dán dòng panel in ra vào đây.
    basemapTones: {
      "1923": { saturation: 0.6, brightness: 0.8 },
      "1942": { saturation: 0.55, brightness: 0.55 },
      "1959": { saturation: 0.5, brightness: 0.55 },
      "1968": { saturation: 0.55, brightness: 0.6 },
      now: { saturation: 0.6, brightness: 0.6 },
      osm: { saturation: 0.3, brightness: 1 },
    },
  },
  walk: {
    // Điểm xuất phát: tim sân trường khu A, nhìn về dãy nhà A.
    // Mở trang với `?walkdebug` rồi nhấn C để chép toạ độ đang đứng.
    spawn: [50, 0, -80],
    spawnLookAt: [47, 1.6, -45],
    // Phòng Panorama. Hướng nhìn lúc đánh dấu: [10.8, 2.3, -59.19].
    classroomHotspot: {
      position: [15.8, 0.7, -59.21],
      radius: 4.5,
      // Lòng hành lang trước lớp: từ tường lớp tới mặt trong hàng cột.
      corridor: { min: [14.75, 0.5, -64], max: [17.65, 4.84, -54] },
      marker: [14.92, 2.3, -59.18], // giữa cửa lớp, ngang tầm mắt
      // Tường hành lang của riêng lớp này, tới tim hai vách ngăn với lớp bên cạnh.
      wall: { min: [14.75, 0.57, -60.4], max: [15.11, 4.84, -53] },
    },
    height: 1.75,
    radius: 0.3,
    eyeHeight: 1.62,
    walkSpeed: 2.4,
    runSpeed: 5,
    gravity: -20,
    stepDown: 0.45,
    near: 0.05,
    far: 1500,
    fog: { near: 40, far: 320 },
    transitionSeconds: 1.6,
  },
  debug: {
    showWorldAxes: false,
    worldAxesSize: 40,
    worldAxesPosition: [0, 0, 0],
    worldAxesColors: ["#ff2f2f", "#2f72ff", "#2fbf5b"],
  },
  ui: {
    instructions: [
      "Kéo chuột hoặc chạm để xoay góc nhìn quanh toàn bộ khuôn viên.",
      "Dùng con lăn hoặc thao tác pinch để tiến gần các khối nhà và sân trường.",
      "Giữ chuột phải hoặc kéo hai ngón để dịch khung nhìn theo hành lang và mặt đứng.",
    ],
    loadingStatus: "Đang mở hồ sơ 3D",
    preparingStatus: "Đang chuẩn bị khung cảnh, ánh sáng và bộ giải nén Draco.",
    readyStatus: "Sẵn sàng tham quan khuôn viên.",
    progressFallback: "Đang đồng bộ tư liệu số...",
    errorStatus: "Không thể hiển thị khuôn viên",
    errorTitle: "Sự cố tải mô hình",
    modelLoadError:
      "Không thể tải file GLB. Hãy kiểm tra lại đường dẫn model hoặc xuất lại asset.",
    modelKeyError:
      "Không thể xác thực quyền xem mô hình. Hãy tải lại trang hoặc thử lại sau.",
    decoderLoadError:
      "Bộ giải nén Draco chưa sẵn sàng. Hãy kiểm tra thư mục public/draco trước khi deploy.",
    resetButton: "Đặt lại góc nhìn",
    autoRotateOn: "Tự xoay: Bật",
    autoRotateOff: "Tự xoay: Tắt",
  },
};
