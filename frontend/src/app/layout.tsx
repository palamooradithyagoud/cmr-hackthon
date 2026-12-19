import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "LoopLocal — Circular Economy Ecosystem",
  description:
    "Connecting households, businesses, collectors, recyclers, and repair services into one local circular economy.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans">{children}</body>
    </html>
  );
}
