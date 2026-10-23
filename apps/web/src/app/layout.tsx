import type { Metadata } from "next";
import "./globals.css";
import "./design-system.css";
import "./nexus.css";
export const metadata: Metadata = { description: "Internal operations workspace" };
export default function RootLayout({ children }: Readonly<
{ children: React.ReactNode }>)
{
  return <html lang="en"><head><title>SHL NEXUS | International Group</title></head><body>{children}</body></html>;
}
