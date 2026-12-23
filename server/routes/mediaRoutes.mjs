import { Router } from "express";
import { uploadMedia, getMediaById } from "../controllers/mediaController.mjs";
import { requireAuth } from "../middleware/auth.mjs";
import { createRateLimiter } from "../middleware/security.mjs";
import { validate } from "../middleware/validate.mjs";

const router = Router();

const uploadLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 20,
  message: "Bạn tải ảnh quá nhanh. Vui lòng thử lại sau 1 phút.",
});

router.post(
  "/media/upload",
  requireAuth,
  uploadLimiter,
  validate({
    body: {
      imageBase64: {
        required: true,
        type: "string",
        maxLength: 88000,
        label: "Dữ liệu ảnh",
      },
    },
  }),
  uploadMedia
);

router.get("/media/:id", getMediaById);

export default router;
