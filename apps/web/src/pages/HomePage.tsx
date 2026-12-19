import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bot,
  Camera,
  Compass,
  MapPin,
  Mic,
  Package,
  Sparkles,
  ArrowRight,
} from 'lucide-react';
import { AGENT_NAME, PLATFORM_TAGLINE } from '@circularos/shared';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';

interface OverviewResponse {
  agent: string;
  role: string;
  metrics: {
    itemsTracked: number;
    investigationsRun: number;
    pendingApprovals: number;
  };
}

const LAUNCHER_ACTIONS = [
  {
    title: 'Scan an item',
    description: 'Upload a photo or video so Chitti can identify objects, materials, and visible condition.',
    icon: Camera,
    to: '/investigate?mode=scan',
    accent: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30',
  },
  {
    title: 'Describe a problem using voice',
    description: 'Tell Chitti what broke or what surplus you have using voice or natural language.',
    icon: Mic,
    to: '/investigate?mode=voice',
    accent: 'text-cyan-400 bg-cyan-500/15 border-cyan-500/30',
  },
  {
    title: 'Find the best next use for an item',
    description: 'Compare repair, reuse, resale, donation, refurbishment, and recycling pathways.',
    icon: Sparkles,
    to: '/investigate?mode=evaluate',
    accent: 'text-amber-400 bg-amber-500/15 border-amber-500/30',
  },
  {
    title: 'Discover nearby services',
    description: 'Locate verified repairers, recyclers, collectors, NGOs, and material buyers.',
    icon: Compass,
    to: '/marketplace',
    accent: 'text-violet-400 bg-violet-500/15 border-violet-500/30',
  },
  {
    title: 'Manage my resources',
    description: 'Inspect digital material passports, listings, collection requests, and approvals.',
    icon: Package,
    to: '/resources',
    accent: 'text-blue-400 bg-blue-500/15 border-blue-500/30',
  },
  {
    title: 'Explore neighbourhood opportunities',
    description: 'View local resource flows, business material demand, and civic waste hotspots.',
    icon: MapPin,
    to: '/neighbourhood',
    accent: 'text-rose-400 bg-rose-500/15 border-rose-500/30',
  },
];

export function HomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [overview, setOverview] = useState<OverviewResponse | null>(null);

  useEffect(() => {
    apiFetch<OverviewResponse>('/workspace/overview')
      .then(setOverview)
      .catch(() => setOverview(null));
  }, []);

  return (
    <div className="space-y-8">
      {/* OS Command Header */}
      <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/40 p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300 mb-3">
              <Bot className="h-3.5 w-3.5" />
              <span>{AGENT_NAME} Workspace Ready</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Welcome back, {user?.name}
            </h1>
            <p className="mt-1 text-sm text-slate-400">{PLATFORM_TAGLINE}</p>
          </div>

          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3">
              <div className="text-xl font-bold text-white">{overview?.metrics.itemsTracked ?? 0}</div>
              <div className="text-[11px] text-slate-400">Resources</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3">
              <div className="text-xl font-bold text-white">{overview?.metrics.investigationsRun ?? 0}</div>
              <div className="text-[11px] text-slate-400">Investigations</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3">
              <div className="text-xl font-bold text-emerald-400">
                {overview?.metrics.pendingApprovals ?? 0}
              </div>
              <div className="text-[11px] text-slate-400">Approvals</div>
            </div>
          </div>
        </div>
      </section>

      {/* 6 Core OS Launcher Actions */}
      <section>
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400 mb-4">
          What would you like {AGENT_NAME} to do?
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {LAUNCHER_ACTIONS.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.title}
                type="button"
                onClick={() => navigate(action.to)}
                className="group text-left rounded-2xl border border-slate-800 bg-slate-900/70 p-5 hover:border-emerald-500/40 hover:bg-slate-900 transition flex flex-col justify-between"
              >
                <div>
                  <div className={`inline-flex h-11 w-11 items-center justify-center rounded-xl border ${action.accent} mb-4`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="text-base font-semibold text-white group-hover:text-emerald-300 transition">
                    {action.title}
                  </h3>
                  <p className="mt-1.5 text-sm text-slate-400 leading-relaxed">{action.description}</p>
                </div>
                <div className="mt-4 flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                  <span>Open workspace</span>
                  <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition" />
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
