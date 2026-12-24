import { BASE } from "@/lib/base";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { RegisterSW } from "@/components/RegisterSW";
import "./globals.css";

// Fonts ship with the app: no calls to Google, at build time or later.
const head = localFont({ src: "./fonts/inter-tight-latin.woff2", weight: "500 700", variable: "--font-head" });
const body = localFont({ src: "./fonts/inter-latin.woff2", weight: "400 500", variable: "--font-body" });

export const metadata: Metadata = {
  title: "El Mokh",
  description: process.env.MOKH_OPEN === "1" ? "Tell Mokh what you spend, owe and need to remember. He keeps it." : "Your own brain. Your data, your AI, your server.",
  applicationName: "El Mokh",
  appleWebApp: { capable: true, title: "El Mokh", statusBarStyle: "black-translucent" },
  icons: { icon: [{ url: `${BASE}/brand/favicon.svg`, type: "image/svg+xml" }, { url: `${BASE}/brand/favicon-32.png`, sizes: "32x32", type: "image/png" }], apple: `${BASE}/brand/apple-touch-icon.png` },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#0b0b0b", width: "device-width", initialScale: 1, viewportFit: "cover" };

// iOS 26 home-screen apps can report the safe areas wrong: env(safe-area-inset-top) comes back 0
// (the header slides under the clock) and the page stops above the home indicator while
// env(safe-area-inset-bottom) still adds 34px (the nav floats too high). Measure once at start and on
// resize, and hand the CSS the corrected values as --sat / --sab. The status bar is translucent, so in
// the home-screen app the page always starts under it: a top inset of 0 there is always wrong.
const SAFE_AREA = `(function(){var d=document.documentElement;function f(){
var p=document.createElement("div");p.style.cssText="position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)";
d.appendChild(p);var c=getComputedStyle(p),t=parseFloat(c.paddingTop)||0,b=parseFloat(c.paddingBottom)||0;p.remove();
var sa=navigator.standalone||matchMedia("(display-mode: standalone)").matches,por=innerHeight>innerWidth;
if(sa&&por){var sh=Math.max(screen.width,screen.height),gap=Math.round(sh-innerHeight);
if(gap>=20&&gap<44)b=0;
if(t<1)t=sh>=852?59:sh>=812?47:20;}
d.style.setProperty("--sat",t+"px");d.style.setProperty("--sab",b+"px");}
f();addEventListener("resize",f);addEventListener("orientationchange",function(){setTimeout(f,300)});})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${head.variable} ${body.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: SAFE_AREA }} /></head>
      <body>
        {children}
        <RegisterSW />
      </body>
    </html>
  );
}
