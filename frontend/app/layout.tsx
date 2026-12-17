import "@fontsource-variable/manrope/index.css";
import "highlight.js/styles/github-adaptive.css";
import "./style.css";
import "./desktop.css";
import "./limits.css";
import "./accounts.css";
import "./tools.css";
import mark from "../../assets/branding/gpt-studio-mark.svg";

export const metadata = {
  title: "GPT Studio — Codex CLI",
  icons: { icon: mark.src },
  description: "Локальный интерфейс Codex CLI",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" data-theme="dark" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}

