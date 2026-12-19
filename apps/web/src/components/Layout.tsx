import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Bot,
  Compass,
  Factory,
  Home,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Package,
  Recycle,
  Scan,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AGENT_NAME, PLATFORM_NAME, type UserRole } from '@circularos/shared';
import { useAuth } from '../context/AuthContext';

interface NavItem {
  label: string;
  to: string;
  icon: typeof Home;
  roles?: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  { label: 'OS Launcher', to: '/', icon: Home },
  { label: 'Scan & Investigate', to: '/investigate', icon: Scan },
  { label: 'My Resources', to: '/resources', icon: Package },
  { label: 'Services & Market', to: '/marketplace', icon: Compass },
  { label: 'Neighbourhood', to: '/neighbourhood', icon: MapPin },
  { label: 'Business Hub', to: '/dashboard/business', icon: Factory, roles: ['BUSINESS', 'ADMIN'] },
  { label: 'Collector Hub', to: '/dashboard/collector', icon: Recycle, roles: ['COLLECTOR', 'ADMIN'] },
  { label: 'Municipal Hub', to: '/dashboard/municipal', icon: ShieldCheck, roles: ['MUNICIPAL', 'ADMIN'] },
  { label: 'Research Hub', to: '/dashboard/researcher', icon: LayoutDashboard, roles: ['RESEARCHER', 'ADMIN'] },
];

export function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const visibleNav = NAV_ITEMS.filter(
    (item) => !item.roles || (user && item.roles.includes(user.role))
  );

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-slate-900/90 border-r border-slate-800 p-4">
      <div>
        <div className="flex items-center gap-3 px-2 py-3 mb-6">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <div className="text-base font-semibold tracking-tight text-white">{PLATFORM_NAME}</div>
            <div className="text-xs text-emerald-400 flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Agent {AGENT_NAME} Online
            </div>
          </div>
        </div>

        <nav className="space-y-1">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      {user && (
        <div className="border-t border-slate-800 pt-4 mt-4">
          <div className="px-2 mb-3">
            <div className="text-sm font-medium text-white truncate">{user.name}</div>
            <div className="text-xs text-slate-400 truncate">{user.email}</div>
            <span className="mt-1.5 inline-block rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300 border border-slate-700">
              {user.role}
            </span>
          </div>
          <button
            type="button"
            onClick={logout}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-800 hover:text-white transition"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign out</span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-64 shrink-0">{sidebarContent}</aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/60" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 w-64">{sidebarContent}</div>
        </div>
      )}

      {/* Main area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="lg:hidden flex items-center justify-between border-b border-slate-800 bg-slate-900/80 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Bot className="h-5 w-5 text-emerald-400" />
            <span className="font-semibold text-white">{PLATFORM_NAME}</span>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(!mobileOpen)}
            className="rounded-lg p-2 text-slate-300 hover:bg-slate-800"
            aria-label="Toggle navigation"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
