import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { api, getAuthToken, setAuthToken } from "../lib/api";

export type UserRole = "customer" | "admin";

export interface UserDoc {
  _id?: string;
  id: number;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  salonId?: number;
  address?: string;
  birthDate?: string;
  title?: string;
  status: "active" | "locked";
  twoFactorEnabled?: boolean;
}

export interface CategoryDoc {
  _id?: string;
  id: string;
  name: string;
  description: string;
}

export interface SalonDoc {
  _id?: string;
  id: number;
  name: string;
  district: string;
  address: string;
  phone: string;
  description: string;
  rating: number;
  reviews: number;
  priceFrom: number;
  tags: string[];
  verified: boolean;
  open: boolean;
  status: "active" | "hidden";
  openHours: string;
  photo: string;
  booked: number;
  ownerId: number;
}

export interface ServiceDoc {
  _id?: string;
  id: string;
  salonId: number;
  categoryId: string;
  name: string;
  desc: string;
  price: number;
  duration: number;
  active: boolean;
}

export interface BarberDoc {
  _id?: string;
  id: string;
  salonId: number;
  name: string;
  shortName: string;
  title: string;
  salon: string;
  rating: number;
  reviews: number;
  specialties: string[];
  photo: string;
  verified: boolean;
  workStart: string;
  workEnd: string;
  daysOff: string[];
  active: boolean;
}

export type BookingStatus = "pending" | "confirmed" | "completed" | "cancelled";
export type PaymentStatus = "unpaid" | "paid" | "refund_requested" | "refunded";

export interface BookingDoc {
  _id?: string;
  id: string;
  customerId: number;
  customerName: string;
  customerPhone: string;
  salonId: number;
  salonName: string;
  serviceIds: string[];
  serviceNames: string;
  barberId: string;
  barberName: string;
  date: string;
  time: string;
  totalDuration: number;
  totalPrice: number;
  voucherCode?: string;
  discountAmount?: number;
  paymentMethod: "counter" | "vnpay";
  paymentStatus: PaymentStatus;
  status: BookingStatus;
  note: string;
  reviewed: boolean;
  checkedInAt?: string;
  createdAt: string;
}

export interface PaymentDoc {
  _id?: string;
  id: string;
  bookingId: string;
  customerId: number;
  amount: number;
  method: "counter" | "vnpay";
  vnpTxnRef: string;
  vnpSignature: string;
  status: "pending" | "paid" | "refund_requested" | "refunded" | "failed";
  paidAt?: string;
}

export interface ReviewDoc {
  _id?: string;
  id: string;
  bookingId: string;
  customerId: number;
  name: string;
  date: string;
  createdAt: string;
  rating: number;
  text: string;
  photoUrl?: string;
  service: string;
  barberId?: string;
  barber: string;
  avatar: string;
  salonId: number;
  salon: string;
  ownerReply: string;
  reported: boolean;
  reportReason: string;
  hidden: boolean;
}

export interface ToastItem {
  id: string;
  type: "success" | "error" | "info";
  message: string;
}

export interface VoucherDoc {
  code: string;
  title: string;
  discountType: "percent" | "fixed";
  discountValue: number;
  maxDiscount: number;
  minOrder: number;
  maxUses: number;
  usedCount: number;
  expiresAt: string;
  salonId: number | null;
  active: boolean;
}

export interface NotificationDoc {
  id: string;
  userId: number;
  title: string;
  message: string;
  type: "booking" | "payment" | "system";
  read: boolean;
  createdAt: string;
}

interface AppContextType {
  currentUser: UserDoc | null;
  users: UserDoc[];
  categories: CategoryDoc[];
  salons: SalonDoc[];
  services: ServiceDoc[];
  barbers: BarberDoc[];
  bookings: BookingDoc[];
  payments: PaymentDoc[];
  reviews: ReviewDoc[];
  vouchers: VoucherDoc[];
  notifications: NotificationDoc[];
  unreadNotificationCount: number;
  refreshNotifications: () => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;

  // Search & Booking selection state
  searchKeyword: string;
  setSearchKeyword: (v: string) => void;
  selectedDistrictFilter: string;
  setSelectedDistrictFilter: (v: string) => void;
  selectedServiceFilter: string;
  setSelectedServiceFilter: (v: string) => void;
  selectedSalonIdForBooking: number;
  setSelectedSalonIdForBooking: (id: number) => void;
  preselectedServiceId: string | null;
  setPreselectedServiceId: (id: string | null) => void;
  preselectedBarberId: string | null;
  setPreselectedBarberId: (id: string | null) => void;

  // Modals & Active View
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  authModalInitialTab: "login" | "register" | "profile";
  openAuthModal: (tab?: "login" | "register" | "profile") => void;
  myBookingsOpen: boolean;
  setMyBookingsOpen: (open: boolean) => void;
  detailSalon: SalonDoc | null;
  setDetailSalon: (salon: SalonDoc | null) => void;
  activeView: "landing" | "admin";
  setActiveView: (v: "landing" | "admin") => void;

  // Global Toast Notifications
  toasts: ToastItem[];
  showToast: (type: ToastItem["type"], message: string) => void;
  dismissToast: (id: string) => void;

  // Auth Actions
  login: (
    email: string,
    password: string
  ) => Promise<{
    ok: boolean;
    error?: string;
    requires2FA?: boolean;
    email?: string;
    message?: string;
    demoOtp?: string;
  }>;
  verify2FA: (email: string, otp: string) => Promise<{ ok: boolean; error?: string }>;
  toggle2FA: (enabled: boolean) => Promise<{ ok: boolean; error?: string; message?: string }>;
  register: (payload: {
    name: string;
    email: string;
    phone: string;
    password: string;
    role?: "customer";
    address?: string;
    birthDate?: string;
    captchaToken?: string;
    captchaAnswer?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  updateProfile: (payload: { name: string; phone: string; address: string; birthDate: string }) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;

  // Booking & Payment Actions
  createBooking: (payload: {
    salonId: number;
    serviceIds: string[];
    barberId: string;
    date: string;
    time: string;
    customerName: string;
    customerPhone: string;
    note: string;
    paymentMethod: "counter" | "vnpay";
    voucherCode?: string;
  }) => Promise<{ ok: boolean; error?: string; booking?: BookingDoc; redirecting?: boolean }>;
  cancelBooking: (bookingId: string) => Promise<{ ok: boolean; message: string }>;
  rescheduleBooking: (bookingId: string, newDate: string, newTime: string) => Promise<{ ok: boolean; error?: string }>;
  updateBookingStatus: (bookingId: string, status: BookingStatus) => Promise<void>;
  checkInBooking: (bookingId: string) => Promise<{ ok: boolean; message: string }>;
  payWithVnpaySandbox: (
    bookingId: string
  ) => Promise<{ ok: boolean; txnRef: string; signature: string; redirecting?: boolean; error?: string }>;
  requestRefund: (bookingId: string) => Promise<{ ok: boolean; message: string }>;

  // Review Actions
  submitReview: (payload: {
    bookingId: string;
    rating: number;
    text: string;
    photoUrl?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  editReview: (reviewId: string, rating: number, text: string) => Promise<{ ok: boolean; error?: string }>;
  reportReview: (reviewId: string, reason: string) => Promise<{ ok: boolean; error?: string }>;
  replyToReview: (reviewId: string, replyText: string) => Promise<{ ok: boolean; error?: string }>;

  // Owner Actions
  updateSalonInfo: (salonId: number, updates: Partial<SalonDoc>) => Promise<{ ok: boolean; error?: string }>;
  saveService: (
    service: Partial<ServiceDoc> & { name: string; price: number; duration: number; salonId: number }
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteService: (serviceId: string) => Promise<{ ok: boolean; error?: string }>;
  saveBarber: (barber: Partial<BarberDoc> & { name: string; salonId: number }) => Promise<{ ok: boolean; error?: string }>;
  deleteBarber: (barberId: string) => Promise<{ ok: boolean; error?: string }>;

  // Voucher Actions
  createVoucher: (payload: {
    code: string;
    title?: string;
    discountType: "percent" | "fixed";
    discountValue: number;
    maxDiscount?: number;
    minOrder?: number;
    maxUses?: number;
    expiresAt: string;
    salonId?: number | null;
  }) => Promise<{ ok: boolean; error?: string }>;
  deleteVoucher: (code: string) => Promise<{ ok: boolean; error?: string }>;

  // Admin Actions
  toggleUserLock: (targetUserId: number) => Promise<{ ok: boolean; error?: string }>;
  toggleSalonStatus: (salonId: number, field: "verified" | "status") => Promise<{ ok: boolean; error?: string }>;
  addCategory: (name: string, description: string) => Promise<{ ok: boolean; error?: string }>;
  updateCategory: (id: string, name: string, description: string) => Promise<{ ok: boolean; error?: string }>;
  deleteCategory: (categoryId: string) => Promise<{ ok: boolean; error?: string }>;
  moderateReview: (reviewId: string, action: "keep" | "hide" | "delete") => Promise<{ ok: boolean; error?: string }>;
  processRefundAdmin: (bookingId: string, approve: boolean) => Promise<{ ok: boolean; error?: string }>;
}

const AppContext = createContext<AppContextType | null>(null);

function viewFromPathname(pathname: string): "landing" | "admin" {
  if (pathname.startsWith("/admin") || pathname.startsWith("/owner")) return "admin";
  return "landing";
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = useState<UserDoc | null>(null);
  const [users, setUsers] = useState<UserDoc[]>([]);
  const [categories, setCategories] = useState<CategoryDoc[]>([]);
  const [salons, setSalons] = useState<SalonDoc[]>([]);
  const [services, setServices] = useState<ServiceDoc[]>([]);
  const [barbers, setBarbers] = useState<BarberDoc[]>([]);
  const [bookings, setBookings] = useState<BookingDoc[]>([]);
  const [payments, setPayments] = useState<PaymentDoc[]>([]);
  const [reviews, setReviews] = useState<ReviewDoc[]>([]);
  const [vouchers, setVouchers] = useState<VoucherDoc[]>([]);
  const [notifications, setNotifications] = useState<NotificationDoc[]>([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);

  // Filters & Selections
  const [searchKeyword, setSearchKeyword] = useState("");
  const [selectedDistrictFilter, setSelectedDistrictFilter] = useState("Tất cả");
  const [selectedServiceFilter, setSelectedServiceFilter] = useState("Tất cả dịch vụ");
  const [selectedSalonIdForBooking, setSelectedSalonIdForBooking] = useState<number>(1);
  const [preselectedServiceId, setPreselectedServiceId] = useState<string | null>(null);
  const [preselectedBarberId, setPreselectedBarberId] = useState<string | null>(null);

  // Modals & Navigation View
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalInitialTab, setAuthModalInitialTab] = useState<"login" | "register" | "profile">("login");
  const [myBookingsOpen, setMyBookingsOpen] = useState(false);
  const [detailSalon, setDetailSalonState] = useState<SalonDoc | null>(null);
  const [activeView, setActiveViewState] = useState<"landing" | "admin">(() =>
    typeof window !== "undefined" ? viewFromPathname(window.location.pathname) : "landing"
  );
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const setActiveView = useCallback((v: "landing" | "admin") => {
    setActiveViewState(v);
    if (typeof window !== "undefined") {
      const targetPath = v === "admin" ? "/admin" : "/";
      if (window.location.pathname !== targetPath) {
        window.history.pushState({}, "", targetPath);
      }
    }
  }, []);

  const setDetailSalon = useCallback((salon: SalonDoc | null) => {
    setDetailSalonState(salon);
    if (typeof window !== "undefined") {
      if (salon) {
        const targetPath = `/salons/${salon.id}`;
        if (window.location.pathname !== targetPath) {
          window.history.pushState({}, "", targetPath);
        }
      } else if (window.location.pathname.startsWith("/salons/")) {
        window.history.pushState({}, "", "/");
      }
    }
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((type: ToastItem["type"], message: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  }, []);

  const loadPublicData = useCallback(async () => {
    try {
      const [salonsRes, servicesRes, barbersRes, categoriesRes, reviewsRes, vouchersRes] = await Promise.all([
        api.getSalons(),
        api.getServices(),
        api.getBarbers(),
        api.getCategories(),
        api.getReviews(),
        api.getVouchers().catch(() => ({ vouchers: [] })),
      ]);
      setSalons(salonsRes.salons || []);
      setServices(servicesRes.services || []);
      setBarbers(barbersRes.barbers || []);
      setCategories(categoriesRes.categories || []);
      setReviews(reviewsRes.reviews || []);
      setVouchers(vouchersRes.vouchers || []);
    } catch {
      // Backend may be starting up
    }
  }, []);

  const refreshNotifications = useCallback(async () => {
    try {
      const res = await api.getNotifications();
      setNotifications(res.notifications || []);
      setUnreadNotificationCount(res.unreadCount || 0);
    } catch {
      // ignore
    }
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    try {
      await api.markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnreadNotificationCount(0);
    } catch {
      // ignore
    }
  }, []);

  const markNotificationRead = useCallback(async (id: string) => {
    try {
      await api.markNotificationRead(id);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      setUnreadNotificationCount((c) => Math.max(0, c - 1));
    } catch {
      // ignore
    }
  }, []);

  const loadPrivateData = useCallback(async (user: UserDoc | null) => {
    if (!user) {
      setBookings([]);
      setPayments([]);
      setUsers([]);
      setNotifications([]);
      setUnreadNotificationCount(0);
      return;
    }
    try {
      const [bookingsRes, paymentsRes, notiRes] = await Promise.all([
        api.getMyBookings(),
        api.getPayments(),
        api.getNotifications().catch(() => ({ notifications: [], unreadCount: 0 })),
      ]);
      setBookings(bookingsRes.bookings || []);
      setPayments(paymentsRes.payments || []);
      setNotifications(notiRes.notifications || []);
      setUnreadNotificationCount(notiRes.unreadCount || 0);

      if (user.role === "admin") {
        const [usersRes, salonsRes, servicesRes, barbersRes, reviewsRes, vouchersRes] = await Promise.all([
          api.getUsers(),
          api.getSalons(),
          api.getServices(),
          api.getBarbers(),
          api.getReviews(),
          api.getVouchers(true).catch(() => ({ vouchers: [] })),
        ]);
        setUsers(usersRes.users || []);
        setSalons(salonsRes.salons || []);
        setServices(servicesRes.services || []);
        setBarbers(barbersRes.barbers || []);
        setReviews(reviewsRes.reviews || []);
        setVouchers(vouchersRes.vouchers || []);
      }
    } catch {
      // Token expired or unauthorized
    }
  }, []);

  // Đồng bộ nút Back/Forward của trình duyệt và đường dẫn /salons/:id
  useEffect(() => {
    const syncFromUrl = () => {
      const p = window.location.pathname;
      const nextView = viewFromPathname(p);
      setActiveViewState(nextView);
      const m = p.match(/^\/salons\/(\d+)/);
      if (m) {
        const found = salons.find((s) => s.id === Number(m[1])) || null;
        setDetailSalonState(found);
      } else {
        setDetailSalonState(null);
      }
    };
    window.addEventListener("popstate", syncFromUrl);
    if (salons.length > 0 && window.location.pathname.startsWith("/salons/")) {
      syncFromUrl();
    }
    return () => window.removeEventListener("popstate", syncFromUrl);
  }, [salons]);

  // Kết nối WebSocket thời gian thực (/ws) để nhận thông báo chuông & cập nhật lịch hẹn tức thì
  useEffect(() => {
    if (typeof window === "undefined" || typeof WebSocket === "undefined") return;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let disposed = false;

    const connectWs = () => {
      if (disposed) return;
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const token = getAuthToken();
      const wsUrl = `${proto}//${window.location.host}/ws${token ? `?token=${encodeURIComponent(token)}` : ""}`;
      try {
        ws = new WebSocket(wsUrl);
        ws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(evt.data);
            if (msg.event === "notification:new" && msg.payload?.notification) {
              const noti = msg.payload.notification as NotificationDoc;
              setNotifications((prev) =>
                prev.some((n) => n.id === noti.id) ? prev : [noti, ...prev].slice(0, 20)
              );
              setUnreadNotificationCount((c) => c + 1);
              showToast("info", `${noti.title}: ${noti.message}`);
            } else if (msg.event === "booking:updated" && msg.payload?.booking) {
              const bk = msg.payload.booking as BookingDoc;
              setBookings((prev) =>
                prev.some((b) => b.id === bk.id)
                  ? prev.map((b) => (b.id === bk.id ? bk : b))
                  : [bk, ...prev]
              );
            } else if (msg.event === "slot:changed") {
              window.dispatchEvent(new CustomEvent("barber:slot-changed", { detail: msg.payload }));
            }
          } catch {
            // Bỏ qua frame không hợp lệ
          }
        };
        ws.onclose = () => {
          if (!disposed) {
            reconnectTimer = window.setTimeout(connectWs, 4000);
          }
        };
      } catch {
        // Ignore WS connection errors in unsupported environments
      }
    };

    connectWs();
    return () => {
      disposed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (ws && ws.readyState <= WebSocket.OPEN) ws.close();
    };
  }, [currentUser?.id, showToast]);

  // Initial load: public catalog + xử lý VNPay redirect callback + restore session via JWT
  useEffect(() => {
    loadPublicData();

    if (typeof window !== "undefined" && window.location.search) {
      const qs = new URLSearchParams(window.location.search);
      const paymentResult = qs.get("payment");
      const cbBookingId = qs.get("bookingId");
      if (paymentResult) {
        if (paymentResult === "success" || paymentResult === "paid") {
          showToast(
            "success",
            `Thanh toán VNPay thành công${cbBookingId ? ` cho lịch ${cbBookingId}` : ""}!`
          );
          setMyBookingsOpen(true);
        } else if (paymentResult === "failed") {
          showToast("error", "Giao dịch thanh toán VNPay không thành công hoặc đã bị hủy.");
        } else {
          showToast("error", `Không thể xác thực kết quả thanh toán VNPay (${paymentResult}).`);
        }
        window.history.replaceState({}, "", window.location.pathname);
      }
    }

    const token = getAuthToken();
    if (token) {
      api
        .me()
        .then(({ user }) => {
          setCurrentUser(user);
          const wanted = viewFromPathname(window.location.pathname);
          if (wanted === "admin" && user.role !== "admin") {
            setActiveView("landing");
          }
          loadPrivateData(user);
        })
        .catch(() => {
          setAuthToken(null);
          setCurrentUser(null);
          if (viewFromPathname(window.location.pathname) !== "landing") {
            setActiveView("landing");
          }
        });
    } else if (typeof window !== "undefined" && viewFromPathname(window.location.pathname) !== "landing") {
      setActiveView("landing");
    }
  }, [loadPublicData, loadPrivateData, setActiveView, showToast]);

  const openAuthModal = (tab: "login" | "register" | "profile" = "login") => {
    setAuthModalInitialTab(tab);
    setAuthModalOpen(true);
  };

  const applyLoggedInUser = async (user: UserDoc, token: string) => {
    setAuthToken(token);
    setCurrentUser(user);
    if (user.role === "admin") setActiveView("admin");
    else setActiveView("landing");
    await loadPrivateData(user);
  };

  const login: AppContextType["login"] = async (email, password) => {
    try {
      const res = await api.login(email, password);
      if (res.requires2FA) {
        return {
          ok: true,
          requires2FA: true,
          email: res.email || email,
          message: res.message,
          demoOtp: res.demoOtp,
        };
      }
      await applyLoggedInUser(res.user, res.token!);
      showToast("success", `Chào mừng ${res.user.name} đã đăng nhập!`);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || "Đăng nhập thất bại." };
    }
  };

  const verify2FA: AppContextType["verify2FA"] = async (email, otp) => {
    try {
      const { user, token } = await api.verify2FA(email, otp);
      await applyLoggedInUser(user, token);
      showToast("success", `Xác thực 2FA thành công! Chào mừng ${user.name}!`);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || "Xác thực OTP 2FA thất bại." };
    }
  };

  const toggle2FA: AppContextType["toggle2FA"] = async (enabled) => {
    try {
      const { user, message } = await api.toggle2FA(enabled);
      setCurrentUser(user);
      showToast("success", message);
      return { ok: true, message };
    } catch (err: any) {
      const msg = err?.message || "Không thể cập nhật 2FA.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  const register: AppContextType["register"] = async (payload) => {
    try {
      const { user, token } = await api.register(payload);
      await applyLoggedInUser(user, token);
      await loadPublicData();
      showToast("success", "Đăng ký tài khoản mới thành công!");
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || "Đăng ký thất bại." };
    }
  };

  const updateProfile: AppContextType["updateProfile"] = async (payload) => {
    try {
      const { user } = await api.updateProfile(payload);
      setCurrentUser(user);
      showToast("success", "Đã cập nhật hồ sơ cá nhân.");
    } catch (err: any) {
      showToast("error", err?.message || "Cập nhật hồ sơ thất bại.");
    }
  };

  const changePassword: AppContextType["changePassword"] = async (currentPassword, newPassword) => {
    try {
      await api.changePassword(currentPassword, newPassword);
      showToast("success", "Đổi mật khẩu thành công!");
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || "Đổi mật khẩu thất bại.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  const logout = () => {
    api.logout().catch(() => {});
    setAuthToken(null);
    setCurrentUser(null);
    setBookings([]);
    setPayments([]);
    setUsers([]);
    setActiveView("landing");
    showToast("info", "Bạn đã đăng xuất khỏi hệ thống.");
  };

  const createBooking: AppContextType["createBooking"] = async (payload) => {
    if (!currentUser) {
      openAuthModal("login");
      showToast("info", "Vui lòng đăng nhập để hoàn tất đặt lịch.");
      return { ok: false, error: "Vui lòng đăng nhập để đặt lịch hẹn." };
    }
    try {
      const { booking } = await api.createBooking(payload);
      let finalBooking = booking;

      // Nếu khách chọn thanh toán VNPay: ở chế độ demo (VNP_SIMULATE=true) gọi callback mô phỏng;
      // ở môi trường thật (production) chuyển hướng cùng tab sang cổng VNPay chính thức
      if (payload.paymentMethod === "vnpay") {
        const payInit = await api.createVnpayPayment(booking.id);
        if (payInit.simulateReturnUrl) {
          const verified = await api.verifyVnpayReturn(payInit.simulateReturnUrl);
          if (verified.booking) finalBooking = verified.booking;
          if (verified.payment) setPayments((prev) => [verified.payment, ...prev]);
        } else if (payInit.paymentUrl) {
          setBookings((prev) => [finalBooking, ...prev]);
          window.location.assign(payInit.paymentUrl);
          return { ok: true, booking: finalBooking, redirecting: true };
        }
      }

      setBookings((prev) => [finalBooking, ...prev]);
      refreshNotifications();
      showToast("success", `Đặt lịch thành công! Mã lịch hẹn: ${finalBooking.id}`);
      return { ok: true, booking: finalBooking };
    } catch (err: any) {
      const msg = err?.message || "Không thể tạo lịch hẹn.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  const cancelBooking: AppContextType["cancelBooking"] = async (bookingId) => {
    try {
      const { booking } = await api.cancelBooking(bookingId);
      setBookings((prev) => prev.map((b) => (b.id === bookingId ? booking : b)));
      showToast("success", `Đã hủy lịch hẹn ${bookingId}.`);
      return { ok: true, message: "Đã hủy lịch hẹn thành công." };
    } catch (err: any) {
      const msg = err?.message || "Không thể hủy lịch hẹn.";
      showToast("error", msg);
      return { ok: false, message: msg };
    }
  };

  const rescheduleBooking: AppContextType["rescheduleBooking"] = async (bookingId, newDate, newTime) => {
    try {
      const { booking } = await api.rescheduleBooking(bookingId, newDate, newTime);
      setBookings((prev) => prev.map((b) => (b.id === bookingId ? booking : b)));
      showToast("success", `Đã đổi lịch ${bookingId} sang ${newTime} ngày ${newDate}.`);
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || "Không thể đổi lịch hẹn.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  const updateBookingStatus: AppContextType["updateBookingStatus"] = async (bookingId, status) => {
    try {
      const { booking } = await api.updateBookingStatus(bookingId, status);
      setBookings((prev) => prev.map((b) => (b.id === bookingId ? booking : b)));
      showToast("success", `Đã cập nhật lịch ${bookingId} sang trạng thái "${status}".`);
    } catch (err: any) {
      showToast("error", err?.message || "Không thể cập nhật trạng thái lịch hẹn.");
    }
  };

  const payWithVnpaySandbox: AppContextType["payWithVnpaySandbox"] = async (bookingId) => {
    try {
      const { paymentUrl, simulateReturnUrl, payment } = await api.createVnpayPayment(bookingId);
      if (!simulateReturnUrl) {
        window.location.assign(paymentUrl);
        return {
          ok: true,
          txnRef: payment.vnpTxnRef,
          signature: "ĐANG CHUYỂN HƯỚNG VNPAY",
          redirecting: true,
        };
      }
      const verified = await api.verifyVnpayReturn(simulateReturnUrl);
      if (verified.booking) {
        setBookings((prev) => prev.map((b) => (b.id === bookingId ? verified.booking : b)));
      }
      if (verified.payment) {
        setPayments((prev) => [verified.payment, ...prev.filter((p) => p.id !== verified.payment.id)]);
      }
      return {
        ok: true,
        txnRef: payment.vnpTxnRef,
        signature: String(payment.vnpSignature).slice(0, 24).toUpperCase(),
      };
    } catch (err: any) {
      return { ok: false, txnRef: "", signature: "", error: err?.message || "Thanh toán VNPay thất bại." };
    }
  };

  const requestRefund: AppContextType["requestRefund"] = async (bookingId) => {
    try {
      const { booking, payment } = await api.requestRefund(bookingId);
      setBookings((prev) => prev.map((b) => (b.id === bookingId ? booking : b)));
      if (payment) {
        setPayments((prev) => prev.map((p) => (p.bookingId === bookingId ? payment : p)));
      }
      return { ok: true, message: "Đã gửi yêu cầu hoàn tiền VNPay. Quản trị viên sẽ xét duyệt." };
    } catch (err: any) {
      return { ok: false, message: err?.message || "Không thể gửi yêu cầu hoàn tiền." };
    }
  };

  const submitReview: AppContextType["submitReview"] = async (payload) => {
    try {
      const { review } = await api.createReview(payload);
      setReviews((prev) => [review, ...prev]);
      setBookings((prev) =>
        prev.map((b) => (b.id === payload.bookingId ? { ...b, reviewed: true } : b))
      );
      await loadPublicData(); // Refresh recalculated salon/barber ratings from server
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || "Gửi đánh giá thất bại." };
    }
  };

  const editReview: AppContextType["editReview"] = async (reviewId, rating, text) => {
    try {
      const { review } = await api.updateReview(reviewId, { rating, text });
      setReviews((prev) => prev.map((r) => (r.id === reviewId ? review : r)));
      await loadPublicData();
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || "Cập nhật đánh giá thất bại." };
    }
  };

  const reportReview: AppContextType["reportReview"] = async (reviewId, reason) => {
    try {
      const { review } = await api.reportReview(reviewId, reason);
      setReviews((prev) => prev.map((r) => (r.id === reviewId ? review : r)));
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || "Không thể gửi báo cáo đánh giá.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  const replyToReview: AppContextType["replyToReview"] = async (reviewId, replyText) => {
    try {
      const { review } = await api.replyReview(reviewId, replyText);
      setReviews((prev) => prev.map((r) => (r.id === reviewId ? review : r)));
      showToast("success", "Đã đăng phản hồi đánh giá.");
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || "Không thể gửi phản hồi.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  const updateSalonInfo: AppContextType["updateSalonInfo"] = async (salonId, updates) => {
    try {
      const { salon } = await api.updateSalon(salonId, updates);
      setSalons((prev) => prev.map((s) => (s.id === salonId ? salon : s)));
      showToast("success", "Đã lưu thông tin cơ sở Salon.");
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || "Cập nhật thông tin Salon thất bại.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  const checkInBooking: AppContextType["checkInBooking"] = async (bookingId) => {
    try {
      const { booking, alreadyCheckedIn } = await api.checkInBooking(bookingId);
      setBookings((prev) => prev.map((b) => (b.id === booking.id ? booking : b)));
      const msg = alreadyCheckedIn
        ? `Lịch hẹn ${booking.id} đã check-in trước đó.`
        : `Check-in thành công cho khách ${booking.customerName} (${booking.id})!`;
      showToast(alreadyCheckedIn ? "info" : "success", msg);
      return { ok: true, message: msg };
    } catch (err: any) {
      const msg = err?.message || "Check-in thất bại.";
      showToast("error", msg);
      return { ok: false, message: msg };
    }
  };

  const saveService: AppContextType["saveService"] = async (svc) => {
    try {
      if (svc.id && services.some((s) => s.id === svc.id)) {
        const { service } = await api.updateService(svc.id, svc);
        setServices((prev) => prev.map((s) => (s.id === service.id ? service : s)));
      } else {
        const { service } = await api.createService({
          ...svc,
          categoryId: svc.categoryId || "cat-1",
        });
        setServices((prev) => [...prev, service]);
      }
      await loadPublicData();
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || "Không thể lưu dịch vụ.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  const deleteService: AppContextType["deleteService"] = async (serviceId) => {
    try {
      await api.deleteService(serviceId);
      setServices((prev) => prev.filter((s) => s.id !== serviceId));
      await loadPublicData();
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || "Không thể xóa dịch vụ.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  const saveBarber: AppContextType["saveBarber"] = async (barberInput) => {
    try {
      if (barberInput.id && barbers.some((b) => b.id === barberInput.id)) {
        const { barber } = await api.updateBarber(barberInput.id, barberInput);
        setBarbers((prev) => prev.map((b) => (b.id === barber.id ? barber : b)));
      } else {
        const { barber } = await api.createBarber(barberInput);
        setBarbers((prev) => [...prev, barber]);
      }
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || "Không thể lưu thông tin nhân viên.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  const deleteBarber: AppContextType["deleteBarber"] = async (barberId) => {
    try {
      await api.deleteBarber(barberId);
      setBarbers((prev) => prev.filter((b) => b.id !== barberId));
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || "Không thể xóa nhân viên.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  const createVoucher: AppContextType["createVoucher"] = async (payload) => {
    try {
      const { voucher } = await api.createVoucher(payload);
      setVouchers((prev) => [voucher, ...prev.filter((v) => v.code !== voucher.code)]);
      showToast("success", `Đã tạo mã giảm giá ${voucher.code}.`);
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || "Không thể tạo mã giảm giá.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  const deleteVoucher: AppContextType["deleteVoucher"] = async (code) => {
    try {
      await api.deleteVoucher(code);
      setVouchers((prev) => prev.filter((v) => v.code !== code));
      showToast("success", `Đã xóa mã giảm giá ${code}.`);
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || "Không thể xóa mã giảm giá.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  const toggleUserLock: AppContextType["toggleUserLock"] = async (targetUserId) => {
    const target = users.find((u) => u.id === targetUserId);
    const nextLocked = target ? target.status === "active" : true;
    try {
      const { user } = await api.lockUser(targetUserId, nextLocked);
      setUsers((prev) => prev.map((u) => (u.id === targetUserId ? user : u)));
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || "Không thể thay đổi trạng thái tài khoản.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  const toggleSalonStatus: AppContextType["toggleSalonStatus"] = async (salonId, field) => {
    const target = salons.find((s) => s.id === salonId);
    if (!target) return { ok: false, error: "Không tìm thấy salon." };
    const payload =
      field === "verified"
        ? { verified: !target.verified }
        : { status: target.status === "active" ? ("hidden" as const) : ("active" as const) };
    try {
      const { salon } = await api.manageSalon(salonId, payload);
      setSalons((prev) => prev.map((s) => (s.id === salonId ? salon : s)));
      showToast("success", `Đã cập nhật trạng thái của ${salon.name}.`);
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || "Không thể cập nhật trạng thái salon.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  const addCategory: AppContextType["addCategory"] = async (name, description) => {
    if (!name.trim()) return { ok: false, error: "Vui lòng nhập tên danh mục." };
    try {
      const { category } = await api.createCategory(name.trim(), description.trim());
      setCategories((prev) => [...prev, category]);
      showToast("success", "Đã thêm danh mục mới.");
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || "Không thể thêm danh mục.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  const updateCategory: AppContextType["updateCategory"] = async (id, name, description) => {
    try {
      const { category } = await api.updateCategory(id, name.trim(), description.trim());
      setCategories((prev) => prev.map((c) => (c.id === id ? category : c)));
      showToast("success", "Đã cập nhật danh mục.");
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || "Không thể cập nhật danh mục.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  const deleteCategory: AppContextType["deleteCategory"] = async (categoryId) => {
    try {
      await api.deleteCategory(categoryId);
      setCategories((prev) => prev.filter((c) => c.id !== categoryId));
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || "Không thể xóa danh mục.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  const moderateReview: AppContextType["moderateReview"] = async (reviewId, action) => {
    try {
      const res = await api.moderateReview(reviewId, action);
      if (action === "delete") {
        setReviews((prev) => prev.filter((r) => r.id !== reviewId));
      } else if (res.review) {
        setReviews((prev) => prev.map((r) => (r.id === reviewId ? res.review : r)));
      }
      if (currentUser?.role === "admin") {
        const [salonsRes, reviewsRes] = await Promise.all([api.getSalons(), api.getReviews()]);
        setSalons(salonsRes.salons || []);
        setReviews(reviewsRes.reviews || []);
      } else {
        await loadPublicData();
      }
      showToast("success", "Đã cập nhật kiểm duyệt đánh giá.");
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || "Không thể kiểm duyệt đánh giá.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  const processRefundAdmin: AppContextType["processRefundAdmin"] = async (bookingId, approve) => {
    try {
      const { booking, payment } = await api.processRefundAdmin(
        bookingId,
        approve ? "approve" : "reject"
      );
      setBookings((prev) => prev.map((b) => (b.id === bookingId ? booking : b)));
      if (payment) {
        setPayments((prev) => prev.map((p) => (p.bookingId === bookingId ? payment : p)));
      }
      showToast("success", approve ? `Đã duyệt hoàn tiền cho lịch ${bookingId}.` : `Đã từ chối hoàn tiền lịch ${bookingId}.`);
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || "Không thể xử lý yêu cầu hoàn tiền.";
      showToast("error", msg);
      return { ok: false, error: msg };
    }
  };

  return (
    <AppContext.Provider
      value={{
        currentUser,
        users,
        categories,
        salons,
        services,
        barbers,
        bookings,
        payments,
        reviews,
        vouchers,
        notifications,
        unreadNotificationCount,
        refreshNotifications,
        markAllNotificationsRead,
        markNotificationRead,
        searchKeyword,
        setSearchKeyword,
        selectedDistrictFilter,
        setSelectedDistrictFilter,
        selectedServiceFilter,
        setSelectedServiceFilter,
        selectedSalonIdForBooking,
        setSelectedSalonIdForBooking,
        preselectedServiceId,
        setPreselectedServiceId,
        preselectedBarberId,
        setPreselectedBarberId,
        authModalOpen,
        setAuthModalOpen,
        authModalInitialTab,
        openAuthModal,
        myBookingsOpen,
        setMyBookingsOpen,
        detailSalon,
        setDetailSalon,
        activeView,
        setActiveView,
        toasts,
        showToast,
        dismissToast,
        login,
        verify2FA,
        toggle2FA,
        register,
        updateProfile,
        changePassword,
        logout,
        createBooking,
        cancelBooking,
        rescheduleBooking,
        updateBookingStatus,
        checkInBooking,
        payWithVnpaySandbox,
        requestRefund,
        submitReview,
        editReview,
        reportReview,
        replyToReview,
        updateSalonInfo,
        saveService,
        deleteService,
        saveBarber,
        deleteBarber,
        createVoucher,
        deleteVoucher,
        toggleUserLock,
        toggleSalonStatus,
        addCategory,
        updateCategory,
        deleteCategory,
        moderateReview,
        processRefundAdmin,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
