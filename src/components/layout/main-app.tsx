"use client";

import { useAppStore, TabId } from "@/stores/app-store";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import {
  LayoutDashboard,
  Calendar,
  BarChart3,
  Clock,
  StickyNote,
  ShieldCheck,
  Crown,
  Sun,
  Moon,
  LogOut,
  Globe,
  Menu,
  X,
  PanelLeftClose,
  PanelLeft,
  Target,
  FolderOpen,
  Download,
  Activity,
  BookOpen,
  Wallet,
  CalendarDays,
  Radar,
  ShieldAlert,
  Trophy,
  PlayCircle,
  Brain,
  Landmark,
  CandlestickChart,
  LineChart,
  Workflow,
  Images,
} from "lucide-react";
import { useTheme } from "next-themes";
import React, { useState, useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ExecutionTab } from "@/components/execution/execution-tab";
import { SetupTab } from "@/components/setup/setup-tab";
import { DashboardTab } from "@/components/dashboard/dashboard-tab";
import { JournalTab } from "@/components/journal/journal-tab";
import { DistributionTab } from "@/components/distribution/distribution-tab";
import { TimingTab } from "@/components/timing/timing-tab";
import { NotesTab } from "@/components/notes/notes-tab";
import { AdminTab } from "@/components/admin/admin-tab";
import { RoleManagementTab } from "@/components/admin/role-management-tab";
import { NewsTab } from "@/components/news/news-tab";
import { MoneyManagementTab } from "@/components/money-management/money-management-tab";
import { PlaybookTab } from "@/components/playbook/playbook-tab";
import { GalleryTab } from "@/components/gallery/gallery-tab";
import { PnlCalendarTab } from "@/components/calendar/pnl-calendar-tab";
import { AnalyticsTab } from "@/components/analytics/analytics-tab";
import { DisciplineTab } from "@/components/discipline/discipline-tab";
import { LeaderboardTab } from "@/components/discipline/leaderboard-tab";
import { CoachTab } from "@/components/coach/coach-tab";
import { TradingViewChart } from "@/components/chart/tradingview-chart";
import { DerivOfficialChart } from "@/components/chart/deriv-official-chart";
import { WeltradeOfficialChart } from "@/components/chart/weltrade-official-chart";
import { AccountPanel } from "@/components/broker/account-panel";
import { DoncielLogo } from "@/components/shared/donciel-logo";

// ─── Navigation condensée : 6 groupes à sous-onglets ───
// Les onglets de même catégorie sont regroupés : le menu latéral reste lisible
// et chaque groupe ouvre sur un bandeau de sous-onglets en haut du contenu.
// Les droits d'accès sont inchangés (adminOnly par sous-onglet).
interface NavSubTab {
  id: TabId;
  icon: typeof LayoutDashboard;
  key: string;
  adminOnly?: boolean;
}

interface NavGroup {
  id: string;
  icon: typeof LayoutDashboard;
  key: string;
  tabs: NavSubTab[];
}

const navGroups: NavGroup[] = [
  {
    id: "market", icon: CandlestickChart, key: "groupMarket", tabs: [
      { id: "chart", icon: CandlestickChart, key: "chartTab" },
      { id: "derivchart", icon: LineChart, key: "derivOfficial" },
      { id: "weltradechart", icon: Globe, key: "weltradeOfficial" },
      { id: "news", icon: Activity, key: "newsFundamental" },
      { id: "broker", icon: Landmark, key: "brokerAccount" },
    ],
  },
  {
    id: "prep", icon: FolderOpen, key: "groupPrep", tabs: [
      { id: "setup", icon: FolderOpen, key: "setupTab" },
      { id: "notes", icon: StickyNote, key: "prepNotes" },
      { id: "playbook", icon: BookOpen, key: "playbook" },
      { id: "process", icon: Workflow, key: "processTab" },
      { id: "galerie", icon: Images, key: "galerie" },
      { id: "money", icon: Wallet, key: "moneyManagement" },
    ],
  },
  {
    id: "trading", icon: Target, key: "groupTrading", tabs: [
      { id: "execution", icon: Target, key: "executionDonciel" },
    ],
  },
  {
    id: "review", icon: Calendar, key: "groupReview", tabs: [
      { id: "journal", icon: Calendar, key: "journal" },
      { id: "calendar", icon: CalendarDays, key: "calendarPnl" },
      { id: "analytics", icon: Radar, key: "analytics360" },
      { id: "distribution", icon: BarChart3, key: "distributionRR" },
      { id: "timing", icon: Clock, key: "timingAnalysis" },
    ],
  },
  {
    id: "mind", icon: Brain, key: "groupDiscipline", tabs: [
      { id: "discipline", icon: ShieldAlert, key: "disciplineTab" },
      { id: "coach", icon: Brain, key: "coachIA" },
      { id: "leaderboard", icon: Trophy, key: "leaderboardTab" },
    ],
  },
  {
    id: "admin", icon: ShieldCheck, key: "groupAdmin", tabs: [
      { id: "admin", icon: ShieldCheck, key: "adminVerification", adminOnly: true },
      { id: "roles", icon: Crown, key: "roleManagement" },
    ],
  },
];

export function MainApp() {
  const { user, activeTab, setActiveTab, language, setLanguage, logout: storeLogout } = useAppStore();
  const { theme, setTheme } = useTheme();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [currentPlan, setCurrentPlan] = useState<string | null>(null);
  const mountedRef = React.useRef(false);

  React.useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      requestAnimationFrame(() => {
        setMounted(true);
      });
    }
  }, []);
  const isAdmin = user?.role === "admin";

  // ─── Groupes visibles selon le rôle (droits d'accès inchangés) ───
  const visibleGroups = React.useMemo(
    () =>
      navGroups
        .map((g) => ({ ...g, tabs: g.tabs.filter((tb) => !tb.adminOnly || isAdmin) }))
        .filter((g) => g.tabs.length > 0),
    [isAdmin]
  );
  const activeGroup = visibleGroups.find((g) => g.tabs.some((tb) => tb.id === activeTab));
  const allSubTabs = React.useMemo(() => navGroups.flatMap((g) => g.tabs), []);

  // Mémorise le dernier sous-onglet ouvert par groupe (retour au contexte).
  const lastTabByGroup = React.useRef<Record<string, TabId>>({});
  React.useEffect(() => {
    const g = navGroups.find((gr) => gr.tabs.some((tb) => tb.id === activeTab));
    if (g) lastTabByGroup.current[g.id] = activeTab;
  }, [activeTab]);

  const openGroup = React.useCallback(
    (group: NavGroup) => {
      const remembered = lastTabByGroup.current[group.id];
      const target =
        remembered && group.tabs.some((tb) => tb.id === remembered) ? remembered : group.tabs[0].id;
      setActiveTab(target);
      setSidebarOpen(false);
    },
    [setActiveTab]
  );

  // Fetch current plan for the header badge
  useEffect(() => {
    let cancelled = false;
    fetch("/api/billing/subscription")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data?.plan) setCurrentPlan(data.plan as string);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // ─── Export PDF ────────────────────────────────────────────
  const handleExportPDF = useCallback(async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const res = await fetch(`/api/export?lang=${language}`);
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Export failed");
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `DONCIEL-Trade-Journal-${new Date().toISOString().slice(0, 10)}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      toast.success(language === "fr" ? "PDF exporté avec succès !" : "PDF exported successfully!");
    } catch (error: any) {
      toast.error(error.message || (language === "fr" ? "Erreur lors de l'export" : "Export failed"));
    } finally {
      setIsExporting(false);
    }
  }, [language, isExporting]);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    storeLogout();
    toast.success(t(language, "logout"));
  };

  const toggleLanguage = () => {
    const newLang = language === "fr" ? "en" : "fr";
    setLanguage(newLang);
    if (user) {
      fetch("/api/auth/me", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: newLang }),
      });
    }
  };

  const renderTab = () => {
    switch (activeTab) {
      case "execution": return <ExecutionTab />;
      case "setup": return <SetupTab />;
      case "coach": return <CoachTab />;
      case "dashboard": return <DashboardTab />;
      case "journal": return <JournalTab />;
      case "distribution": return <DistributionTab />;
      case "timing": return <TimingTab />;
      case "notes": return <NotesTab />;
      case "news": return <NewsTab />;
      case "chart": return <TradingViewChart />;
      case "derivchart": return <DerivOfficialChart />;
      case "weltradechart": return <WeltradeOfficialChart />;
      case "broker": return <AccountPanel />;
      case "playbook": return <PlaybookTab />;
      case "process": return <PlaybookTab docKey="process" />;
      case "galerie": return <GalleryTab />;
      case "money": return <MoneyManagementTab />;
      case "calendar": return <PnlCalendarTab />;
      case "analytics": return <AnalyticsTab />;
      case "discipline": return <DisciplineTab />;
      case "leaderboard": return <LeaderboardTab />;
      case "admin": return <AdminTab />;
      case "roles": return <RoleManagementTab />;
      default: return <ExecutionTab />;
    }
  };

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          "fixed lg:static inset-y-0 left-0 z-50 bg-sidebar border-r border-sidebar-border flex flex-col transition-all duration-300 ease-in-out lg:translate-x-0 overflow-hidden",
          sidebarOpen ? "translate-x-0 w-64" : "-translate-x-full",
          sidebarCollapsed && "lg:w-14",
          !sidebarCollapsed && "lg:w-64",
          sidebarOpen && !sidebarCollapsed && "w-64"
        )}
      >
        {/* Logo */}
        <div className={cn("flex items-center shrink-0", sidebarCollapsed ? "p-2 justify-center" : "p-4 gap-3")}>
          <DoncielLogo size={36} />
          {!sidebarCollapsed && (
            <div>
              <h1 className="text-lg font-bold tracking-tight text-sidebar-foreground">
                DONCIEL<sup className="text-[10px] text-primary ml-0.5">TM</sup>
              </h1>
            </div>
          )}
          {!sidebarCollapsed && (
            <div className="ml-auto flex items-center gap-1">
              <button
                onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
                className="hidden lg:flex text-sidebar-foreground hover:bg-sidebar-accent rounded-md p-1.5 transition-colors"
                title={language === "fr" ? "Réduire" : "Collapse"}
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
              <button
                onClick={() => setSidebarOpen(false)}
                className="lg:hidden text-sidebar-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          )}
          {sidebarCollapsed && (
            <button
              onClick={() => setSidebarCollapsed(false)}
              className="hidden lg:flex absolute top-2.5 right-1 text-sidebar-foreground hover:bg-sidebar-accent rounded-md p-1 transition-colors"
              title={language === "fr" ? "Développer" : "Expand"}
            >
              <PanelLeft className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <Separator className="bg-sidebar-border" />

        {/* Navigation — min-h-0 indispensable : sans lui, le contenu pousse
            la barre d'actions hors écran au lieu de défiler. */}
        <ScrollArea className="flex-1 min-h-0 py-4">
          <nav className={cn("space-y-1", sidebarCollapsed ? "px-1.5" : "px-3")}>
            {visibleGroups.map((group) => {
              const Icon = group.icon;
              const isActive = group.tabs.some((tb) => tb.id === activeTab);
              return (
                <button
                  key={group.id}
                  onClick={() => openGroup(group)}
                  className={cn(
                    "w-full flex items-center rounded-lg text-sm font-medium transition-all duration-200",
                    sidebarCollapsed ? "justify-center px-0 py-2.5" : "gap-3 px-3 py-2.5",
                    isActive
                      ? "bg-primary text-primary-foreground shadow-md shadow-primary/20"
                      : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  )}
                  title={sidebarCollapsed ? t(language, group.key as Parameters<typeof t>[1]) : undefined}
                >
                  <Icon className="w-4.5 h-4.5 shrink-0" />
                  {!sidebarCollapsed && (
                    <span className="truncate">{t(language, group.key as Parameters<typeof t>[1])}</span>
                  )}
                  {!sidebarCollapsed && isActive && group.tabs.length > 1 && (
                    <Badge variant="secondary" className="ml-auto text-[10px] px-1.5 py-0 h-4 font-normal">
                      {group.tabs.length}
                    </Badge>
                  )}
                </button>
              );
            })}
          </nav>
        </ScrollArea>

        <Separator className="bg-sidebar-border" />

        {/* Bottom actions */}
        <div className={cn("shrink-0", sidebarCollapsed ? "p-1.5 space-y-1" : "p-3 space-y-2")}>
          <div className={cn("flex items-center", sidebarCollapsed ? "justify-center gap-0" : "gap-2")}>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              className="h-9 w-9 text-sidebar-foreground"
              title={theme === "dark" ? (language === "fr" ? "Mode clair" : "Light mode") : (language === "fr" ? "Mode sombre" : "Dark mode")}
            >
              {mounted && theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleLanguage}
              className="h-9 w-9 text-sidebar-foreground"
              title={language === "fr" ? "English" : "Français"}
            >
              <Globe className="w-4 h-4" />
            </Button>
            {!sidebarCollapsed && (
              <div className="ml-auto">
                <Badge variant="outline" className="text-[10px] font-mono">
                  {language.toUpperCase()}
                </Badge>
              </div>
            )}
          </div>
          {!sidebarCollapsed ? (
            <Button
              variant="ghost"
              onClick={handleLogout}
              className="w-full justify-start text-sidebar-foreground hover:bg-sidebar-accent"
            >
              <LogOut className="w-4 h-4 mr-3" />
              {t(language, "logout")}
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              onClick={handleLogout}
              className="w-full text-sidebar-foreground hover:bg-sidebar-accent"
              title={t(language, "logout")}
            >
              <LogOut className="w-4 h-4" />
            </Button>
          )}
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 flex flex-col overflow-hidden">
        {/* Top header */}
        <header className="h-14 border-b border-border flex items-center px-4 gap-3 bg-background/80 backdrop-blur-sm sticky top-0 z-30">
          <button
            onClick={() => setSidebarOpen(true)}
            className="lg:hidden text-foreground"
          >
            <Menu className="w-5 h-5" />
          </button>
          <h2 className="text-lg font-semibold truncate">
            {t(language, allSubTabs.find(n => n.id === activeTab)?.key as Parameters<typeof t>[1] || "executionDonciel")}
          </h2>
          <div className="ml-auto flex items-center gap-2">
            {/* Export PDF */}
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5 h-8 text-xs"
              onClick={handleExportPDF}
              title={language === "fr" ? "Exporter en PDF" : "Export PDF"}
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">PDF</span>
            </Button>
            {/* Plan / Abonnement */}
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 h-8 text-xs border-amber-400/40 text-amber-400 hover:bg-amber-400/10 bg-transparent"
              onClick={() => router.push("/abonnement")}
              title={language === "fr" ? "Gérer mon abonnement" : "Manage subscription"}
            >
              <Crown className="w-3.5 h-3.5" />
              <span className="hidden sm:inline font-semibold">{currentPlan || "Plan"}</span>
            </Button>
            {isAdmin && (
              <Badge className="text-xs bg-primary">
                <Crown className="w-3 h-3 mr-1" />
                Admin
              </Badge>
            )}
          </div>

        </header>

        {/* Bandeau des sous-onglets du groupe actif (défilement horizontal) */}
        {activeGroup && activeGroup.tabs.length > 1 && (
          <div
            className="border-b border-border bg-muted/30 px-2 py-1.5 flex gap-1 overflow-x-auto shrink-0"
            style={{ scrollbarWidth: "thin" }}
          >
            {activeGroup.tabs.map((sub) => {
              const SubIcon = sub.icon;
              const isSub = activeTab === sub.id;
              return (
                <button
                  key={sub.id}
                  onClick={() => setActiveTab(sub.id)}
                  className={cn(
                    "flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                    isSub
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                >
                  <SubIcon className="w-3.5 h-3.5" />
                  {t(language, sub.key as Parameters<typeof t>[1])}
                </button>
              );
            })}
          </div>
        )}

        {/* Bandeau mode démo */}
        {user?.email === "demo@donciel.tm" && (
          <div className="bg-sky-300/[0.08] border-b border-sky-300/20 text-sky-200 text-xs px-4 py-2 flex items-center gap-2 flex-wrap">
            <PlayCircle className="w-3.5 h-3.5 shrink-0" aria-hidden />
            <span>
              <strong>Mode démo</strong> — explore librement le journal, les stats et le coach IA. Pour enregistrer tes trades,{" "}
              <button
                onClick={() => router.push("/register")}
                className="underline font-semibold hover:text-sky-100"
              >
                crée un compte gratuit
              </button>
              .
            </span>
          </div>
        )}

        {/* Tab content */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden">
          {renderTab()}
        </div>
      </main>
    </div>
  );
}
