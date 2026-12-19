import Link from "next/link";
import { ArrowRight, Building2, Leaf, Recycle, User } from "lucide-react";

export default function HomePage() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-50/70 via-white to-slate-50 text-slate-900">
      {/* Top Navbar */}
      <header className="border-b border-slate-200/80 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
              <Recycle className="h-5 w-5" />
            </div>
            <span className="text-lg font-bold tracking-tight text-slate-900">
              LoopLocal
            </span>
          </Link>

          <div className="flex items-center gap-3">
            <Link
              href="/login?role=user"
              className="rounded-lg px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100"
            >
              Sign In
            </Link>
            <Link
              href="/login?mode=signup"
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700"
            >
              Get Started
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-6 py-16">
        {/* Centered Hero */}
        <div className="mx-auto max-w-3xl text-center">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-4 py-1.5 text-xs font-semibold text-emerald-700">
            <Leaf className="h-3.5 w-3.5" />
            Connecting the Circular Economy Into One Local Ecosystem
          </div>
          <h1 className="text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
            Give Every Material Its{" "}
            <span className="text-emerald-600">Highest-Value</span> Second Life
          </h1>
          <p className="mt-5 text-lg leading-relaxed text-slate-600">
            A unified local platform connecting households, businesses,
            collectors, recyclers, and repair services—turning recoverable waste
            into shared community value.
          </p>
        </div>

        {/* Symmetric Dual-Role Portal Cards */}
        <div className="mt-14 grid grid-cols-1 gap-8 md:grid-cols-2">
          {/* User Portal Card */}
          <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-8 shadow-sm transition hover:border-emerald-300 hover:shadow-md">
            <div>
              <div className="flex items-center justify-between">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                  <User className="h-6 w-6" />
                </div>
                <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                  For Households & Individuals
                </span>
              </div>
              <h2 className="mt-6 text-2xl font-bold text-slate-900">
                User Portal
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Auction reusable or scrap items, bid on local listings, find
                nearby repair shops, or ask our AI assistant for the best path
                forward.
              </p>
              <ul className="mt-6 grid grid-cols-2 gap-3 text-sm text-slate-700">
                <li className="rounded-lg bg-slate-50 px-3 py-2 font-medium">
                  Sell with Auction
                </li>
                <li className="rounded-lg bg-slate-50 px-3 py-2 font-medium">
                  Buy with Auction
                </li>
                <li className="rounded-lg bg-slate-50 px-3 py-2 font-medium">
                  Repair Locator
                </li>
                <li className="rounded-lg bg-slate-50 px-3 py-2 font-medium">
                  AI Doubt Assistant
                </li>
              </ul>
            </div>

            <Link
              href="/login?role=user"
              className="mt-8 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700"
            >
              Continue as User
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {/* Business Portal Card */}
          <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-8 shadow-sm transition hover:border-teal-300 hover:shadow-md">
            <div>
              <div className="flex items-center justify-between">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-100 text-teal-700">
                  <Building2 className="h-6 w-6" />
                </div>
                <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-700">
                  For Recyclers & Businesses
                </span>
              </div>
              <h2 className="mt-6 text-2xl font-bold text-slate-900">
                Business Portal
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Post bulk material requirements (e.g., 1 ton of scrap), receive
                pledges from local contributors, and track collection progress.
              </p>
              <ul className="mt-6 grid grid-cols-2 gap-3 text-sm text-slate-700">
                <li className="rounded-lg bg-slate-50 px-3 py-2 font-medium">
                  Bulk Announcements
                </li>
                <li className="rounded-lg bg-slate-50 px-3 py-2 font-medium">
                  Response & Tracking
                </li>
                <li className="rounded-lg bg-slate-50 px-3 py-2 font-medium">
                  Pledge Management
                </li>
                <li className="rounded-lg bg-slate-50 px-3 py-2 font-medium">
                  Recovery Analytics
                </li>
              </ul>
            </div>

            <Link
              href="/login?role=business"
              className="mt-8 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800"
            >
              Continue as Business
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
