import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import { ToastProvider } from "@/components/client/toast";

export const metadata: Metadata = {
  title: { default: "Lodhran Traders", template: "%s · Lodhran Traders" },
  description: "Poultry medicine trading, sales, purchase, inventory and ledger management for Lodhran Traders.",
  robots: { index: false, follow: false },
  icons: { icon: "/icon.svg", apple: "/brand/apple-icon.png" },
};
export const viewport: Viewport = { themeColor: "#111C36", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body><ToastProvider>{children}</ToastProvider></body>
    </html>
  );
}
