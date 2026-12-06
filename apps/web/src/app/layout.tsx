import type { Metadata } from "next";
import { Header } from "@/components/Header";
import "./globals.css";

export const metadata: Metadata = {
  title: "StreamSphere — Stories worth staying in for",
  description: "Explore a universe of films and series on StreamSphere.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><Header /><main>{children}</main><footer className="footer"><span>STREAMSPHERE</span><span>Stories worth staying in for.</span><span>© 2025 StreamSphere</span></footer></body></html>;
}
