import type { Metadata } from "next";
import "./styles/tokens.css";
import "./styles/base.css";

export const metadata: Metadata = {
  title: {
    default: "AI Skill Scanner",
    template: "%s · AI Skill Scanner",
  },
  description: "Measured assessment of employee AI skills across business functions.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
