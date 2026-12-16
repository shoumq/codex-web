import { memo, useState } from "react";
import Markdown from "react-markdown";
import gfm from "remark-gfm";
import highlight from "rehype-highlight";
import { Copy, Check, X } from "lucide-react";

import mark from "../../assets/branding/gpt-studio-mark.svg";
import wordmark from "../../assets/branding/gpt-studio-dark.svg";

export function Logo({ size = 32, full = false }: { size?: number; full?: boolean }) {
  return (
    <img
      src={full ? wordmark.src : mark.src}
      alt={full ? "GPT Studio" : ""}
      width={full ? size * 5 : size}
      height={size}
      draggable={false}
    />
  );
}

// A tiny tabby rests on the top edge of the input until someone starts typing.
export function DeskCat({ awake }: { awake: boolean }) {
  return (
    <svg
      className={awake ? "cat awake" : "cat"}
      width="96"
      height="44"
      viewBox="0 0 48 22"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <g fill="#e49758">
        <path d="M13 21V12h3V9h4V7h5V6h7v1h4v2h3v3h2v3h1v6z" />
        <path d="M36 21v-3h7v-2h1v-3h-1v-2h-1V8h3v2h2v7h-1v2h-2v2z" />
      </g>
      <path
        fill="#ad6136"
        d="M22 8h2v3h-2zM27 6h2v5h-2zM32 7h2v3h-2zM35 9h2v2h-2zM44 13h3v2h-3zM41 18h2v3h-2zM32 14h3v1h-3zM30 15h2v3h-2v2h-3v-1h2v-3h1zM14 18h8v1h7v2H14z"
      />
      <path fill="#f3bd83" d="M20 7h5V6h7v1h3v1h-5V7h-3v1h-7zM42 8h3v2h-3z" />
      <g className="cat-head">
        <path
          fill="#efa764"
          d="M4 20v-1H2v-2H1v-5h1V5h2v1h2v2h2V7h5v1h2V6h2V5h2v7h1v5h-1v2h-2v1z"
        />
        <path
          fill="#b76339"
          d="M3 7h1v1h1v2H3zM18 7h-1v1h-1v2h2zM8 7h1v3H8zM10 7h1v4h-1zM12 7h1v3h-1zM1 13h3v1H1zM17 13h3v1h-3zM1 15h2v1H1zM18 15h2v1h-2z"
        />
        <path fill="#ffe1b3" d="M4 17h3v-1h2v-1h3v1h2v1h3v2h-2v1H6v-1H4z" />
        <path fill="#422c23" d="M9 15h3v1h-1v1h-1v-1H9z" />
        <path
          className="sleep"
          fill="#422c23"
          d="M5 13h1v1h2v-1h1v1H8v1H6v-1H5zM12 13h1v1h2v-1h1v1h-1v1h-2v-1h-1z"
        />
        <path className="eyes" fill="#372921" d="M6 12h2v3H6zM13 12h2v3h-2z" />
      </g>
      <path
        fill="#ffd8a4"
        d="M3 21v-2h1v-1h4v1h1v2zM14 21v-2h1v-1h5v1h1v2zM30 21v-2h2v-1h3v2h1v1z"
      />
      <path
        fill="#cd8249"
        d="M5 20h1v1H5zM16 20h1v1h-1zM18 20h1v1h-1zM36 18h2v3h-2z"
      />
    </svg>
  );
}

function raw(node: any): string {
  return node?.value ?? (node?.children || []).map(raw).join("");
}

export function CopyText({
  text,
  label = false,
}: {
  text: string;
  label?: boolean;
}) {
  const [done, set] = useState(0);
  return (
    <button
      className="copy flex items-center gap-2"
      title="Копировать"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          set(1);
        } catch {
          set(-1);
        }
        setTimeout(() => set(0), 1700);
      }}
    >
      {done === 1 ? (
        <Check size={15} />
      ) : done === -1 ? (
        <X size={15} />
      ) : (
        <Copy size={15} />
      )}
      {label &&
        (done === 1
          ? "Скопировано"
          : done === -1
            ? "Нет доступа"
            : "Копировать")}
    </button>
  );
}

export const Answer = memo(function Answer({ text }: { text: string }) {
  return (
    <div className="markdown">
      <Markdown
        remarkPlugins={[gfm]}
        rehypePlugins={[highlight]}
        components={{
          a: ({ href, children }) =>
            href?.match(/^https?:\/\//i) ? (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            ) : (
              <>{children}</>
            ),
          img: ({ alt }) => <span>{alt}</span>,
          table: ({ children }) => (
            <div className="overflow-auto">
              <table>{children}</table>
            </div>
          ),
          pre: ({ node, children }) => {
            const lang = (
              node?.children[0] as any
            )?.properties?.className?.find((x: string) =>
              x.startsWith("language-"),
            );
            return (
              <div className="snippet">
                <div className="flex items-center justify-between">
                  <span>{lang?.slice(9) || "Код"}</span>
                  <CopyText label text={raw(node).replace(/\n$/, "")} />
                </div>
                <pre>{children}</pre>
              </div>
            );
          },
        }}
      >
        {text}
      </Markdown>
    </div>
  );
});
