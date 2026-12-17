import { useEffect, useState } from "react";
import {
  Archive,
  ArrowUpRight,
  Check,
  ChevronDown,
  Circle,
  FileText,
  GitBranch,
  GitPullRequest,
  ListChecks,
  LoaderCircle,
  MessageSquare,
  Pin,
  Sparkles,
  X,
} from "lucide-react";
import { api, Chat, Mode, Question, Turn, Upload } from "./api";
import { Changes } from "./changes";

export const modes = { normal: "Обычный", plan: "План", review: "Ревью" };
export function ModePicker({
  mode,
  change,
  project,
  disabled,
}: {
  mode: Mode;
  change: (v: Mode) => void;
  project: boolean;
  disabled: boolean;
}) {
  const Icon =
    mode === "plan"
      ? ListChecks
      : mode === "review"
        ? GitPullRequest
        : Sparkles;
  return (
    <label className="source work-mode" data-mode={mode}>
      <Icon size={15} />
      <span>
        {mode === "normal" ? (project ? "Агент" : "Чат") : modes[mode]}
      </span>
      <ChevronDown size={13} />
      <select
        aria-label="Режим Codex"
        value={mode}
        disabled={disabled}
        onChange={(e) => change(e.target.value as Mode)}
      >
        <option value="normal">{project ? "Агент" : "Чат"}</option>
        <option value="plan">План без правок</option>
        {project && <option value="review">Ревью кода</option>}
      </select>
    </label>
  );
}

export async function readFiles(files: File[], before: Upload[]) {
  if (
    files.length + before.length > 6 ||
    [...before, ...files].reduce((n, f) => n + f.size, 0) > 8 * 1024 * 1024
  )
    throw Error("Можно прикрепить до 6 файлов общим размером до 8 МБ.");
  return Promise.all(
    files.map(
      (file) =>
        new Promise<Upload>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const url = String(reader.result);
            resolve({
              name: file.name,
              size: file.size,
              data: url.slice(url.indexOf(",") + 1),
              image: /^image\/(png|jpeg|webp)$/.test(file.type)
                ? url
                : undefined,
            });
          };
          reader.onerror = () => reject(Error("Не удалось прочитать файл."));
          reader.readAsDataURL(file);
        }),
    ),
  );
}
export function FileStrip({
  files,
  remove,
}: {
  files: Upload[];
  remove: (i: number) => void;
}) {
  return (
    <div className="file-strip">
      {files.map((f, i) => (
        <div key={i} title={f.name}>
          {f.image ? <img src={f.image} alt="" /> : <FileText size={18} />}
          <span className="truncate">
            {f.name}
            <small>{Math.ceil(f.size / 1024)} КБ</small>
          </span>
          <button
            className="icon"
            title={"Убрать " + f.name}
            onClick={() => remove(i)}
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function Questions({ value, id }: { value: Question; id: string }) {
  const [answers, set] = useState<Record<string, string>>({});
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  const filled = value.questions.every((q) => answers[q.id]?.trim());
  return (
    <form
      className="clarify"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!filled || busy) return;
        wait(true);
        try {
          await api("respond/" + id, { request: value.request, answers });
        } catch (e) {
          warn((e as Error).message);
          wait(false);
        }
      }}
    >
      {value.questions.map((q) => (
        <fieldset key={q.id}>
          <legend>{q.question}</legend>
          {q.options?.map((o) => (
            <button
              type="button"
              className="option"
              aria-pressed={answers[q.id] === o.label}
              key={o.label}
              onClick={() => set({ ...answers, [q.id]: o.label })}
            >
              <strong>{o.label}</strong>
              <small>{o.description}</small>
            </button>
          ))}
          <input
            aria-label={q.header}
            placeholder="Ваш ответ"
            maxLength={4000}
            value={answers[q.id] || ""}
            onChange={(e) => set({ ...answers, [q.id]: e.target.value })}
          />
        </fieldset>
      ))}
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={!filled || busy}>
        Ответить
      </button>
    </form>
  );
}

export function Progress({ turn: t }: { turn: Turn }) {
  const trace: string[] = JSON.parse(t.trace || "[]");
  const steps: { status: string; step: string }[] = JSON.parse(t.steps || "[]");
  return (
    <>
      {steps.length > 0 && (
        <ol className="steps">
          {steps.map((s, i) => {
            const Icon =
              s.status === "completed"
                ? Check
                : s.status === "inProgress"
                  ? LoaderCircle
                  : Circle;
            return (
              <li key={i} data-state={s.status}>
                <Icon
                  size={14}
                  className={s.status === "inProgress" ? "animate-spin" : ""}
                />
                {s.step}
              </li>
            );
          })}
        </ol>
      )}
      {!!trace.length && (
        <details className="operations">
          <summary>Действия Codex · {trace.length}</summary>
          {trace.map((s, i) => (
            <div key={i}>{s}</div>
          ))}
        </details>
      )}
      {t.question && (
        <Questions key={t.question.request} id={t.id} value={t.question} />
      )}
    </>
  );
}

export function SearchChats({
  chats,
  choose,
  archive,
}: {
  chats: Chat[];
  choose: (id: string, turn?: string) => void;
  archive: boolean;
}) {
  const [q, set] = useState("");
  const [found, results] = useState<Chat[]>([]);
  const [error, warn] = useState("");
  useEffect(() => {
    warn("");
    results([]);
    if (!q.trim()) return;
    let live = true;
    const timer = setTimeout(
      () =>
        api("chats?q=" + encodeURIComponent(q))
          .then((data) => {
            if (live) results(data);
          })
          .catch((e) => {
            if (live) warn(e.message);
          }),
      170,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q]);
  const rows = (q.trim() ? found : chats).filter((c) =>
    archive ? c.archived : !c.archived || q.trim(),
  );
  return (
    <>
      <input
        autoFocus
        aria-label="Название чата"
        value={q}
        placeholder="Искать по названию и сообщениям"
        onChange={(e) => set(e.target.value)}
      />
      {rows.map((c) => {
        const Icon = c.archived ? Archive : c.pinned ? Pin : MessageSquare;
        return (
          <button
            key={c.id}
            className="row search-hit"
            onClick={() => choose(c.id, c.turn)}
          >
            <Icon size={16} />
            <span className="min-w-0 flex-1">
              <span className="block truncate">
                {c.title || "Без названия"}
              </span>
              {c.snippet && (
                <small className="block truncate">{c.snippet}</small>
              )}
            </span>
            <ArrowUpRight size={14} />
          </button>
        );
      })}
      {!rows.length && (
        <p>{error || (archive && !q ? "Архив пуст" : "Чаты не найдены")}</p>
      )}
    </>
  );
}

type Git = {
  branch: string;
  files: string[];
  patch: string;
  staged: string;
  log: string[];
};
export function GitPanel({ id, review }: { id: string; review: () => void }) {
  const [repo, set] = useState<Git>();
  const [error, warn] = useState("");
  const [refresh, load] = useState(0);
  useEffect(() => {
    let live = true;
    set(undefined);
    warn("");
    api("projects/" + id + "/git")
      .then((data) => {
        if (live) set(data);
      })
      .catch((e) => {
        if (live) warn(e.message);
      });
    return () => {
      live = false;
    };
  }, [id, refresh]);
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {repo ? (
        <>
          <div className="repo-line">
            <GitBranch size={16} />
            <strong className="truncate">{repo.branch}</strong>
            <button onClick={() => load(refresh + 1)}>Обновить</button>
          </div>
          {repo.files.length ? (
            <pre className="git-list">{repo.files.join("\n")}</pre>
          ) : (
            <p>Нет локальных изменений.</p>
          )}
          {repo.staged && (
            <>
              <h4>В индексе</h4>
              <Changes patch={repo.staged} />
            </>
          )}
          {repo.patch && (
            <>
              <h4>Рабочая папка</h4>
              <Changes patch={repo.patch} />
            </>
          )}
          {(repo.files.length === 200 ||
            repo.staged.length > 250000 ||
            repo.patch.length > 250000) && (
            <p>Показана только часть изменений.</p>
          )}
          {repo.log.length > 0 && (
            <>
              <h4>Последние коммиты</h4>
              <pre className="git-list">{repo.log.join("\n")}</pre>
            </>
          )}
          <button className="primary" onClick={review}>
            <GitPullRequest size={16} /> Подготовить ревью
          </button>
        </>
      ) : (
        !error && <LoaderCircle className="animate-spin" size={18} />
      )}
    </>
  );
}
