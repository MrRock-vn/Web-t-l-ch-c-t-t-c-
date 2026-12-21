import React, { useState, useRef, useEffect } from "react";
import { Sparkles, X, Send, RotateCcw, CalendarCheck, Scissors, Loader2, ImagePlus } from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../context/AppContext";

interface AiRecommendation {
  salonId: number;
  salonName: string;
  serviceId: string;
  serviceName: string;
  price: number;
  duration: number;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  imagePreview?: string;
  recommendations?: AiRecommendation[];
  quickReplies?: string[];
}

function compressFaceImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Không đọc được tệp ảnh."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Tệp ảnh không hợp lệ."));
      img.onload = () => {
        const maxSide = 480;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("Trình duyệt không hỗ trợ xử lý ảnh."));
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
        if (dataUrl.length > 82000) {
          resolve(canvas.toDataURL("image/jpeg", 0.52));
        } else {
          resolve(dataUrl);
        }
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

const INITIAL_MESSAGE: ChatMessage = {
  id: "welcome",
  role: "assistant",
  text:
    "Xin chào! Mình là **Trợ lý AI Barber Spa**.\n\n" +
    "Bạn cần mình **gợi ý kiểu tóc theo khuôn mặt**, xem **bảng giá / mã giảm giá**, hay hỗ trợ **đặt lịch & thanh toán VNPay**?",
  quickReplies: [
    "Mặt tròn nên cắt kiểu gì?",
    "Xem bảng giá & combo",
    "Có mã giảm giá nào?",
    "Tìm salon & giờ mở cửa",
  ],
};

function renderFormattedText(text: string) {
  return text.split("\n").map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <div key={lineIdx} style={{ minHeight: line.trim() ? undefined : "8px" }}>
        {parts.map((part, partIdx) => {
          if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
            return (
              <strong key={partIdx} style={{ fontWeight: 600 }}>
                {part.slice(2, -2)}
              </strong>
            );
          }
          return <React.Fragment key={partIdx}>{part}</React.Fragment>;
        })}
      </div>
    );
  });
}

export function AiAssistant() {
  const {
    selectedSalonIdForBooking,
    setSelectedSalonIdForBooking,
    setPreselectedServiceId,
    setActiveView,
    showToast,
  } = useApp();

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([INITIAL_MESSAGE]);
  const [input, setInput] = useState("");
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [aiMode, setAiMode] = useState<"gemini" | "smart-fallback" | null>(null);

  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, loading, open]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 80);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const handlePickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      showToast("error", "Chỉ hỗ trợ ảnh định dạng JPG, PNG hoặc WebP.");
      return;
    }
    try {
      const compressed = await compressFaceImage(file);
      setPendingImage(compressed);
    } catch (err: any) {
      showToast("error", err?.message || "Không thể xử lý ảnh tải lên.");
    }
  };

  const sendMessage = async (rawText: string) => {
    const imageToSend = pendingImage;
    const text = rawText.trim() || (imageToSend ? "Phân tích khuôn mặt trong ảnh và gợi ý kiểu tóc phù hợp cho mình." : "");
    if (!text || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text,
      imagePreview: imageToSend || undefined,
    };

    const history = messages
      .filter((m) => m.id !== "welcome")
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setPendingImage(null);
    setLoading(true);

    try {
      const res = await api.aiChat({
        message: text,
        history,
        salonId: selectedSalonIdForBooking || undefined,
        ...(imageToSend ? { imageBase64: imageToSend } : {}),
      });
      setAiMode(res.mode);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: res.reply,
          recommendations: res.recommendations,
          quickReplies: res.quickReplies,
        },
      ]);
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          text:
            err?.message ||
            "Xin lỗi, trợ lý đang bận một chút. Bạn vui lòng thử gửi lại sau vài giây nhé!",
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleQuickBook = (rec: AiRecommendation) => {
    setActiveView("landing");
    setSelectedSalonIdForBooking(rec.salonId);
    setPreselectedServiceId(rec.serviceId);
    setOpen(false);
    showToast("info", `Đã chọn sẵn "${rec.serviceName}" tại ${rec.salonName}.`);
    window.setTimeout(() => {
      document.getElementById("booking")?.scrollIntoView({ behavior: "smooth" });
    }, 120);
  };

  const handleReset = () => {
    setMessages([INITIAL_MESSAGE]);
    setAiMode(null);
  };

  return (
    <div
      style={{
        position: "fixed",
        right: "20px",
        bottom: "20px",
        zIndex: 60,
        fontFamily: "'Be Vietnam Pro', sans-serif",
      }}
    >
      {open && (
        <div
          role="dialog"
          aria-label="Trợ lý AI Barber Spa"
          style={{
            width: "min(390px, calc(100vw - 24px))",
            height: "min(560px, calc(100vh - 104px))",
            marginBottom: "12px",
            backgroundColor: "#FDFAF4",
            border: "1px solid #DDD2C0",
            borderRadius: "20px",
            boxShadow: "0 20px 50px rgba(20, 17, 15, 0.25)",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          {/* Header */}
          <div
            style={{
              backgroundColor: "#14110F",
              color: "#F6F1E7",
              padding: "14px 16px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderBottom: "1px solid rgba(200, 146, 59, 0.35)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <div
                style={{
                  width: "36px",
                  height: "36px",
                  borderRadius: "12px",
                  background: "linear-gradient(135deg, #C8923B, #9E6E24)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#14110F",
                  flexShrink: 0,
                }}
              >
                <Sparkles size={18} />
              </div>
              <div>
                <div
                  style={{
                    fontFamily: "'Playfair Display', serif",
                    fontSize: "16px",
                    fontWeight: 700,
                    lineHeight: 1.2,
                  }}
                >
                  Trợ lý AI Barber Spa
                </div>
                <div
                  style={{
                    fontSize: "11px",
                    color: "#D8C7AE",
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                    marginTop: "2px",
                  }}
                >
                  <span
                    style={{
                      width: "7px",
                      height: "7px",
                      borderRadius: "50%",
                      backgroundColor: "#6E8B74",
                      display: "inline-block",
                    }}
                  />
                  {aiMode === "gemini"
                    ? "Gemini AI • Dữ liệu salon trực tiếp"
                    : "Tư vấn kiểu tóc & CSKH 24/7"}
                </div>
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <button
                type="button"
                onClick={handleReset}
                title="Bắt đầu cuộc trò chuyện mới"
                aria-label="Làm mới hội thoại"
                style={{
                  background: "rgba(246, 241, 231, 0.1)",
                  border: "none",
                  color: "#F6F1E7",
                  width: "30px",
                  height: "30px",
                  borderRadius: "8px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                <RotateCcw size={14} />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                title="Đóng trợ lý"
                aria-label="Đóng trợ lý AI"
                style={{
                  background: "rgba(246, 241, 231, 0.1)",
                  border: "none",
                  color: "#F6F1E7",
                  width: "30px",
                  height: "30px",
                  borderRadius: "8px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div
            ref={listRef}
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "14px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
              backgroundColor: "#F6F1E7",
            }}
          >
            {messages.map((msg, idx) => {
              const isUser = msg.role === "user";
              const isLast = idx === messages.length - 1;
              return (
                <div
                  key={msg.id}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: isUser ? "flex-end" : "flex-start",
                    gap: "8px",
                  }}
                >
                  <div
                    style={{
                      maxWidth: "88%",
                      padding: "10px 13px",
                      borderRadius: isUser ? "16px 16px 4px 16px" : "16px 16px 16px 4px",
                      backgroundColor: isUser ? "#14110F" : "#FFFFFF",
                      color: isUser ? "#F6F1E7" : "#241D18",
                      border: isUser ? "none" : "1px solid #E5DAC9",
                      fontSize: "13.5px",
                      lineHeight: 1.55,
                      boxShadow: "0 2px 8px rgba(20, 17, 15, 0.05)",
                    }}
                  >
                    {msg.imagePreview && (
                      <img
                        src={msg.imagePreview}
                        alt="Ảnh khuôn mặt tải lên"
                        style={{
                          width: "100%",
                          maxHeight: "180px",
                          objectFit: "cover",
                          borderRadius: "10px",
                          marginBottom: "8px",
                          display: "block",
                        }}
                      />
                    )}
                    {renderFormattedText(msg.text)}
                  </div>

                  {/* Clickable service recommendation cards */}
                  {!isUser && msg.recommendations && msg.recommendations.length > 0 && (
                    <div
                      style={{
                        width: "100%",
                        display: "flex",
                        flexDirection: "column",
                        gap: "6px",
                      }}
                    >
                      {msg.recommendations.slice(0, 2).map((rec) => (
                        <div
                          key={`${rec.salonId}-${rec.serviceId}`}
                          style={{
                            backgroundColor: "#FDFAF4",
                            border: "1px solid #DFD2BE",
                            borderRadius: "12px",
                            padding: "9px 11px",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "8px",
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div
                              style={{
                                fontSize: "12.5px",
                                fontWeight: 600,
                                color: "#14110F",
                                display: "flex",
                                alignItems: "center",
                                gap: "5px",
                              }}
                            >
                              <Scissors size={12} color="#C8923B" />
                              <span
                                style={{
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {rec.serviceName}
                              </span>
                            </div>
                            <div style={{ fontSize: "11.5px", color: "#6B5E52", marginTop: "2px" }}>
                              {rec.salonName} •{" "}
                              <strong style={{ color: "#9E6E24" }}>
                                {rec.price.toLocaleString("vi-VN")}đ
                              </strong>{" "}
                              • {rec.duration}p
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleQuickBook(rec)}
                            style={{
                              backgroundColor: "#C8923B",
                              color: "#14110F",
                              border: "none",
                              borderRadius: "8px",
                              padding: "6px 10px",
                              fontSize: "11.5px",
                              fontWeight: 600,
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                              flexShrink: 0,
                            }}
                          >
                            <CalendarCheck size={13} />
                            Đặt lịch
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Quick reply chips on the latest assistant message */}
                  {!isUser && isLast && !loading && msg.quickReplies && msg.quickReplies.length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "2px" }}>
                      {msg.quickReplies.map((qr) => (
                        <button
                          key={qr}
                          type="button"
                          onClick={() => sendMessage(qr)}
                          style={{
                            backgroundColor: "#FFFFFF",
                            color: "#3B2F26",
                            border: "1px solid #D7C6AE",
                            borderRadius: "999px",
                            padding: "5px 11px",
                            fontSize: "12px",
                            cursor: "pointer",
                          }}
                        >
                          {qr}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {loading && (
              <div
                style={{
                  alignSelf: "flex-start",
                  backgroundColor: "#FFFFFF",
                  border: "1px solid #E5DAC9",
                  borderRadius: "14px",
                  padding: "9px 13px",
                  fontSize: "12.5px",
                  color: "#6B5E52",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                }}
              >
                <Loader2 size={14} className="animate-spin" color="#C8923B" />
                Trợ lý AI đang tư vấn...
              </div>
            )}
          </div>

          {/* Pending face photo preview */}
          {pendingImage && (
            <div
              style={{
                padding: "8px 12px 0",
                backgroundColor: "#FDFAF4",
                borderTop: "1px solid #E5DAC9",
                display: "flex",
                alignItems: "center",
                gap: "10px",
              }}
            >
              <img
                src={pendingImage}
                alt="Xem trước ảnh khuôn mặt"
                style={{
                  width: "44px",
                  height: "44px",
                  borderRadius: "8px",
                  objectFit: "cover",
                  border: "1px solid #C8923B",
                }}
              />
              <div style={{ flex: 1, fontSize: "12px", color: "#5C4F43" }}>
                Ảnh khuôn mặt sẵn sàng để AI phân tích
              </div>
              <button
                type="button"
                onClick={() => setPendingImage(null)}
                aria-label="Gỡ ảnh"
                style={{
                  background: "none",
                  border: "none",
                  color: "#8A8178",
                  cursor: "pointer",
                  padding: "4px",
                }}
              >
                <X size={15} />
              </button>
            </div>
          )}

          {/* Input bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            style={{
              padding: "10px 12px",
              backgroundColor: "#FDFAF4",
              borderTop: pendingImage ? "none" : "1px solid #E5DAC9",
              display: "flex",
              alignItems: "center",
              gap: "8px",
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handlePickImage}
              style={{ display: "none" }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={loading}
              title="Tải ảnh khuôn mặt để AI tư vấn kiểu tóc"
              aria-label="Tải ảnh khuôn mặt"
              style={{
                width: "38px",
                height: "38px",
                borderRadius: "12px",
                border: "1px solid #D7C6AE",
                backgroundColor: pendingImage ? "rgba(200,146,59,0.18)" : "#FFFFFF",
                color: "#9E6E24",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: loading ? "not-allowed" : "pointer",
                flexShrink: 0,
              }}
            >
              <ImagePlus size={17} />
            </button>
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={pendingImage ? "Thêm ghi chú (tùy chọn)..." : "Hỏi kiểu tóc hoặc tải ảnh mặt..."}
              maxLength={600}
              disabled={loading}
              aria-label="Nhập câu hỏi cho trợ lý AI"
              style={{
                flex: 1,
                backgroundColor: "#FFFFFF",
                border: "1px solid #D7C6AE",
                borderRadius: "12px",
                padding: "9px 12px",
                fontSize: "13.5px",
                color: "#14110F",
                outline: "none",
              }}
            />
            <button
              type="submit"
              disabled={loading || (!input.trim() && !pendingImage)}
              aria-label="Gửi tin nhắn"
              style={{
                width: "38px",
                height: "38px",
                borderRadius: "12px",
                border: "none",
                backgroundColor: loading || (!input.trim() && !pendingImage) ? "#D7C6AE" : "#14110F",
                color: "#F6F1E7",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: loading || (!input.trim() && !pendingImage) ? "not-allowed" : "pointer",
                flexShrink: 0,
              }}
            >
              <Send size={16} />
            </button>
          </form>
        </div>
      )}

      {/* Floating Launcher Button */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "Đóng trợ lý AI" : "Mở trợ lý AI tư vấn kiểu tóc"}
        style={{
          marginLeft: "auto",
          display: "flex",
          alignItems: "center",
          gap: "8px",
          backgroundColor: "#14110F",
          color: "#F6F1E7",
          border: "1.5px solid #C8923B",
          borderRadius: "999px",
          padding: open ? "12px" : "12px 18px",
          boxShadow: "0 12px 30px rgba(20, 17, 15, 0.3)",
          cursor: "pointer",
          fontWeight: 600,
          fontSize: "13.5px",
        }}
      >
        {open ? (
          <X size={20} color="#C8923B" />
        ) : (
          <>
            <Sparkles size={18} color="#C8923B" />
            <span>Trợ lý AI</span>
          </>
        )}
      </button>
    </div>
  );
}
