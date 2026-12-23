import { useEffect, useRef } from "react";
import { RefreshCw, CheckCircle2 } from "lucide-react";

export interface SliderCaptchaData {
  width: number;
  height: number;
  pieceSize: number;
  targetX: number;
  targetY: number;
  seed: number;
  captchaToken: string;
}

interface SliderCaptchaProps {
  data: SliderCaptchaData | null;
  value: number;
  onChange: (x: number) => void;
  onRefresh: () => void;
}

function drawJigsawPath(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const r = size * 0.2;
  ctx.beginPath();
  ctx.moveTo(x, y);
  // Top edge with bump
  ctx.lineTo(x + size * 0.35, y);
  ctx.arc(x + size * 0.5, y, r, Math.PI, 0, false);
  ctx.lineTo(x + size, y);
  // Right edge with bump
  ctx.lineTo(x + size, y + size * 0.35);
  ctx.arc(x + size, y + size * 0.5, r, -Math.PI / 2, Math.PI / 2, false);
  ctx.lineTo(x + size, y + size);
  // Bottom edge
  ctx.lineTo(x, y + size);
  // Left edge with inward notch
  ctx.lineTo(x, y + size * 0.65);
  ctx.arc(x, y + size * 0.5, r, Math.PI / 2, -Math.PI / 2, true);
  ctx.closePath();
}

function drawBarberScene(ctx: CanvasRenderingContext2D, width: number, height: number, seed: number) {
  const palettes = [
    ["#1A1410", "#3A281A", "#C8923B", "#6E8B74"],
    ["#14191D", "#2B3A42", "#D4A14C", "#8C5A3C"],
    ["#1D1418", "#3D262D", "#C8923B", "#5E7B6A"],
  ];
  const [c1, c2, accent, sub] = palettes[seed % palettes.length];

  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, c1);
  grad.addColorStop(1, c2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Diagonal luxury barber pole stripes
  ctx.save();
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = accent;
  const offset = (seed * 17) % 36;
  for (let i = -height; i < width + height; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i + offset, 0);
    ctx.lineTo(i + offset + 12, 0);
    ctx.lineTo(i + offset - 28, height);
    ctx.lineTo(i + offset - 40, height);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Geometric circles & arches
  const rng = (n: number) => ((seed * 9301 + n * 49297) % 233280) / 233280;
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.globalAlpha = 0.22 + rng(i) * 0.18;
    ctx.fillStyle = i % 2 === 0 ? accent : sub;
    ctx.beginPath();
    ctx.arc(rng(i + 10) * width, rng(i + 20) * height, 14 + rng(i + 30) * 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Decorative barber monogram watermark
  ctx.save();
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = "#F6F1E7";
  ctx.font = "700 18px Georgia, serif";
  ctx.fillText("BARBER SPA · HANOI", 16 + (seed % 45), 34 + (seed % 50));
  ctx.restore();
}

export function SliderCaptcha({ data, value, onChange, onRefresh }: SliderCaptchaProps) {
  const bgRef = useRef<HTMLCanvasElement | null>(null);
  const pieceRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!data || !bgRef.current || !pieceRef.current) return;
    const { width, height, pieceSize, targetX, targetY, seed } = data;

    // 1. Vẽ nền gốc vào canvas tạm để trích xuất mảnh ghép chính xác
    const srcCanvas = document.createElement("canvas");
    srcCanvas.width = width;
    srcCanvas.height = height;
    const srcCtx = srcCanvas.getContext("2d");
    if (!srcCtx) return;
    drawBarberScene(srcCtx, width, height, seed);

    // 2. Vẽ ảnh nền kèm lỗ khuyết hình mảnh ghép tại (targetX, targetY)
    const bgCtx = bgRef.current.getContext("2d");
    if (!bgCtx) return;
    bgCtx.clearRect(0, 0, width, height);
    bgCtx.drawImage(srcCanvas, 0, 0);

    bgCtx.save();
    drawJigsawPath(bgCtx, targetX, targetY, pieceSize);
    bgCtx.fillStyle = "rgba(10, 8, 7, 0.72)";
    bgCtx.fill();
    bgCtx.lineWidth = 2;
    bgCtx.strokeStyle = "rgba(200, 146, 59, 0.85)";
    bgCtx.stroke();
    bgCtx.restore();

    // 3. Cắt đúng mảnh ghép hình từ ảnh gốc sang canvas mảnh trượt
    const pCtx = pieceRef.current.getContext("2d");
    if (!pCtx) return;
    pCtx.clearRect(0, 0, width, height);
    pCtx.save();
    drawJigsawPath(pCtx, targetX, targetY, pieceSize);
    pCtx.clip();
    pCtx.drawImage(srcCanvas, 0, 0);
    pCtx.restore();

    pCtx.save();
    drawJigsawPath(pCtx, targetX, targetY, pieceSize);
    pCtx.lineWidth = 2;
    pCtx.strokeStyle = "#F6F1E7";
    pCtx.shadowColor = "rgba(0,0,0,0.6)";
    pCtx.shadowBlur = 6;
    pCtx.stroke();
    pCtx.restore();
  }, [data]);

  const maxSlide = data ? data.width - data.pieceSize - 8 : 250;
  const matched = data ? Math.abs(value - data.targetX) <= 7 : false;

  return (
    <div
      style={{
        backgroundColor: "rgba(200,146,59,0.08)",
        border: `1px solid ${matched ? "rgba(110,139,116,0.65)" : "rgba(200,146,59,0.32)"}`,
        borderRadius: 12,
        padding: "10px 12px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 8,
        }}
      >
        <span
          style={{
            fontSize: 11.5,
            fontWeight: 700,
            color: matched ? "#3F5E46" : "#9E6E24",
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
          }}
        >
          {matched && <CheckCircle2 size={13} />}
          {matched
            ? "Đã khớp vị trí mảnh ghép!"
            : "Xác thực chống Bot: Kéo mảnh ghép vào ô khuyết *"}
        </span>
        <button
          type="button"
          onClick={onRefresh}
          title="Đổi hình ghép khác"
          aria-label="Làm mới Captcha ghép hình"
          style={{
            width: 28,
            height: 28,
            borderRadius: 7,
            border: "1px solid rgba(31,26,23,0.18)",
            backgroundColor: "#fff",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            color: "#1F1A17",
          }}
        >
          <RefreshCw size={13} />
        </button>
      </div>

      {/* Canvas puzzle viewport */}
      <div
        style={{
          position: "relative",
          width: "100%",
          maxWidth: 300,
          height: 120,
          margin: "0 auto 10px",
          borderRadius: 10,
          overflow: "hidden",
          border: "1px solid rgba(20,17,15,0.22)",
          backgroundColor: "#14110F",
          userSelect: "none",
        }}
      >
        <canvas
          ref={bgRef}
          width={data?.width || 300}
          height={data?.height || 120}
          style={{ display: "block", width: "100%", height: "100%" }}
        />
        <canvas
          ref={pieceRef}
          width={data?.width || 300}
          height={data?.height || 120}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            height: "100%",
            pointerEvents: "none",
            transform: `translateX(${data ? value - data.targetX : 0}px)`,
          }}
        />
      </div>

      {/* Slider control */}
      <div style={{ maxWidth: 300, margin: "0 auto" }}>
        <input
          type="range"
          min={8}
          max={maxSlide}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label="Kéo thanh trượt để ghép hình Captcha"
          style={{
            width: "100%",
            accentColor: matched ? "#6E8B74" : "#C8923B",
            cursor: "grab",
          }}
        />
      </div>
    </div>
  );
}
