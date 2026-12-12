import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI 러닝크루",
  manifest: "/manifest.webmanifest",
  description: "매일의 AI 활용을 기록하고 함께 배우는 프롬프트 챌린지",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
