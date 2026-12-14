import type { Metadata } from "next";
import { Space_Grotesk, JetBrains_Mono } from "next/font/google";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { GoogleAnalytics } from "@next/third-parties/google";
import "./globals.css";
import { SiteHeader } from "@/components/site-header";
import { AnalyticsTracker } from "@/components/analytics-tracker";

const sans = Space_Grotesk({ subsets: ["latin"], weight: ["400", "500", "700"], variable: "--font-space-grotesk" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-jetbrains-mono" });

export const metadata: Metadata = {
  title: "Sagnik Dey — Principal Product Designer · Systems thinking",
  description:
    "I help teams turn complex products into coherent ones. 16+ years designing enterprise SaaS, from research to design systems.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable} antialiased`}>
      <body className="min-h-screen bg-ground bg-dots font-sans text-ink">
        <a href="#main" className="sr-only bg-ink px-4 py-3 font-medium text-on-accent hover:text-on-accent focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-50">
          Skip to content
        </a>
        <SiteHeader />
        <main id="main">{children}</main>
        <SpeedInsights />
        <AnalyticsTracker />
      </body>
      <GoogleAnalytics gaId="G-09MYWQTXB4" />
    </html>
  );
}
