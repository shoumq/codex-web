import { memo, useMemo, useState } from "react";
import { ChevronDown, FileDiff } from "lucide-react";
import { CopyText } from "./visual";

type Line = {
  kind: "file" | "hunk" | "del" | "add" | "context" | "meta";
  text: string;
  old?: number;
  next?: number;
};

function readPatch(patch: string) {
  const lines: Line[] = [];
  let old = 0,
    next = 0,
    added = 0,
    deleted = 0;
  let before = 0,
    after = 0;
  const raw = patch.split(/\r?\n/);
  for (let i = 0; i < raw.length; i++) {
    const text = raw[i];
    const range = text.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (range) {
      old = Number(range[1]);
      next = Number(range[3]);
      before = Number(range[2] ?? 1);
      after = Number(range[4] ?? 1);
      if (lines.at(-1)?.kind !== "file") lines.push({ kind: "hunk", text });
    } else if (before > 0 && text.startsWith("-")) {
      before--;
      deleted++;
      lines.push({ kind: "del", text, old: old++ });
    } else if (after > 0 && text.startsWith("+")) {
      after--;
      added++;
      lines.push({ kind: "add", text, next: next++ });
    } else if (before > 0 && after > 0 && text.startsWith(" ")) {
      before--;
      after--;
      lines.push({ kind: "context", text, old: old++, next: next++ });
    } else if (text.startsWith("--- ") && raw[i + 1]?.startsWith("+++ ")) {
      const dest = raw[++i].slice(4);
      const path = dest === "/dev/null" ? text.slice(4) : dest;
      lines.push({ kind: "file", text: path.replace(/^[ab]\//, "") });
    } else if (text && !/^(diff --git |index )/.test(text)) {
      lines.push({ kind: "meta", text });
    }
  }
  return { lines, added, deleted };
}

export const Changes = memo(function Changes({ patch }: { patch: string }) {
  const [open, setOpen] = useState(false);
  const { lines, added, deleted } = useMemo(() => readPatch(patch), [patch]);
  return (
    <details className="diff" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <FileDiff size={16} />
        Изменения
        {!!added && <span className="add">+{added}</span>}
        {!!deleted && <span className="del">−{deleted}</span>}
        <ChevronDown className="ml-auto" size={15} />
      </summary>
      {open && (
        <>
          <pre>
            <div className="patch">
              {lines.map((l, i) => (
                <div key={i} className={l.kind}>
                  {l.old || l.next ? (
                    <>
                      <span data-line={l.old} />
                      <span data-line={l.next} />
                    </>
                  ) : null}
                  {l.text}
                </div>
              ))}
            </div>
          </pre>
          <div className="patch-tools">
            <CopyText text={patch} label />
          </div>
        </>
      )}
    </details>
  );
});
