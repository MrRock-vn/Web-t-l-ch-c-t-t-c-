import crypto from "node:crypto";
import { env } from "../config/env.mjs";
import { MediaAsset } from "../models/index.mjs";
import { asyncHandler } from "../middleware/asyncHandler.mjs";
import { badRequest, notFound } from "../utils/HttpError.mjs";

const IMAGE_DATA_URL_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

async function uploadToCloudinary(dataUrl) {
  const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || env.CLOUDINARY_CLOUD_NAME || "").trim();
  const apiKey = (process.env.CLOUDINARY_API_KEY || env.CLOUDINARY_API_KEY || "").trim();
  const apiSecret = (process.env.CLOUDINARY_API_SECRET || env.CLOUDINARY_API_SECRET || "").trim();
  if (!cloudName || !apiKey || !apiSecret) return null;

  const timestamp = Math.floor(Date.now() / 1000);
  const folder = "barber-spa";
  const signStr = `folder=${folder}&timestamp=${timestamp}${apiSecret}`;
  const signature = crypto.createHash("sha1").update(signStr).digest("hex");

  const body = new URLSearchParams({
    file: dataUrl,
    api_key: apiKey,
    timestamp: String(timestamp),
    folder,
    signature,
  });

  const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`, {
    method: "POST",
    body,
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Cloudinary HTTP ${res.status}: ${errText.slice(0, 140)}`);
  }

  const data = await res.json();
  if (!data?.secure_url) throw new Error("Cloudinary không trả về secure_url");

  // Tự động tối ưu định dạng WebP/AVIF & chất lượng qua CDN Cloudinary
  return String(data.secure_url).replace("/image/upload/", "/image/upload/f_auto,q_auto/");
}

/**
 * POST /media/upload
 * Tải ảnh lên Cloudinary CDN (nếu có cấu hình) hoặc lưu DB kèm CDN Cache-Control immutable.
 */
export const uploadMedia = asyncHandler(async (req, res) => {
  const raw = String(req.body.imageBase64 || "").trim();
  const match = raw.match(IMAGE_DATA_URL_RE);
  if (!match) {
    throw badRequest("Chỉ hỗ trợ ảnh định dạng JPEG, PNG hoặc WebP hợp lệ.");
  }

  const [, mimeType, base64Data] = match;
  const approxBytes = Math.floor((base64Data.length * 3) / 4);
  if (approxBytes > 75 * 1024) {
    throw badRequest("Ảnh sau nén vượt quá giới hạn 75KB.");
  }

  // 1. Ưu tiên đẩy lên Cloudinary CDN toàn cầu nếu đã cấu hình
  try {
    const cdnUrl = await uploadToCloudinary(raw);
    if (cdnUrl) {
      return res.status(201).json({ url: cdnUrl, provider: "cloudinary" });
    }
  } catch (err) {
    console.warn("[media] Cloudinary upload thất bại, chuyển sang lưu trữ nội bộ có CDN cache:", err.message);
  }

  // 2. Lưu ảnh nội bộ và phục vụ qua /api/media/:id kèm header CDN Cache-Control immutable
  const id = `img-${Date.now().toString(36)}-${crypto.randomBytes(4).toString("hex")}`;
  await MediaAsset.create({
    id,
    mimeType,
    data: base64Data,
    size: approxBytes,
    uploadedBy: req.user.id,
  });

  res.status(201).json({
    url: `/api/media/${id}`,
    provider: "cdn-cache",
  });
});

/**
 * GET /media/:id
 * Phục vụ ảnh đã tải lên với header CDN caching (Cache-Control: public, max-age=31536000, immutable).
 */
export const getMediaById = asyncHandler(async (req, res) => {
  const id = String(req.params.id || "").trim();
  if (!/^img-[a-z0-9-]+$/i.test(id)) {
    throw notFound("Không tìm thấy tệp ảnh.");
  }

  const asset = await MediaAsset.findOne({ id }).lean();
  if (!asset) throw notFound("Không tìm thấy tệp ảnh.");

  const etag = `"${asset.id}"`;
  if (req.headers["if-none-match"] === etag) {
    return res.status(304).end();
  }

  const buf = Buffer.from(asset.data, "base64");
  res.setHeader("Content-Type", asset.mimeType);
  res.setHeader("Content-Length", String(buf.length));
  res.setHeader("ETag", etag);
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.send(buf);
});
