"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Gavel,
  HelpCircle,
  LogOut,
  Recycle,
  ShoppingBag,
  User,
  Wrench,
} from "lucide-react";
import { clearSession, getSession } from "@/lib/auth";

export default function UserDashboardPage() {
  const router = useRouter();
  const [name, setName] = useState("User");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const session = getSession();
    if (!session) {
      router.replace("/login?role=user");
      return;
    }
    if (session.user.role === "business") {
      router.replace("/business/dashboard");
      return;
    }
    setName(session.user.username);
    setLoading(false);
  }, [router]);

  function handleSignOut() {
    clearSession();
    router.push("/login");
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading your dashboard...
      </div>
    );
  }

  const features = [
    {
      title: "Sell with Auction",
      description:
        "Upload a photo, set your base price, and launch a 24-hour auction with full control to stop & sell anytime.",
      href: "/user/sell",
      icon: Gavel,
      active: true,
      badge: "Active",
    },
    {
      title: "Buy with Auction",
      description:
        "Browse live local auctions by category, place bids, or buy items from the normal sale list.",
      href: "/user/buy",
      icon: ShoppingBag,
      active: true,
      badge: "Active",
    },
    {
      title: "Repair",
      description:
        "Upload a photo of a broken appliance or item to get nearby repair shops and Google Maps pins.",
      href: "#",
      icon: Wrench,
      active: false,
      badge: "Coming Soon",
    },
    {
      title: "Doubt (AI Assistant)",
      description:
        "Not sure what to do with an item? Upload a photo and let AI suggest repair, reuse, auction, or scrap.",
      href: "#",
      icon: HelpCircle,
      active: false,
      badge: "Coming Soon",
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Symmetric Header */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white">
              <Recycle className="h-5 w-5" />
            </div>
            <span className="text-lg font-bold tracking-tight">LoopLocal</span>
          </Link>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2 rounded-full bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-700">
              <User className="h-3.5 w-3.5" />
              <span>{name}</span>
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

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-6 py-12">
        <div className="text-center">
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            User Circular Hub
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Choose an action below to participate in the local circular economy.
          </p>
        </div>

        {/* Symmetric 2x2 / 4-column Feature Grid */}
        <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((feat) => {
            const Icon = feat.icon;
            return (
              <div
                key={feat.title}
                className={`flex flex-col justify-between rounded-2xl border p-6 transition ${
                  feat.active
                    ? "border-emerald-200 bg-white shadow-sm hover:border-emerald-400 hover:shadow-md"
                    : "border-slate-200 bg-white/70 opacity-80"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <div
                      className={`flex h-11 w-11 items-center justify-center rounded-xl ${
                        feat.active
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        feat.active
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {feat.badge}
                    </span>
                  </div>
                  <h2 className="mt-5 text-lg font-bold text-slate-900">
                    {feat.title}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">
                    {feat.description}
                  </p>
                </div>

                {feat.active ? (
                  <Link
                    href={feat.href}
                    className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700"
                  >
                    Open Feature
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                ) : (
                  <button
                    disabled
                    className="mt-6 w-full cursor-not-allowed rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-semibold text-slate-400"
                  >
                    In Development
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
}
