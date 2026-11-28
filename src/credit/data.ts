export interface CreditGroup {
  id: string;
  title: string;
  /** Ảnh phù hiệu (WebP) trong public/assets/credit/. */
  stamp: string;
  /** Vị trí ngang (tỉ lệ bề rộng màn hình) và góc nghiêng (độ) của phù hiệu khi nằm yên. */
  slot: { x: number; rot: number };
  /** [Họ tên (khoá), vai trò] */
  members: [string, string][];
}

const stamp = (id: string) => `/assets/credit/${id}.webp`;

export const CREDIT_GROUPS: CreditGroup[] = [
  {
    id: "kien-truc",
    title: "Ban Kiến Trúc",
    stamp: stamp("kien-truc"),
    slot: { x: 0.218, rot: 3.2 },
    members: [
      ["PHAN KHẮC TÙNG (04-07)", "Kiến Trúc Sư"],
      ["LÊ PHÚC KHỞI (17-20)", "Kiến Trúc Sư"],
      ["NGUYỄN HẠ MY (20-23)", "Kiến Trúc Sư"],
      ["DƯƠNG MINH UYÊN (19-22)", "Kiến Trúc Sư"],
    ],
  },
  {
    id: "ky-thuat",
    title: "Ban Kỹ Thuật",
    stamp: stamp("ky-thuat"),
    slot: { x: 0.818, rot: -2.2 },
    members: [
      ["NGUYỄN HOÀNG GIA BẢO (11-14)", "Kỹ Sư Phần Mềm"],
      ["BÙI NGỌC HÂN (20-23)", "Thiết Kế UX/UI"],
      ["NGUYỄN NGỌC PHÚC KHANG (20-23)", "Kỹ Sư Phần Mềm"],
    ],
  },
  {
    id: "truyen-thong",
    title: "Ban Truyền Thông",
    stamp: stamp("truyen-thong"),
    slot: { x: 0.194, rot: 3 },
    members: [
      ["LÊ TUẤN UY (08-11)", "Giám Đốc Sáng Tạo"],
      ["BÙI HỮU NAM (10-13)", "Sản Xuất Truyền Thông"],
      ["HUỲNH TRÚC NHẬT MINH (20-23)", "Chuyên Viên Thiết Kế Đồ Hoạ"],
    ],
  },
  {
    id: "noi-dung",
    title: "Ban Nội Dung",
    stamp: stamp("noi-dung"),
    slot: { x: 0.77, rot: 1.4 },
    members: [
      ["NGUYỄN HOÀNG PHƯƠNG NGUYÊN (20-23)", "Chuyên Viên Phân Tích Dữ Liệu"],
      ["TRẦN THỊ HỒNG HẠNH (20-23)", "Marketing"],
    ],
  },
  {
    id: "tai-chinh",
    title: "Ban Tài Chính",
    stamp: stamp("tai-chinh"),
    slot: { x: 0.262, rot: 3 },
    members: [["TRẦN VÕ THANH TÚ (13-16)", "Giám Đốc Kinh Doanh"]],
  },
];
