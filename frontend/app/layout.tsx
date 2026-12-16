import "@fontsource-variable/manrope/index.css";
import "highlight.js/styles/github-dark.css";
import "./style.css";
import "./desktop.css";
import "./limits.css";
import mark from "../../assets/branding/gpt-studio-mark.svg";

export const metadata = {
  title: "GPT Studio — Codex CLI",
  icons: { icon: mark.src },
  description: "Локальный интерфейс Codex CLI",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}

