"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AnimatePresence,
  MotionConfig,
  motion,
  useReducedMotion,
} from "motion/react";
import { loginWithUsername } from "@/lib/api";
import { saveSession } from "@/lib/auth";
import { DOCK_EASE } from "@/lib/logoAnimationSpec";

type AuthMode = "login" | "signup";
type AccountType = "users" | "business";

export interface LoginFormProps {
  /** Only reveal and allow interaction once the logo has docked at top-center. */
  visible: boolean;
}

const TAB_SWITCH_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function LoginForm({ visible }: LoginFormProps) {
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();
  const [mode, setMode] = useState<AuthMode>("login");
  const [accountType, setAccountType] = useState<AccountType>("users");
  const [name, setName] = useState("");
  const [businessCode, setBusinessCode] = useState("");
  const [mobileNumber, setMobileNumber] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isBusiness = accountType === "business";
  const direction = isBusiness ? 1 : -1;

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setStatusMessage(null);

    const trimmedMobile = mobileNumber.trim();
    const digitsOnly = trimmedMobile.replace(/\D/g, "");
    if (mode === "signup" && name.trim().length < 2) {
      setError(
        isBusiness
          ? "Please enter your business name."
          : "Please enter your full name."
      );
      return;
    }
    if (digitsOnly.length < 10 || digitsOnly.length > 15) {
      setError("Please enter a valid mobile number.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    setSubmitting(true);
    const minDelay = new Promise<void>((resolve) =>
      window.setTimeout(resolve, 1400)
    );
    const authAttempt = loginWithUsername(
      trimmedMobile.slice(0, 60),
      isBusiness ? "business" : "user"
    )
      .then((res) => {
        saveSession(res.access_token, res.user);
      })
      .catch(() => {
        // Keep frontend flow navigable even if backend is offline
      });

    void Promise.all([minDelay, authAttempt]).then(() => {
      if (mode === "login" && !isBusiness) {
        router.push("/users");
        return;
      }

      setSubmitting(false);
      const roleLabel = isBusiness ? "Business" : "User";
      setStatusMessage(
        mode === "login"
          ? `Signed in (${roleLabel}) as ${trimmedMobile}`
          : `${roleLabel} account created for ${trimmedMobile}`
      );
    });
  };

  const toggleMode = () => {
    setMode((prev) => (prev === "login" ? "signup" : "login"));
    setError(null);
    setStatusMessage(null);
  };

  const switchAccountType = (nextType: AccountType) => {
    if (nextType === accountType || submitting) return;
    setAccountType(nextType);
    setError(null);
    setStatusMessage(null);
  };

  const isShown = visible || Boolean(prefersReducedMotion);

  return (
    <MotionConfig reducedMotion="user">
      <motion.section
        aria-label={mode === "login" ? "Login form" : "Sign up form"}
        aria-hidden={!isShown}
        className={`mx-auto w-full max-w-[380px] px-6 pb-8 ${
          isShown ? "pointer-events-auto" : "pointer-events-none"
        }`}
        initial={false}
        animate={isShown ? { opacity: 1, y: 0 } : { opacity: 0, y: 20 }}
        transition={
          prefersReducedMotion
            ? { duration: 0 }
            : {
                duration: 0.45,
                ease: DOCK_EASE,
              }
        }
      >
        <div className="mb-6 text-center">
          <h1 className="text-xl font-semibold tracking-tight text-neutral-900 sm:text-2xl">
            {mode === "login"
              ? isBusiness
                ? "Business portal"
                : "Welcome back"
              : isBusiness
                ? "Register your business"
                : "Create your account"}
          </h1>
          <p className="mt-1 text-sm text-neutral-500">
            {mode === "login"
              ? isBusiness
                ? "Manage your store and orders on ANGADI"
                : "Sign in to continue to ANGADI"
              : isBusiness
                ? "Launch your storefront on ANGADI"
                : "Get started with ANGADI in seconds"}
          </p>
        </div>

        {/* Users / Business segmented selector with sliding active pill */}
        <div
          role="tablist"
          aria-label="Account type"
          className="relative mb-5 grid grid-cols-2 rounded-xl bg-neutral-100 p-1"
        >
          {(
            [
              { id: "users", label: "Users" },
              { id: "business", label: "Business" },
            ] as const
          ).map((tab) => {
            const active = accountType === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchAccountType(tab.id)}
                className={`relative z-10 h-9 rounded-lg text-xs font-semibold transition-colors ${
                  active
                    ? "text-neutral-900"
                    : "text-neutral-500 hover:text-neutral-800"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="account-type-pill"
                    aria-hidden="true"
                    className="absolute inset-0 -z-10 rounded-lg bg-white shadow-xs"
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { type: "spring", stiffness: 440, damping: 34 }
                    }
                  />
                )}
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Animated content block below the Users / Business toggle */}
        <div className="overflow-hidden">
          <AnimatePresence mode="wait" initial={false} custom={direction}>
            <motion.div
              key={`${accountType}-${mode}`}
              custom={direction}
              initial={
                prefersReducedMotion
                  ? { opacity: 1, x: 0 }
                  : { opacity: 0, x: direction * 20 }
              }
              animate={{ opacity: 1, x: 0 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 1, x: 0 }
                  : { opacity: 0, x: direction * -20 }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.24, ease: TAB_SWITCH_EASE }
              }
            >
              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                {mode === "signup" && (
                  <div>
                    <label
                      htmlFor="auth-name"
                      className="mb-1.5 block text-xs font-medium text-neutral-700"
                    >
                      {isBusiness ? "Business name" : "Full name"}
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      autoComplete={isBusiness ? "organization" : "name"}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={
                        isBusiness ? "Angadi Store" : "Adithya Palamoor"
                      }
                      className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 px-3.5 text-sm text-neutral-900 outline-none transition placeholder:text-neutral-400 focus:border-[#BBA5FF] focus:bg-white focus:ring-3 focus:ring-[#BBA5FF]/25"
                    />
                  </div>
                )}

                {isBusiness && mode === "signup" && (
                  <div>
                    <label
                      htmlFor="auth-business-code"
                      className="mb-1.5 block text-xs font-medium text-neutral-700"
                    >
                      Business ID / GSTIN{" "}
                      <span className="font-normal text-neutral-400">
                        (optional)
                      </span>
                    </label>
                    <input
                      id="auth-business-code"
                      type="text"
                      value={businessCode}
                      onChange={(e) => setBusinessCode(e.target.value)}
                      placeholder="ANG-BIZ-001"
                      className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 px-3.5 text-sm text-neutral-900 outline-none transition placeholder:text-neutral-400 focus:border-[#BBA5FF] focus:bg-white focus:ring-3 focus:ring-[#BBA5FF]/25"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-mobile"
                    className="mb-1.5 block text-xs font-medium text-neutral-700"
                  >
                    Mobile number
                  </label>
                  <input
                    id="auth-mobile"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 px-3.5 text-sm text-neutral-900 outline-none transition placeholder:text-neutral-400 focus:border-[#BBA5FF] focus:bg-white focus:ring-3 focus:ring-[#BBA5FF]/25"
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-medium text-neutral-700"
                    >
                      Password
                    </label>
                    {mode === "login" && (
                      <button
                        type="button"
                        onClick={() =>
                          setStatusMessage(
                            "Password reset instructions sent if the account exists."
                          )
                        }
                        className="text-xs font-medium text-neutral-500 transition hover:text-neutral-900"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete={
                        mode === "login" ? "current-password" : "new-password"
                      }
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 pl-3.5 pr-11 text-sm text-neutral-900 outline-none transition placeholder:text-neutral-400 focus:border-[#BBA5FF] focus:bg-white focus:ring-3 focus:ring-[#BBA5FF]/25"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword ? "Hide password" : "Show password"
                      }
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-neutral-400 transition hover:bg-neutral-100 hover:text-neutral-700"
                    >
                      {showPassword ? (
                        <svg
                          width="18"
                          height="18"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                          <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                          <line x1="1" y1="1" x2="23" y2="23" />
                        </svg>
                      ) : (
                        <svg
                          width="18"
                          height="18"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      )}
                    </button>
                  </div>
                </div>

                {error && (
                  <p
                    role="alert"
                    className="rounded-xl bg-[#FF827D]/15 px-3.5 py-2 text-xs font-medium text-red-700"
                  >
                    {error}
                  </p>
                )}

                {statusMessage && (
                  <p
                    role="status"
                    className="rounded-xl bg-[#63EDD3]/20 px-3.5 py-2 text-xs font-medium text-teal-900"
                  >
                    {statusMessage}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className={`relative mt-1 flex h-11 w-full items-center justify-center gap-2 overflow-hidden rounded-xl text-sm font-semibold text-white transition-colors duration-300 active:scale-[0.99] ${
                    submitting
                      ? "cursor-wait bg-emerald-600"
                      : "bg-neutral-900 hover:bg-neutral-800"
                  }`}
                >
                  {submitting && (
                    <motion.span
                      aria-hidden="true"
                      className="absolute inset-0 bg-emerald-400/35"
                      initial={{ x: "-100%" }}
                      animate={{ x: "100%" }}
                      transition={{
                        duration: 1.0,
                        repeat: Infinity,
                        ease: "easeInOut",
                      }}
                    />
                  )}

                  <span className="relative z-10 flex items-center gap-2">
                    {submitting && (
                      <svg
                        className="h-4 w-4 animate-spin"
                        viewBox="0 0 24 24"
                        fill="none"
                        aria-hidden="true"
                      >
                        <circle
                          className="opacity-30"
                          cx="12"
                          cy="12"
                          r="10"
                          stroke="currentColor"
                          strokeWidth="3"
                        />
                        <path
                          className="opacity-95"
                          fill="currentColor"
                          d="M4 12a8 8 0 0 1 8-8v3a5 5 0 0 0-5 5H4Z"
                        />
                      </svg>
                    )}
                    {submitting
                      ? mode === "login"
                        ? "Signing in..."
                        : "Creating account..."
                      : mode === "login"
                        ? isBusiness
                          ? "Sign In to Business"
                          : "Sign In"
                        : isBusiness
                          ? "Register Business"
                          : "Create Account"}
                  </span>
                </button>
              </form>

              <div className="my-5 flex items-center gap-3">
                <span className="h-px flex-1 bg-neutral-200" />
                <span className="text-xs font-medium uppercase tracking-wider text-neutral-400">
                  or
                </span>
                <span className="h-px flex-1 bg-neutral-200" />
              </div>

              <button
                type="button"
                onClick={() =>
                  setStatusMessage(
                    isBusiness
                      ? "Google Workspace sign-in selected."
                      : "Google sign-in selected."
                  )
                }
                className="flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-neutral-200 bg-white text-sm font-medium text-neutral-800 transition hover:bg-neutral-50 active:scale-[0.99]"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                {isBusiness
                  ? "Continue with Google Workspace"
                  : "Continue with Google"}
              </button>

              <p className="mt-5 text-center text-xs text-neutral-500">
                {mode === "login"
                  ? isBusiness
                    ? "New business on ANGADI?"
                    : "New to ANGADI?"
                  : "Already have an account?"}{" "}
                <button
                  type="button"
                  onClick={toggleMode}
                  className="font-semibold text-neutral-900 underline-offset-4 hover:underline"
                >
                  {mode === "login"
                    ? isBusiness
                      ? "Register business"
                      : "Create an account"
                    : "Sign in"}
                </button>
              </p>
            </motion.div>
          </AnimatePresence>
        </div>
      </motion.section>
    </MotionConfig>
  );
}
