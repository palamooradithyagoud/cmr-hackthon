import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Bot, Layers } from 'lucide-react';
import { AGENT_NAME } from '@circularos/shared';
import { apiFetch, ApiError } from '../lib/api';

interface WorkspacePageProps {
  title: string;
  phase: string;
  description: string;
  apiCheckPath?: string;
}

export function WorkspacePage({ title, phase, description, apiCheckPath }: WorkspacePageProps) {
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!apiCheckPath) return;
    setStatus('loading');
    apiFetch(apiCheckPath)
      .then(() => setStatus('ready'))
      .catch((err) => {
        setStatus('error');
        setError(err instanceof ApiError ? err.message : 'Access check failed');
      });
  }, [apiCheckPath]);

  return (
    <div className="space-y-6">
      <Link
        to="/"
        className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white transition"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Back to OS Launcher</span>
      </Link>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 sm:p-8">
        <div className="flex items-center gap-2 text-xs font-medium text-emerald-400 mb-2">
          <Layers className="h-4 w-4" />
          <span>{phase}</span>
        </div>
        <h1 className="text-2xl font-bold text-white">{title}</h1>
        <p className="mt-2 text-sm text-slate-300 max-w-2xl">{description}</p>

        {apiCheckPath && (
          <div className="mt-6 rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-sm">
            {status === 'loading' && <span className="text-slate-400">Verifying role access...</span>}
            {status === 'ready' && (
              <span className="text-emerald-400 flex items-center gap-2">
                <Bot className="h-4 w-4" />
                RBAC verified — {AGENT_NAME} module endpoint is active.
              </span>
            )}
            {status === 'error' && <span className="text-red-400">{error}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
