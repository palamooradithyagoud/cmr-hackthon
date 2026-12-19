"use client";

import { useRouter } from "next/navigation";
import { AngadiAiView } from "@/components/AngadiAiView";

export default function AiModePage() {
  const router = useRouter();

  return (
    <div className="min-h-dvh w-full bg-neutral-100">
      <main className="mx-auto min-h-dvh w-full max-w-[440px] bg-white shadow-sm">
        <AngadiAiView onBack={() => router.push("/users")} />
      </main>
    </div>
  );
}
