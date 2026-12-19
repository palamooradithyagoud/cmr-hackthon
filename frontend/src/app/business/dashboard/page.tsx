"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  ClipboardCheck,
  LogOut,
  Megaphone,
  Recycle,
} from "lucide-react";
import { clearSession, getSession } from "@/lib/auth";

export default function BusinessDashboardPage() {
  const router = useRouter();
  const [orgName, setOrgName] = useState("Business");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const session = getSession();
    if (!session) {
      router.replace("/login?role=business");
      return;
    }
    if (session.user.role === "user") {
      router.replace("/user/dashboard");
      return;
    }
    setOrgName(session.user.username);
    setLoading(false);
  }, [router]);

  function handleSignOut() {
    clearSession();
    router.push("/login");
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading business dashboard...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white">
              <Recycle className="h-5 w-5" />
            </div>
            <span className="text-lg font-bold tracking-tight">LoopLocal</span>
          </Link>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2 rounded-full bg-teal-50 px-3.5 py-1.5 text-xs font-semibold text-teal-700">
              <Building2 className="h-3.5 w-3.5" />
              <span>{orgName}</span>
            </div>
            <button
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-12">
        <div className="text-center">
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Business & Recycler Portal
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Manage bulk material requirements and track community pledges.
          </p>
        </div>

        {/* Symmetric 2-Column Business Grid */}
        <div className="mt-10 grid grid-cols-1 gap-8 md:grid-cols-2">
          <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
            <div>
              <div className="flex items-center justify-between">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-100 text-teal-700">
                  <Megaphone className="h-6 w-6" />
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-500">
                  Coming Soon
                </span>
              </div>
              <h2 className="mt-6 text-xl font-bold text-slate-900">
                Announcements
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Post bulk material needs (such as 1 ton of scrap metal or
                plastic) so households and local businesses can contribute.
              </p>
            </div>
            <button
              disabled
              className="mt-8 w-full cursor-not-allowed rounded-xl bg-slate-100 px-4 py-3 text-sm font-semibold text-slate-400"
            >
              In Development
            </button>
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
            <div>
              <div className="flex items-center justify-between">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-100 text-teal-700">
                  <ClipboardCheck className="h-6 w-6" />
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-500">
                  Coming Soon
                </span>
              </div>
              <h2 className="mt-6 text-xl font-bold text-slate-900">
                Response & Tracking
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Review incoming material pledges, coordinate pickups, and track
                progress toward your bulk recovery targets.
              </p>
            </div>
            <button
              disabled
              className="mt-8 w-full cursor-not-allowed rounded-xl bg-slate-100 px-4 py-3 text-sm font-semibold text-slate-400"
            >
              In Development
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
