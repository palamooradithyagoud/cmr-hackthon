"use client";

import { useRouter } from "next/navigation";

export default function RepairPage() {
  const router = useRouter();

  return (
    <main className="mx-auto min-h-dvh w-full max-w-[440px] bg-white px-4 pt-4 text-neutral-900 sm:border-x sm:border-neutral-100">
      <header className="flex h-12 items-center justify-between">
        <button
          type="button"
          onClick={() => router.push("/users")}
          aria-label="Back to home"
          className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-800 transition hover:bg-neutral-100"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>

        <span className="text-[15px] font-semibold tracking-tight text-neutral-900">
          Repair
        </span>

        <span className="w-9" aria-hidden="true" />
      </header>
    </main>
  );
}
