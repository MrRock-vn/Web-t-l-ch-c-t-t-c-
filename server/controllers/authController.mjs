import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { env } from "../config/env.mjs";
import { User, Salon, PasswordReset, nextSequence } from "../models/index.mjs";
import { asyncHandler } from "../middleware/asyncHandler.mjs";
import { revokeToken } from "../middleware/security.mjs";
import { timingSafeHexEqual } from "../utils/crypto.mjs";
import { badRequest, unauthorized, forbidden, conflict } from "../utils/HttpError.mjs";

/** Tạo JWT token kèm jti (JWT ID) để hỗ trợ thu hồi phiên khi đăng xuất */
function signToken(userId) {
  return jwt.sign({ userId, jti: crypto.randomUUID() }, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN,
  });
}

/**
 * POST /register
 * Đăng ký tài khoản Khách hàng mới (chỉ cho phép vai trò customer).
 */
export const register = asyncHandler(async (req, res) => {
  const { name, email, phone, password, role, address, birthDate } = req.body;

  if (typeof name !== "string" || typeof email !== "string" || typeof password !== "string") {
    throw badRequest("Họ tên, email và mật khẩu phải là chuỗi ký tự hợp lệ.");
  }
  if (!name.trim() || !email.trim() || !password) {
    throw badRequest("Vui lòng nhập đầy đủ họ tên, email và mật khẩu.");
  }
  if (password.length < 6 || password.length > 128) {
    throw badRequest("Mật khẩu phải có độ dài từ 6 đến 128 ký tự.");
  }

  // Chỉ cho phép đăng ký vai trò Khách hàng (customer), chặn tự đăng ký Quản lý/Admin từ client
  if (role && role !== "customer") {
    throw forbidden("Chỉ cho phép đăng ký tài khoản Khách hàng (customer).");
  }
  const normalizedEmail = email.toLowerCase().trim();

  // Kiểm tra email đã tồn tại chưa
  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) throw conflict("Email đã được sử dụng.");

  // Hash password bất đồng bộ để không chặn Event Loop
  const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);

  // Cấp ID nguyên tử bằng Counter (tránh trùng khi nhiều request đồng thời)
  const lastUser = await User.findOne().sort("-id");
  const newId = await nextSequence("users", lastUser?.id ?? 0);

  const user = await User.create({
    id: newId,
    name: name.trim(),
    email: normalizedEmail,
    passwordHash,
    phone: typeof phone === "string" ? phone.trim() : "",
    role: "customer",
    address: typeof address === "string" ? address.trim() : "",
    birthDate: typeof birthDate === "string" ? birthDate.trim() : "",
  });

  const token = signToken(user.id);

  res.status(201).json({ user, token });
});

/**
 * POST /login
 * Đăng nhập bằng email + password.
 */
export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
    throw badRequest("Vui lòng nhập email và mật khẩu hợp lệ.");
  }
  if (password.length > 128) {
    throw badRequest("Mật khẩu quá dài.");
  }

  const normalizedEmail = email.toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail }).select("+passwordHash");
  if (!user) throw unauthorized("Email hoặc mật khẩu không đúng.");

  if (user.status === "locked") {
    throw forbidden("Tài khoản đã bị khóa.");
  }

  const isMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) throw unauthorized("Email hoặc mật khẩu không đúng.");

  const token = signToken(user.id);

  // toJSON sẽ ẩn passwordHash; quy đổi role owner cũ (nếu còn trong DB) sang admin
  const userObj = user.toJSON();
  if (userObj.role === "owner") userObj.role = "admin";
  res.json({ user: userObj, token });
});

/**
 * GET /me
 * Lấy thông tin user hiện tại (đã gắn từ requireAuth).
 */
export const getMe = asyncHandler(async (req, res) => {
  res.json({ user: req.user });
});

/**
 * PUT /profile
 * Cập nhật hồ sơ cá nhân — chỉ cho phép sửa name, phone, address, birthDate.
 */
export const updateProfile = asyncHandler(async (req, res) => {
  const allowedFields = ["name", "phone", "address", "birthDate"];
  const updates = {};

  for (const field of allowedFields) {
    if (req.body[field] !== undefined) {
      updates[field] = req.body[field];
    }
  }

  if (Object.keys(updates).length === 0) {
    throw badRequest("Không có trường nào được cập nhật.");
  }

  const user = await User.findOneAndUpdate(
    { id: req.user.id },
    { $set: updates },
    { new: true, runValidators: true }
  );

  res.json({ user });
});

/**
 * PUT /change-password
 * Đổi mật khẩu (yêu cầu xác minh mật khẩu hiện tại).
 */
export const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;

  if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
    throw badRequest("Mật khẩu phải là chuỗi ký tự hợp lệ.");
  }
  if (newPassword.length < 6 || newPassword.length > 128) {
    throw badRequest("Mật khẩu mới phải có độ dài từ 6 đến 128 ký tự.");
  }
  if (currentPassword === newPassword) {
    throw badRequest("Mật khẩu mới không được trùng với mật khẩu hiện tại.");
  }

  const user = await User.findOne({ id: req.user.id }).select("+passwordHash");
  if (!user) throw unauthorized("Người dùng không tồn tại.");

  const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!isMatch) {
    throw badRequest("Mật khẩu hiện tại không chính xác.");
  }

  user.passwordHash = await bcrypt.hash(newPassword, env.BCRYPT_ROUNDS);
  await user.save();

  res.json({ message: "Đổi mật khẩu thành công." });
});

/**
 * POST /logout
 * Thu hồi JWT hiện tại (chống dùng lại token sau khi đăng xuất — OWASP #3).
 */
export const logout = asyncHandler(async (req, res) => {
  if (req.auth?.jti) {
    await revokeToken(req.auth.jti, req.auth.exp);
  }
  res.json({ message: "Đã đăng xuất và thu hồi phiên làm việc thành công." });
});

const hashOtp = (otp) => crypto.createHash("sha256").update(String(otp)).digest("hex");

/**
 * POST /forgot-password
 * Sinh mã OTP 6 số (hiệu lực 10 phút), băm SHA-256 lưu DB và gửi email nếu có RESEND_API_KEY.
 */
export const forgotPassword = asyncHandler(async (req, res) => {
  const email = String(req.body.email || "").toLowerCase().trim();
  const genericMsg = "Nếu email tồn tại trong hệ thống, mã OTP đặt lại mật khẩu đã được gửi.";

  const user = await User.findOne({ email });
  if (!user || user.status === "locked") {
    return res.json({ message: genericMsg, delivery: "email" });
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

  await PasswordReset.findOneAndUpdate(
    { email },
    { $set: { email, otpHash: hashOtp(otp), attempts: 0, expiresAt } },
    { upsert: true, new: true }
  );

  const htmlContent =
    `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e5dac9;border-radius:12px;background:#fdfaf4;color:#14110f">` +
    `<h2 style="margin:0 0 12px;color:#9e6e24">Barber Spa — Đặt lại mật khẩu</h2>` +
    `<p>Xin chào <strong>${user.name}</strong>,</p>` +
    `<p>Mã OTP đặt lại mật khẩu của bạn là:</p>` +
    `<div style="font-size:28px;font-weight:700;letter-spacing:6px;padding:12px 18px;background:#14110f;color:#c8923b;border-radius:8px;text-align:center;margin:16px 0">${otp}</div>` +
    `<p style="font-size:13px;color:#6b5e52">Mã có hiệu lực trong <strong>10 phút</strong> (tối đa 5 lần nhập). Không chia sẻ mã này cho bất kỳ ai.</p>` +
    `</div>`;

  // 1. Ưu tiên Brevo HTTP API (cổng 443 — chạy ổn định trên Render Free, gửi được tới mọi Gmail)
  const brevoKey = (process.env.BREVO_API_KEY || env.BREVO_API_KEY || "").trim();
  const brevoSender = (process.env.BREVO_SENDER_EMAIL || env.BREVO_SENDER_EMAIL || "").trim();
  const brevoSenderName = (process.env.BREVO_SENDER_NAME || env.BREVO_SENDER_NAME || "Barber Spa").trim();
  if (brevoKey && brevoSender) {
    try {
      const brevoRes = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-key": brevoKey,
        },
        body: JSON.stringify({
          sender: { name: brevoSenderName, email: brevoSender },
          to: [{ email, name: user.name }],
          subject: "Mã OTP đặt lại mật khẩu — Barber Spa",
          htmlContent,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (brevoRes.ok) {
        return res.json({ message: genericMsg, delivery: "email" });
      }
      const errBody = await brevoRes.text().catch(() => "");
      console.warn(`[auth] Gửi email Brevo thất bại (HTTP ${brevoRes.status}): ${errBody.slice(0, 160)}`);
    } catch (err) {
      console.warn("[auth] Gửi email Brevo thất bại:", err.message);
    }
  }

  // 2. Dự phòng Resend API nếu có cấu hình
  const resendKey = (process.env.RESEND_API_KEY || env.RESEND_API_KEY || "").trim();
  if (resendKey) {
    try {
      const mailRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${resendKey}`,
        },
        body: JSON.stringify({
          from: env.MAIL_FROM,
          to: [email],
          subject: "Mã OTP đặt lại mật khẩu — Barber Spa",
          html: htmlContent,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (mailRes.ok) {
        return res.json({ message: genericMsg, delivery: "email" });
      }
    } catch (err) {
      console.warn("[auth] Gửi email Resend thất bại:", err.message);
    }
  }

  // shortcut: trả demoOtp khi chưa cấu hình BREVO_API_KEY / RESEND_API_KEY để demo trên Render
  res.json({
    message: "Đã tạo mã OTP đặt lại mật khẩu (hiệu lực 10 phút).",
    delivery: "demo",
    demoOtp: otp,
  });
});

/**
 * POST /reset-password
 * Xác thực OTP 6 số (tối đa 5 lần thử, timing-safe) và cập nhật mật khẩu mới bằng bcrypt.
 */
export const resetPassword = asyncHandler(async (req, res) => {
  const email = String(req.body.email || "").toLowerCase().trim();
  const otp = String(req.body.otp || "").trim();
  const newPassword = String(req.body.newPassword || "");

  if (newPassword.length < 6 || newPassword.length > 128) {
    throw badRequest("Mật khẩu mới phải có độ dài từ 6 đến 128 ký tự.");
  }

  const record = await PasswordReset.findOne({ email });
  if (!record || record.expiresAt.getTime() < Date.now()) {
    throw badRequest("Mã OTP không tồn tại hoặc đã hết hạn. Vui lòng yêu cầu mã mới.");
  }

  if (record.attempts >= 5) {
    await PasswordReset.deleteOne({ _id: record._id });
    throw badRequest("Bạn đã nhập sai OTP quá 5 lần. Vui lòng yêu cầu mã OTP mới.");
  }

  const valid = timingSafeHexEqual(hashOtp(otp), record.otpHash);
  if (!valid) {
    record.attempts += 1;
    await record.save();
    throw badRequest(`Mã OTP không chính xác (còn ${Math.max(0, 5 - record.attempts)} lần thử).`);
  }

  const user = await User.findOne({ email }).select("+passwordHash");
  if (!user || user.status === "locked") {
    throw badRequest("Tài khoản không hợp lệ hoặc đang bị khóa.");
  }

  user.passwordHash = await bcrypt.hash(newPassword, env.BCRYPT_ROUNDS);
  await user.save();
  await PasswordReset.deleteOne({ _id: record._id });

  res.json({ message: "Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới." });
});
