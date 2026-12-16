# Buddy – Người bạn nhỏ mỗi ngày (V2.7)

Ứng dụng đồng hành cùng trẻ 6–10 tuổi rèn luyện thói quen tự lập, khám phá 8 phẩm chất tốt đẹp và nghe truyện Podcast tranh hoạt cảnh mỗi tối cùng gia đình.

---

## 1. Tính năng chính

### Không gian của trẻ
- **Trang chủ ấm áp cùng Mascot Buddy**: Lời chào theo buổi trong ngày, theo dõi tiến độ hôm nay và số sao thưởng.
- **Hoạt động & Thói quen (5 thói quen – 17 bước thẻ hình)**:
  - *Chuẩn bị cặp sách* (5 bước), *Dọn góc học tập* (3 bước), *Cất đồ chơi gọn gàng* (3 bước), *Rửa tay sạch sẽ* (3 bước, tích hợp bộ đếm 20 giây ở bước xà phòng), *Chuẩn bị đồ dùng ngày mai* (3 bước).
  - Tự động đọc hướng dẫn bằng giọng thương hiệu **Leda**, đếm ngược 10 giây tự chuyển bước sau khi đọc xong, tạm dừng khi trẻ bấm **Mình chưa hiểu** (phát lời giải thích riêng cho từng bước) hoặc khi chạy đồng hồ rửa tay 20 giây.
- **Hành trình phẩm chất (8 phẩm chất – 32 bước trải nghiệm & 24 phản hồi)**:
  - Khám phá – Hiểu – Thực hành – Chia sẻ với 8 phẩm chất (Biết ơn, Trung thực, Dũng cảm, Sẻ chia, Trách nhiệm, Kiên trì, Tử tế, Tự lập).
- **Kho truyện Podcast (7 câu chuyện)**:
  - Trình phát Podcast đồng bộ tranh minh họa hoạt cảnh theo mốc thời gian (`sceneTimeline`), hỗ trợ phát/tạm dừng, tua, chỉnh tốc độ và âm lượng hoàn toàn offline từ bộ nhớ đệm mà không tải lại.
- **Hệ thống sao & Lịch theo dõi tháng**: Ghi nhận tiến trình, thưởng sao khi hoàn thành hoạt động và đổi phần thưởng cùng ba mẹ.

### Khu vực Ba Mẹ & Buddy Studio
- Quản lý hồ sơ trẻ, thời khóa biểu, duyệt nhiệm vụ, phần thưởng và sao lưu/khôi phục dữ liệu.
- **Buddy Studio – Xưởng nội dung của gia đình**: Cho phép ba mẹ biên tập câu chuyện hoặc bài học phẩm chất cá nhân hóa cho gia đình, gắn tranh minh họa và file audio giọng Leda, xem trước theo từng cảnh và phê duyệt đưa vào không gian của trẻ (lưu cục bộ trên IndexedDB, tách biệt với nội dung mặc định).

### Hệ thống âm thanh thương hiệu Leda
- Thống nhất giọng đọc tiếng Việt **Leda** (`leda-v1.0`, `vi-VN`) cho toàn bộ nội dung.
- Runtime phía trẻ em chỉ phát các file WAV tĩnh đã đóng gói trong `public/audio/` (kèm `public/audio/audio-manifest.json`) và lưu đệm trong IndexedDB — **không gọi Gemini API trực tiếp từ trình duyệt**, không dùng giọng hệ điều hành hay Web Speech API.

---

## 2. Công nghệ & Kiến trúc

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide React, Motion.
- **Lưu trữ phía client**:
  - `localStorage`: Hồ sơ, sao, tiến độ ngày/tháng, cấu hình ba mẹ và cơ chế nâng cấp/di trú dữ liệu an toàn (`migrationV22`).
  - `IndexedDB`: Cache audio WAV ngoại tuyến và kho nội dung cá nhân hóa của **Buddy Studio**.
- **Hosting**: Firebase Hosting (Spark static hosting) với cấu hình cache tối ưu trong `firebase.json` (`no-cache` cho `audio-manifest.json`, `max-age=31536000, immutable` cho các file WAV theo content-hash).
- **Biên tập audio offline (Developer CLI)**: Các script `scripts/audio-*.ts` sử dụng `@google/genai` chạy hoàn toàn phía server/CLI bằng `process.env.GEMINI_API_KEY`.

---

## 3. Cấu trúc thư mục

```text
.
├── public/
│   ├── assets/                 # Mascot Buddy gốc và tranh minh họa hoạt cảnh
│   └── audio/
│       ├── audio-manifest.json # Manifest ánh xạ asset ID, hash, timeline
│       ├── podcasts/           # File WAV Podcast đã đóng gói
│       └── clips/              # File WAV lời thoại, hoạt động, hành trình
├── audio-store/
│   ├── index.json              # Chỉ mục kho audio nguồn đã kiểm định
│   ├── files/                  # Bản lưu gốc các file WAV theo contentHash
│   └── segments/               # Checkpoint từng đoạn Podcast để phục hồi khi ngắt quãng
├── scripts/                    # Bộ công cụ kiểm đếm, tạo và xác minh audio offline
├── src/
│   ├── components/             # Giao diện Trẻ, Kho truyện, Hành trình, Ba Mẹ & Buddy Studio
│   ├── context/                # BuddyContext quản lý trạng thái ứng dụng
│   ├── data/                   # Dữ liệu chuẩn (7 truyện, 8 phẩm chất, 5 thói quen)
│   ├── hooks/                  # useAutoGuidanceFlow (đếm ngược 10s, điều phối audio)
│   ├── services/               # audioAssetStore, voiceService, speechScriptBuilder, migration...
│   └── types/                  # Định nghĩa kiểu dữ liệu domain
├── tests/                      # Bộ kiểm thử đơn vị, tích hợp, Buddy Studio và nghiệm thu phát hành
├── firebase.json               # Cấu hình Firebase Hosting & Cache-Control
├── metadata.json               # Thông tin ứng dụng và khai báo capability
└── package.json
```

---

## 4. Cài đặt và chạy cục bộ

### Yêu cầu
- Node.js `>= 20`
- npm `>= 10`

### Chạy môi trường phát triển

```bash
npm install
npm run dev
```

Ứng dụng chạy tại `http://localhost:3000`.

### Kiểm tra kiểu dữ liệu & đóng gói production

```bash
npm run lint
npm run build
npm run preview
```

---

## 5. Quy trình sản xuất & kiểm định Audio Leda (Offline)

> Chỉ thực thi trên môi trường biên tập/CI có quyền hợp lệ, không chạy trên trình duyệt của trẻ.

### Biến môi trường
Tham khảo `.env.example`:
- `GEMINI_API_KEY`: API key dùng cho script CLI tạo giọng Leda (chỉ đọc ở phía server/CLI).
- `BUDDY_ALLOW_OFFLINE_TTS=1`: Cờ xác nhận cho phép chạy tiến trình tạo audio offline.

### Các lệnh quản lý audio

```bash
# Kiểm tra độ phủ audio hiện tại (kèm danh sách file còn thiếu)
npm run audio:coverage -- --list

# Xác minh nhị phân RIFF/WAVE, tần số lấy mẫu 24kHz, RMS và manifest
npm run audio:verify

# Xem kế hoạch tổng hợp audio theo mức độ ưu tiên
npm run audio:plan

# Tạo audio theo ID cụ thể (tự tái sử dụng segment checkpoint hợp lệ, không cần --force)
BUDDY_ALLOW_OFFLINE_TTS=1 npm run audio:generate -- --id=podcast-rua-tho

# Tạo audio theo nhóm phạm vi
BUDDY_ALLOW_OFFLINE_TTS=1 npm run audio:generate -- --scope=podcasts
BUDDY_ALLOW_OFFLINE_TTS=1 npm run audio:generate -- --scope=activity_guides
BUDDY_ALLOW_OFFLINE_TTS=1 npm run audio:generate -- --scope=activity_help
BUDDY_ALLOW_OFFLINE_TTS=1 npm run audio:generate -- --scope=journey_steps
BUDDY_ALLOW_OFFLINE_TTS=1 npm run audio:generate -- --scope=journey_feedback
BUDDY_ALLOW_OFFLINE_TTS=1 npm run audio:generate -- --scope=brand
```

### Hiện trạng kho âm thanh
- Đã kiểm định nhị phân: **21/111** file WAV giọng Leda thực tế (Podcast `6/7`, Hướng dẫn Hoạt động `2/17`, Giải thích Hoạt động `0/17`, Hành trình `0/32`, Phản hồi phẩm chất `0/24`, Thương hiệu khác `13/14`).
- Checkpoint đoạn 1/4 của `podcast-rua-tho` được bảo toàn tại `audio-store/segments/` và sẽ tự động tái sử dụng khi chạy tiếp lệnh tạo audio.

---

## 6. Kiểm thử

```bash
# Kiểm thử chức năng & dữ liệu cốt lõi
npm run test:unit

# Kiểm thử cache audio IndexedDB & chế độ Firebase Spark
npm run test:integration

# Kiểm thử Buddy Studio – Xưởng nội dung của gia đình
npx vitest run tests/parentStudioAcceptance.test.ts

# Kiểm thử nâng cấp & bảo toàn dữ liệu người dùng cũ
npm run test:migration

# Kiểm thử nghiệm thu phát hành (yêu cầu đủ 111/111 audio Leda)
npm run test:release
```

---

## 7. Triển khai lên Firebase Hosting

```bash
npm run audio:verify
npm run build
firebase deploy --only hosting
```
