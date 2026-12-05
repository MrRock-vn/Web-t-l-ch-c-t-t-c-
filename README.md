# Barber Spa — Hệ Thống Đặt Lịch Salon & Barber Trực Tuyến

Nền tảng đặt lịch cắt tóc & chăm sóc nam giới đa cơ sở (**Full-stack React + Express + MongoDB**), hỗ trợ phân quyền 3 vai trò (*Khách hàng, Chủ Salon, Quản trị viên*), kiểm tra xung đột ca làm theo thời gian thực, mã giảm giá (Voucher), thanh toán VNPay HMAC-SHA512 và các lớp bảo vệ an toàn ứng dụng web (OWASP).

## Cấu trúc thư mục

```text
├── public/images/         # Ảnh tĩnh của salon và barber
├── server/                # Backend Node.js + Express + Mongoose (ESM)
│   ├── config/            # Cấu hình biến môi trường (.env) và kết nối MongoDB
│   ├── controllers/       # Xử lý nghiệp vụ (Auth, Salon, Booking, Payment, Review, Voucher, Admin)
│   ├── middleware/        # Xác thực JWT, phân quyền, validate & bảo mật OWASP
│   ├── models/            # Mongoose schemas, Counter nguyên tử, SlotLock & RevokedToken
│   ├── routes/            # Định tuyến REST API (/api/*)
│   ├── tests/             # Kiểm thử tự động (api.test.mjs, security.test.mjs)
│   ├── app.mjs            # Điểm khởi chạy Express API & phục vụ bản build dist/
│   └── seed.mjs           # Kịch bản khởi tạo dữ liệu mẫu
├── src/                   # Frontend React 18 + TypeScript + Tailwind CSS v4 (Vite)
│   ├── app/components/    # Các phân hệ giao diện Khách hàng, OwnerDashboard, AdminDashboard
│   ├── app/context/       # Quản lý trạng thái & đồng bộ URL (AppContext)
│   ├── app/lib/api.ts     # Lớp gọi REST API tập trung & đồng bộ CSRF/JWT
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
   Sao chép từ `.env.example` sang `.env` và điền `MONGO_URI`, `JWT_SECRET` (hoặc bật `MEMORY_DB_FALLBACK=true` nếu máy chưa cài MongoDB).

3. **Khởi tạo dữ liệu mẫu (tùy chọn):**
   ```bash
   npm run seed
   ```

4. **Chạy môi trường phát triển (mở 2 cửa sổ terminal):**
   - Terminal 1 — Backend API (`http://localhost:4000`):
     ```bash
     npm run server
     ```
   - Terminal 2 — Frontend Vite (`http://localhost:5173`, tự proxy `/api` sang cổng `4000`):
     ```bash
     npm run dev
     ```

5. **Kiểm thử & Đóng gói Production:**
   ```bash
   npx tsc --noEmit   # Kiểm tra kiểu TypeScript
   npm test           # Chạy bộ kiểm thử API & Bảo mật OWASP
   npm run build      # Đóng gói giao diện ra thư mục dist/
   npm start          # Chạy Express phục vụ cả API lẫn giao diện tĩnh dist/
   ```

## Tài khoản mẫu (sau khi chạy `seed`)

| Vai trò | Email | Mật khẩu |
| :--- | :--- | :--- |
| **Quản trị viên (Admin)** | `admin@barberspa.vn` | `admin123` |
| **Chủ Salon (Barber 36)** | `owner@barberspa.vn` | `owner123` |
| **Chủ Salon (GentsCut)** | `gentscut@barberspa.vn` | `owner123` |
| **Khách hàng** | `khachhang@barberspa.vn` | `123456` |
