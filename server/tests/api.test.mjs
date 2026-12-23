import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";

// Buộc dùng MongoDB in-memory và bật mô phỏng callback khi chạy bộ test tự động để cô lập hoàn toàn dữ liệu
process.env.USE_MEMORY_DB = "1";
process.env.VNP_SIMULATE = "true";

import http from "node:http";
import { WebSocket } from "ws";
import { app, connectDB, attachWebSocketServer } from "../app.mjs";
import { disconnectDB } from "../config/db.mjs";
import { seedDatabase } from "../seed.mjs";
import { Booking, Salon, Barber, Payment } from "../models/index.mjs";
import { todayISO, addDaysISO, vnDateTime } from "../utils/date.mjs";
import { WEEKDAYS } from "../models/_shared.mjs";
import { buildVnpaySignedQuery } from "../controllers/paymentController.mjs";
import { env } from "../config/env.mjs";

/**
 * Tìm một ngày tương lai (từ +2 ngày trở đi) mà ngày đó KHÔNG rơi vào các thứ trong `avoidWeekdays`.
 */
function pickFutureDate(avoidWeekdays = []) {
  const base = todayISO();
  for (let offset = 2; offset <= 14; offset++) {
    const candidate = addDaysISO(base, offset);
    const wd = WEEKDAYS[vnDateTime(candidate, "12:00").getDay()];
    if (!avoidWeekdays.includes(wd)) return candidate;
  }
  return addDaysISO(base, 3);
}

/**
 * Tìm một ngày tương lai rơi đúng vào `targetWeekday` (vd: "Thứ Hai").
 */
function pickFutureWeekday(targetWeekday) {
  const base = todayISO();
  for (let offset = 1; offset <= 14; offset++) {
    const candidate = addDaysISO(base, offset);
    const wd = WEEKDAYS[vnDateTime(candidate, "12:00").getDay()];
    if (wd === targetWeekday) return candidate;
  }
  return addDaysISO(base, 3);
}

let customerToken = "";
let adminToken = "";
let createdBookingId = "";

test.before(async () => {
  await connectDB({ autoSeed: false });
  await seedDatabase();

  // Lấy token của 2 vai trò từ seed (Khách hàng & Quản lý)
  const [custRes, admRes] = await Promise.all([
    request(app).post("/api/auth/login").send({ email: "khachhang@barberspa.vn", password: "123456" }),
    request(app).post("/api/auth/login").send({ email: "admin@barberspa.vn", password: "admin123" }),
  ]);

  assert.equal(custRes.status, 200);
  assert.equal(admRes.status, 200);

  customerToken = custRes.body.token;
  adminToken = admRes.body.token;
});

test.after(async () => {
  await disconnectDB();
});

// ============================================================================
// TC01: Đăng ký, Đăng nhập JWT & Chặn đăng ký role admin từ client
// ============================================================================
test("TC01: Đăng ký customer, đăng nhập JWT, lấy /me và chặn đăng ký role admin", async () => {
  // 1. Chặn đăng ký role admin từ client
  const adminAttempt = await request(app).post("/api/auth/register").send({
    name: "Hacker Admin",
    email: "hacker@barberspa.vn",
    password: "password123",
    role: "admin",
  });
  assert.equal(adminAttempt.status, 403);
  assert.ok(adminAttempt.body.error);

  // 2. Đăng ký khách hàng hợp lệ
  const regRes = await request(app).post("/api/auth/register").send({
    name: "Nguyễn Văn An",
    email: "nguyenvanan@barberspa.vn",
    phone: "0911223344",
    password: "password123",
    role: "customer",
  });
  assert.equal(regRes.status, 201);
  assert.ok(regRes.body.token);
  assert.equal(regRes.body.user.role, "customer");
  assert.equal(regRes.body.user.passwordHash, undefined);

  // 3. Gọi GET /api/auth/me bằng JWT vừa cấp
  const meRes = await request(app)
    .get("/api/auth/me")
    .set("Authorization", `Bearer ${regRes.body.token}`);
  assert.equal(meRes.status, 200);
  assert.equal(meRes.body.user.email, "nguyenvanan@barberspa.vn");

  // 4. Đăng nhập sai mật khẩu -> 401
  const wrongPw = await request(app).post("/api/auth/login").send({
    email: "nguyenvanan@barberspa.vn",
    password: "sai_mat_khau",
  });
  assert.equal(wrongPw.status, 401);
});

// ============================================================================
// TC02: Tìm kiếm & lọc danh sách Salon theo quận + xem dịch vụ/thợ
// ============================================================================
test("TC02: Lấy danh sách Salon theo quận và kiểm tra dữ liệu dịch vụ/thợ nhất quán", async () => {
  const allRes = await request(app).get("/api/salons");
  assert.equal(allRes.status, 200);
  assert.ok(allRes.body.salons.length >= 6);

  const hkRes = await request(app).get("/api/salons?district=" + encodeURIComponent("Hoàn Kiếm"));
  assert.equal(hkRes.status, 200);
  assert.ok(hkRes.body.salons.length >= 1);
  assert.ok(hkRes.body.salons.every((s) => s.district === "Hoàn Kiếm"));

  const svcRes = await request(app).get("/api/services?salonId=2");
  assert.equal(svcRes.status, 200);
  assert.ok(svcRes.body.services.length >= 3);
});

// ============================================================================
// TC03: Đặt lịch thành công (server tự tính giá & thời lượng, sinh mã BS-xxxxx)
// ============================================================================
test("TC03: Đặt lịch hợp lệ, server tự tính totalPrice/totalDuration và chọn 'any' barber", async () => {
  const workDate = pickFutureDate(["Thứ Hai", "Thứ Tư"]);

  // Kiểm tra API khung giờ trống
  const availRes = await request(app).get(
    `/api/salons/1/availability?barberId=khoi&date=${workDate}&duration=75`
  );
  assert.equal(availRes.status, 200);
  assert.ok(availRes.body.availability.length === 1);
  assert.ok(availRes.body.availability[0].slots.includes("10:00"));

  // Đặt lịch với barberId="khoi", gửi giá giả totalPrice=1 để xác minh server bỏ qua giá client
  const bkRes = await request(app)
    .post("/api/bookings")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({
      salonId: 1,
      barberId: "khoi",
      serviceIds: ["cat-toc", "cao-rau"], // 80k (45p) + 60k (30p) = 140k (75p)
      date: workDate,
      time: "10:00",
      totalPrice: 1,
      paymentMethod: "counter",
      note: "Test TC03",
    });

  assert.equal(bkRes.status, 201);
  assert.match(bkRes.body.booking.id, /^BS-\d{5}$/);
  assert.equal(bkRes.body.booking.totalPrice, 140000);
  assert.equal(bkRes.body.booking.totalDuration, 75);
  createdBookingId = bkRes.body.booking.id;

  // Đặt lịch với barberId="any" -> server tự gán thợ rảnh tại salon 1 (nam-phong)
  const anyRes = await request(app)
    .post("/api/bookings")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({
      salonId: 1,
      barberId: "any",
      serviceIds: ["cat-toc"],
      date: workDate,
      time: "10:00",
      paymentMethod: "counter",
    });
  assert.equal(anyRes.status, 201);
  assert.equal(anyRes.body.booking.barberId, "nam-phong");
});

// ============================================================================
// TC04 + Extra 1: Chống đặt trùng giờ & đặt chồng thời lượng (duration overlap)
// ============================================================================
test("TC04 & Extra 1: Từ chối đặt trùng khung giờ và đặt chồng lấn thời lượng", async () => {
  const workDate = pickFutureDate(["Thứ Hai", "Thứ Tư"]);

  // Trùng chính xác 10:00 của thợ khoi (đã đặt ở TC03, kéo dài 10:00 -> 11:15)
  const exactDup = await request(app)
    .post("/api/bookings")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({
      salonId: 1,
      barberId: "khoi",
      serviceIds: ["cat-toc"],
      date: workDate,
      time: "10:00",
    });
  assert.equal(exactDup.status, 400);

  // Chồng thời lượng: 10:30 nằm trong [10:00, 11:15)
  const overlapAfter = await request(app)
    .post("/api/bookings")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({
      salonId: 1,
      barberId: "khoi",
      serviceIds: ["cao-rau"],
      date: workDate,
      time: "10:30",
    });
  assert.equal(overlapAfter.status, 400);

  // Chồng thời lượng ngược: 09:30 với dịch vụ 45p -> [09:30, 10:15) đè lên 10:00
  const overlapBefore = await request(app)
    .post("/api/bookings")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({
      salonId: 1,
      barberId: "khoi",
      serviceIds: ["cat-toc"],
      date: workDate,
      time: "09:30",
    });
  assert.equal(overlapBefore.status, 400);

  // Đặt sát giờ sau khi xong (11:30) -> hợp lệ!
  const validAfter = await request(app)
    .post("/api/bookings")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({
      salonId: 1,
      barberId: "khoi",
      serviceIds: ["cao-rau"],
      date: workDate,
      time: "11:30",
    });
  assert.equal(validAfter.status, 201);
});

// ============================================================================
// Extra 2: Đặt ngoài giờ làm việc & vào ngày nghỉ của thợ (daysOff)
// ============================================================================
test("Extra 2: Từ chối đặt lịch ngoài giờ làm việc và vào ngày nghỉ của thợ", async () => {
  const workDate = pickFutureDate(["Thứ Hai"]);
  // Thợ khoi làm 08:00 - 20:00. Đặt 19:30 với dịch vụ 45p -> kết thúc 20:15 > 20:00
  const outsideHours = await request(app)
    .post("/api/bookings")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({
      salonId: 1,
      barberId: "khoi",
      serviceIds: ["cat-toc"],
      date: workDate,
      time: "19:30",
    });
  assert.equal(outsideHours.status, 400);

  // Thợ khoi nghỉ Thứ Hai
  const mondayDate = pickFutureWeekday("Thứ Hai");
  const onDayOff = await request(app)
    .post("/api/bookings")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({
      salonId: 1,
      barberId: "khoi",
      serviceIds: ["cat-toc"],
      date: mondayDate,
      time: "10:00",
    });
  assert.equal(onDayOff.status, 400);
});

// ============================================================================
// TC05: Đổi lịch (reschedule) & Hủy lịch (quy tắc 2 giờ)
// ============================================================================
test("TC05: Đổi lịch hợp lệ và quy tắc hủy lịch trước 2 giờ", async () => {
  const newDate = pickFutureDate(["Thứ Hai", "Thứ Tư"]);

  // Đổi lịch booking vừa tạo ở TC03 sang 14:00
  const resched = await request(app)
    .patch(`/api/bookings/${createdBookingId}/reschedule`)
    .set("Authorization", `Bearer ${customerToken}`)
    .send({ date: newDate, time: "14:00" });
  assert.equal(resched.status, 200);
  assert.equal(resched.body.booking.time, "14:00");

  // Hủy lịch tương lai (> 2 giờ) -> thành công
  const cancelOk = await request(app)
    .post(`/api/bookings/${createdBookingId}/cancel`)
    .set("Authorization", `Bearer ${customerToken}`);
  assert.equal(cancelOk.status, 200);
  assert.equal(cancelOk.body.booking.status, "cancelled");

  // Tạo 1 booking sắp diễn ra trong 30 phút tới (trực tiếp trong DB) để test rule < 2 giờ
  const soon = new Date(Date.now() + 30 * 60 * 1000);
  const soonDate = todayISO(soon);
  const soonTime = soon
    .toLocaleTimeString("en-GB", {
      hour12: false,
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
    })
    .replace(/^24/, "00");

  await Booking.create({
    id: "BS-99901",
    customerId: 4,
    customerName: "Hoàng Minh Tuấn",
    customerPhone: "0987654321",
    salonId: 1,
    salonName: "Barber 36",
    serviceIds: ["cao-rau"],
    serviceNames: "Cạo râu",
    barberId: "nam-phong",
    barberName: "Vũ Nam Phong",
    date: soonDate,
    time: soonTime,
    totalDuration: 30,
    totalPrice: 60000,
    paymentMethod: "counter",
    paymentStatus: "unpaid",
    status: "confirmed",
  });

  const cancelBlocked = await request(app)
    .post("/api/bookings/BS-99901/cancel")
    .set("Authorization", `Bearer ${customerToken}`);
  assert.equal(cancelBlocked.status, 400);
});

// ============================================================================
// TC06: Thanh toán VNPay (tạo URL ký HMAC-SHA512, xác minh chữ ký) & Hoàn tiền
// ============================================================================
test("TC06: Tạo URL VNPay ký HMAC-SHA512, xác minh chữ ký hợp lệ/giả mạo & hoàn tiền", async () => {
  const workDate = pickFutureDate(["Thứ Hai", "Thứ Tư"]);
  const bkRes = await request(app)
    .post("/api/bookings")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({
      salonId: 1,
      barberId: "khoi",
      serviceIds: ["cat-toc"],
      date: workDate,
      time: "15:00",
      paymentMethod: "vnpay",
    });
  assert.equal(bkRes.status, 201);
  const payBookingId = bkRes.body.booking.id;

  // 1. Tạo URL VNPay có chữ ký HMAC-SHA512
  const createPay = await request(app)
    .post("/api/payments/vnpay/create")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({ bookingId: payBookingId });
  assert.equal(createPay.status, 201);
  assert.ok(createPay.body.paymentUrl.includes("vnp_SecureHash="));
  assert.ok(createPay.body.simulateReturnUrl.includes("/api/payments/vnpay/return"));

  // 2. Giả mạo chữ ký trên callback -> phải bị từ chối 400
  const tamperedUrl = createPay.body.simulateReturnUrl.replace(/vnp_SecureHash=[a-f0-9]+/i, "vnp_SecureHash=DEADBEAF0000");
  const badReturn = await request(app).get(tamperedUrl).set("Accept", "application/json");
  assert.equal(badReturn.status, 400);

  // 3. Callback với chữ ký HMAC-SHA512 hợp lệ -> cập nhật paid & confirmed
  const goodReturn = await request(app)
    .get(createPay.body.simulateReturnUrl)
    .set("Accept", "application/json");
  assert.equal(goodReturn.status, 200);
  assert.equal(goodReturn.body.verified, true);
  assert.equal(goodReturn.body.booking.paymentStatus, "paid");

  // 3b. Xác minh vnpSignature được mã hóa AES-256-GCM thật khi lưu trong DB
  const savedPay = await Payment.findOne({ bookingId: payBookingId });
  assert.ok(savedPay.vnpSignature.startsWith("enc:v1:"));

  // 3c. Sai số tiền vnp_Amount -> bị từ chối 400
  const badAmtUrl = createPay.body.simulateReturnUrl.replace(/vnp_Amount=\d+/, "vnp_Amount=100");
  const badAmtRes = await request(app).get(badAmtUrl).set("Accept", "application/json");
  assert.equal(badAmtRes.status, 400);

  // 4. Khách gửi yêu cầu hoàn tiền -> Admin duyệt hoàn tiền
  const refundReq = await request(app)
    .post(`/api/payments/${payBookingId}/refund-request`)
    .set("Authorization", `Bearer ${customerToken}`);
  assert.equal(refundReq.status, 200);
  assert.equal(refundReq.body.booking.paymentStatus, "refund_requested");

  const refundApprove = await request(app)
    .patch(`/api/admin/payments/${payBookingId}/refund`)
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ action: "approve" });
  assert.equal(refundApprove.status, 200);
  assert.equal(refundApprove.body.booking.paymentStatus, "refunded");

  // 5. Chống Replay URL VNPay cũ: gọi lại callback đã thành công không được ghi đè refunded về paid
  const replayRes = await request(app)
    .get(createPay.body.simulateReturnUrl)
    .set("Accept", "application/json");
  assert.equal(replayRes.status, 200);
  assert.equal(replayRes.body.alreadyProcessed, true);
  assert.equal(replayRes.body.status, "refunded");
  const bkAfterReplay = await Booking.findOne({ id: payBookingId });
  assert.equal(bkAfterReplay.paymentStatus, "refunded");
});

// ============================================================================
// TC07: Đánh giá sau hoàn thành + Chủ salon phản hồi + Tính lại rating ở server
// ============================================================================
test("TC07: Tạo đánh giá cho booking completed trong 30 ngày, phản hồi & tính lại rating", async () => {
  // Tạo 1 booking completed gần đây (hôm nay) để đảm bảo trong vòng 30 ngày
  const recentBookingId = "BS-88801";
  await Booking.create({
    id: recentBookingId,
    customerId: 4,
    customerName: "Hoàng Minh Tuấn",
    customerPhone: "0987654321",
    salonId: 1,
    salonName: "Barber 36",
    serviceIds: ["cat-toc"],
    serviceNames: "Cắt tóc",
    barberId: "khoi",
    barberName: "Nguyễn Minh Khôi",
    date: todayISO(),
    time: "08:00",
    totalDuration: 45,
    totalPrice: 80000,
    paymentMethod: "counter",
    paymentStatus: "paid",
    status: "completed",
    reviewed: false,
  });

  // 1. Gửi đánh giá hợp lệ
  const revRes = await request(app)
    .post("/api/reviews")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({
      bookingId: recentBookingId,
      rating: 4,
      text: "Cắt tóc rất đẹp và phục vụ chu đáo!",
    });
  assert.equal(revRes.status, 201);
  const reviewId = revRes.body.review.id;

  // 2. Gửi đánh giá lần 2 cho cùng booking -> bị từ chối 409
  const dupRev = await request(app)
    .post("/api/reviews")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({
      bookingId: recentBookingId,
      rating: 5,
      text: "Đánh giá trùng lần hai",
    });
  assert.equal(dupRev.status, 409);

  // 3. Quản lý phản hồi đánh giá
  const replyRes = await request(app)
    .post(`/api/reviews/${reviewId}/reply`)
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ reply: "Cảm ơn quý khách đã ủng hộ Barber 36!" });
  assert.equal(replyRes.status, 200);
  assert.equal(replyRes.body.review.ownerReply, "Cảm ơn quý khách đã ủng hộ Barber 36!");

  // 4. Xác minh server đã tính lại rating salon 1 (2 review 5 sao + 1 review 4 sao = 4.7)
  const salon1 = await Salon.findOne({ id: 1 });
  assert.equal(salon1.reviews, 3);
  assert.equal(salon1.rating, 4.7);
});

// ============================================================================
// TC08: Quy tắc quản trị (xóa dịch vụ đang có lịch, xóa danh mục đang dùng, tự khóa mình)
// ============================================================================
test("TC08: Ràng buộc quản trị Quản lý (Admin)", async () => {
  // 1. Từ chối xóa dịch vụ đang có lịch confirmed/pending (cat-toc ở salon 1)
  const delSvc = await request(app)
    .delete("/api/services/cat-toc")
    .set("Authorization", `Bearer ${adminToken}`);
  assert.equal(delSvc.status, 409);

  // 2. Từ chối xóa danh mục còn dịch vụ đang dùng (cat-1)
  const delCat = await request(app)
    .delete("/api/admin/categories/cat-1")
    .set("Authorization", `Bearer ${adminToken}`);
  assert.equal(delCat.status, 409);

  // 3. Quản lý không thể tự khóa chính mình (id = 1)
  const selfLock = await request(app)
    .patch("/api/admin/users/1/lock")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ locked: true });
  assert.equal(selfLock.status, 400);
});

// ============================================================================
// Extra 3: Phân quyền 2 vai trò (Khách hàng bị chặn sửa Salon/Dịch vụ, Quản lý sửa được)
// ============================================================================
test("Extra 3: Khách hàng không được sửa Salon/Dịch vụ hoặc tự đăng ký Quản lý; Quản lý sửa được Salon", async () => {
  const editOtherSalon = await request(app)
    .put("/api/salons/2")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({ name: "Bị chiếm quyền" });
  assert.equal(editOtherSalon.status, 403);

  const editOtherService = await request(app)
    .put("/api/services/svc-2-1")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({ price: 1000 });
  assert.equal(editOtherService.status, 403);

  // Chặn tự đăng ký vai trò owner/admin từ client
  const regOwner = await request(app).post("/api/auth/register").send({
    name: "Giả mạo quản lý",
    email: "fake-owner@barberspa.vn",
    phone: "0911222333",
    password: "password123",
    role: "owner",
  });
  assert.equal(regOwner.status, 403);

  // Quản lý sửa thông tin salon 2 -> 200 OK
  const editOwnSalon = await request(app)
    .put("/api/salons/2")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ phone: "02435559999" });
  assert.equal(editOwnSalon.status, 200);
  assert.equal(editOwnSalon.body.salon.phone, "02435559999");
});

// ============================================================================
// Extra 4: Gọi API cần xác thực không có token -> 401 Unauthorized
// ============================================================================
test("Extra 4: Gọi API bảo vệ không có JWT token trả về 401 Unauthorized", async () => {
  const r1 = await request(app).get("/api/bookings/mine");
  assert.equal(r1.status, 401);

  const r2 = await request(app).post("/api/bookings").send({ salonId: 1 });
  assert.equal(r2.status, 401);

  const r3 = await request(app).get("/api/admin/users");
  assert.equal(r3.status, 401);

  // Khách hàng gọi API admin -> 403 Forbidden
  const r4 = await request(app)
    .get("/api/admin/users")
    .set("Authorization", `Bearer ${customerToken}`);
  assert.equal(r4.status, 403);
});

// ============================================================================
// Extra 5: Máy trạng thái lịch hẹn, chống chủ salon tự nâng điểm & race condition chồng lấn
// ============================================================================
test("Extra 5: Máy trạng thái lịch hẹn, chống tự nâng rating, race condition chồng lấn & validate mật khẩu", async () => {
  const workDate = pickFutureDate(["Thứ Hai", "Thứ Tư"]);

  // 1. Không thể chuyển trực tiếp pending -> completed, hoặc completed cho lịch tương lai
  const bk = await request(app)
    .post("/api/bookings")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({
      salonId: 1,
      barberId: "nam-phong",
      serviceIds: ["cao-rau"],
      date: workDate,
      time: "16:00",
    });
  assert.equal(bk.status, 201);
  const id = bk.body.booking.id;

  const skipStep = await request(app)
    .patch(`/api/bookings/${id}/status`)
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ status: "completed" });
  assert.equal(skipStep.status, 400);

  // pending -> confirmed hợp lệ
  const confirmOk = await request(app)
    .patch(`/api/bookings/${id}/status`)
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ status: "confirmed" });
  assert.equal(confirmOk.status, 200);

  // confirmed -> completed cho lịch tương lai chưa diễn ra -> bị chặn 400
  const futureComplete = await request(app)
    .patch(`/api/bookings/${id}/status`)
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ status: "completed" });
  assert.equal(futureComplete.status, 400);

  // Hủy rồi không thể hồi sinh thành confirmed hoặc đổi lịch (reschedule)
  await request(app)
    .post(`/api/bookings/${id}/cancel`)
    .set("Authorization", `Bearer ${customerToken}`);

  const revive = await request(app)
    .patch(`/api/bookings/${id}/status`)
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ status: "confirmed" });
  assert.equal(revive.status, 400);

  const reschedCancelled = await request(app)
    .patch(`/api/bookings/${id}/reschedule`)
    .set("Authorization", `Bearer ${customerToken}`)
    .send({ date: workDate, time: "17:00" });
  assert.equal(reschedCancelled.status, 400);

  // 2. Chủ salon không được tự nâng rating / verified cho thợ
  const beforeBarber = await Barber.findOne({ id: "nam-phong" });
  const editBarber = await request(app)
    .put("/api/barbers/nam-phong")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ rating: 5, verified: false, title: "Senior Stylist · 7 năm" });
  assert.equal(editBarber.status, 200);
  assert.equal(editBarber.body.barber.rating, beforeBarber.rating);
  assert.equal(editBarber.body.barber.verified, beforeBarber.verified);

  // 3. Chống race condition chồng lấn thời lượng: 09:00 (90p uon-toc) và 10:00 (30p cao-rau) gửi đồng thời
  const raceDate = addDaysISO(workDate, 7);
  const [race1, race2] = await Promise.all([
    request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        salonId: 1,
        barberId: "nam-phong",
        serviceIds: ["uon-toc"], // 90 phút: 09:00 -> 10:30
        date: raceDate,
        time: "09:00",
      }),
    request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        salonId: 1,
        barberId: "nam-phong",
        serviceIds: ["cao-rau"], // 30 phút: 10:00 -> 10:30 (chồng lấn!)
        date: raceDate,
        time: "10:00",
      }),
  ]);
  const statuses = [race1.status, race2.status].sort();
  assert.deepEqual(statuses, [201, 400]);

  // 4. Mật khẩu không phải chuỗi (số) -> trả 400 (không ném 500 từ bcrypt)
  const nonStrPw = await request(app)
    .post("/api/auth/login")
    .send({ email: "khachhang@barberspa.vn", password: 123456 });
  assert.equal(nonStrPw.status, 400);

  // 5. Tạo danh mục vượt cat-10 không bị trùng ID
  for (let i = 0; i < 8; i++) {
    const cRes = await request(app)
      .post("/api/admin/categories")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: `Danh mục thử ${i}`, description: "Test counter" });
    assert.equal(cRes.status, 201);
  }
});

// ============================================================================
// Extra 6: Mã giảm giá (Voucher) & Thông báo trong ứng dụng (Notifications)
// ============================================================================
test("Extra 6: Áp dụng Voucher tính giảm giá ở server & tạo thông báo chuông tự động", async () => {
  // 1. Validate voucher BARBER20 (giảm 20% trên 140.000₫ = 28.000₫)
  const valRes = await request(app)
    .post("/api/vouchers/validate")
    .send({ code: "BARBER20", salonId: 1, subtotal: 140000 });
  assert.equal(valRes.status, 200);
  assert.equal(valRes.body.discountAmount, 28000);
  assert.equal(valRes.body.finalPrice, 112000);

  // 2. Đặt lịch kèm voucher BARBER20 -> server tự trừ 28.000₫ còn 112.000₫
  const voucherDate = pickFutureDate(["Thứ Hai", "Thứ Tư"]);
  const bkRes = await request(app)
    .post("/api/bookings")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({
      salonId: 1,
      barberId: "nam-phong",
      serviceIds: ["cat-toc", "cao-rau"],
      date: voucherDate,
      time: "18:00",
      voucherCode: "BARBER20",
    });
  assert.equal(bkRes.status, 201);
  assert.equal(bkRes.body.booking.voucherCode, "BARBER20");
  assert.equal(bkRes.body.booking.discountAmount, 28000);
  assert.equal(bkRes.body.booking.totalPrice, 112000);

  // 3. Kiểm tra thông báo chuông đã được sinh tự động cho Chủ Salon 1 và Khách hàng
  const ownerNoti = await request(app)
    .get("/api/notifications")
    .set("Authorization", `Bearer ${adminToken}`);
  assert.equal(ownerNoti.status, 200);
  assert.ok(ownerNoti.body.unreadCount >= 1);

  const readAll = await request(app)
    .patch("/api/notifications/read-all")
    .set("Authorization", `Bearer ${adminToken}`);
  assert.equal(readAll.status, 200);

  const afterRead = await request(app)
    .get("/api/notifications")
    .set("Authorization", `Bearer ${adminToken}`);
  assert.equal(afterRead.body.unreadCount, 0);
});

// ============================================================================
// Extra 7: Chặn lách luật đổi lịch < 2h, khóa nguyên tử Voucher, từ chối hoàn tiền & ẩn Salon
// ============================================================================
test("Extra 7: Chặn đổi lịch < 2h, chống vượt trần Voucher, khôi phục khi từ chối hoàn tiền & ẩn Salon", async () => {
  // 1. Không cho đổi lịch hẹn đang diễn ra trong < 2 giờ tới (BS-99901 tạo ở TC05)
  const nextDate = pickFutureDate(["Thứ Hai", "Thứ Tư"]);
  const lateResched = await request(app)
    .patch("/api/bookings/BS-99901/reschedule")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({ date: nextDate, time: "15:30" });
  assert.equal(lateResched.status, 400);

  // 2. Voucher giới hạn 1 lượt (maxUses=1): 2 request đặt đồng thời ở 2 thợ khác nhau chỉ 1 đơn được hưởng
  const createV = await request(app)
    .post("/api/vouchers")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({
      code: "ONCE50K",
      title: "Chỉ 1 lượt duy nhất",
      discountType: "fixed",
      discountValue: 50000,
      minOrder: 50000,
      maxUses: 1,
      expiresAt: "2027-12-31",
    });
  assert.equal(createV.status, 201);

  const raceVoucherDate = addDaysISO(nextDate, 5);
  const [v1, v2] = await Promise.all([
    request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        salonId: 1,
        barberId: "khoi",
        serviceIds: ["cat-toc"],
        date: raceVoucherDate,
        time: "13:00",
        voucherCode: "ONCE50K",
      }),
    request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        salonId: 1,
        barberId: "nam-phong",
        serviceIds: ["cat-toc"],
        date: raceVoucherDate,
        time: "13:00",
        voucherCode: "ONCE50K",
      }),
  ]);
  assert.deepEqual([v1.status, v2.status].sort(), [201, 400]);

  // Hủy đơn thắng -> hoàn lại lượt dùng voucher
  const winnerId = v1.status === 201 ? v1.body.booking.id : v2.body.booking.id;
  const cancelWin = await request(app)
    .post(`/api/bookings/${winnerId}/cancel`)
    .set("Authorization", `Bearer ${customerToken}`);
  assert.equal(cancelWin.status, 200);

  const recheckV = await request(app)
    .post("/api/vouchers/validate")
    .send({ code: "ONCE50K", salonId: 1, subtotal: 80000 });
  assert.equal(recheckV.status, 200);

  // 3. Từ chối hoàn tiền khôi phục lại trạng thái lịch hẹn và chặn gửi lại yêu cầu hoàn tiền
  const bkPaid = await request(app)
    .post("/api/bookings")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({
      salonId: 1,
      barberId: "khoi",
      serviceIds: ["cao-rau"],
      date: raceVoucherDate,
      time: "16:30",
      paymentMethod: "vnpay",
    });
  assert.equal(bkPaid.status, 201);
  const rBkId = bkPaid.body.booking.id;
  const pInit = await request(app)
    .post("/api/payments/vnpay/create")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({ bookingId: rBkId });
  await request(app).get(pInit.body.simulateReturnUrl).set("Accept", "application/json");

  const reqRef = await request(app)
    .post(`/api/payments/${rBkId}/refund-request`)
    .set("Authorization", `Bearer ${customerToken}`);
  assert.equal(reqRef.status, 200);

  const rejRef = await request(app)
    .patch(`/api/admin/payments/${rBkId}/refund`)
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ action: "reject" });
  assert.equal(rejRef.status, 200);
  assert.equal(rejRef.body.booking.paymentStatus, "paid");
  assert.equal(rejRef.body.booking.status, "confirmed");

  const spamRef = await request(app)
    .post(`/api/payments/${rBkId}/refund-request`)
    .set("Authorization", `Bearer ${customerToken}`);
  assert.equal(spamRef.status, 400);

  // 4. Ẩn Salon (status=hidden) -> khách thường không xem được qua /api/salons/:id và /api/services?salonId=
  await request(app)
    .patch("/api/admin/salons/6")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ status: "hidden" });

  const guestDetail = await request(app).get("/api/salons/6");
  assert.equal(guestDetail.status, 404);

  const guestSvcs = await request(app).get("/api/services?salonId=6");
  assert.equal(guestSvcs.status, 200);
  assert.equal(guestSvcs.body.services.length, 0);

  const adminDetail = await request(app)
    .get("/api/salons/6")
    .set("Authorization", `Bearer ${adminToken}`);
  assert.equal(adminDetail.status, 200);

  // Khôi phục lại salon 6
  await request(app)
    .patch("/api/admin/salons/6")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ status: "active" });
});

// ============================================================================
// Extra 8: Kiểm thử đủ 6 kịch bản SIT IPN chính thức của VNPay (/api/payments/vnpay/ipn)
// ============================================================================
test("Extra 8: VNPay IPN URL trả đúng chuẩn RspCode (97, 01, 04, 00, 02 & giao dịch hủy)", async () => {
  const ipnDate = pickFutureDate(["Thứ Hai", "Thứ Tư"]);
  const bkRes = await request(app)
    .post("/api/bookings")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({
      salonId: 2,
      barberId: "duc-anh",
      serviceIds: ["svc-2-1"], // 90.000₫
      date: ipnDate,
      time: "09:30",
      paymentMethod: "vnpay",
    });
  assert.equal(bkRes.status, 201);

  const createPay = await request(app)
    .post("/api/payments/vnpay/create")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({ bookingId: bkRes.body.booking.id });
  assert.equal(createPay.status, 201);
  // Kiểm tra URL tạo ra mang đúng vnp_IpAddr IPv4 và vnp_ExpireDate
  assert.match(createPay.body.paymentUrl, /vnp_IpAddr=127\.0\.0\.1/);
  assert.match(createPay.body.paymentUrl, /vnp_ExpireDate=\d{14}/);

  const txnRef = createPay.body.payment.vnpTxnRef;
  const makeIpnUrl = (overrides = {}, tamperHash = false) => {
    const params = {
      vnp_Amount: "9000000",
      vnp_BankCode: "NCB",
      vnp_OrderInfo: `Thanh toan dat lich ${bkRes.body.booking.id}`,
      vnp_ResponseCode: "00",
      vnp_TmnCode: env.VNP_TMN_CODE,
      vnp_TransactionNo: "14598211",
      vnp_TransactionStatus: "00",
      vnp_TxnRef: txnRef,
      ...overrides,
    };
    const { signData, secureHash } = buildVnpaySignedQuery(params, env.VNP_HASH_SECRET);
    return `/api/payments/vnpay/ipn?${signData}&vnp_SecureHash=${tamperHash ? "BADHASH00" : secureHash}`;
  };

  // Case 1: Sai chữ ký -> RspCode 97
  const c97 = await request(app).get(makeIpnUrl({}, true));
  assert.equal(c97.status, 200);
  assert.equal(c97.body.RspCode, "97");

  // Case 2: Không tìm thấy đơn -> RspCode 01
  const c01 = await request(app).get(makeIpnUrl({ vnp_TxnRef: "BS-00000_NOTFOUND" }));
  assert.equal(c01.status, 200);
  assert.equal(c01.body.RspCode, "01");

  // Case 3: Sai số tiền -> RspCode 04
  const c04 = await request(app).get(makeIpnUrl({ vnp_Amount: "100000" }));
  assert.equal(c04.status, 200);
  assert.equal(c04.body.RspCode, "04");

  // Case 4: Hợp lệ thành công -> RspCode 00 & cập nhật Booking paid/confirmed
  const c00 = await request(app).get(makeIpnUrl());
  assert.equal(c00.status, 200);
  assert.equal(c00.body.RspCode, "00");
  const updatedBk = await Booking.findOne({ id: bkRes.body.booking.id });
  assert.equal(updatedBk.paymentStatus, "paid");
  assert.equal(updatedBk.status, "confirmed");

  // Case 5: Gọi lại đơn đã xử lý -> RspCode 02
  const c02 = await request(app).get(makeIpnUrl());
  assert.equal(c02.status, 200);
  assert.equal(c02.body.RspCode, "02");

  // Case 6: Giao dịch thất bại / khách hủy (ResponseCode = 24) -> RspCode 00 & Payment = failed
  const bkFail = await request(app)
    .post("/api/bookings")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({
      salonId: 2,
      barberId: "duc-anh",
      serviceIds: ["svc-2-4"], // 70.000₫
      date: ipnDate,
      time: "14:00",
      paymentMethod: "vnpay",
    });
  const payFailInit = await request(app)
    .post("/api/payments/vnpay/create")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({ bookingId: bkFail.body.booking.id });
  const failIpnUrl = makeIpnUrl({
    vnp_TxnRef: payFailInit.body.payment.vnpTxnRef,
    vnp_Amount: "7000000",
    vnp_ResponseCode: "24",
    vnp_TransactionStatus: "02",
  });
  const cFail = await request(app).get(failIpnUrl);
  assert.equal(cFail.status, 200);
  assert.equal(cFail.body.RspCode, "00");
  const failedPayDoc = await Payment.findOne({ vnpTxnRef: payFailInit.body.payment.vnpTxnRef });
  assert.equal(failedPayDoc.status, "failed");
});

// ============================================================================
// Extra 9: Trợ lý AI tư vấn kiểu tóc & hỗ trợ khách hàng (/api/ai/chat)
// ============================================================================
test("Extra 9: /api/ai/chat validate đầu vào, tư vấn kiểu tóc, voucher DB và chính sách", async () => {
  // 1. Thiếu nội dung tin nhắn -> 400
  const emptyRes = await request(app).post("/api/ai/chat").send({ message: "   " });
  assert.equal(emptyRes.status, 400);

  // 2. Tư vấn kiểu tóc theo khuôn mặt tròn -> trả gợi ý + dịch vụ từ DB
  const hairRes = await request(app)
    .post("/api/ai/chat")
    .send({ message: "Mặt tròn nên cắt kiểu tóc gì cho gọn?", salonId: 1 });
  assert.equal(hairRes.status, 200);
  assert.equal(hairRes.body.mode, "smart-fallback");
  assert.match(hairRes.body.reply, /Side Part|Undercut|Mohican/i);
  assert.ok(Array.isArray(hairRes.body.recommendations) && hairRes.body.recommendations.length > 0);
  assert.equal(hairRes.body.recommendations[0].salonId, 1);

  // 3. Tra cứu mã giảm giá từ DB thật
  const voucherRes = await request(app)
    .post("/api/ai/chat")
    .send({ message: "Có mã giảm giá voucher nào đang dùng được không?" });
  assert.equal(voucherRes.status, 200);
  assert.match(voucherRes.body.reply, /BARBER|VIP|ưu đãi|giảm/i);

  // 4. Hỏi chính sách hủy lịch & thanh toán VNPay
  const policyRes = await request(app)
    .post("/api/ai/chat")
    .send({ message: "Chính sách hủy lịch và thanh toán VNPay như thế nào?" });
  assert.equal(policyRes.status, 200);
  assert.match(policyRes.body.reply, /2 tiếng/);
  assert.match(policyRes.body.reply, /VNPay/);

  // 5. Hỏi ngoài chủ đề cắt tóc (toán/lập trình/thời tiết) -> từ chối lịch sự, không gợi ý dịch vụ lạc đề
  const offTopicRes = await request(app)
    .post("/api/ai/chat")
    .send({ message: "Viết code Python giải phương trình bậc 2 giúp tôi" });
  assert.equal(offTopicRes.status, 200);
  assert.match(offTopicRes.body.reply, /chỉ có thể hỗ trợ/i);
  assert.deepEqual(offTopicRes.body.recommendations, []);

  // 6. Tải ảnh khuôn mặt sai định dạng -> 400; ảnh base64 hợp lệ -> chấp nhận (fallback khi chưa có Gemini key)
  const badImgRes = await request(app)
    .post("/api/ai/chat")
    .send({ message: "Phân tích ảnh", imageBase64: "data:text/html;base64,PGgxPkJhZDwvaDE+" });
  assert.equal(badImgRes.status, 400);

  const tinyPng =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=";
  const goodImgRes = await request(app)
    .post("/api/ai/chat")
    .send({ message: "Phân tích khuôn mặt trong ảnh", imageBase64: tinyPng });
  assert.equal(goodImgRes.status, 200);
  assert.match(goodImgRes.body.reply, /Gemini Vision|dáng mặt/i);
});

// ============================================================================
// Extra 10: Quên mật khẩu & Đặt lại mật khẩu bằng mã OTP 6 số
// ============================================================================
test("Extra 10: Luồng Quên mật khẩu -> OTP 6 số -> Sai OTP bị chặn -> Đặt lại & đăng nhập bằng mật khẩu mới", async () => {
  const email = "otp-reset-test@barberspa.vn";
  const regRes = await request(app).post("/api/auth/register").send({
    name: "Khách Quên Mật Khẩu",
    email,
    phone: "0909123456",
    password: "oldPassword123",
  });
  assert.equal(regRes.status, 201);

  // 1. Yêu cầu mã OTP (chế độ demo không có RESEND_API_KEY)
  const forgotRes = await request(app).post("/api/auth/forgot-password").send({ email });
  assert.equal(forgotRes.status, 200);
  assert.match(forgotRes.body.demoOtp, /^\d{6}$/);

  // 2. Nhập sai OTP -> 400
  const wrongOtp = forgotRes.body.demoOtp === "000000" ? "111111" : "000000";
  const badReset = await request(app).post("/api/auth/reset-password").send({
    email,
    otp: wrongOtp,
    newPassword: "newPassword456",
  });
  assert.equal(badReset.status, 400);

  // 3. Nhập đúng OTP -> 200 & đăng nhập được bằng mật khẩu mới, mật khẩu cũ hết hiệu lực
  const okReset = await request(app).post("/api/auth/reset-password").send({
    email,
    otp: forgotRes.body.demoOtp,
    newPassword: "newPassword456",
  });
  assert.equal(okReset.status, 200);

  const oldLogin = await request(app).post("/api/auth/login").send({
    email,
    password: "oldPassword123",
  });
  assert.equal(oldLogin.status, 401);

  const newLogin = await request(app).post("/api/auth/login").send({
    email,
    password: "newPassword456",
  });
  assert.equal(newLogin.status, 200);
  assert.ok(newLogin.body.token);

  // 4. Dùng lại OTP đã sử dụng -> 400 (single-use)
  const replayReset = await request(app).post("/api/auth/reset-password").send({
    email,
    otp: forgotRes.body.demoOtp,
    newPassword: "anotherPassword789",
  });
  assert.equal(replayReset.status, 400);
});

// ============================================================================
// Extra 11: 2FA Email OTP + Captcha HMAC-SHA256 + Check-in nhanh tại quầy
// ============================================================================
test("Extra 11: Captcha HMAC chống bot, Bật/xác thực 2FA khi đăng nhập & Check-in lịch hẹn tại quầy", async () => {
  // 1. Captcha ghép mảnh trượt (Slider Puzzle): sai vị trí -> 400, kéo khớp (±7px) -> 201
  const capRes = await request(app).get("/api/auth/captcha");
  assert.equal(capRes.status, 200);
  assert.equal(capRes.body.type, "slider");
  assert.ok(typeof capRes.body.targetX === "number" && capRes.body.captchaToken);

  const badCap = await request(app).post("/api/auth/register").send({
    name: "Bot Test",
    email: "bot-captcha@barberspa.vn",
    phone: "0912345678",
    password: "password123",
    captchaToken: capRes.body.captchaToken,
    captchaAnswer: String(capRes.body.targetX + 45),
  });
  assert.equal(badCap.status, 400);

  const email2fa = "user-2fa-test@barberspa.vn";
  const goodCap = await request(app).post("/api/auth/register").send({
    name: "Khách Bật 2FA",
    email: email2fa,
    phone: "0912345678",
    password: "password123",
    captchaToken: capRes.body.captchaToken,
    captchaAnswer: String(capRes.body.targetX + 3),
  });
  assert.equal(goodCap.status, 201);
  const user2faToken = goodCap.body.token;

  // 2. Bật 2FA -> đăng nhập không cấp JWT ngay mà yêu cầu OTP 6 số -> xác thực OTP mới cấp JWT
  const enable2fa = await request(app)
    .put("/api/auth/2fa")
    .set("Authorization", `Bearer ${user2faToken}`)
    .send({ enabled: true });
  assert.equal(enable2fa.status, 200);
  assert.equal(enable2fa.body.user.twoFactorEnabled, true);

  const loginStep1 = await request(app)
    .post("/api/auth/login")
    .send({ email: email2fa, password: "password123" });
  assert.equal(loginStep1.status, 200);
  assert.equal(loginStep1.body.requires2FA, true);
  assert.equal(loginStep1.body.token, undefined);
  assert.match(loginStep1.body.demoOtp, /^\d{6}$/);

  const verifyOk = await request(app).post("/api/auth/verify-2fa").send({
    email: email2fa,
    otp: loginStep1.body.demoOtp,
  });
  assert.equal(verifyOk.status, 200);
  assert.ok(verifyOk.body.token);

  // 3. Check-in nhanh tại quầy: khách thường bị chặn 403, Quản lý check-in thành công
  const custCheckIn = await request(app)
    .post("/api/bookings/BS-10241/check-in")
    .set("Authorization", `Bearer ${customerToken}`);
  assert.equal(custCheckIn.status, 403);

  const adminCheckIn = await request(app)
    .post("/api/bookings/BS-10241/check-in")
    .set("Authorization", `Bearer ${adminToken}`);
  assert.equal(adminCheckIn.status, 200);
  assert.ok(adminCheckIn.body.booking.checkedInAt);
  assert.equal(adminCheckIn.body.alreadyCheckedIn, false);
});

// ============================================================================
// Extra 12: WebSocket thời gian thực (/ws) & Tải ảnh CDN kèm Cache-Control immutable
// ============================================================================
test("Extra 12: WebSocket đẩy thông báo realtime & Media CDN upload/cache immutable", async () => {
  // 1. Tải ảnh lên /api/media/upload -> trả URL & phục vụ kèm header Cache-Control immutable + ETag
  const tinyPng =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=";
  const uploadRes = await request(app)
    .post("/api/media/upload")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ imageBase64: tinyPng });
  assert.equal(uploadRes.status, 201);
  assert.ok(uploadRes.body.url.startsWith("/api/media/img-"));

  const getImg = await request(app).get(uploadRes.body.url);
  assert.equal(getImg.status, 200);
  assert.equal(getImg.headers["content-type"], "image/png");
  assert.match(getImg.headers["cache-control"], /immutable/);
  assert.ok(getImg.headers.etag);

  // 2. WebSocket (/ws): kết nối kèm JWT, kiểm tra nhận sự kiện connected + notification:new realtime
  const server = http.createServer(app);
  const wss = attachWebSocketServer(server);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  const received = [];
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(adminToken)}`);
  await new Promise((resolve, reject) => {
    ws.on("message", (raw) => {
      const parsed = JSON.parse(raw.toString());
      received.push(parsed);
      if (parsed.event === "connected") resolve();
    });
    ws.on("error", reject);
  });
  assert.equal(received[0].payload.authenticated, true);

  // Kích hoạt sự kiện notification/booking realtime bằng 1 booking mới
  const wsDate = pickFutureDate(["Thứ Hai", "Thứ Tư", "Thứ Năm"]);
  const nextEvtPromise = new Promise((resolve) => {
    ws.on("message", (raw) => {
      const parsed = JSON.parse(raw.toString());
      if (parsed.event === "booking:updated") resolve(parsed);
    });
  });

  const bkWs = await request(app)
    .post("/api/bookings")
    .set("Authorization", `Bearer ${customerToken}`)
    .send({
      salonId: 1,
      barberId: "khoi",
      serviceIds: ["cat-toc"],
      date: wsDate,
      time: "15:00",
      paymentMethod: "counter",
    });
  assert.equal(bkWs.status, 201);

  const pushed = await Promise.race([
    nextEvtPromise,
    new Promise((_, rej) => setTimeout(() => rej(new Error("WebSocket timeout")), 3000)),
  ]);
  assert.equal(pushed.event, "booking:updated");
  assert.equal(pushed.payload.booking.id, bkWs.body.booking.id);

  ws.close();
  wss.close();
  await new Promise((resolve) => server.close(resolve));
});
