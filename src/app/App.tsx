import { lazy, Suspense } from "react";
import { AppProvider, useApp } from "./context/AppContext";
import { Navigation } from "./components/Navigation";
import { Hero } from "./components/Hero";
import { Explore } from "./components/Explore";
import { Services } from "./components/Services";
import { Barbers } from "./components/Barbers";
import { Booking } from "./components/Booking";
import { Reviews } from "./components/Reviews";
import { Footer } from "./components/Footer";
import { AuthModal } from "./components/AuthModal";
import { SalonDetailModal } from "./components/SalonDetailModal";
import { CustomerBookingsModal } from "./components/CustomerBookingsModal";
import { ToastContainer } from "./components/ToastContainer";
import { AiAssistant } from "./components/AiAssistant";

const ManagerDashboard = lazy(() =>
  import("./components/ManagerDashboard").then((m) => ({ default: m.ManagerDashboard }))
);

function MainContent() {
  const { activeView } = useApp();

  return (
    <div
      style={{
        fontFamily: "'Be Vietnam Pro', sans-serif",
        minHeight: "100vh",
        backgroundColor: "#F6F1E7",
      }}
    >
      <Navigation />

      {activeView === "landing" && (
        <>
          <Hero />
          <Explore />
          <Services />
          <Barbers />
          <Booking />
          <Reviews />
        </>
      )}

      {activeView === "admin" && (
        <Suspense
          fallback={
            <div style={{ padding: "140px 24px", textAlign: "center", color: "#8A8178" }}>
              Đang tải trang Quản lý...
            </div>
          }
        >
          <ManagerDashboard />
        </Suspense>
      )}

      <Footer />

      {/* Interactive Modals & Global Toast */}
      <AuthModal />
      <SalonDetailModal />
      <CustomerBookingsModal />
      <ToastContainer />
      <AiAssistant />
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <MainContent />
    </AppProvider>
  );
}
