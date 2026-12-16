"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAppStore } from "@/stores/app-store";
import { AuthScreen } from "@/components/auth/auth-screen";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";

export default function LoginPage() {
  const { isAuthenticated, setUser, authLoading, setAuthLoading } = useAppStore();
  const router = useRouter();

  // Already signed in → straight to the app
  useEffect(() => {
    if (isAuthenticated) {
      router.replace("/app");
      return;
    }
    async function checkAuth() {
      try {
        const res = await fetch("/api/auth/me");
        if (res.ok) {
          const data = await res.json();
          const user = data.user;
          // Même logique que /api/auth/login : les comptes « pending »
          // passent quand l'approbation manuelle est désactivée.
          const allowed =
            user &&
            (user.status === "approved" ||
              (user.status !== "rejected" && data.approvalRequired !== true));
          if (allowed) {
            setUser(user);
            router.replace("/app");
            return;
          }
        }
      } catch {
        // not logged in — stay here
      }
      setAuthLoading(false);
    }
    checkAuth();
  }, [isAuthenticated, setUser, setAuthLoading, router]);

  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange>
      <div className="min-h-screen bg-background">
        <AuthScreen defaultMode="login" />
      </div>
      <Toaster richColors position="top-right" />
    </ThemeProvider>
  );
}
