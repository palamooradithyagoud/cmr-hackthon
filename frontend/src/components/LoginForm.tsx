"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AnimatePresence,
  MotionConfig,
  motion,
  useReducedMotion,
} from "motion/react";
import {
  checkSignupOtpStatus,
  loginWithUsername,
  requestSignupOtp,
  type SignupOtpChallenge,
  verifySignupOtp,
} from "@/lib/api";
import { saveSession } from "@/lib/auth";
import { DOCK_EASE } from "@/lib/logoAnimationSpec";

export type AuthMode = "choice" | "login" | "signup";
type AccountType = "users" | "business";

export interface LoginFormProps {
  /** Only reveal and allow interaction once the logo has docked at top-center. */
  visible: boolean;
  /** Notify parent layout when switching between landing choice and form modes. */
  onModeChange?: (mode: AuthMode) => void;
}

const TAB_SWITCH_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function LoginForm({ visible, onModeChange }: LoginFormProps) {
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();
  const [mode, setMode] = useState<AuthMode>("choice");
  const [accountType, setAccountType] = useState<AccountType>("users");
  const [name, setName] = useState("");
  const [businessCode, setBusinessCode] = useState("");
  const [mobileNumber, setMobileNumber] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // WhatsApp OTP signup verification state
  const [otpChallenge, setOtpChallenge] = useState<SignupOtpChallenge | null>(
    null
  );
  const [otpCode, setOtpCode] = useState("");
  const [resendIn, setResendIn] = useState(0);

  const isBusiness = accountType === "business";
  const direction = isBusiness ? 1 : -1;

  // Countdown timer for OTP resend cooldown
  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = window.setInterval(() => {
      setResendIn((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendIn]);

  // Background poll for Option B (user-initiated wa.me verification)
  useEffect(() => {
    if (!otpChallenge) return;
    let cancelled = false;
    const poll = window.setInterval(async () => {
      try {
        const res = await checkSignupOtpStatus(otpChallenge.challenge_id);
        if (cancelled) return;
        if (res.status === "verified" && res.access_token && res.user) {
          saveSession(res.access_token, res.user);
          router.push(res.user.role === "business" ? "/business" : "/users");
        } else if (res.status === "expired") {
          setError("WhatsApp verification expired. Please request a new OTP.");
        }
      } catch {
        // Ignore transient poll errors while waiting for WhatsApp message
      }
    }, 2500);

    return () => {
      cancelled = true;
      window.clearInterval(poll);
    };
  }, [otpChallenge, router]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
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

    if (mode === "login") {
      const minDelay = new Promise<void>((resolve) =>
        window.setTimeout(resolve, 900)
      );
      try {
        const [res] = await Promise.all([
          loginWithUsername(
            trimmedMobile.slice(0, 60),
            isBusiness ? "business" : "user",
            password
          ),
          minDelay,
        ]);
        saveSession(res.access_token, res.user);
        router.push(isBusiness ? "/business" : "/users");
      } catch (err) {
        setSubmitting(false);
        setError(
          err instanceof Error ? err.message : "Failed to sign in. Please try again."
        );
      }
      return;
    }

    // Signup flow -> request WhatsApp OTP
    try {
      const challenge = await requestSignupOtp({
        full_name: name.trim(),
        mobile_number: trimmedMobile,
        password,
        role: isBusiness ? "business" : "user",
        business_code:
          isBusiness && businessCode.trim() ? businessCode.trim() : undefined,
      });
      setOtpChallenge(challenge);
      setOtpCode("");
      setResendIn(challenge.resend_cooldown_seconds || 45);
      setStatusMessage(challenge.detail);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not start WhatsApp OTP verification."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!otpChallenge || submitting) return;
    setError(null);

    const cleaned = otpCode.replace(/\D/g, "");
    if (cleaned.length !== 6) {
      setError("Please enter the 6-digit OTP from WhatsApp.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await verifySignupOtp(otpChallenge.challenge_id, cleaned);
      saveSession(res.access_token, res.user);
      router.push(res.user.role === "business" ? "/business" : "/users");
    } catch (err) {
      setSubmitting(false);
      setError(
        err instanceof Error ? err.message : "OTP verification failed."
      );
    }
  };

  const handleResendOtp = async () => {
    if (!otpChallenge || submitting || resendIn > 0) return;
    setError(null);
    setSubmitting(true);
    try {
      const challenge = await requestSignupOtp({
        full_name: name.trim(),
        mobile_number: mobileNumber.trim(),
        password,
        role: isBusiness ? "business" : "user",
        business_code:
          isBusiness && businessCode.trim() ? businessCode.trim() : undefined,
      });
      setOtpChallenge(challenge);
      setOtpCode("");
      setResendIn(challenge.resend_cooldown_seconds || 45);
      setStatusMessage(challenge.detail);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not resend WhatsApp OTP."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const toggleMode = () => {
    setMode((prev) => {
      const next = prev === "login" ? "signup" : "login";
      onModeChange?.(next);
      return next;
    });
    setOtpChallenge(null);
    setOtpCode("");
    setError(null);
    setStatusMessage(null);
  };

  const openMode = (nextMode: "login" | "signup") => {
    setMode(nextMode);
    onModeChange?.(nextMode);
    setOtpChallenge(null);
    setOtpCode("");
    setError(null);
    setStatusMessage(null);
  };

  const goBackToChoice = () => {
    if (submitting) return;
    setMode("choice");
    onModeChange?.("choice");
    setOtpChallenge(null);
    setOtpCode("");
    setError(null);
    setStatusMessage(null);
  };

  const switchAccountType = (nextType: AccountType) => {
    if (nextType === accountType || submitting) return;
    setAccountType(nextType);
    setOtpChallenge(null);
    setOtpCode("");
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
          {mode !== "choice" && !otpChallenge && (
            <div className="mb-2 flex justify-start">
              <button
                type="button"
                onClick={goBackToChoice}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900"
              >
                <span aria-hidden="true">&larr;</span> Back
              </button>
            </div>
          )}
          <h1 className="text-xl font-semibold tracking-tight text-neutral-900 sm:text-2xl">
            {mode === "choice"
              ? "Welcome to ANGADI"
              : otpChallenge
                ? "Verify WhatsApp OTP"
                : mode === "login"
                  ? isBusiness
                    ? "Business portal"
                    : "Welcome back"
                  : isBusiness
                    ? "Register your business"
                    : "Create your account"}
          </h1>
          <p className="mt-1 text-sm text-neutral-500">
            {mode === "choice"
              ? "Choose how you want to continue"
              : otpChallenge
                ? `Verification via ANGADI WhatsApp (${otpChallenge.bot_display})`
                : mode === "login"
                  ? isBusiness
                    ? "Manage your store and orders on ANGADI"
                    : "Sign in to continue to ANGADI"
                  : "Verify your mobile via WhatsApp OTP"}
          </p>
        </div>

        {/* Users / Business segmented selector (shown after choosing Sign In or Sign Up) */}
        {mode !== "choice" && (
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
        )}

        {/* Animated content block */}
        <div className="overflow-hidden">
          <AnimatePresence mode="wait" initial={false} custom={direction}>
            {mode === "choice" ? (
              <motion.div
                key="auth-choice"
                initial={
                  prefersReducedMotion
                    ? { opacity: 1, y: 0 }
                    : { opacity: 0, y: 12 }
                }
                animate={{ opacity: 1, y: 0 }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 1, y: 0 }
                    : { opacity: 0, y: -12 }
                }
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: 0.22, ease: TAB_SWITCH_EASE }
                }
                className="space-y-3 pt-2"
              >
                <button
                  type="button"
                  onClick={() => openMode("login")}
                  className="flex h-12 w-full items-center justify-center rounded-xl bg-neutral-900 text-sm font-semibold text-white transition hover:bg-neutral-800 active:scale-[0.99]"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => openMode("signup")}
                  className="flex h-12 w-full items-center justify-center rounded-xl border border-neutral-200 bg-white text-sm font-semibold text-neutral-900 transition hover:bg-neutral-50 active:scale-[0.99]"
                >
                  Sign Up
                </button>
              </motion.div>
            ) : otpChallenge ? (
              <motion.div
                key={`otp-${otpChallenge.challenge_id}`}
                custom={direction}
                initial={
                  prefersReducedMotion
                    ? { opacity: 1, x: 0 }
                    : { opacity: 0, x: 20 }
                }
                animate={{ opacity: 1, x: 0 }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 1, x: 0 }
                    : { opacity: 0, x: -20 }
                }
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: 0.24, ease: TAB_SWITCH_EASE }
                }
              >
                <form onSubmit={handleVerifyOtp} className="space-y-4" noValidate>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-3 text-xs text-emerald-950">
                    <p className="font-semibold">
                      {otpChallenge.outbound_sent
                        ? `OTP sent to ${otpChallenge.phone_e164}`
                        : `Verify ${otpChallenge.phone_e164} on WhatsApp`}
                    </p>
                    <p className="mt-1 text-emerald-800">
                      {otpChallenge.detail}
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="auth-otp-code"
                      className="mb-1.5 block text-xs font-medium text-neutral-700"
                    >
                      6-digit WhatsApp OTP
                    </label>
                    <input
                      id="auth-otp-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) =>
                        setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                      }
                      placeholder="••••••"
                      className="h-12 w-full rounded-xl border border-neutral-200 bg-neutral-50/70 px-3.5 text-center text-lg font-semibold tracking-[0.35em] text-neutral-900 outline-none transition placeholder:text-neutral-400 focus:border-emerald-500 focus:bg-white focus:ring-3 focus:ring-emerald-500/20"
                    />
                  </div>

                  {error && (
                    <p
                      role="alert"
                      className="rounded-xl bg-[#FF827D]/15 px-3.5 py-2 text-xs font-medium text-red-700"
                    >
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className={`relative flex h-11 w-full items-center justify-center gap-2 overflow-hidden rounded-xl text-sm font-semibold text-white transition-colors duration-300 active:scale-[0.99] ${
                      submitting
                        ? "cursor-wait bg-emerald-600"
                        : "bg-neutral-900 hover:bg-neutral-800"
                    }`}
                  >
                    {submitting
                      ? "Verifying OTP..."
                      : "Verify OTP & Create Account"}
                  </button>

                  <div className="relative flex items-center gap-3 py-1">
                    <span className="h-px flex-1 bg-neutral-200" />
                    <span className="text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                      {otpChallenge.outbound_sent
                        ? "didn't get otp?"
                        : "instant verify"}
                    </span>
                    <span className="h-px flex-1 bg-neutral-200" />
                  </div>

                  <a
                    href={otpChallenge.wa_me_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-emerald-600 bg-emerald-600 px-3 text-xs font-semibold text-white transition hover:bg-emerald-700 active:scale-[0.99]"
                  >
                    Verify on WhatsApp ({otpChallenge.bot_display})
                  </a>
                  <p className="text-center text-[11px] text-neutral-500">
                    Send{" "}
                    <span className="font-mono font-semibold text-neutral-800">
                      VERIFY ANGADI {otpChallenge.verify_ref}
                    </span>{" "}
                    from {otpChallenge.phone_e164} — this page continues
                    automatically.
                  </p>

                  <div className="flex items-center justify-between pt-1 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setOtpChallenge(null);
                        setOtpCode("");
                        setError(null);
                        setStatusMessage(null);
                      }}
                      className="font-medium text-neutral-500 hover:text-neutral-900"
                    >
                      &larr; Change number
                    </button>
                    <button
                      type="button"
                      onClick={handleResendOtp}
                      disabled={resendIn > 0 || submitting}
                      className={`font-semibold ${
                        resendIn > 0
                          ? "cursor-not-allowed text-neutral-400"
                          : "text-neutral-900 hover:underline"
                      }`}
                    >
                      {resendIn > 0 ? `Resend in ${resendIn}s` : "Resend OTP"}
                    </button>
                  </div>
                </form>
              </motion.div>
            ) : (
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
                          : "Sending WhatsApp OTP..."
                        : mode === "login"
                          ? isBusiness
                            ? "Sign In to Business"
                            : "Sign In"
                          : isBusiness
                            ? "Verify & Register Business"
                            : "Send WhatsApp OTP"}
                    </span>
                  </button>
                </form>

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
            )}
          </AnimatePresence>
        </div>
      </motion.section>
    </MotionConfig>
  );
}
