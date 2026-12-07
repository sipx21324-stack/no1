import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource/vazirmatn/400.css";
import "@fontsource/vazirmatn/500.css";
import "@fontsource/vazirmatn/700.css";
import "@fontsource/vazirmatn/800.css";
import "./globals.css";
import { AuthProvider } from "@/components/AuthProvider";

export const metadata: Metadata = {
  title: "NO1 TECH CLUB MANAGEMENT SYSTEM",
  description:
    "سیستم جامع مدیریت باشگاه مشتریان، بازی، فروشگاه، انبار و حسابداری No1 Tech Club",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl" data-theme="dark-red">
      <body className="min-h-screen antialiased selection:bg-red-600/30 selection:text-white">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
