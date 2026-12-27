export interface Hotspot {
  id: string;
  label: string;
  title: string;
  description: string;
  meta: { label: string; value: string }[];
  center: [number, number, number];
  /** Chỉ hiện chấm khi zoom ≥ mức này; bỏ trống = luôn hiện. Hotspot quan trọng đặt thấp để hiện sớm. */
  minZoom?: number;
  /** Click mở panorama thay vì bay camera tới. */
  // shortcut: chỉ có một ảnh (phòng học) trong src/walk/panorama.ts, đổi thành URL ảnh khi có thêm panorama.
  panorama?: boolean;
}

export const HOTSPOTS: readonly Hotspot[] = [
  // {
  //   id: "khu-a",
  //   label: "Khu A",
  //   title: "Dãy nhà A",
  //   description:
  //     "Dãy nhà chính của khu vực phía tây, là nơi diễn ra nhiều hoạt động học tập và sinh hoạt trọng yếu của nhà trường qua suốt 100 năm lịch sử.",
  //   meta: [
  //     { label: "Xây dựng", value: "1927" },
  //     { label: "Diện tích", value: "~2.400 m²" },
  //     { label: "Số tầng", value: "3 tầng" },
  //     { label: "Phòng học", value: "18 phòng" },
  //   ],
  //   center: [41, 0, -30],
  // },
  // {
  //   id: "khu-b",
  //   label: "Khu B",
  //   title: "Dãy nhà B",
  //   description:
  //     "Khu vực trung tâm của khuôn viên, bao gồm hội trường lớn và các phòng chức năng phục vụ hoạt động văn hóa, ngoại khóa và hội họp của nhà trường.",
  //   meta: [
  //     { label: "Xây dựng", value: "1935" },
  //     { label: "Diện tích", value: "~1.800 m²" },
  //     { label: "Sức chứa", value: "800 người" },
  //     { label: "Chức năng", value: "Hội trường" },
  //   ],
  //   center: [100, 0, -10],
  // },
  // {
  //   id: "khu-c",
  //   label: "Khu C",
  //   title: "Dãy nhà C",
  //   description:
  //     "Khu vực thực hành và thí nghiệm hiện đại, được đầu tư trang thiết bị tiên tiến phục vụ các môn khoa học tự nhiên và chuyên sâu của trường chuyên.",
  //   meta: [
  //     { label: "Xây dựng", value: "1998" },
  //     { label: "Diện tích", value: "~1.200 m²" },
  //     { label: "Phòng lab", value: "8 phòng" },
  //     { label: "Số tầng", value: "4 tầng" },
  //   ],
  //   center: [-5, 0, -140],
  // },
  // {
  //   id: "khu-d",
  //   label: "Khu D",
  //   title: "Dãy nhà D",
  //   description:
  //     "Khu vực sảnh chính và sân trong nối liền các dãy nhà, là không gian sinh hoạt cộng đồng quan trọng của học sinh và giáo viên.",
  //   meta: [
  //     { label: "Diện tích", value: "~3.600 m²" },
  //     { label: "Chức năng", value: "Sân sinh hoạt" },
  //     { label: "Cây xanh", value: "Hơn 40 cây" },
  //     { label: "Năm tu sửa", value: "2010" },
  //   ],
  //   center: [41, 0, -105],
  // },
  // {
  //   id: "khu-nha-thi-dau",
  //   label: "Khu Nhà Thi Đấu",
  //   title: "Dãy nhà Nhà Thi Đấu",
  //   description:
  //     "Khu vực dành cho các hoạt động thể thao và thi đấu, là nơi tổ chức nhiều giải đấu quan trọng của nhà trường.",
  //   meta: [
  //     { label: "Diện tích", value: "~3.600 m²" },
  //     { label: "Chức năng", value: "Sân sinh hoạt" },
  //     { label: "Cây xanh", value: "Hơn 40 cây" },
  //     { label: "Năm tu sửa", value: "2010" },
  //   ],
  //   center: [-44, 0, -192],
  // },
  {
    id: "phong-hoc-khu-a",
    label: "Phòng học Khu A",
    title: "Phòng học Khu A",
    description:
      "Khu vực dành cho các hoạt động thể thao và thi đấu, là nơi tổ chức nhiều giải đấu quan trọng của nhà trường.",
    meta: [
      { label: "Diện tích", value: "~3.600 m²" },
      { label: "Chức năng", value: "Sân sinh hoạt" },
      { label: "Cây xanh", value: "Hơn 40 cây" },
      { label: "Năm tu sửa", value: "2010" },
    ],
    center: [16, 2, -58],
    minZoom: 19.5,
    panorama: true,
  },
];
