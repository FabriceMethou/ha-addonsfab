import { Outlet, useNavigate, useLocation } from "react-router-dom";
import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  LayoutDashboard,
  Receipt,
  Building2,
  FolderTree,
  Contact,
  CreditCard,
  TrendingUp,
  Wallet,
  Clock,
  HardDrive,
  BarChart3,
  FileSpreadsheet,
  Settings,
  LogOut,
  Menu,
  X,
  Bell,
  Shield,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Plus,
  AlertTriangle,
  Smartphone,
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useAppearance } from "../contexts/AppearanceContext";
import { notificationsAPI, phoneAPI } from "../services/api";
import Button from "./shadcn/Button";
import { Popover, PopoverTrigger, PopoverContent, PopoverClose } from "./shadcn";
import {
  TransactionDialogProvider,
  useTransactionDialog,
} from "./TransactionDialog";

const DRAWER_WIDTH = 256;
const DRAWER_COLLAPSED_WIDTH = 72;

// Grouped by how often they are used: the daily pages first, then what you
// own and owe, planning, analysis, the lists you set up once, the system.
// `also`: other addresses that belong to the same entry.
const NAV_GROUPS: {
  label: string;
  items: { text: string; icon: any; path: string; also?: string[] }[];
}[] = [
  {
    label: "Daily",
    items: [
      { text: "Dashboard", icon: LayoutDashboard, path: "/" },
      { text: "Transactions", icon: Receipt, path: "/transactions" },
      { text: "Import bank statement", icon: FileSpreadsheet, path: "/reconcile" },
      { text: "Phone payments", icon: Smartphone, path: "/phone-payments" },
    ],
  },
  {
    label: "Wealth",
    items: [
      { text: "Accounts", icon: Building2, path: "/accounts" },
      { text: "Holdings", icon: TrendingUp, path: "/investments" },
      { text: "Debts", icon: CreditCard, path: "/debts" },
    ],
  },
  {
    label: "Planning",
    items: [
      { text: "Budgets & Savings goals", icon: Wallet, path: "/budgets", also: ["/envelopes"] },
      { text: "Work Hours", icon: Clock, path: "/work-hours" },
    ],
  },
  {
    label: "Analysis",
    items: [{ text: "Reports", icon: BarChart3, path: "/reports" }],
  },
  {
    label: "Organise",
    items: [
      { text: "Categories", icon: FolderTree, path: "/categories" },
      { text: "Recipients", icon: Contact, path: "/recipients" },
    ],
  },
  {
    label: "System",
    items: [
      { text: "Settings", icon: Settings, path: "/settings" },
      { text: "Security", icon: Shield, path: "/security" },
      { text: "Backup", icon: HardDrive, path: "/backup" },
      { text: "Notifications", icon: Bell, path: "/notifications" },
    ],
  },
];

/** Whether a menu entry is the page being shown. */
const isCurrent = (item: { path: string; also?: string[] }, pathname: string) =>
  item.path === pathname || !!item.also?.includes(pathname);

const ALL_MENU_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

// Labels of the sidebar sections the user folded, remembered across visits.
const FOLDED_GROUPS_KEY = "sidebarFoldedGroups";

function readFoldedGroups(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(FOLDED_GROUPS_KEY) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

// ── Add Transaction ───────────────────────────────────────────────────────────

/** Opens the same transaction window as the Transactions page. */
function AddTransactionButton() {
  const { openAdd } = useTransactionDialog();
  return (
    <button
      onClick={() => openAdd()}
      aria-label="Add transaction"
      title="Add transaction"
      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 border border-primary/20 text-primary text-sm font-medium hover:bg-primary/20 transition-colors"
    >
      <Plus className="w-4 h-4" />
      <span className="hidden sm:inline">Add</span>
    </button>
  );
}

// ── Notification Bell ─────────────────────────────────────────────────────────

function NotificationBell() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: ["notifications"],
    queryFn: async () => (await notificationsAPI.list(20)).data,
    // Some changes do not go through a mutation (a statement import), and a
    // budget can also cross a level overnight: ask again now and then.
    staleTime: 30 * 1000,
    refetchInterval: 2 * 60 * 1000,
    refetchOnWindowFocus: true,
  });
  const markRead = useMutation({
    mutationFn: (ids?: number[]) => notificationsAPI.markRead(ids),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notifications"] }),
  });

  const notes: any[] = data?.notifications || [];
  const unread: number = data?.unread || 0;

  const open = (note: any) => {
    if (!note.is_read) markRead.mutate([note.id]);
    if (note.link) navigate(note.link);
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          className="relative p-2 rounded-lg hover:bg-surface-hover text-foreground-muted hover:text-foreground transition-colors"
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        >
          <Bell className="w-5 h-5" />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-destructive text-[10px] font-bold text-white flex items-center justify-center">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0 overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <p className="text-sm font-semibold text-foreground">Alerts</p>
          {unread > 0 && (
            <button
              type="button"
              className="text-xs text-primary hover:underline"
              onClick={() => markRead.mutate(undefined)}
            >
              Mark all as read
            </button>
          )}
        </div>
        {notes.length === 0 ? (
          <div className="px-4 py-6 text-center">
            <Bell className="w-8 h-8 text-foreground-muted mx-auto mb-2" />
            <p className="text-sm text-foreground-muted">No alerts</p>
            <p className="text-xs text-foreground-subtle mt-1">
              Budgets alert here at 90% and when they go over.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border max-h-96 overflow-y-auto">
            {notes.map((note: any) => (
              <PopoverClose key={note.id} className="block w-full text-left">
                <div
                  className={`px-4 py-3 hover:bg-surface-hover transition-colors ${note.is_read ? "opacity-70" : ""}`}
                  onClick={() => open(note)}
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle
                      className={`w-4 h-4 flex-shrink-0 mt-0.5 ${note.level >= 100 ? "text-destructive" : "text-warning"}`}
                    />
                    <div className="flex-1 min-w-0">
                      <p className={`text-xs text-foreground ${note.is_read ? "" : "font-semibold"}`}>
                        {note.title}
                      </p>
                      <p className="text-xs text-foreground-muted mt-0.5 whitespace-pre-line">{note.message}</p>
                      {note.created_at && (
                        <p className="text-[10px] text-foreground-subtle mt-1">
                          {new Date(note.created_at.replace(" ", "T") + "Z").toLocaleString()}
                        </p>
                      )}
                    </div>
                    {!note.is_read && (
                      <span className="w-2 h-2 rounded-full bg-primary mt-1.5 flex-shrink-0" aria-label="Unread" />
                    )}
                  </div>
                </div>
              </PopoverClose>
            ))}
          </div>
        )}
        <div className="px-4 py-2.5 border-t border-border bg-surface-hover/30">
          <PopoverClose className="block">
            <span
              className="text-xs text-primary hover:underline"
              onClick={() => navigate("/notifications")}
            >
              Alert settings →
            </span>
          </PopoverClose>
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ── Nav Content ───────────────────────────────────────────────────────────────

function NavContent({
  collapsed,
  location,
  onNavigate,
}: {
  collapsed: boolean;
  location: ReturnType<typeof useLocation>;
  onNavigate: (path: string) => void;
}) {
  const [foldedGroups, setFoldedGroups] = useState<string[]>(readFoldedGroups);
  const { isNew } = useAppearance();
  // Phone payments waiting for review: the menu's counter.
  const { data: phoneData } = useQuery({
    queryKey: ["phone-waiting"],
    queryFn: async () => (await phoneAPI.waiting()).data,
    refetchInterval: 5 * 60 * 1000,
  });
  const phoneWaiting: number = phoneData?.waiting ?? 0;

  const toggleGroup = (label: string) => {
    setFoldedGroups((prev) => {
      const next = prev.includes(label)
        ? prev.filter((l) => l !== label)
        : [...prev, label];
      try {
        localStorage.setItem(FOLDED_GROUPS_KEY, JSON.stringify(next));
      } catch {
        // Not remembered, but folding still works for this visit.
      }
      return next;
    });
  };

  return (
    <div className="flex flex-col h-full">
      {/* Logo */}
      <div className="h-16 flex items-center px-4 border-b border-border">
        {isNew ? (
          // The new look's name and mark (Settings › Appearance).
          <span className={`flex items-center gap-2.5 ${collapsed ? "mx-auto" : ""}`}>
            <span className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center flex-shrink-0">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2"
                   strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 19V9l8 6 8-6v10" />
              </svg>
            </span>
            {!collapsed && <span className="text-lg font-semibold text-foreground">MyFinance</span>}
          </span>
        ) : collapsed ? (
          <span className="text-xl font-bold text-foreground mx-auto">FT</span>
        ) : (
          <span className="text-xl font-bold text-foreground">
            Finance Tracker
          </span>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 py-4 px-2 overflow-y-auto">
        {NAV_GROUPS.map((group, gi) => {
          // Icons-only mode has no headings to unfold with, so it shows everything.
          const folded = !collapsed && foldedGroups.includes(group.label);
          // A folded section hiding the current page keeps its heading lit.
          const holdsActive = group.items.some((item) => isCurrent(item, location.pathname));
          const groupId = `nav-group-${group.label.toLowerCase()}`;
          return (
            <div key={group.label} className={gi > 0 ? "mt-4" : ""}>
              {!collapsed && (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.label)}
                  aria-expanded={!folded}
                  aria-controls={groupId}
                  className={`w-full flex items-center justify-between px-3 py-0.5 mb-1 rounded ${isNew ? "text-xs font-medium" : "text-[10px] font-semibold uppercase tracking-widest"} transition-colors ${
                    folded && holdsActive
                      ? "text-primary"
                      : "text-foreground-subtle hover:text-foreground-muted"
                  }`}
                >
                  <span>{group.label}</span>
                  <ChevronDown
                    className={`w-3 h-3 transition-transform ${folded ? "-rotate-90" : ""}`}
                  />
                </button>
              )}
              {collapsed && gi > 0 && (
                <div className="mx-3 my-2 border-t border-border/40" />
              )}
              <div id={groupId} hidden={folded}>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = isCurrent(item, location.pathname);
                  return (
                    <button
                      key={item.text}
                      onClick={() => onNavigate(item.path)}
                      title={collapsed ? item.text : undefined}
                      aria-label={item.text}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-[color,background-color,border-color,box-shadow] mb-0.5 ${
                        collapsed ? "justify-center" : ""
                      } ${
                        isActive
                          ? "bg-primary/10 text-primary border border-primary/20"
                          : "text-foreground-muted hover:bg-surface-hover hover:text-foreground"
                      }`}
                    >
                      <Icon
                        className={`w-5 h-5 flex-shrink-0 ${isActive ? "text-primary" : ""}`}
                      />
                      {!collapsed && <span>{item.text}</span>}
                      {/* Payments from the phone waiting for review (2.44.0) */}
                      {item.path === "/phone-payments" && phoneWaiting > 0 && (
                        <span
                          className={`${collapsed ? "absolute ml-6 -mt-5" : "ml-auto"} min-w-5 h-5 px-1.5 rounded-full bg-primary text-white text-xs leading-5 text-center`}
                          aria-label={`${phoneWaiting} to review`}
                        >
                          {phoneWaiting}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>
    </div>
  );
}

// ── Layout ────────────────────────────────────────────────────────────────────

export default function Layout() {
  const { isNew } = useAppearance();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    const saved = localStorage.getItem("sidebarCollapsed");
    return saved === "true";
  });
  const [isMobile, setIsMobile] = useState(false);
  const [isSmallLaptop, setIsSmallLaptop] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuth();

  useEffect(() => {
    const checkScreenSize = () => {
      const width = window.innerWidth;
      setIsMobile(width < 768);
      const smallLaptop = width >= 768 && width < 1280;
      setIsSmallLaptop(smallLaptop);
      if (smallLaptop && !localStorage.getItem("sidebarManualExpand")) {
        setSidebarCollapsed(true);
      }
    };
    checkScreenSize();
    window.addEventListener("resize", checkScreenSize);
    return () => window.removeEventListener("resize", checkScreenSize);
  }, []);

  useEffect(() => {
    localStorage.setItem("sidebarCollapsed", String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  const handleSidebarCollapse = () => {
    const newState = !sidebarCollapsed;
    setSidebarCollapsed(newState);
    if (isSmallLaptop) {
      if (!newState) {
        localStorage.setItem("sidebarManualExpand", "true");
      } else {
        localStorage.removeItem("sidebarManualExpand");
      }
    }
  };

  const handleNavigation = (path: string) => {
    navigate(path);
    if (isMobile) setMobileOpen(false);
  };

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  const currentPage = ALL_MENU_ITEMS.find((item) =>
    isCurrent(item, location.pathname),
  );
  const drawerWidth = sidebarCollapsed ? DRAWER_COLLAPSED_WIDTH : DRAWER_WIDTH;

  return (
    // The transaction window opened by "Add" here and by the pages below.
    <TransactionDialogProvider>
      <div className="min-h-screen flex bg-background">
        {/* Desktop Sidebar */}
        <aside
          className="hidden md:flex md:flex-col fixed inset-y-0 left-0 z-30 glass-soft transition-all duration-300"
          style={{ width: drawerWidth }}
          aria-label="Main navigation"
          aria-expanded={!sidebarCollapsed}
        >
          <NavContent
            collapsed={sidebarCollapsed}
            location={location}
            onNavigate={handleNavigation}
          />

          {/* Collapse Button */}
          <button
            onClick={handleSidebarCollapse}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="absolute -right-3 top-20 w-6 h-6 rounded-full bg-surface border border-border flex items-center justify-center text-foreground-muted hover:text-foreground hover:bg-surface-hover transition-colors shadow-sm"
          >
            {sidebarCollapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <ChevronLeft className="w-4 h-4" />
            )}
          </button>
        </aside>

        {/* Mobile Sidebar Overlay */}
        {mobileOpen && (
          <div className="fixed inset-0 z-40 md:hidden">
            <div
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
              onClick={() => setMobileOpen(false)}
            />
            <aside className="absolute left-0 top-0 bottom-0 w-64 glass shadow-xl">
              <div className="absolute right-2 top-2">
                <button
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close menu"
                  className="p-2 rounded-lg hover:bg-surface-hover text-foreground-muted"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <NavContent
                collapsed={false}
                location={location}
                onNavigate={handleNavigation}
              />
            </aside>
          </div>
        )}

        {/* Main Content */}
        <div
          className="flex-1 min-w-0 flex flex-col min-h-screen transition-all duration-300"
          style={{ marginLeft: isMobile ? 0 : drawerWidth }}
        >
          {/* Top Bar */}
          <header className="sticky top-0 z-20 h-16 flex items-center justify-between px-4 md:px-6 glass-soft border-b border-border">
            <div className="flex items-center gap-4">
              <button
                onClick={() => setMobileOpen(true)}
                aria-label="Open menu"
                className="md:hidden p-2 rounded-lg hover:bg-surface-hover text-foreground"
              >
                <Menu className="w-5 h-5" />
              </button>
              <h1 className="text-lg font-semibold text-foreground">
                {currentPage?.text || "Finance Tracker"}
              </h1>
            </div>

            <div className="flex items-center gap-2">
              {/* Add transaction */}
              <AddTransactionButton />

              {/* Notification Bell */}
              <NotificationBell />

              <span className="text-sm text-foreground-muted hidden md:block pl-1">
                {user?.username}
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleLogout}
                className={isNew ? "hidden sm:flex text-sm font-normal text-foreground-muted" : "hidden sm:flex"}
                aria-label="Logout"
              >
                <LogOut className="w-4 h-4 mr-2" />
                Logout
              </Button>
            </div>
          </header>

          {/* Page Content */}
          <main className="flex-1 p-4 md:p-6 overflow-auto">
            <Outlet />
          </main>
        </div>
      </div>
    </TransactionDialogProvider>
  );
}
