"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAppStore } from "@/stores/app-store";
import { MainApp } from "@/components/layout/main-app";
import { TradeDetailDialog } from "@/components/shared/trade-detail-dialog";
import { ScreenshotViewer } from "@/components/shared/screenshot-viewer";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";

export default function AppPage() {
  const { isAuthenticated, authLoading, setUser, setAuthLoading, setAuthStatus, logout } = useAppStore();
  const router = useRouter();

  useEffect(() => {
    async function checkAuth() {
      try {
        const res = await fetch("/api/auth/me");
        if (res.ok) {
          const data = await res.json();
          if (data.user) {
            // Même logique que /api/auth/login : un compte « pending »
            // ne bloque que si l'approbation manuelle est activée ;
            // les « rejected » restent bloqués. setUser(null) au renvoi
            // évite la boucle /login → /app (isAuthenticated resté true
            // après le login du client).
            const status = data.user.status;
            const blocked =
              status === "rejected" ||
              (status === "pending" && data.approvalRequired === true);
            if (blocked) {
              setUser(null);
              setAuthStatus(status === "rejected" ? "rejected" : "pending");
              router.replace("/login");
            } else {
              setUser(data.user);
            }
          } else {
            setUser(null);
            router.replace("/login");
          }
        } else {
          setUser(null);
          router.replace("/login");
        }
      } catch {
        setUser(null);
        router.replace("/login");
      }
    }
    checkAuth();
  }, [setUser, setAuthLoading, setAuthStatus, logout, router]);

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin" />
          <p className="text-muted-foreground text-sm">DONCIEL™</p>
        </div>
      </div>
    );
  }

  // Not authenticated → the login page is rendering, avoid a flash of the app
  if (!isAuthenticated && !authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange>
      <div className="min-h-screen bg-background">
        <MainApp />
      </div>
      <TradeDetailDialog />
      <ScreenshotViewer />
      <Toaster richColors position="top-right" />
    </ThemeProvider>
  );
}
