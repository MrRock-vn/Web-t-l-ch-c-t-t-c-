import { useState, useEffect, useCallback } from "react";
import { X, CheckCircle2, AlertCircle, ShieldCheck, RefreshCw } from "lucide-react";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";

export function AuthModal() {
  const {
    authModalOpen,
    setAuthModalOpen,
    authModalInitialTab,
    currentUser,
    bookings,
    login,
    verify2FA,
    toggle2FA,
    register,
    updateProfile,
    changePassword,
    logout,
  } = useApp();

  const [tab, setTab] = useState<"login" | "register" | "profile" | "forgot">("login");
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // 2FA login verification state
  const [twoFaEmail, setTwoFaEmail] = useState("");
  const [twoFaOtp, setTwoFaOtp] = useState("");
  const [twoFaDemoHint, setTwoFaDemoHint] = useState("");
  const [twoFaBusy, setTwoFaBusy] = useState(false);

  // Registration Captcha state (HMAC-SHA256 verified by server)
  const [captchaQuestion, setCaptchaQuestion] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaAnswer, setCaptchaAnswer] = useState("");

  const loadCaptcha = useCallback(async () => {
    try {
      const res = await api.getCaptcha();
      setCaptchaQuestion(res.question);
      setCaptchaToken(res.captchaToken);
      setCaptchaAnswer("");
    } catch {
      setCaptchaQuestion("");
      setCaptchaToken("");
    }
  }, []);

  // Forgot / Reset password state
  const [forgotStep, setForgotStep] = useState<1 | 2>(1);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotOtp, setForgotOtp] = useState("");
  const [forgotNewPw, setForgotNewPw] = useState("");
  const [demoOtpHint, setDemoOtpHint] = useState("");
  const [forgotBusy, setForgotBusy] = useState(false);

  // Login state (không điền sẵn tài khoản/mật khẩu khi đưa lên web công khai)
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  // Register state (chỉ đăng ký Khách hàng)
  const [regForm, setRegForm] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
    role: "customer" as const,
    address: "",
    birthDate: "",
  });

  // Profile state
  const [profileForm, setProfileForm] = useState({
    name: "",
    phone: "",
    address: "",
    birthDate: "",
  });

  // Change password state
  const [pwForm, setPwForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  useEffect(() => {
    setTab(currentUser && authModalInitialTab === "profile" ? "profile" : authModalInitialTab);
    setError("");
    setSuccessMsg("");
    setTwoFaEmail("");
    setTwoFaOtp("");
    setTwoFaDemoHint("");
    if (authModalOpen) {
      loadCaptcha();
    }
    if (currentUser) {
      setProfileForm({
        name: currentUser.name,
        phone: currentUser.phone,
        address: currentUser.address || "",
        birthDate: currentUser.birthDate || "",
      });
    }
  }, [authModalOpen, authModalInitialTab, currentUser, loadCaptcha]);

  if (!authModalOpen) return null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    const res = await login(loginEmail, loginPassword);
    if (!res.ok) {
      setError(res.error || "Đăng nhập thất bại");
      setLoginPassword(""); // Theo đặc tả 2.2.1: Mật khẩu sai -> không lưu mật khẩu trên form
      return;
    }
    if (res.requires2FA) {
      setTwoFaEmail(res.email || loginEmail);
      setTwoFaOtp("");
      setTwoFaDemoHint(res.demoOtp || "");
      setSuccessMsg(res.message || "Vui lòng nhập mã OTP 2FA đã gửi tới email của bạn.");
      return;
    }
    setAuthModalOpen(false);
  };

  const handleVerify2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setTwoFaBusy(true);
    const res = await verify2FA(twoFaEmail, twoFaOtp);
    setTwoFaBusy(false);
    if (!res.ok) {
      setError(res.error || "Mã OTP 2FA không đúng.");
      return;
    }
    setTwoFaEmail("");
    setTwoFaOtp("");
    setTwoFaDemoHint("");
    setAuthModalOpen(false);
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const res = await register({
      ...regForm,
      captchaToken,
      captchaAnswer,
    });
    if (!res.ok) {
      setError(res.error || "Đăng ký thất bại");
      loadCaptcha();
      return;
    }
    setSuccessMsg("Tài khoản mới được tạo thành công!");
    setTimeout(() => {
      setAuthModalOpen(false);
    }, 900);
  };

  const handleForgotRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    setDemoOtpHint("");
    setForgotBusy(true);
    try {
      const res = await api.forgotPassword(forgotEmail);
      setSuccessMsg(res.message);
      if (res.demoOtp) setDemoOtpHint(res.demoOtp);
      setForgotStep(2);
    } catch (err: any) {
      setError(err?.message || "Không thể gửi mã OTP.");
    } finally {
      setForgotBusy(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    if (forgotNewPw.length < 6) {
      setError("Mật khẩu mới phải có ít nhất 6 ký tự.");
      return;
    }
    setForgotBusy(true);
    try {
      const res = await api.resetPassword(forgotEmail, forgotOtp, forgotNewPw);
      setSuccessMsg(res.message);
      setLoginEmail(forgotEmail);
      setForgotStep(1);
      setForgotOtp("");
      setForgotNewPw("");
      setDemoOtpHint("");
      setTab("login");
    } catch (err: any) {
      setError(err?.message || "Đặt lại mật khẩu thất bại.");
    } finally {
      setForgotBusy(false);
    }
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateProfile(profileForm);
    setSuccessMsg("Đã cập nhật thông tin cá nhân thành công!");
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    if (pwForm.newPassword.length < 6) {
      setError("Mật khẩu mới phải có ít nhất 6 ký tự.");
      return;
    }
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setError("Xác nhận mật khẩu mới không khớp.");
      return;
    }
    const res = await changePassword(pwForm.currentPassword, pwForm.newPassword);
    if (!res.ok) {
      setError(res.error || "Đổi mật khẩu thất bại.");
      return;
    }
    setPwForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
    setSuccessMsg("Đổi mật khẩu thành công!");
  };

  const completedCount = currentUser
    ? bookings.filter((b) => b.customerId === currentUser.id && b.status === "completed").length
    : 0;
  const loyaltyPoints = completedCount * 100;
  const memberTier =
    completedCount >= 10 ? "VIP Kim Cương" : completedCount >= 3 ? "Thành viên Vàng" : "Thành viên Bạc";

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100,
        backgroundColor: "rgba(20,17,15,0.82)",
        backdropFilter: "blur(8px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
      }}
      onClick={() => setAuthModalOpen(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: 500,
          backgroundColor: "#FDFAF4",
          borderRadius: 20,
          border: "1px solid rgba(200,146,59,0.28)",
          overflow: "hidden",
          boxShadow: "0 24px 64px rgba(0,0,0,0.45)",
          maxHeight: "90vh",
          overflowY: "auto",
        }}
      >
        {/* Top dark banner */}
        <div
          style={{
            backgroundColor: "#14110F",
            padding: "22px 26px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderBottom: "1px solid rgba(200,146,59,0.2)",
          }}
        >
          <div>
            <span
              style={{
                fontFamily: "'Be Vietnam Pro', sans-serif",
                fontSize: 11,
                fontWeight: 700,
                color: "#C8923B",
                letterSpacing: "0.1em",
                textTransform: "uppercase",
              }}
            >
              Barber Spa · Khách hàng & Quản lý
            </span>
            <h3
              style={{
                fontFamily: "'Playfair Display', serif",
                fontSize: 22,
                fontWeight: 700,
                color: "#F6F1E7",
                marginTop: 4,
              }}
            >
              {tab === "login"
                ? "Đăng nhập hệ thống"
                : tab === "register"
                ? "Đăng ký tài khoản"
                : tab === "forgot"
                ? "Khôi phục mật khẩu"
                : "Hồ sơ cá nhân"}
            </h3>
          </div>
          <button
            onClick={() => setAuthModalOpen(false)}
            style={{
              background: "rgba(246,241,231,0.08)",
              border: "none",
              borderRadius: "50%",
              width: 36,
              height: 36,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              color: "#EDE8DE",
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div
          style={{
            display: "flex",
            borderBottom: "1px solid rgba(31,26,23,0.1)",
            backgroundColor: "#F6F1E7",
          }}
        >
          {[
            { id: "login", label: "Đăng nhập" },
            { id: "register", label: "Đăng ký mới" },
            ...(currentUser ? [{ id: "profile", label: "Thông tin cá nhân" }] : []),
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setTab(t.id as "login" | "register" | "profile");
                setError("");
                setSuccessMsg("");
              }}
              style={{
                flex: 1,
                padding: "13px 12px",
                background: "none",
                border: "none",
                borderBottom: `2.5px solid ${tab === t.id ? "#C8923B" : "transparent"}`,
                fontFamily: "'Be Vietnam Pro', sans-serif",
                fontSize: 13,
                fontWeight: tab === t.id ? 700 : 500,
                color: tab === t.id ? "#14110F" : "#8A8178",
                cursor: "pointer",
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div style={{ padding: "24px 26px 28px" }}>
          {error && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                backgroundColor: "rgba(181,72,58,0.1)",
                border: "1px solid rgba(181,72,58,0.3)",
                color: "#B5483A",
                padding: "12px 14px",
                borderRadius: 10,
                fontFamily: "'Be Vietnam Pro', sans-serif",
                fontSize: 13,
                marginBottom: 18,
              }}
            >
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                backgroundColor: "rgba(110,139,116,0.14)",
                border: "1px solid rgba(110,139,116,0.4)",
                color: "#3F5E46",
                padding: "12px 14px",
                borderRadius: 10,
                fontFamily: "'Be Vietnam Pro', sans-serif",
                fontSize: 13,
                marginBottom: 18,
              }}
            >
              <CheckCircle2 size={16} />
              <span>{successMsg}</span>
            </div>
          )}

          {tab === "login" && (
            <>
              {twoFaEmail ? (
                <form onSubmit={handleVerify2FA} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  {twoFaDemoHint && (
                    <div
                      style={{
                        backgroundColor: "rgba(200,146,59,0.14)",
                        border: "1px dashed #C8923B",
                        borderRadius: 10,
                        padding: "10px 14px",
                        fontSize: 13,
                        color: "#1F1A17",
                      }}
                    >
                      Chế độ Demo: Mã OTP 2FA là{" "}
                      <strong style={{ letterSpacing: "2px", color: "#9E6E24" }}>{twoFaDemoHint}</strong>
                    </div>
                  )}
                  <div>
                    <label
                      style={{
                        display: "block",
                        fontFamily: "'Be Vietnam Pro', sans-serif",
                        fontSize: 13,
                        fontWeight: 600,
                        color: "#1F1A17",
                        marginBottom: 6,
                      }}
                    >
                      Nhập mã xác thực 2FA (6 chữ số) gửi tới {twoFaEmail} *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={twoFaOtp}
                      onChange={(e) => setTwoFaOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="Nhập 6 chữ số OTP"
                      style={{
                        width: "100%",
                        padding: "11px 14px",
                        borderRadius: 10,
                        border: "1.5px solid rgba(200,146,59,0.45)",
                        backgroundColor: "#fff",
                        fontSize: 16,
                        fontWeight: 700,
                        letterSpacing: "4px",
                        textAlign: "center",
                        boxSizing: "border-box",
                      }}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={twoFaBusy || twoFaOtp.length !== 6}
                    style={{
                      backgroundColor: "#C8923B",
                      color: "#14110F",
                      fontWeight: 700,
                      fontSize: 14,
                      border: "none",
                      borderRadius: 10,
                      padding: "13px",
                      cursor: twoFaBusy ? "wait" : "pointer",
                    }}
                  >
                    {twoFaBusy ? "Đang xác thực..." : "Xác nhận đăng nhập 2FA"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTwoFaEmail("");
                      setTwoFaOtp("");
                      setTwoFaDemoHint("");
                      setError("");
                      setSuccessMsg("");
                    }}
                    style={{
                      background: "none",
                      border: "none",
                      color: "#8A8178",
                      fontSize: 12.5,
                      cursor: "pointer",
                    }}
                  >
                    ← Quay lại nhập mật khẩu
                  </button>
                </form>
              ) : (
                <form onSubmit={handleLogin} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div>
                  <label
                    style={{
                      display: "block",
                      fontFamily: "'Be Vietnam Pro', sans-serif",
                      fontSize: 13,
                      fontWeight: 600,
                      color: "#1F1A17",
                      marginBottom: 6,
                    }}
                  >
                    Email / Tên đăng nhập *
                  </label>
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="khachhang@barberspa.vn | admin@barberspa.vn"
                    style={{
                      width: "100%",
                      padding: "11px 14px",
                      borderRadius: 10,
                      border: "1.5px solid rgba(31,26,23,0.15)",
                      backgroundColor: "#fff",
                      fontFamily: "'Be Vietnam Pro', sans-serif",
                      fontSize: 14,
                      boxSizing: "border-box",
                    }}
                  />
                </div>
                <div>
                  <label
                    style={{
                      display: "block",
                      fontFamily: "'Be Vietnam Pro', sans-serif",
                      fontSize: 13,
                      fontWeight: 600,
                      color: "#1F1A17",
                      marginBottom: 6,
                    }}
                  >
                    Mật khẩu *
                  </label>
                  <input
                    type="password"
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Nhập mật khẩu..."
                    style={{
                      width: "100%",
                      padding: "11px 14px",
                      borderRadius: 10,
                      border: "1.5px solid rgba(31,26,23,0.15)",
                      backgroundColor: "#fff",
                      fontFamily: "'Be Vietnam Pro', sans-serif",
                      fontSize: 14,
                      boxSizing: "border-box",
                    }}
                  />
                </div>
                <button
                  type="submit"
                  style={{
                    marginTop: 6,
                    backgroundColor: "#C8923B",
                    color: "#14110F",
                    fontFamily: "'Be Vietnam Pro', sans-serif",
                    fontWeight: 700,
                    fontSize: 14,
                    border: "none",
                    borderRadius: 10,
                    padding: "13px",
                    cursor: "pointer",
                  }}
                >
                  Đăng nhập
                </button>
                <div style={{ textAlign: "right", marginTop: -4 }}>
                  <button
                    type="button"
                    onClick={() => {
                      setError("");
                      setSuccessMsg("");
                      setDemoOtpHint("");
                      setForgotEmail(loginEmail);
                      setForgotStep(1);
                      setTab("forgot");
                    }}
                    style={{
                      background: "none",
                      border: "none",
                      color: "#9E6E24",
                      fontSize: 12.5,
                      fontWeight: 600,
                      cursor: "pointer",
                      textDecoration: "underline",
                    }}
                  >
                    Quên mật khẩu?
                  </button>
                </div>
              </form>
              )}
            </>
          )}

          {tab === "forgot" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {demoOtpHint && (
                <div
                  style={{
                    backgroundColor: "rgba(200,146,59,0.14)",
                    border: "1px dashed #C8923B",
                    borderRadius: 10,
                    padding: "10px 14px",
                    fontSize: 13,
                    color: "#1F1A17",
                  }}
                >
                  Chế độ Demo (chưa gắn SMTP): Mã OTP của bạn là{" "}
                  <strong style={{ letterSpacing: "2px", color: "#9E6E24" }}>{demoOtpHint}</strong>
                </div>
              )}

              {forgotStep === 1 ? (
                <form onSubmit={handleForgotRequest} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div>
                    <label style={{ display: "block", fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                      Nhập email tài khoản đã đăng ký *
                    </label>
                    <input
                      type="email"
                      required
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder="khachhang@barberspa.vn"
                      style={{
                        width: "100%",
                        padding: "11px 14px",
                        borderRadius: 10,
                        border: "1.5px solid rgba(31,26,23,0.15)",
                        backgroundColor: "#fff",
                        fontSize: 14,
                        boxSizing: "border-box",
                      }}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={forgotBusy}
                    style={{
                      backgroundColor: "#C8923B",
                      color: "#14110F",
                      fontWeight: 700,
                      fontSize: 14,
                      border: "none",
                      borderRadius: 10,
                      padding: "12px",
                      cursor: forgotBusy ? "wait" : "pointer",
                    }}
                  >
                    {forgotBusy ? "Đang gửi mã OTP..." : "Gửi mã OTP (6 chữ số)"}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleResetSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div>
                    <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>
                      Mã OTP (6 chữ số) *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={forgotOtp}
                      onChange={(e) => setForgotOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="Nhập 6 chữ số OTP"
                      style={{
                        width: "100%",
                        padding: "10px 12px",
                        borderRadius: 8,
                        border: "1px solid rgba(31,26,23,0.2)",
                        letterSpacing: "3px",
                        fontWeight: 700,
                        boxSizing: "border-box",
                      }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>
                      Mật khẩu mới (tối thiểu 6 ký tự) *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={forgotNewPw}
                      onChange={(e) => setForgotNewPw(e.target.value)}
                      placeholder="••••••"
                      style={{
                        width: "100%",
                        padding: "10px 12px",
                        borderRadius: 8,
                        border: "1px solid rgba(31,26,23,0.2)",
                        boxSizing: "border-box",
                      }}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={forgotBusy}
                    style={{
                      backgroundColor: "#C8923B",
                      color: "#14110F",
                      fontWeight: 700,
                      fontSize: 14,
                      border: "none",
                      borderRadius: 10,
                      padding: "12px",
                      cursor: forgotBusy ? "wait" : "pointer",
                    }}
                  >
                    {forgotBusy ? "Đang cập nhật..." : "Xác nhận đặt lại mật khẩu"}
                  </button>
                </form>
              )}

              <button
                type="button"
                onClick={() => {
                  setError("");
                  setSuccessMsg("");
                  setTab("login");
                }}
                style={{
                  background: "none",
                  border: "none",
                  color: "#8A8178",
                  fontSize: 12.5,
                  cursor: "pointer",
                }}
              >
                ← Quay lại đăng nhập
              </button>
            </div>
          )}

          {tab === "register" && (
            <form onSubmit={handleRegister} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                    Họ và tên *
                  </label>
                  <input
                    type="text"
                    required
                    value={regForm.name}
                    onChange={(e) => setRegForm({ ...regForm, name: e.target.value })}
                    placeholder="Nguyễn Văn A"
                    style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid rgba(31,26,23,0.2)", boxSizing: "border-box" }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                    Số điện thoại *
                  </label>
                  <input
                    type="tel"
                    required
                    value={regForm.phone}
                    onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })}
                    placeholder="0912345678"
                    style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid rgba(31,26,23,0.2)", boxSizing: "border-box" }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Email *
                </label>
                <input
                  type="email"
                  required
                  value={regForm.email}
                  onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                  placeholder="email@example.com"
                  style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid rgba(31,26,23,0.2)", boxSizing: "border-box" }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Mật khẩu (tối thiểu 6 ký tự) *
                </label>
                <input
                  type="password"
                  required
                  value={regForm.password}
                  onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
                  placeholder="••••••"
                  style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid rgba(31,26,23,0.2)", boxSizing: "border-box" }}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 12 }}>
                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                    Địa chỉ
                  </label>
                  <input
                    type="text"
                    value={regForm.address}
                    onChange={(e) => setRegForm({ ...regForm, address: e.target.value })}
                    placeholder="Số nhà, đường, quận..."
                    style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid rgba(31,26,23,0.2)", boxSizing: "border-box" }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                    Ngày sinh
                  </label>
                  <input
                    type="date"
                    value={regForm.birthDate}
                    onChange={(e) => setRegForm({ ...regForm, birthDate: e.target.value })}
                    style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid rgba(31,26,23,0.2)", boxSizing: "border-box" }}
                  />
                </div>
              </div>

              {/* Server-signed HMAC Captcha */}
              <div
                style={{
                  backgroundColor: "rgba(200,146,59,0.08)",
                  border: "1px solid rgba(200,146,59,0.28)",
                  borderRadius: 10,
                  padding: "10px 12px",
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                }}
              >
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: "#9E6E24", marginBottom: 4 }}>
                    Xác thực chống Bot (Captcha) *
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span
                      style={{
                        backgroundColor: "#14110F",
                        color: "#C8923B",
                        fontWeight: 800,
                        fontSize: 14,
                        padding: "6px 12px",
                        borderRadius: 8,
                        letterSpacing: "1px",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {captchaQuestion || "..."}
                    </span>
                    <input
                      type="text"
                      required
                      value={captchaAnswer}
                      onChange={(e) => setCaptchaAnswer(e.target.value.replace(/[^\d-]/g, ""))}
                      placeholder="Nhập kết quả"
                      style={{
                        flex: 1,
                        padding: "8px 10px",
                        borderRadius: 8,
                        border: "1px solid rgba(31,26,23,0.2)",
                        backgroundColor: "#fff",
                        fontSize: 13.5,
                        boxSizing: "border-box",
                      }}
                    />
                    <button
                      type="button"
                      onClick={loadCaptcha}
                      title="Đổi câu hỏi Captcha khác"
                      aria-label="Làm mới Captcha"
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 8,
                        border: "1px solid rgba(31,26,23,0.18)",
                        backgroundColor: "#fff",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: "pointer",
                        color: "#1F1A17",
                      }}
                    >
                      <RefreshCw size={14} />
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                style={{
                  marginTop: 8,
                  backgroundColor: "#C8923B",
                  color: "#14110F",
                  fontFamily: "'Be Vietnam Pro', sans-serif",
                  fontWeight: 700,
                  fontSize: 14,
                  border: "none",
                  borderRadius: 10,
                  padding: "13px",
                  cursor: "pointer",
                }}
              >
                Tạo tài khoản
              </button>
            </form>
          )}

          {tab === "profile" && currentUser && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {/* Bảo mật 2 lớp (2FA Email OTP) */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  padding: "12px 14px",
                  borderRadius: 12,
                  backgroundColor: currentUser.twoFactorEnabled
                    ? "rgba(110,139,116,0.12)"
                    : "rgba(31,26,23,0.04)",
                  border: `1px solid ${
                    currentUser.twoFactorEnabled ? "rgba(110,139,116,0.45)" : "rgba(31,26,23,0.12)"
                  }`,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <ShieldCheck
                    size={20}
                    color={currentUser.twoFactorEnabled ? "#3F5E46" : "#8A8178"}
                  />
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: "#14110F" }}>
                      Bảo mật 2 lớp (2FA Email OTP)
                    </div>
                    <div style={{ fontSize: 11.5, color: "#6B5E52" }}>
                      {currentUser.twoFactorEnabled
                        ? "Đang bật · Gửi mã OTP 6 số tới email mỗi khi đăng nhập"
                        : "Đang tắt · Bật để bảo vệ tài khoản bằng mã OTP qua Gmail"}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await toggle2FA(!currentUser.twoFactorEnabled);
                    if (res.ok && res.message) setSuccessMsg(res.message);
                  }}
                  style={{
                    backgroundColor: currentUser.twoFactorEnabled ? "#14110F" : "#C8923B",
                    color: currentUser.twoFactorEnabled ? "#F6F1E7" : "#14110F",
                    border: "none",
                    borderRadius: 8,
                    padding: "7px 12px",
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                    whiteSpace: "nowrap",
                  }}
                >
                  {currentUser.twoFactorEnabled ? "Tắt 2FA" : "Bật 2FA"}
                </button>
              </div>
              {currentUser.role === "customer" && (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(3, 1fr)",
                    gap: 8,
                    padding: "12px",
                    borderRadius: 12,
                    backgroundColor: "rgba(200,146,59,0.1)",
                    border: "1px solid rgba(200,146,59,0.25)",
                    textAlign: "center",
                  }}
                >
                  <div>
                    <div style={{ fontSize: 18, fontWeight: 800, color: "#14110F" }}>{completedCount}</div>
                    <div style={{ fontSize: 11, color: "#8A8178" }}>Lượt đã cắt</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 18, fontWeight: 800, color: "#C8923B" }}>{loyaltyPoints}</div>
                    <div style={{ fontSize: 11, color: "#8A8178" }}>Điểm thưởng</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: "#14110F", marginTop: 4 }}>{memberTier}</div>
                    <div style={{ fontSize: 11, color: "#8A8178" }}>Hạng thẻ</div>
                  </div>
                </div>
              )}

              <form onSubmit={handleProfileSave} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                    Họ và tên
                  </label>
                  <input
                    type="text"
                    value={profileForm.name}
                    onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                    style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid rgba(31,26,23,0.2)", boxSizing: "border-box" }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                    Số điện thoại
                  </label>
                  <input
                    type="tel"
                    value={profileForm.phone}
                    onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                    style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid rgba(31,26,23,0.2)", boxSizing: "border-box" }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                    Địa chỉ
                  </label>
                  <input
                    type="text"
                    value={profileForm.address}
                    onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                    style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid rgba(31,26,23,0.2)", boxSizing: "border-box" }}
                  />
                </div>
                <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
                  <button
                    type="submit"
                    style={{
                      flex: 1,
                      backgroundColor: "#C8923B",
                      color: "#14110F",
                      fontWeight: 700,
                      fontSize: 14,
                      border: "none",
                      borderRadius: 10,
                      padding: "12px",
                      cursor: "pointer",
                    }}
                  >
                    Lưu thay đổi
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      logout();
                      setAuthModalOpen(false);
                    }}
                    style={{
                      backgroundColor: "rgba(181,72,58,0.12)",
                      color: "#B5483A",
                      fontWeight: 700,
                      fontSize: 14,
                      border: "1px solid rgba(181,72,58,0.3)",
                      borderRadius: 10,
                      padding: "12px 18px",
                      cursor: "pointer",
                    }}
                  >
                    Đăng xuất
                  </button>
                </div>
              </form>

              <form
                onSubmit={handlePasswordChange}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                  paddingTop: 14,
                  borderTop: "1px solid rgba(31,26,23,0.1)",
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 700, color: "#14110F" }}>Đổi mật khẩu</div>
                <input
                  type="password"
                  required
                  placeholder="Mật khẩu hiện tại"
                  value={pwForm.currentPassword}
                  onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
                  style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: "1px solid rgba(31,26,23,0.2)", boxSizing: "border-box" }}
                />
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Mật khẩu mới (≥ 6 ký tự)"
                    value={pwForm.newPassword}
                    onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                    style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: "1px solid rgba(31,26,23,0.2)", boxSizing: "border-box" }}
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Nhập lại mật khẩu mới"
                    value={pwForm.confirmPassword}
                    onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
                    style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: "1px solid rgba(31,26,23,0.2)", boxSizing: "border-box" }}
                  />
                </div>
                <button
                  type="submit"
                  style={{
                    backgroundColor: "#14110F",
                    color: "#F6F1E7",
                    fontWeight: 700,
                    fontSize: 13,
                    border: "none",
                    borderRadius: 10,
                    padding: "10px",
                    cursor: "pointer",
                  }}
                >
                  Cập nhật mật khẩu
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

