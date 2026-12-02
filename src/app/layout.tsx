import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Prompting Fluency",
    template: "%s · Prompting Fluency",
  },
  description: "Measured assessment of employee AI-prompting fluency across business functions.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
