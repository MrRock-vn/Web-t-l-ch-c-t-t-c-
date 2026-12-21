import { env } from "../config/env.mjs";

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Gửi email giao dịch qua Brevo HTTP API (ưu tiên, chạy qua cổng 443 trên Render Free)
 * hoặc dự phòng Resend API. Trả về { sent: true, provider } nếu thành công.
 */
export async function sendTransactionalEmail({ toEmail, toName = "", subject, htmlContent }) {
  const email = String(toEmail || "").trim();
  if (!email) return { sent: false };

  const brevoKey = (process.env.BREVO_API_KEY || env.BREVO_API_KEY || "").trim();
  const brevoSender = (process.env.BREVO_SENDER_EMAIL || env.BREVO_SENDER_EMAIL || "").trim();
  const brevoSenderName = (process.env.BREVO_SENDER_NAME || env.BREVO_SENDER_NAME || "Barber Spa").trim();

  if (brevoKey && brevoSender) {
    try {
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-key": brevoKey,
        },
        body: JSON.stringify({
          sender: { name: brevoSenderName, email: brevoSender },
          to: [{ email, name: toName || email }],
          subject,
          htmlContent,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) return { sent: true, provider: "brevo" };
      const errBody = await res.text().catch(() => "");
      console.warn(`[mailer] Brevo thất bại (HTTP ${res.status}): ${errBody.slice(0, 160)}`);
    } catch (err) {
      console.warn("[mailer] Brevo thất bại:", err.message);
    }
  }

  const resendKey = (process.env.RESEND_API_KEY || env.RESEND_API_KEY || "").trim();
  if (resendKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${resendKey}`,
        },
        body: JSON.stringify({
          from: env.MAIL_FROM,
          to: [email],
          subject,
          html: htmlContent,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) return { sent: true, provider: "resend" };
      const errBody = await res.text().catch(() => "");
      console.warn(`[mailer] Resend thất bại (HTTP ${res.status}): ${errBody.slice(0, 160)}`);
    } catch (err) {
      console.warn("[mailer] Resend thất bại:", err.message);
    }
  }

  return { sent: false };
}

/**
 * Gửi email vé xác nhận đặt lịch cắt tóc (chạy ngầm, không làm chậm response đặt lịch).
 */
export async function sendBookingConfirmationEmail({ toEmail, customerName, booking, salon }) {
  if (!toEmail) return { sent: false };

  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${salon.name}, ${salon.address}`
  )}`;
  const priceText = `${Number(booking.totalPrice || 0).toLocaleString("vi-VN")}đ`;
  const payText = booking.paymentMethod === "vnpay" ? "Thanh toán trực tuyến VNPay" : "Thanh toán tại quầy";

  const htmlContent =
    `<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;border:1px solid #e5dac9;border-radius:14px;overflow:hidden;background:#fdfaf4;color:#14110f">` +
    `<div style="background:#14110f;padding:20px 24px;color:#f6f1e7">` +
    `<div style="font-size:11px;letter-spacing:1.5px;color:#c8923b;text-transform:uppercase;font-weight:700">Barber Spa · Xác nhận đặt lịch</div>` +
    `<h2 style="margin:6px 0 0;font-size:20px">Mã lịch hẹn: ${escapeHtml(booking.id)}</h2>` +
    `</div>` +
    `<div style="padding:22px 24px;line-height:1.6;font-size:14px">` +
    `<p style="margin-top:0">Xin chào <strong>${escapeHtml(customerName)}</strong>, lịch hẹn của bạn đã được ghi nhận:</p>` +
    `<table style="width:100%;border-collapse:collapse;margin:12px 0">` +
    `<tr><td style="padding:6px 0;color:#6b5e52">Salon</td><td style="padding:6px 0;font-weight:700;text-align:right">${escapeHtml(salon.name)}</td></tr>` +
    `<tr><td style="padding:6px 0;color:#6b5e52">Địa chỉ</td><td style="padding:6px 0;text-align:right">${escapeHtml(salon.address)}</td></tr>` +
    `<tr><td style="padding:6px 0;color:#6b5e52">Dịch vụ</td><td style="padding:6px 0;font-weight:700;text-align:right">${escapeHtml(booking.serviceNames)}</td></tr>` +
    `<tr><td style="padding:6px 0;color:#6b5e52">Thợ thực hiện</td><td style="padding:6px 0;text-align:right">${escapeHtml(booking.barberName)}</td></tr>` +
    `<tr><td style="padding:6px 0;color:#6b5e52">Thời gian</td><td style="padding:6px 0;font-weight:700;text-align:right">${escapeHtml(booking.time)} · ${escapeHtml(booking.date)}</td></tr>` +
    `<tr><td style="padding:6px 0;color:#6b5e52">Hình thức</td><td style="padding:6px 0;text-align:right">${escapeHtml(payText)}</td></tr>` +
    `<tr style="border-top:1px solid #e5dac9"><td style="padding:10px 0 0;font-weight:700">Tổng thanh toán</td><td style="padding:10px 0 0;font-weight:700;font-size:16px;color:#9e6e24;text-align:right">${priceText}</td></tr>` +
    `</table>` +
    `<div style="margin:18px 0 12px;text-align:center">` +
    `<a href="${mapsUrl}" style="display:inline-block;background:#c8923b;color:#14110f;text-decoration:none;font-weight:700;padding:10px 20px;border-radius:8px">Mở chỉ đường Google Maps</a>` +
    `</div>` +
    `<p style="font-size:12px;color:#6b5e52;margin-bottom:0">Lưu ý: Bạn có thể đổi hoặc hủy lịch miễn phí trước giờ hẹn tối thiểu 2 tiếng trong mục <em>Lịch hẹn của tôi</em>.</p>` +
    `</div></div>`;

  return sendTransactionalEmail({
    toEmail,
    toName: customerName,
    subject: `[Barber Spa] Xác nhận đặt lịch ${booking.id} — ${salon.name}`,
    htmlContent,
  });
}
