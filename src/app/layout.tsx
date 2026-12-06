import type { Metadata, Viewport } from "next";
import { Barlow_Condensed, Plus_Jakarta_Sans } from "next/font/google";
import { CLUB } from "@/config/club";
import "./globals.css";

/*
 * The root: html, body, fonts and the skip link. The portal's side nav,
 * header and tab bar are in (portal)/layout.tsx; the sign-in pages have their
 * own. Every layout below this one gives its main content id="main".
 */

const barlow = Barlow_Condensed({ subsets: ["latin"], variable: "--font-barlow", display: "swap", weight: ["600", "700"] });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta", display: "swap" });

export const metadata: Metadata = {
  title: { default: CLUB.name, template: `%s · ${CLUB.shortName}` },
  description: `Events, documents and media of the ${CLUB.name}, read from the club Drive.`,
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#0e0506",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${barlow.variable} ${jakarta.variable} antialiased`}>
      <body className="min-h-dvh font-sans">
        <a
          href="#main"
          className="sr-only z-50 rounded-full bg-gold-400 px-4 py-2 font-semibold text-on-gold focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
        >
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
