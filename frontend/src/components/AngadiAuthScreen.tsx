"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { AnimatedLogoMark } from "@/components/AnimatedLogoMark";
import { type AuthMode, LoginForm } from "@/components/LoginForm";
import { getSession } from "@/lib/auth";
import { prefetchHomeFeed } from "@/lib/feedCache";
import { DOCK_EASE } from "@/lib/logoAnimationSpec";

export function AngadiAuthScreen() {
  const router = useRouter();
  const [dockedBottom, setDockedBottom] = useState(338);
  const [introComplete, setIntroComplete] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>("choice");
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    const existing = getSession();
    if (existing?.token) {
      setRedirecting(true);
      if (existing.user.role === "business") {
        router.replace("/business");
      } else {
        void prefetchHomeFeed();
        router.replace("/users");
      }
      return;
    }
    router.prefetch("/users");
    void prefetchHomeFeed();
  }, [router]);

  const handleDockedBottomChange = useCallback((bottomPx: number) => {
    setDockedBottom(bottomPx);
  }, []);

  const handleIntroComplete = useCallback(() => {
    setIntroComplete(true);
  }, []);

  if (redirecting) {
    return <main className="min-h-dvh w-full bg-white" />;
  }

  return (
    <main
      className={`relative min-h-dvh w-full overflow-x-hidden bg-white ${
        introComplete ? "overflow-y-auto" : "h-dvh overflow-hidden"
      }`}
    >
      {/* Animated logo overlay: starts full-screen, assembles, then docks above the form */}
      <div className="pointer-events-none absolute inset-0 z-20 h-dvh w-full">
        <AnimatedLogoMark
          className="h-full w-full"
          compactCenter={authMode === "choice"}
          onDockedBottomChange={handleDockedBottomChange}
          onIntroComplete={handleIntroComplete}
        />
      </div>

      {/* Login / choice form reveals cleanly beneath ANGADI */}
      <motion.div
        className="relative z-10 flex min-h-dvh w-full flex-col justify-start"
        initial={false}
        animate={{ paddingTop: dockedBottom + 24 }}
        transition={
          introComplete
            ? { duration: 0.36, ease: DOCK_EASE }
            : { duration: 0 }
        }
      >
        <LoginForm visible={introComplete} onModeChange={setAuthMode} />
      </motion.div>
    </main>
  );
}
