# Barber Spa — Website Đặt Lịch Cắt Tóc & Làm Đẹp Trực Tuyến

Nền tảng đặt lịch salon & barber đa cơ sở (**Full-stack JavaScript/TypeScript: React 18 + Node.js/Express + MongoDB Atlas + WebSocket**), triển khai thực tế có HTTPS (Cloudflare SSL Full/Strict + HSTS) tại:

- **Website chạy thực tế:** https://sonrise.id.vn

## Tính năng nổi bật

- **2 luồng người dùng rõ ràng:**
  - **Khách hàng (`customer`):** Tìm kiếm & lọc salon, mở chỉ đường **Google Maps**, tư vấn kiểu tóc bằng **Trợ lý AI Gemini Vision** (phân tích ảnh khuôn mặt, khóa chủ đề 2 lớp & cô lập dữ liệu nhạy cảm), đặt lịch theo khung giờ thực tế, áp mã giảm giá (**Voucher**), thanh toán tại quầy hoặc **VNPay Sandbox** (`HMAC-SHA512` + `IPN`), nhận email vé hẹn HTML tự động, theo dõi mã Check-in (`BS-xxxxx`), đổi/hủy trước 2 giờ, yêu cầu hoàn tiền và đánh giá kèm ảnh.
  - **Quản lý (`admin` — Cổng Quản lý tập trung `/admin`):** Gồm 2 phân khu *Quản lý Salon & Lịch hẹn* (xử lý booking, **Check-in nhanh tại quầy**, lịch biểu theo thợ, quản lý dịch vụ/nhân viên/voucher, tải ảnh lên **CDN**, thống kê doanh thu) và *Quản trị Hệ thống* (**duyệt hoàn tiền VNPay**, kiểm duyệt salon & đánh giá, quản lý tài khoản, xem trực tiếp CSDL NoSQL).
- **Đồng bộ thời gian thực (`WebSocket /ws`):** Tự động đẩy thông báo chuông, cập nhật trạng thái lịch hẹn, check-in, hoàn tiền và khung giờ khả dụng tức thì giữa các tab mà không cần tải lại trang.
- **Xác thực & Chống Bot:** **Captcha ghép mảnh trượt** (`HTML5 Canvas` + chấm tọa độ `HMAC-SHA256` phía server), **Bảo mật 2 lớp (2FA Email OTP)** và khôi phục mật khẩu OTP gửi về Gmail thật qua **Brevo HTTP API**.
- **Chống tranh chấp đồng thời & Chính sách nghiệp vụ:** Khóa nguyên tử **`SlotLock`** (MongoDB Unique Index) chống 2 người đặt trùng thợ/khung giờ cùng lúc (`409 Conflict`), khóa nguyên tử số lượng Voucher và chặn đổi/hủy lịch dưới 2 giờ.
- **10 lớp bảo mật chuẩn OWASP & Kiểm thử tự động (`29/29 PASS`):** Chống NoSQL Injection, XSS/CSP, Brute-Force & JWT Blacklist (`RevokedToken`), IDOR (`403`), CSRF (Origin Whitelist + Double-Submit Cookie), Security Headers, mã hóa lưu trữ `AES-256-GCM`, chặn URL nhạy cảm, HTTPS/HSTS 1 năm và chống Open Redirect.

## Cấu trúc thư mục

```text
├── public/images/         # Ảnh tĩnh mặc định của salon và barber
├── server/                # Backend Node.js + Express + Mongoose + WebSocket (ESM .mjs)
│   ├── config/            # Cấu hình biến môi trường (.env) và kết nối MongoDB / In-Memory
│   ├── controllers/       # Nghiệp vụ (Auth/2FA/Captcha, Salon, Booking/Check-in, Payment/VNPay, AI, Media CDN, Admin)
│   ├── middleware/        # Xác thực JWT, phân quyền, validate & 10 lớp bảo mật OWASP (security.mjs)
│   ├── models/            # 15 Mongoose schemas (User, Salon, Booking, SlotLock, RevokedToken, TwoFactorChallenge, MediaAsset...)
│   ├── routes/            # Định tuyến REST API (/api/*)
│   ├── utils/             # Mã hóa AES-256-GCM, gửi email Brevo/Resend (mailer.mjs), WebSocket (realtime.mjs)
│   ├── tests/             # Bộ 29 kiểm thử tự động (api.test.mjs & security.test.mjs)
│   ├── app.mjs            # Điểm khởi chạy HTTP + WebSocket (/ws) & phục vụ bản build dist/
│   └── seed.mjs           # Kịch bản khởi tạo dữ liệu mẫu
├── src/                   # Frontend React 18 + TypeScript + Tailwind CSS v4 (Vite 6)
│   ├── app/components/    # Giao diện Khách hàng, SliderCaptcha, AiAssistant & ManagerDashboard (lazy-loaded)
│   ├── app/context/       # Quản lý trạng thái & kết nối WebSocket thời gian thực (AppContext.tsx)
│   ├── app/lib/api.ts     # Lớp gọi REST API tập trung, cô lập JWT theo tab (sessionStorage) & đồng bộ CSRF
│   └── styles/            # Cấu hình font chữ, theme và Tailwind CSS
├── .env.example           # Mẫu biến môi trường
└── render.yaml            # Cấu hình triển khai trên Render
```

## Cài đặt & Chạy dự án ở máy cá nhân

1. **Cài đặt thư viện:**
   ```bash
   npm install
   ```

2. **Tạo file cấu hình `.env`:**
   Sao chép từ `.env.example` sang `.env` và điền `MONGO_URI`, `JWT_SECRET` (hoặc đặt `MEMORY_DB_FALLBACK=true` nếu chạy thử trên máy chưa cài MongoDB).

3. **Khởi tạo dữ liệu mẫu (tùy chọn):**
   ```bash
   npm run seed
   ```

4. **Chạy môi trường phát triển (mở 2 cửa sổ terminal):**
   - Terminal 1 — Backend API & WebSocket (`http://localhost:4000`):
     ```bash
     npm run server
     ```
   - Terminal 2 — Frontend Vite (`http://localhost:5173`, tự proxy `/api` và `/ws` sang cổng `4000`):
     ```bash
     npm run dev
     ```

5. **Kiểm thử tự động & Đóng gói Production:**
   ```bash
   npx tsc --noEmit      # Kiểm tra kiểu TypeScript
   npm test              # Chạy toàn bộ 29 ca kiểm thử nghiệp vụ, race condition & 10 kịch bản OWASP
   npm run test:security # Chỉ chạy riêng 10 ca kiểm thử bảo mật OWASP
   npm run build         # Đóng gói giao diện ra thư mục dist/
   npm start             # Chạy Express phục vụ cả API, WebSocket (/ws) và giao diện tĩnh dist/
   ```

## Tài khoản mẫu (sau khi chạy `seed`)

| Vai trò | Email | Mật khẩu | Phạm vi quyền hạn |
| :--- | :--- | :--- | :--- |
| **Quản lý (`admin`)** | `admin@barberspa.vn` | `admin123` | Toàn bộ Cổng Quản lý tập trung (`/admin`): Quản lý Salon, Check-in, Dịch vụ, Nhân viên, Voucher, Duyệt hoàn tiền & Quản trị Hệ thống |
| **Khách hàng (`customer`)** | `khachhang@barberspa.vn` | `123456` | Tìm kiếm salon, tư vấn AI, đặt lịch, thanh toán VNPay, đổi/hủy trước 2h, yêu cầu hoàn tiền & đánh giá |
