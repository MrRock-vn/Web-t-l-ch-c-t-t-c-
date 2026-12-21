import { Router } from "express";
import { chatWithAi } from "../controllers/aiController.mjs";
import { createRateLimiter } from "../middleware/security.mjs";
import { validate } from "../middleware/validate.mjs";

const router = Router();

const aiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 20,
  message: "Bạn gửi tin nhắn tới trợ lý AI quá nhanh. Vui lòng thử lại sau 1 phút.",
});

router.post(
  "/ai/chat",
  aiRateLimiter,
  validate({
    body: {
      message: {
        required: true,
        type: "string",
        minLength: 1,
        maxLength: 600,
        label: "Nội dung tin nhắn",
      },
      history: {
        type: "array",
        label: "Lịch sử hội thoại",
      },
      salonId: {
        type: "number",
        min: 1,
        label: "Salon",
      },
      imageBase64: {
        type: "string",
        maxLength: 85000,
        label: "Ảnh khuôn mặt",
      },
    },
  }),
  chatWithAi
);

export default router;
