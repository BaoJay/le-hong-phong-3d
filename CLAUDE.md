# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Web viewer 3D cho trường THPT Lê Hồng Phong (pipeline `SketchUp → GLB → Three.js`). Vanilla TypeScript + Three.js, build bằng Vite, deploy Vercel. Không UI framework: DOM + CSS thuần, mỗi module một file `.css`. Comment, docs và text UI viết bằng tiếng Việt.

## Lệnh

```bash
npm install          # postinstall: copy Draco decoder vào public/draco/ + sinh model placeholder
npm run dev          # Vite dev server (host: true → test được trên điện thoại cùng LAN)
npm run build        # build ra dist/ — đồng thời là bước kiểm tra chính trước khi merge
npm run preview
npx tsc --noEmit     # type-check riêng (Vite build không type-check)
npm run protect:model -- models-src/<file>.glb   # mã hoá model mới (cần MODEL_KEY trong .env.local)
```

Không có test tự động, ESLint hay Prettier. Kiểm tra bằng `npm run build` + test tay trên desktop và mobile. `tsconfig` bật `strict`, `noUnusedLocals` và `noUnusedParameters`.

Query param để debug: `?debug` (log toạ độ khi click), `?walkdebug` (toạ độ chế độ đi bộ, nhấn `C` để chép), `?view=kien-truc` (bỏ onboarding, vào thẳng mô hình). `/walk-test.html` là sân thử chế độ đi bộ, không cần model thật hay `MODEL_KEY`.

## Kiến trúc

**Các trang (Vite multi-page, xem `build.rollupOptions.input` trong `vite.config.ts`):**
- `index.html` → `src/main.ts`: viewer 3D (trang Kiến Trúc).
- `con-nguoi/index.html` → `src/credit/main.ts`: trang Con Người/Credit (phù hiệu WebGL + danh sách thành viên dạng DOM).
- `walk-test.html` → `src/walk/sandbox.ts`: chỉ dùng khi dev, không nằm trong bản build.
- `coming-soon.html`: khi `VITE_SITE_MODE=coming-soon` (đặt trong `.env` của branch `preview`), plugin `siteModePlugin` thay `index.html` bằng trang này và chỉ build trang chủ.

**Luồng của viewer:** `src/main.ts` là lớp điều phối UI. Nó tìm các phần tử DOM theo id (`requireElement`), dựng onboarding, info panel, nav, các nút zoom/xoay, rồi gọi `createViewer()` và gắn callback (`onObjectClick`, `onStatusChange`, `onError`…). `src/viewer/createViewer.ts` (file lớn nhất) quản lý scene, renderer, `OrbitControls`, ánh sáng và shadow, tải model, gộp mesh tĩnh để giảm draw call, vẽ cạnh kiểu SketchUp và animation camera. Các hàm cấu hình UI nằm ở `src/viewer/types.ts`.

**Cấu hình và dữ liệu:**
- `src/config/viewer-config.ts`: một nơi duy nhất cho đường dẫn model, ánh sáng, camera, `initialRotation`/`initialScale`, text UI và tham số chế độ đi bộ (`walk`).
- `src/config/model-asset.ts`: **do script sinh ra, không sửa tay**.
- `src/data/buildings.ts`: danh sách các khu (toạ độ `center`, `labelPos`) cho menu bar và nhãn.

**Bảo vệ model** (`docs/model-protection.md`): model thật được mã hoá AES-256-GCM thành `public/m/<hash>.bin`. Client (`src/viewer/protected-model.ts`) tải file `.bin` và khoá song song, giải mã bằng WebCrypto rồi gọi `GLTFLoader.parseAsync`. Khoá lấy từ `GET /api/model-key`: logic nằm ở `api/_model-key.ts`, chạy dưới dạng Vercel Function (`api/model-key.ts`). Khi chạy `vite dev`/`preview` thì do `modelKeyApiPlugin` trong `vite.config.ts` phục vụ. Không có `MODEL_KEY` trong `.env.local` thì model thật không tải được. File GLB gốc đặt trong `models-src/` (bị gitignore). **Không bao giờ** đặt `.glb` thật vào `public/`.

**Onboarding** (`src/onboarding/`): intro toàn màn hình chạy trong lúc tải model. Bộ đếm năm 1927 → 2027 chính là thanh tiến trình tải thật, chỉ chạm 2027 khi model đã render xong. Intro phải tôn trọng `prefers-reduced-motion` và luôn có nút Bỏ qua / phím `Esc`.

**Chế độ đi bộ** (`src/walk/`, `docs/walk-mode.md`): là một lớp bật thêm trên chế độ quỹ đạo. `walk-hud` và `walk-session` (kèm `three-mesh-bvh`) được **tải lười** bằng dynamic `import()`, nên giữ chúng ngoài bundle ban đầu. Va chạm dùng bản sao geometry để dựng BVH. Khi đang đi bộ, `createViewer` nhường camera cho `WalkSession`.

## Skills

- Mọi task code (viết, sửa, refactor, review): dùng skill `ponytail` — thay đổi nhỏ nhất giải quyết trọn vấn đề, trả lời ngắn gọn.
- Task UI/UX (giao diện, layout, màu, typography, animation, responsive, accessibility): dùng thêm skill `hallmark`. Với trang/UI đã có sẵn, dùng `hallmark redesign <path>` (giữ nội dung và wiring) hoặc `hallmark audit <path>` (chỉ báo cáo).

## Quy trình

- Branch `feat/*` → PR → `master` (bản đầy đủ). Branch `preview` là bản coming-soon.
- Thay model: xem `docs/sketchup-to-glb.md` và `docs/model-protection.md`. Sau khi chạy `protect:model`, commit `public/m/*.bin` và `src/config/model-asset.ts`.
