"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AngadiChatsView } from "@/components/AngadiChatsView";

export default function ChatsPage() {
  const router = useRouter();
  const [initialTarget, setInitialTarget] = useState<{
    itemId: string | null;
    buyerId: string | null;
  }>({ itemId: null, buyerId: null });

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const item = params.get("item");
      const buyer = params.get("buyer");
      setInitialTarget({ itemId: item, buyerId: buyer });
    }
  }, []);

  return (
    <div className="min-h-dvh w-full bg-neutral-100">
      <main className="mx-auto min-h-dvh w-full max-w-[440px] bg-white shadow-sm">
        <AngadiChatsView
          initialItemId={initialTarget.itemId}
          initialBuyerId={initialTarget.buyerId}
          onBack={() => router.push("/users")}
        />
      </main>
    </div>
  );
}
