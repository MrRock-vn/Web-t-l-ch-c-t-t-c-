import crypto from "node:crypto";
import { asyncHandler } from "../middleware/asyncHandler.mjs";
import { badRequest, notFound, forbidden, HttpError } from "../utils/HttpError.mjs";
import { Payment, Booking, Salon, User, Voucher, withBarberDateLock } from "../models/index.mjs";
import { env } from "../config/env.mjs";
import { vnDateTime, toMinutes } from "../utils/date.mjs";
import { encryptSensitive, timingSafeHexEqual } from "../utils/crypto.mjs";
import { safeRedirectPath } from "../middleware/security.mjs";
import { pushNotification } from "./notificationController.mjs";
import { emitBookingEvent } from "../utils/realtime.mjs";
import { sendBookingConfirmationEmail } from "../utils/mailer.mjs";

function requireVnpConfig() {
  if (!env.VNP_TMN_CODE || !env.VNP_HASH_SECRET) {
    throw new HttpError(500, "Chưa cấu hình VNP_TMN_CODE hoặc VNP_HASH_SECRET trên máy chủ.");
  }
  return { tmnCode: env.VNP_TMN_CODE.trim(), secret: env.VNP_HASH_SECRET.trim() };
}

function normalizeIpv4(ip = "") {
  const first = String(ip).split(",")[0].trim();
  if (!first || first === "::1") return "127.0.0.1";
  if (first.startsWith("::ffff:")) return first.slice(7);
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(first) ? first : "127.0.0.1";
}

function resolveVnpReturnUrl(req) {
  const origin = req.headers.origin;
  if (origin && env.ALLOWED_ORIGINS.includes(origin)) {
    return `${origin}/api/payments/vnpay/return`;
  }
  return env.VNP_RETURN_URL || "http://localhost:5173/api/payments/vnpay/return";
}

/**
 * Tạo chuỗi query đã sắp xếp theo thứ tự alphabet và ký HMAC-SHA512 chuẩn VNPay.
 */
export function buildVnpaySignedQuery(params, secret) {
  const sortedKeys = Object.keys(params).sort();
  const pairs = sortedKeys.map(
    (k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k])).replace(/%20/g, "+")}`
  );
  const signData = pairs.join("&");
  const secureHash = crypto.createHmac("sha512", secret).update(signData, "utf-8").digest("hex");
  return { signData, secureHash };
}

function formatVnpCreateDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value || "00";
  return `${get("year")}${get("month")}${get("day")}${get("hour")}${get("minute")}${get("second")}`;
}

/**
 * GET /payments — Danh sách giao dịch (theo vai trò).
 */
export const getPayments = asyncHandler(async (req, res) => {
  let filter = {};
  if (req.user.role === "admin") {
    filter = {};
  } else if (req.user.role === "owner") {
    const salons = await Salon.find({ ownerId: req.user.id }, { id: 1 }).lean();
    const salonIds = salons.map((s) => s.id);
    if (req.user.salonId && !salonIds.includes(req.user.salonId)) {
      salonIds.push(req.user.salonId);
    }
    const ownerBookings = await Booking.find({ salonId: { $in: salonIds } }, { id: 1 }).lean();
    filter = { bookingId: { $in: ownerBookings.map((b) => b.id) } };
  } else {
    filter = { customerId: req.user.id };
  }

  if (req.query.limit) {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 20));
    const page = Math.max(1, Number(req.query.page) || 1);
    const [payments, total] = await Promise.all([
      Payment.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
      Payment.countDocuments(filter),
    ]);
    return res.json({ payments, total, page, limit });
  }

  const payments = await Payment.find(filter).sort({ createdAt: -1 }).limit(500);
  res.json({ payments });
});

/**
 * POST /payments/vnpay/create
 * Tạo URL thanh toán VNPay có chữ ký HMAC-SHA512 và lưu Payment ở trạng thái pending.
 * Chỉ trả `simulateReturnUrl` khi bật cờ `VNP_SIMULATE=true` ở môi trường dev/demo (không bao giờ ở production).
 */
export const createVnpayUrl = asyncHandler(async (req, res) => {
  const { bookingId } = req.body;
  if (!bookingId) throw badRequest("Thiếu mã lịch hẹn (bookingId).");

  const booking = await Booking.findOne({ id: bookingId });
  if (!booking) throw notFound("Không tìm thấy lịch hẹn.");

  if (booking.customerId !== req.user.id && req.user.role !== "admin") {
    throw forbidden("Bạn không có quyền thanh toán cho lịch hẹn này.");
  }
  if (booking.paymentStatus === "paid") {
    throw badRequest("Lịch hẹn này đã được thanh toán.");
  }
  if (booking.status === "cancelled") {
    throw badRequest("Không thể thanh toán cho lịch hẹn đã hủy.");
  }

  const { tmnCode, secret } = requireVnpConfig();
  const now = new Date();
  const txnRef = `${booking.id}_${now.getTime()}`;
  const vnpParams = {
    vnp_Version: "2.1.0",
    vnp_Command: "pay",
    vnp_TmnCode: tmnCode,
    vnp_Amount: Math.round(booking.totalPrice * 100),
    vnp_CurrCode: "VND",
    vnp_TxnRef: txnRef,
    vnp_OrderInfo: `Thanh toan dat lich ${booking.id}`,
    vnp_OrderType: "other",
    vnp_Locale: "vn",
    vnp_ReturnUrl: resolveVnpReturnUrl(req),
    vnp_IpAddr: normalizeIpv4(req.ip),
    vnp_CreateDate: formatVnpCreateDate(now),
    vnp_ExpireDate: formatVnpCreateDate(new Date(now.getTime() + 15 * 60 * 1000)),
  };

  const { signData, secureHash } = buildVnpaySignedQuery(vnpParams, secret);
  const baseUrl = env.VNP_URL || "https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html";
  const paymentUrl = `${baseUrl}?${signData}&vnp_SecureHash=${secureHash}`;

  const payId = `PAY-${Math.floor(1000 + Math.random() * 9000)}-${Date.now().toString(36).slice(-3).toUpperCase()}`;
  // Mã hóa chữ ký giao dịch bằng AES-256-GCM trước khi lưu vào MongoDB (OWASP #7)
  const payment = await Payment.create({
    id: payId,
    bookingId: booking.id,
    customerId: booking.customerId,
    amount: booking.totalPrice,
    method: "vnpay",
    vnpTxnRef: txnRef,
    vnpSignature: encryptSensitive(secureHash),
    status: "pending",
  });

  const isSimulated =
    (env.VNP_SIMULATE || process.env.VNP_SIMULATE === "true") &&
    env.NODE_ENV !== "production";

  const responsePayload = {
    paymentUrl,
    payment,
    simulated: isSimulated,
  };

  // Chỉ phát sinh URL mô phỏng callback khi bật cờ VNP_SIMULATE=true ở môi trường dev/demo
  if (isSimulated) {
    const returnParams = {
      ...vnpParams,
      vnp_ResponseCode: "00",
      vnp_TransactionStatus: "00",
    };
    const { signData: retSignData, secureHash: retHash } = buildVnpaySignedQuery(returnParams, secret);
    responsePayload.simulateReturnUrl = `/api/payments/vnpay/return?${retSignData}&vnp_SecureHash=${retHash}`;
  }

  res.status(201).json(responsePayload);
});

/**
 * Tách và xác thực chữ ký + cập nhật nguyên tử trạng thái giao dịch VNPay
 * (dùng chung cho cả Return URL trình duyệt và IPN URL server-call-server).
 */
async function verifyAndSettleVnpay(rawQuery) {
  const receivedHash = String(rawQuery.vnp_SecureHash || "");
  const vnpQuery = {};
  for (const [k, v] of Object.entries(rawQuery || {})) {
    if (
      k.startsWith("vnp_") &&
      k !== "vnp_SecureHash" &&
      k !== "vnp_SecureHashType" &&
      v !== undefined &&
      v !== null &&
      v !== ""
    ) {
      vnpQuery[k] = v;
    }
  }

  const { secret } = requireVnpConfig();
  const { secureHash: expectedHash } = buildVnpaySignedQuery(vnpQuery, secret);
  if (!timingSafeHexEqual(receivedHash, expectedHash)) {
    return { code: "97", message: "Invalid Checksum" };
  }

  const txnRef = String(vnpQuery.vnp_TxnRef || "");
  const responseCode = String(vnpQuery.vnp_ResponseCode || "");
  const transactionStatus = String(vnpQuery.vnp_TransactionStatus || "");

  const payment = await Payment.findOne({ vnpTxnRef: txnRef });
  if (!payment) {
    return { code: "01", message: "Order not found" };
  }

  if (Number(vnpQuery.vnp_Amount) !== Math.round(payment.amount * 100)) {
    return { code: "04", message: "Invalid amount", payment };
  }

  if (payment.status !== "pending") {
    const booking = await Booking.findOne({ id: payment.bookingId });
    return { code: "02", message: "Order already confirmed", alreadyProcessed: true, payment, booking };
  }

  const isSuccess =
    responseCode === "00" && (!transactionStatus || transactionStatus === "00");
  const nextStatus = isSuccess ? "paid" : "failed";

  // Cập nhật nguyên tử để chống xử lý trùng khi IPN và Return URL gọi vào cùng thời điểm
  const updatedPayment = await Payment.findOneAndUpdate(
    { _id: payment._id, status: "pending" },
    { $set: { status: nextStatus, ...(isSuccess ? { paidAt: new Date() } : {}) } },
    { new: true }
  );

  if (!updatedPayment) {
    const latestPayment = await Payment.findById(payment._id);
    const booking = await Booking.findOne({ id: payment.bookingId });
    return {
      code: "02",
      message: "Order already confirmed",
      alreadyProcessed: true,
      payment: latestPayment || payment,
      booking,
    };
  }

  let booking = await Booking.findOne({ id: updatedPayment.bookingId });
  if (isSuccess && booking) {
    booking.paymentMethod = "vnpay";
    booking.paymentStatus = "paid";
    if (booking.status === "pending") {
      booking.status = "confirmed";
    }
    await booking.save();

    const [salon, customer] = await Promise.all([
      Salon.findOne({ id: booking.salonId }),
      User.findOne({ id: booking.customerId }).lean(),
    ]);
    await Promise.all([
      pushNotification({
        userId: booking.customerId,
        title: `Thanh toán VNPay thành công (${booking.id})`,
        message: `Đã nhận ${booking.totalPrice.toLocaleString("vi-VN")}₫ cho lịch hẹn lúc ${booking.time} ngày ${booking.date}.`,
        type: "payment",
      }),
      salon
        ? pushNotification({
            userId: salon.ownerId,
            title: `Đã thanh toán VNPay cho lịch ${booking.id}`,
            message: `Khách ${booking.customerName} đã thanh toán ${booking.totalPrice.toLocaleString("vi-VN")}₫ qua VNPay.`,
            type: "payment",
          })
        : Promise.resolve(),
    ]);
    if (customer?.email && salon) {
      sendBookingConfirmationEmail({
        toEmail: customer.email,
        customerName: booking.customerName,
        booking,
        salon,
      }).catch(() => {});
    }
    emitBookingEvent(booking);
  }

  return {
    code: "00",
    message: "Confirm Success",
    outcome: nextStatus,
    responseCode,
    payment: updatedPayment,
    booking,
  };
}

/**
 * GET /payments/vnpay/return
 * Chuyển hướng trình duyệt khách hàng sau khi thanh toán trên cổng VNPay.
 */
export const vnpayReturn = asyncHandler(async (req, res) => {
  const requestedReturnTo = safeRedirectPath(req.query.returnTo, "/");
  const result = await verifyAndSettleVnpay(req.query);
  const wantsJson = req.headers.accept?.includes("application/json");

  if (result.code === "97") {
    if (wantsJson) throw badRequest("Chữ ký VNPay (HMAC-SHA512) không hợp lệ.");
    return res.redirect(`${requestedReturnTo}?payment=invalid_signature`);
  }
  if (result.code === "01") {
    if (wantsJson) throw notFound("Không tìm thấy giao dịch thanh toán.");
    return res.redirect(`${requestedReturnTo}?payment=not_found`);
  }
  if (result.code === "04") {
    if (wantsJson) throw badRequest("Sai số tiền thanh toán so với đơn đặt lịch.");
    return res.redirect(`${requestedReturnTo}?payment=invalid_amount`);
  }
  if (result.alreadyProcessed) {
    if (wantsJson) {
      return res.json({
        verified: true,
        alreadyProcessed: true,
        status: result.payment.status,
        payment: result.payment,
        booking: result.booking,
      });
    }
    return res.redirect(
      `${requestedReturnTo}?payment=${encodeURIComponent(result.payment.status)}&bookingId=${encodeURIComponent(result.payment.bookingId)}`
    );
  }

  if (result.outcome === "paid") {
    if (wantsJson) {
      return res.json({ verified: true, status: "paid", payment: result.payment, booking: result.booking });
    }
    return res.redirect(
      `${requestedReturnTo}?payment=success&bookingId=${encodeURIComponent(result.payment.bookingId)}`
    );
  }

  if (wantsJson) {
    return res.status(400).json({ error: "Thanh toán VNPay thất bại.", responseCode: result.responseCode });
  }
  return res.redirect(
    `${requestedReturnTo}?payment=failed&code=${encodeURIComponent(result.responseCode || "")}`
  );
});

/**
 * GET /payments/vnpay/ipn
 * Webhook Server-call-Server chính thức cho VNPay (chuẩn RspCode: 00, 01, 02, 04, 97).
 */
export const vnpayIpn = asyncHandler(async (req, res) => {
  try {
    const result = await verifyAndSettleVnpay(req.query);
    return res.status(200).json({ RspCode: result.code, Message: result.message });
  } catch {
    return res.status(200).json({ RspCode: "99", Message: "Unknown error" });
  }
});

/**
 * POST /payments/:bookingId/refund-request
 * Khách hàng yêu cầu hoàn tiền (áp dụng quy tắc trước 2 giờ nếu lịch chưa hủy).
 */
export const requestRefund = asyncHandler(async (req, res) => {
  const booking = await Booking.findOne({ id: req.params.bookingId });
  if (!booking) throw notFound("Không tìm thấy lịch hẹn.");

  if (booking.customerId !== req.user.id && req.user.role !== "admin") {
    throw forbidden("Bạn không có quyền yêu cầu hoàn tiền cho lịch hẹn này.");
  }
  if (booking.paymentStatus !== "paid") {
    throw badRequest("Chỉ có thể yêu cầu hoàn tiền cho lịch hẹn đã thanh toán.");
  }
  if (booking.status === "completed") {
    throw badRequest("Không thể yêu cầu hoàn tiền cho lịch hẹn đã hoàn thành dịch vụ.");
  }
  if (booking.refundRejected) {
    throw badRequest("Yêu cầu hoàn tiền cho lịch hẹn này đã bị từ chối trước đó.");
  }

  const appointmentDT = vnDateTime(booking.date, booking.time);
  const diffMs = appointmentDT.getTime() - Date.now();
  const twoHoursMs = 2 * 60 * 60 * 1000;
  if (booking.status !== "cancelled" && diffMs < twoHoursMs) {
    throw badRequest("Không thể yêu cầu hoàn tiền trong vòng 2 giờ trước giờ hẹn.");
  }

  const wasCancelled = booking.status === "cancelled";
  booking.preRefundStatus = booking.status;
  booking.paymentStatus = "refund_requested";
  booking.status = "cancelled";
  await booking.save();

  if (!wasCancelled && booking.voucherCode) {
    await Voucher.updateOne({ code: booking.voucherCode, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } });
  }

  // Lấy đúng bản ghi giao dịch đã thanh toán gần nhất (không lấy nhầm bản ghi failed)
  let payment = await Payment.findOne({ bookingId: booking.id, status: "paid" }).sort({
    createdAt: -1,
  });
  if (payment) {
    payment.status = "refund_requested";
    await payment.save();
  } else {
    payment = await Payment.create({
      id: `PAY-${Date.now().toString(36).toUpperCase()}`,
      bookingId: booking.id,
      customerId: booking.customerId,
      amount: booking.totalPrice,
      method: booking.paymentMethod || "vnpay",
      status: "refund_requested",
    });
  }

  const salon = await Salon.findOne({ id: booking.salonId });
  if (salon) {
    await pushNotification({
      userId: salon.ownerId,
      title: `Yêu cầu hoàn tiền ${booking.id}`,
      message: `Khách ${booking.customerName} vừa gửi yêu cầu hoàn tiền ${booking.totalPrice.toLocaleString("vi-VN")}₫ cho lịch ${booking.id}.`,
      type: "payment",
    });
  }
  emitBookingEvent(booking);

  res.json({ booking, payment });
});

/**
 * PATCH /admin/payments/:bookingId/refund
 * Admin duyệt (approve) hoặc từ chối (reject) yêu cầu hoàn tiền.
 */
export const approveRefund = asyncHandler(async (req, res) => {
  const booking = await Booking.findOne({ id: req.params.bookingId });
  if (!booking) throw notFound("Không tìm thấy lịch hẹn.");

  if (booking.paymentStatus !== "refund_requested") {
    throw badRequest("Lịch hẹn này không có yêu cầu hoàn tiền đang chờ duyệt.");
  }

  const { action } = req.body;
  if (!["approve", "reject"].includes(action)) {
    throw badRequest("Hành động không hợp lệ (cho phép: approve, reject).");
  }

  const nextStatus = action === "approve" ? "refunded" : "paid";
  booking.paymentStatus = nextStatus;

  if (action === "approve") {
    booking.status = "cancelled";
    await booking.save();
  } else {
    booking.refundRejected = true;
    const prevStatus = booking.preRefundStatus;
    const futureSlot = vnDateTime(booking.date, booking.time) > new Date();
    if (futureSlot && ["pending", "confirmed"].includes(prevStatus)) {
      await withBarberDateLock(booking.barberId, booking.date, async () => {
        const slotStart = toMinutes(booking.time);
        const slotEnd = slotStart + booking.totalDuration;
        const active = await Booking.find({
          barberId: booking.barberId,
          date: booking.date,
          status: { $in: ["pending", "confirmed"] },
          id: { $ne: booking.id },
        });
        const hasOverlap = active.some((bk) => {
          const es = toMinutes(bk.time);
          return slotStart < es + bk.totalDuration && es < slotEnd;
        });
        if (!hasOverlap) {
          booking.status = prevStatus;
          if (booking.voucherCode) {
            await Voucher.updateOne({ code: booking.voucherCode }, { $inc: { usedCount: 1 } });
          }
        }
        await booking.save();
      });
    } else {
      await booking.save();
    }
  }

  // Cập nhật đúng bản ghi thanh toán đang chờ hoàn tiền (refund_requested)
  const payment = await Payment.findOneAndUpdate(
    { bookingId: booking.id, status: "refund_requested" },
    { $set: { status: nextStatus } },
    { new: true, sort: { createdAt: -1 } }
  );

  await pushNotification({
    userId: booking.customerId,
    title: action === "approve" ? `Đã duyệt hoàn tiền ${booking.id}` : `Từ chối hoàn tiền ${booking.id}`,
    message:
      action === "approve"
        ? `Yêu cầu hoàn tiền ${booking.totalPrice.toLocaleString("vi-VN")}₫ cho lịch ${booking.id} đã được Quản trị viên phê duyệt.`
        : `Yêu cầu hoàn tiền cho lịch ${booking.id} không được chấp thuận.`,
    type: "payment",
  });

  emitBookingEvent(booking);
  res.json({ booking, payment });
});
