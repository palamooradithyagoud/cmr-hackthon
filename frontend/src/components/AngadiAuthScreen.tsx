"use client";

import { useCallback, useState } from "react";
import { AnimatedLogoMark } from "@/components/AnimatedLogoMark";
import { LoginForm } from "@/components/LoginForm";

export function AngadiAuthScreen() {
  const [dockedBottom, setDockedBottom] = useState(194);
  const [introComplete, setIntroComplete] = useState(false);

  const handleDockedBottomChange = useCallback((bottomPx: number) => {
    setDockedBottom(bottomPx);
  }, []);

  const handleIntroComplete = useCallback(() => {
    setIntroComplete(true);
  }, []);

  return (
    <main
      className={`relative min-h-dvh w-full overflow-x-hidden bg-white ${
        introComplete ? "overflow-y-auto" : "h-dvh overflow-hidden"
      }`}
    >
      {/* Animated logo overlay: starts full-screen, assembles, then docks above the login form */}
      <div className="pointer-events-none absolute inset-0 z-20 h-dvh w-full">
        <AnimatedLogoMark
          className="h-full w-full"
          onDockedBottomChange={handleDockedBottomChange}
          onIntroComplete={handleIntroComplete}
        />
      </div>

      {/* Login form reveals cleanly beneath ANGADI only after the dock animation settles */}
      <div
        className="relative z-10 flex min-h-dvh w-full flex-col justify-start"
        style={{ paddingTop: dockedBottom + 24 }}
      >
        <LoginForm visible={introComplete} />
      </div>
    </main>
  );
}
