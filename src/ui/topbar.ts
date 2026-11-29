/**
 * Thanh điều hướng chung cho mọi trang. Không chạy trên trình duyệt: plugin
 * `topbarPlugin` trong vite.config.ts gọi `renderTopbar()` lúc dev/build và thay
 * thẻ `<site-topbar active="..."></site-topbar>` trong HTML bằng kết quả, nên
 * nav là HTML tĩnh (hiện cả khi tắt JS) và chỉ sửa ở một chỗ này.
 */

export const BRAND = "LHP100+ Heritage";

export type NavKey =
  | "kien-truc"
  | "hoat-dong"
  | "noi-dung"
  | "con-nguoi"
  | "tiep-noi";

interface NavItem {
  key: NavKey;
  label: string;
  /** Không có href = mục sắp ra mắt. */
  href?: string;
  /** id cho script của trang (main.ts bắt click "Kiến Trúc" để vào chế độ khám phá). */
  id?: string;
}

const NAV: readonly NavItem[] = [
  {
    key: "kien-truc",
    label: "Kiến Trúc",
    href: "/?view=kien-truc",
    id: "nav-kien-truc",
  },
  { key: "hoat-dong", label: "Hoạt Động" },
  { key: "noi-dung", label: "Nội Dung" },
  { key: "con-nguoi", label: "Con Người", href: "/con-nguoi/" },
  { key: "tiep-noi", label: "Tiếp Nối" },
];

export function isNavKey(value: string): value is NavKey {
  return NAV.some((item) => item.key === value);
}

export function renderTopbar(active?: NavKey): string {
  const links = NAV.map((item) => {
    if (!item.href) {
      return `<span class="nav-link" aria-disabled="true" title="Sắp ra mắt">${item.label}</span>`;
    }
    const isActive = item.key === active;
    const attrs = [
      `class="nav-link${isActive ? " active" : ""}"`,
      `href="${item.href}"`,
      item.id ? `id="${item.id}"` : "",
      isActive ? `aria-current="page"` : "",
    ].filter(Boolean);
    return `<a ${attrs.join(" ")}>${item.label}</a>`;
  }).join("\n    ");

  return `<header class="topbar">
  <a class="brand" href="/" aria-label="Về trang chủ ${BRAND}">${BRAND}</a>
  <nav class="topnav" aria-label="Điều hướng chính">
    ${links}
  </nav>
</header>`;
}
