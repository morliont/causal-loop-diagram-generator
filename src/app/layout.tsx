import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { PostHogAnalytics } from "@/components/PostHogAnalytics";
import { SiteAnalytics } from "@/components/SiteAnalytics";
import {
  FOOTER_CTA,
  GLAMA_URL,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_OPEN_GRAPH,
  SITE_TWITTER,
} from "./site-metadata";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  // Relative canonical and preview URLs resolve against the public site, not the build host.
  metadataBase: new URL(process.env.PUBLIC_BASE_URL || "http://localhost:3000"),
  title: SITE_NAME,
  description: SITE_DESCRIPTION,
  openGraph: SITE_OPEN_GRAPH,
  twitter: SITE_TWITTER,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        {children}
        <footer className="cld-footer">
          <a href={FOOTER_CTA.href}>{FOOTER_CTA.label}</a>
          <a href={GLAMA_URL} target="_blank" rel="noopener noreferrer">
            Loops on Glama
          </a>
        </footer>
        <SiteAnalytics />
        <PostHogAnalytics />
      </body>
    </html>
  );
}
