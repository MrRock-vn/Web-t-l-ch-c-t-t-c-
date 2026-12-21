import { useState } from "react";
import { Store, Shield } from "lucide-react";
import { OwnerDashboard } from "./OwnerDashboard";
import { AdminDashboard } from "./AdminDashboard";

/**
 * Trang Quản lý hợp nhất (gộp Quản lý Salon & Quản trị Hệ thống vào 1 luồng duy nhất).
 */
export function ManagerDashboard() {
  const [section, setSection] = useState<"salon" | "system">("salon");

  return (
    <div style={{ backgroundColor: "#F6F1E7", minHeight: "100vh" }}>
      <div
        style={{
          position: "sticky",
          top: 72,
          zIndex: 40,
          backgroundColor: "rgba(246, 241, 231, 0.96)",
          backdropFilter: "blur(8px)",
          borderBottom: "1px solid rgba(31, 26, 23, 0.1)",
          padding: "12px 24px",
        }}
      >
        <div
          style={{
            maxWidth: 1200,
            margin: "0 auto",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button
              type="button"
              onClick={() => setSection("salon")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                padding: "9px 16px",
                borderRadius: 100,
                border: "1px solid rgba(200, 146, 59, 0.45)",
                backgroundColor: section === "salon" ? "#14110F" : "#FDFAF4",
                color: section === "salon" ? "#C8923B" : "#1F1A17",
                fontFamily: "'Be Vietnam Pro', sans-serif",
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              <Store size={14} />
              Quản lý Salon & Lịch hẹn
            </button>
            <button
              type="button"
              onClick={() => setSection("system")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                padding: "9px 16px",
                borderRadius: 100,
                border: "1px solid rgba(200, 146, 59, 0.45)",
                backgroundColor: section === "system" ? "#14110F" : "#FDFAF4",
                color: section === "system" ? "#C8923B" : "#1F1A17",
                fontFamily: "'Be Vietnam Pro', sans-serif",
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              <Shield size={14} />
              Quản trị Hệ thống
            </button>
          </div>

          <span
            style={{
              fontFamily: "'Be Vietnam Pro', sans-serif",
              fontSize: 12,
              color: "#8A8178",
              fontWeight: 500,
            }}
          >
            Cổng Quản lý tập trung · Barber Spa
          </span>
        </div>
      </div>

      {section === "salon" ? <OwnerDashboard /> : <AdminDashboard />}
    </div>
  );
}
