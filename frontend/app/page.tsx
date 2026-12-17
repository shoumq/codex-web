"use client";
import { useEffect, useRef, useState } from "react";
import {
  Sun,
  Moon,
  ArrowUp,
  ArrowDown,
  PanelLeft,
  Search,
  MessageSquare,
  Trash2,
  Archive,
  ArchiveRestore,
  Pin,
  PinOff,
  Ellipsis,
  Paperclip,
  Globe,
  GitBranch,
  GitFork,
  Download,
  FileText,
  RotateCcw,
  UserRound,
  ListChecks,
  GitPullRequest,
  FolderOpen,
  FolderPlus,
  Files,
  Folder,
  ChartNoAxesColumn,
  PencilLine,
  Eye,
  Keyboard,
  ChevronRight,
  CircleUserRound,
  CircleAlert,
  Square,
  X,
  ChevronDown,
  LoaderCircle,
  Maximize2,
  Minimize2,
  CircleHelp,
  SquarePen,
} from "lucide-react";
import { Changes } from "./changes";
import { Accounts } from "./accounts";
import { Limits } from "./limits";
import dynamic from "next/dynamic";
import { Answer, CopyText, Logo, DeskCat } from "./visual";
import {
  api,
  init,
  stream,
  pending,
  Turn,
  Chat,
  Account,
  Project,
  Model,
  basename,
  Mode,
  Upload,
} from "./api";

import {
  FileStrip,
  GitPanel,
  ModePicker,
  Progress,
  SearchChats,
  readFiles,
  modes,
} from "./tools";

const Editor = dynamic(() => import("./editor"), { ssr: false });
const efforts: Record<string, string> = {
  minimal: "Минимальный",
  low: "Низкий",
  medium: "Средний",
  high: "Высокий",
  xhigh: "Очень высокий",
  none: "Без рассуждений",
};
function chatDate(timestamp: number) {
  const date = new Date(timestamp * 1000);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" })
    : date
        .toLocaleDateString("ru", { day: "numeric", month: "short" })
        .replace(".", "");
}

function ThemeToggle() {
  const [light, setLight] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setLight(document.documentElement.dataset.theme === "light");
  }, []);

  async function toggle() {
    const theme = light ? "dark" : "light";
    document.documentElement.dataset.theme = theme;
    // Keep button text and backgrounds in sync even when WebKit pauses animations.
    for (const animation of document.getAnimations()) {
      if (animation instanceof CSSTransition) animation.finish();
    }
    setLight(!light);
    setSaving(true);
    setError("");
    try {
      await api("appearance", { theme });
    } catch {
      setError("Не удалось сохранить тему.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {error && (
        <span role="alert" className="failure text-xs">
          {error}
        </span>
      )}
      <button
        type="button"
        className="icon theme-toggle"
        role="switch"
        aria-label="Светлая тема"
        aria-checked={light}
        title={light ? "Включить тёмную тему" : "Включить светлую тему"}
        disabled={saving}
        onClick={toggle}
      >
        {light ? <Moon size={18} /> : <Sun size={18} />}
      </button>
    </>
  );
}

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [railWidth, resizeRail] = useState<number>();
  const [folded, setFolded] = useState<string[]>([]);
  const [folder, setFolder] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState(false);
  const [write, setWrite] = useState(true);
  const [models, setModels] = useState<Model[]>([]);
  const [model, setModel] = useState("");
  const [effort, setEffort] = useState("");
  const [modelError, setModelError] = useState("");
  const [loading, setLoading] = useState(false);
  const [chats, setChats] = useState<Chat[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [chat, setChat] = useState("");
  const [update, setUpdate] = useState<string>();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [network, setNetwork] = useState("");
  const [working, setWorking] = useState("");
  const [warning, warn] = useState("");
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useState<Mode>("normal");
  const [web, setWeb] = useState(false);
  const [account, setAccount] = useState("");
  const [files, attach] = useState<Upload[]>([]);
  const [reading, read] = useState(false);
  const [manageChat, manageTitle] = useState<Chat>();
  const [newTitle, rename] = useState("");
  const [feedback, report] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const compose = useRef({
    text: draft,
    files,
    folder,
    mode,
    web,
    account,
    write,
    model,
    effort,
  });
  compose.current = {
    text: draft,
    files,
    folder,
    mode,
    web,
    account,
    write,
    model,
    effort,
  };
  const drafts = useRef(new Map<string, typeof compose.current>());
  const [preview, setPreview] = useState<{
    name: string;
    text?: string;
    image?: string;
  }>();
  const jump = useRef<string | undefined>(undefined);
  const [panel, setPanel] = useState(false);
  const [dialog, show] = useState("");
  const modal = useRef<HTMLDialogElement>(null);
  const selectedAccount = useRef<string | null>(null);
  useEffect(() => {
    if (!dialog) return;
    modal.current?.showModal();
    if (dialog === "browser" && selectedAccount.current) {
      document
        .getElementById("account-" + selectedAccount.current)
        ?.scrollIntoView({ block: "nearest" });
      selectedAccount.current = null;
    }
    if (dialog === "search") modal.current?.querySelector("input")?.focus();
  }, [dialog]);
  const [sending, setSending] = useState(false);

  const [expanded, expand] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [stopping, stopWait] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const current = useRef("");
  const sendingRef = useRef(false);
  const active = turns.find(pending)?.id;
  const selected = chats.find((c) => c.id === chat);
  const title = selected?.title;
  const projectId = selected ? selected.project : folder;
  const project = projects.find((p) => p.id === projectId);
  const choice = models.find((m) => (model ? m.id === model : m.default));
  const level = effort || choice?.defaultEffort || "";
  const available = !loading && !sending && !picking && !reading;
  const empty = !turns.length;
  const connected = accounts.filter((p) => p.enabled);
  const ready = connected.length > 0;
  const unarchived = chats.filter((c) => !c.archived);
  const onlineIds = connected.map((p) => p.id).join(",");
  useEffect(() => {
    init();
  }, []);
  useEffect(() => {
    let ignore = false;
    api("models")
      .then((data) => {
        if (!ignore) {
          setModels(data);
          setModelError("");
        }
      })
      .catch((e) => {
        if (!ignore) setModelError(e.message);
      });
    return () => {
      ignore = true;
    };
  }, [onlineIds]);

  function reveal(id: string | null) {
    if (id) setFolded((prev) => prev.filter((key) => key !== id));
  }
  async function selectProject(id: string | null) {
    if (sendingRef.current || loading) return;
    if (!id && mode === "review") setMode("normal");
    if (turns.length || selected) {
      const unsent = draft;
      await choose();
      setDraft(unsent);
      attach(files);
    }
    setFolder(id);
    reveal(id);
    setWrite(true);
    show("");
    if (window.innerWidth <= 760) setPanel(false);
    box.current?.focus();
  }
  async function pick() {
    if (picking) return;
    setPicking(true);
    setError("");
    show("");
    try {
      const data = await api("projects", {});
      if (data) {
        setProjects((prev) => [data, ...prev.filter((p) => p.id !== data.id)]);
        await selectProject(data.id);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPicking(false);
    }
  }
  async function check() {
    try {
      const status = await api("status");
      setAccounts(status.accounts);
      setUpdate(status.update);
      setNetwork("");
    } catch (e) {
      setNetwork(
        e instanceof TypeError
          ? "Связь с GPT Studio потеряна."
          : (e as Error).message,
      );
    }
  }
  async function manage(id: string, action: string) {
    if (working) return;
    setWorking(id || "add");
    warn("");
    try {
      await api(id ? "accounts/" + id + "/" + action : "accounts", {});
    } catch (e) {
      warn((e as Error).message);
    } finally {
      await check();
      setWorking("");
    }
  }
  async function list() {
    try {
      setChats(await api("chats"));
    } catch {}
  }
  async function choose(
    id?: string,
    keep: string | null = projectId,
    target?: string,
  ) {
    if (sendingRef.current) return;
    const next = id || crypto.randomUUID();
    jump.current = target;
    if (current.current) {
      const value = compose.current;
      if (value.text || value.files.length)
        drafts.current.set(current.current, value);
      else drafts.current.delete(current.current);
    }
    const saved = drafts.current.get(next);
    setMode(saved?.mode || "normal");
    setWeb(saved?.web || false);
    setAccount(saved?.account || "");
    setFolder(id ? saved?.folder || null : keep);
    if (saved) {
      setModel(saved.model);
      setEffort(saved.effort);
    }
    reveal(id ? chats.find((c) => c.id === id)?.project || null : keep);
    setLoading(!!id);
    setWrite(saved?.write ?? true);
    current.current = next;
    setChat(next);
    setTurns([]);
    setError("");
    setDraft(saved?.text || "");
    attach(saved?.files || []);
    expand(false);
    show("");
    follow.current = true;
    setScrolled(false);
    if (window.innerWidth <= 760) setPanel(false);
    if (id) {
      sessionStorage.setItem("chat", id);
      try {
        const rows = await api("chats/" + id);
        if (current.current === id) {
          setTurns(rows);
          const last = rows.at(-1);
          if (last && !saved) {
            setWrite(last.access === "workspace-write");
            setMode(last.mode || "normal");
            setWeb(!!last.web);
            setModel(last.model);
            setEffort(last.effort);
          }
        }
      } catch (e) {
        setError((e as Error).message);
      } finally {
        if (current.current === id) setLoading(false);
      }
    } else {
      sessionStorage.removeItem("chat");
      box.current?.focus();
    }
  }
  useEffect(() => {
    api("projects")
      .then(setProjects)
      .catch((e) => setError(e.message));
    check();
    list();
    choose(sessionStorage.getItem("chat") || undefined);
    setPanel(window.innerWidth > 760);
    const timer = setInterval(() => {
      check();
      list();
    }, 2500);
    function shortcuts(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "F1") {
        e.preventDefault();
        show("help");
      }
      if (e.key === "Escape") {
        show("");
        expand(false);
        if (window.innerWidth <= 760) setPanel(false);
      }
      if (e.ctrlKey || e.metaKey) {
        if (e.code === "KeyK") {
          e.preventDefault();
          show("search");
        }
      }
    }
    window.addEventListener("keydown", shortcuts);
    return () => {
      clearInterval(timer);
      window.removeEventListener("keydown", shortcuts);
    };
  }, []);
  useEffect(() => {
    function newChat(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === "KeyO") {
        e.preventDefault();
        choose();
      }
    }
    window.addEventListener("keydown", newChat);
    return () => window.removeEventListener("keydown", newChat);
  }, [projectId]);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    stopWait(false);
    async function read() {
      while (!controller.signal.aborted) {
        try {
          await stream(active!, controller.signal, (data) => {
            setTurns((prev) =>
              prev.map((t) => (t.id === active ? { ...t, ...data } : t)),
            );
            setError("");
          });
          check();
          list();
          break;
        } catch {
          if (controller.signal.aborted) return;
          setError("Поток прерван. Восстанавливаем соединение…");
          await new Promise((resolve) => setTimeout(resolve, 1500));
        }
      }
    }
    read();
    return () => controller.abort();
  }, [active]);
  useEffect(() => {
    const input = box.current;
    if (input) {
      input.style.height = "auto";
      input.style.height = input.scrollHeight + "px";
    }
  }, [draft, expanded, chat]);
  function toEnd() {
    follow.current = true;
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }
  useEffect(() => {
    if (jump.current && turns.length) {
      const el = document.getElementById("turn-" + jump.current);
      jump.current = undefined;
      if (el) {
        follow.current = false;
        el.scrollIntoView({ block: "start" });
        return;
      }
    }
    if (follow.current) toEnd();
  }, [turns]);
  async function addFiles(items: File[]) {
    if (!items.length || reading || sendingRef.current) return;
    const owner = current.current;
    read(true);
    setError("");
    try {
      if (mode === "review")
        throw Error("Для вложений переключитесь из ревью в чат или план.");
      const next = await readFiles(items, files);
      if (owner === current.current) attach((prev) => [...prev, ...next]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      read(false);
    }
  }
  function changeMode(value: Mode) {
    if (value === "review" && files.length) {
      setError("Уберите вложения перед ревью кода.");
      return;
    }
    setError("");
    setMode(value);
    if (value === "review") setWeb(false);
    box.current?.focus();
  }
  async function changeChat(c: Chat, body: Partial<Chat>) {
    try {
      await api("chats/" + c.id + "/change", body);
      await list();
      show("");
      if (body.archived && chat === c.id) choose(undefined, c.project);
    } catch (e) {
      report((e as Error).message);
    }
  }
  function options(c: Chat) {
    manageTitle(c);
    rename(c.title);
    report("");
    show("chat");
  }
  async function branch(t: Turn, edit = false) {
    try {
      const data = edit && t.files ? await api("attachments/" + t.id) : [];
      const restored: Upload[] = data.map(
        (f: { name: string; text?: string; image?: string }) => {
          const bytes = new TextEncoder().encode(f.text || "");
          const data = f.image
            ? f.image.split(",")[1]
            : btoa(Array.from(bytes, (c) => String.fromCharCode(c)).join(""));
          return {
            name:
              f.text && /\.(pdf|docx)$/i.test(f.name)
                ? f.name + ".txt"
                : f.name,
            data,
            image: f.image,
            size: Math.ceil(data.length * 0.75),
          };
        },
      );
      const { id } = await api("chats/" + t.chat + "/fork", {
        turn: t.id,
        include: !edit,
      });
      await list();
      if (current.current !== t.chat) return;
      await choose(id);
      if (edit && current.current === id) {
        setDraft(t.prompt);
        attach(restored);
        setMode(t.mode || "normal");
        setWeb(!!t.web);
        setModel(t.model);
        setEffort(t.effort);
        setWrite(t.access === "workspace-write");
        box.current?.focus();
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function send() {
    if (
      (!draft.trim() && !files.length) ||
      sendingRef.current ||
      active ||
      reading ||
      selected?.archived
    )
      return;

    if (!ready) {
      show("browser");
      return;
    }
    if (loading || picking) return;
    if (model && !choice) {
      setError("Смените недоступную модель.");
      return;
    }
    const body = {
      chat,
      id: crypto.randomUUID(),
      prompt: draft.trim() || "Проанализируй вложения.",
      mode,
      web,
      account: account || null,
      files: files.map(({ name, data }) => ({ name, data })),
      project: projectId,
      model,
      effort,
      access:
        project && write && mode === "normal" ? "workspace-write" : "read-only",
    };
    setError("");
    sendingRef.current = true;
    setSending(true);
    expand(false);
    try {
      const turn = await api("send", body);
      sessionStorage.setItem("chat", chat);
      follow.current = true;
      setTurns((prev) => [...prev, turn]);
      check();
      setDraft("");
      attach([]);
      drafts.current.delete(chat);
      list();
    } catch (e) {
      if (e instanceof TypeError) {
        sessionStorage.setItem("chat", chat);
        setDraft("");
        setError(
          "Подтверждение потеряно. Обновите страницу и проверьте историю перед повтором.",
        );
      } else setError((e as Error).message);
      check();
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }
  async function stop() {
    stopWait(true);
    try {
      await api("stop/" + active, {});
    } catch {
      stopWait(false);
      setError(
        "Не удалось остановить генерацию. Проверьте подключение к Codex.",
      );
    }
  }
  const loose = unarchived.filter((c) => !c.project);
  function chatRow(c: Chat) {
    return (
      <div key={c.id} className="thread-link">
        <button
          title={c.title}
          onClick={() => choose(c.id)}
          aria-current={c.id === chat ? "page" : undefined}
          className={"row chat-row " + (c.id === chat ? "selected" : "")}
        >
          {!!c.pinned && <Pin size={12} />}
          <span className="truncate">{c.title}</span>
          {["pending", "streaming", "queued"].includes(c.state) ? (
            <LoaderCircle
              size={13}
              className="animate-spin ml-auto"
              aria-label="В работе"
            />
          ) : c.state === "error" ? (
            <CircleAlert
              size={14}
              className="ml-auto failure"
              aria-label="Ошибка"
            />
          ) : (
            <time className="ml-auto">{chatDate(c.updated)}</time>
          )}
        </button>
        <button
          className="icon more"
          title={"Действия · " + c.title}
          onClick={() => options(c)}
        >
          <Ellipsis size={15} />
        </button>
      </div>
    );
  }
  const message = error || network || modelError;
  return (
    <div className="shell flex">
      {panel && (
        <button
          aria-label="Закрыть панель"
          className="shade"
          onClick={() => setPanel(false)}
        />
      )}
      <aside className={panel ? "open" : ""} style={{ width: railWidth }}>
        <div
          className="resize"
          title="Ширина панели · Двойной щелчок для сброса"
          role="separator"
          aria-label="Ширина панели"
          aria-orientation="vertical"
          tabIndex={0}
          aria-valuenow={railWidth}
          aria-valuemin={204}
          aria-valuemax={460}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId))
              resizeRail(
                Math.max(
                  204,
                  Math.min(e.clientX, 460, window.innerWidth - 500),
                ),
              );
          }}
          onDoubleClick={() => resizeRail(undefined)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              const width = e.currentTarget.parentElement!.offsetWidth;
              resizeRail(
                Math.max(
                  204,
                  Math.min(
                    width + (e.key === "ArrowLeft" ? -12 : 12),
                    460,
                    window.innerWidth - 500,
                  ),
                ),
              );
            }
            if (e.key === "Home") resizeRail(undefined);
          }}
        />

        <div className="brand">
          <Logo size={24} full />
          <button
            className="icon ml-auto"
            title="Свернуть панель"
            onClick={() => setPanel(false)}
          >
            <PanelLeft size={17} />
          </button>
        </div>
        <nav>
          <button
            className="row"
            onClick={() => choose()}
            title="Новый чат (Ctrl+Shift+O)"
          >
            <SquarePen size={17} />
            Новый чат
          </button>
          <button
            className="row"
            onClick={() => {
              show("search");
            }}
          >
            <Search size={17} />
            Поиск чатов<kbd className="ml-auto">Ctrl K</kbd>
          </button>
          {chats.some((c) => c.archived) && (
            <button className="row" onClick={() => show("archive")}>
              <Archive size={16} />
              Архив
            </button>
          )}
        </nav>
        <div className="history flex-1 overflow-y-auto">
          {Array.from(drafts.current.entries())
            .filter(([id]) => id !== chat && !chats.some((c) => c.id === id))
            .map(([id, d]) => (
              <button
                key={id}
                className="row"
                onClick={() => choose(id, d.folder)}
                title="Продолжить черновик"
              >
                <PencilLine size={14} />
                <span className="truncate">
                  Черновик · {d.text || d.files[0]?.name}
                </span>
              </button>
            ))}

          <h3>
            Проекты
            {!!projects.length && (
              <button
                className="icon"
                title="Открыть папку"
                aria-label="Открыть папку"
                disabled={!available}
                onClick={pick}
              >
                <FolderPlus size={16} />
              </button>
            )}
          </h3>
          {!projects.length && (
            <button className="row" disabled={!available} onClick={pick}>
              <FolderPlus size={17} />
              {picking ? "Выбор папки…" : "Открыть папку"}
            </button>
          )}
          {projects.map((p) => {
            const threads = unarchived.filter((c) => c.project === p.id);
            const closed = folded.includes(p.id);
            return (
              <div key={p.id} className="project-group">
                <div
                  className={
                    "project-row " +
                    (p.id === projectId && !title ? "selected" : "")
                  }
                >
                  <button
                    className="row"
                    title={p.path}
                    disabled={!available}
                    onClick={() => selectProject(p.id)}
                  >
                    {p.id === projectId ? (
                      <FolderOpen size={17} />
                    ) : (
                      <Folder size={17} />
                    )}
                    <span className="truncate">{basename(p.path)}</span>
                  </button>
                  {!!threads.length && (
                    <button
                      className="icon"
                      aria-expanded={!closed}
                      title={closed ? "Показать чаты" : "Скрыть чаты"}
                      onClick={() =>
                        setFolded((prev) =>
                          closed
                            ? prev.filter((k) => k !== p.id)
                            : [...prev, p.id],
                        )
                      }
                    >
                      {closed ? (
                        <ChevronRight size={14} />
                      ) : (
                        <ChevronDown size={14} />
                      )}
                    </button>
                  )}
                </div>
                {!closed && threads.map(chatRow)}
              </div>
            );
          })}
          {!!loose.length && (
            <>
              <h3>{projects.length ? "Без проекта" : "Чаты"}</h3>
              {loose.map(chatRow)}
            </>
          )}
        </div>
        {ready && !network && (
          <div className="rail-limits">
            {connected.map((account) => (
              <button
                key={account.id}
                onClick={() => {
                  selectedAccount.current = account.id;
                  show("browser");
                }}
                className="limit-link"
                title="Все лимиты и время сброса"
              >
                <span className="limit-heading">
                  {connected.length > 1
                    ? account.label + " · Остаток"
                    : "Остаток лимитов"}
                  <ChevronRight size={13} />
                </span>
                <Limits account={account} compact />
              </button>
            ))}
          </div>
        )}
        {update && (
          <p role="status" className="px-3 py-2 text-xs text-[var(--muted)]">
            Версия {update} установится при выходе из GPT Studio.
          </p>
        )}
        <div className="rail-foot">
          <button className="status row" onClick={() => show("browser")}>
            <CircleUserRound size={20} />
            {network
              ? "Нет связи"
              : connected.length
                ? "Аккаунты · " + connected.length
                : "Войти в ChatGPT"}
            {ready && <i className="dot ready" />}
          </button>
          <button
            className="icon"
            title="Справка (F1)"
            onClick={() => show("help")}
          >
            <CircleHelp size={17} />
          </button>
        </div>
      </aside>
      <main className="relative min-w-0 flex flex-col flex-1">
        <header>
          {!panel && (
            <button
              className="icon"
              title="Открыть панель"
              onClick={() => setPanel(true)}
            >
              <PanelLeft size={18} />
            </button>
          )}
          <button
            className="model"
            title={project?.path || "Выбрать проект"}
            onClick={() => (projects.length ? show("projects") : pick())}
            disabled={!available}
          >
            {project ? <FolderOpen size={16} /> : <Folder size={16} />}
            <span className="truncate">
              {project ? basename(project.path) : "Выбрать проект"}
            </span>
            <ChevronDown size={13} />
          </button>
          {title && (
            <>
              <span className="divider">/</span>
              <span className="title truncate">{title}</span>
              <button
                className="icon"
                title="Действия с чатом"
                onClick={() => options(selected!)}
              >
                <Ellipsis size={16} />
              </button>
            </>
          )}
          <span className="ml-auto" />
          {project && (
            <button
              className="icon"
              title="Изменения Git"
              onClick={() => show("git")}
            >
              <GitBranch size={16} />
            </button>
          )}
          {project && (
            <button className="open-files" onClick={() => setEditing(true)}>
              <Files size={16} />
              Файлы
            </button>
          )}
          {!panel && (
            <button
              className="icon"
              title="Аккаунты"
              onClick={() => show("browser")}
            >
              <CircleUserRound size={18} />
            </button>
          )}
          <ThemeToggle />
          <button
            className="icon"
            title="Горячие клавиши"
            onClick={() => show("keys")}
          >
            <Keyboard size={18} />
          </button>
        </header>
        {!empty && (
          <div
            className="thread overflow-y-auto flex-1"
            ref={scroll}
            onScroll={(e) => {
              const el = e.currentTarget;
              follow.current =
                el.scrollHeight - el.scrollTop - el.clientHeight < 80;
              setScrolled(!follow.current);
            }}
          >
            <div className="column">
              {turns.map((t) => (
                <article key={t.id} id={"turn-" + t.id}>
                  <div className="bubble">
                    {t.files && (
                      <div className="sent-files">
                        {JSON.parse(t.files).map((name: string, i: number) => (
                          <button
                            key={i}
                            onClick={async () => {
                              try {
                                const items = await api("attachments/" + t.id);
                                if (current.current === t.chat) {
                                  setPreview(items[i]);
                                  show("preview");
                                }
                              } catch (e) {
                                setError((e as Error).message);
                              }
                            }}
                          >
                            <FileText size={13} />
                            {name}
                          </button>
                        ))}
                      </div>
                    )}
                    {t.prompt}
                  </div>
                  <div className="byline flex gap-2 items-center">
                    <Logo size={19} />
                    {t.model || "Codex CLI"}
                    <small className="by-account">{t.label}</small>
                    {t.mode && t.mode !== "normal" && (
                      <small className="transfer-tag">{modes[t.mode]}</small>
                    )}
                    {!!t.web && <Globe size={14} aria-label="Веб-поиск" />}
                    {t.transferred > 0 && (
                      <small
                        className="transfer-tag"
                        title="В этот аккаунт переданы пропущенные вопросы и ответы"
                      >
                        Контекст +{t.transferred}
                      </small>
                    )}
                  </div>
                  {t.omitted > 0 && (
                    <div className="notice">
                      Из-за размера часть истории сокращена. Затронуто пар
                      сообщений — {t.omitted}.
                    </div>
                  )}
                  <Progress turn={t} />
                  {t.answer && <Answer text={t.answer} />}
                  {t.diff && <Changes patch={t.diff} />}
                  {pending(t) ? (
                    <span className="writing">
                      {stopping
                        ? "Останавливаем…"
                        : t.state === "queued"
                          ? "В очереди"
                          : t.activity ||
                            (t.answer ? "Печатает…" : "Ожидание ответа…")}
                    </span>
                  ) : (
                    <div className="flex items-center gap-3 mt-2 text-xs text-[var(--muted)]">
                      {t.answer && <CopyText text={t.answer} />}
                      <button
                        className="copy"
                        disabled={!available}
                        title="Изменить и повторить в новой ветке"
                        onClick={() => branch(t, true)}
                      >
                        <RotateCcw size={15} />
                      </button>
                      <button
                        className="copy"
                        disabled={!available}
                        title="Создать ветку после ответа"
                        onClick={() => branch(t)}
                      >
                        <GitFork size={15} />
                      </button>
                      {t.mode === "plan" &&
                        t.state === "done" &&
                        project &&
                        t === turns.at(-1) && (
                          <button
                            className="copy"
                            disabled={!!draft || !!files.length}
                            onClick={() => {
                              changeMode("normal");
                              setWrite(true);
                              setDraft(
                                "Выполни предложенный план и проверь результат.",
                              );
                            }}
                          >
                            Перейти к выполнению
                          </button>
                        )}
                      {t.tokens > 0 && (
                        <span className="ml-auto">
                          {t.tokens.toLocaleString("ru")} ток.
                        </span>
                      )}
                      {t.state === "stopped" && "Остановлено"}
                    </div>
                  )}
                  {t.error && (
                    <p role="alert" className="notice">
                      {t.error}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </div>
        )}
        <div
          className={
            empty ? "welcome flex-1 flex flex-col overflow-y-auto" : "bottom"
          }
        >
          <div className="column relative">
            {scrolled && !empty && (
              <button
                className="jump icon"
                onClick={toEnd}
                title="К последнему ответу"
              >
                <ArrowDown size={18} />
              </button>
            )}
            {message && (
              <div className="notice" role="alert">
                {message}
              </div>
            )}
            {empty && (
              <div className="desk">
                <h1>{loading ? "Загрузка…" : "Новая задача"}</h1>
                {!loading && <DeskCat awake={!!draft} />}
              </div>
            )}
            {!!selected?.archived ? (
              <button
                className="primary mx-auto mb-4"
                onClick={() => changeChat(selected, { archived: 0 })}
              >
                <ArchiveRestore size={16} />
                Вернуть из архива
              </button>
            ) : (
              <>
                <div
                  className={"composer " + (expanded ? "expanded" : "")}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    addFiles(Array.from(e.dataTransfer.files));
                  }}
                >
                  <input
                    ref={input}
                    hidden
                    multiple
                    type="file"
                    aria-label="Файлы для сообщения"
                    onChange={(e) => {
                      addFiles(Array.from(e.target.files || []));
                      e.target.value = "";
                    }}
                  />
                  {!!files.length && (
                    <FileStrip
                      files={files}
                      remove={(i) =>
                        attach(files.filter((_, index) => index !== i))
                      }
                    />
                  )}
                  {reading && <small>Читаю вложения…</small>}
                  <textarea
                    ref={box}
                    aria-label="Сообщение"
                    rows={1}
                    onPaste={(e) => {
                      if (e.clipboardData.files.length) {
                        e.preventDefault();
                        addFiles(Array.from(e.clipboardData.files));
                      }
                    }}
                    disabled={sending}
                    placeholder={
                      mode === "plan"
                        ? "Что нужно спланировать?"
                        : mode === "review"
                          ? "Какие изменения в проекте проверить?"
                          : project
                            ? "Что нужно изменить или проверить?"
                            : "Опишите задачу или задайте вопрос…"
                    }
                    value={draft}
                    maxLength={60000}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        !e.shiftKey &&
                        !e.nativeEvent.isComposing
                      ) {
                        e.preventDefault();
                        send();
                      }
                    }}
                  />
                  <div className="controls">
                    <button
                      className="icon"
                      disabled={!available || mode === "review"}
                      title="Прикрепить файлы"
                      onClick={() => input.current?.click()}
                    >
                      <Paperclip size={17} />
                    </button>
                    <button
                      className="icon web"
                      disabled={mode === "review" || sending}
                      title="Поиск в интернете"
                      aria-pressed={web}
                      onClick={() => setWeb(!web)}
                    >
                      <Globe size={17} />
                    </button>
                    <label className="source" title="Модель Codex">
                      <span className="truncate">
                        {model
                          ? choice?.name || model
                          : connected.length > 1
                            ? "Автовыбор модели"
                            : choice?.name || "Модель"}
                      </span>
                      <ChevronDown size={13} />
                      <select
                        aria-label="Модель"
                        value={model}
                        onChange={(e) => {
                          setModel(e.target.value);
                          setEffort(
                            models.find((m) => m.id === e.target.value)
                              ?.defaultEffort || "",
                          );
                          setError("");
                        }}
                      >
                        <option value="">По умолчанию</option>
                        {model && !choice && (
                          <option disabled value={model}>
                            {model} недоступна
                          </option>
                        )}
                        {models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    {!!choice?.efforts.length &&
                      (model || connected.length <= 1) && (
                        <label className="source" title="Уровень рассуждений">
                          <ChartNoAxesColumn size={15} />
                          <span className="truncate">
                            {efforts[level] || level || "Авто"}
                          </span>
                          <ChevronDown size={13} />
                          <select
                            aria-label="Уровень рассуждений"
                            value={level}
                            onChange={(e) => {
                              setModel(choice.id);
                              setEffort(e.target.value);
                            }}
                          >
                            {choice.efforts.map((v) => (
                              <option key={v} value={v}>
                                {efforts[v] || v}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    <span className="flex-1" />
                    {draft.length > 5000 && (
                      <small>{draft.length} / 60000</small>
                    )}
                    <button
                      className="icon"
                      onClick={() => {
                        expand(!expanded);
                        box.current?.focus();
                      }}
                      title={expanded ? "Свернуть" : "Развернуть"}
                    >
                      {expanded ? (
                        <Minimize2 size={16} />
                      ) : (
                        <Maximize2 size={16} />
                      )}
                    </button>
                    {active ? (
                      <button
                        aria-label="Остановить"
                        disabled={stopping}
                        className="send"
                        onClick={stop}
                      >
                        <Square size={15} fill="currentColor" />
                      </button>
                    ) : (
                      <button
                        className="send"
                        aria-label="Отправить"
                        disabled={
                          (!draft.trim() && !files.length) || !available
                        }
                        onClick={send}
                      >
                        <ArrowUp size={19} strokeWidth={2.25} />
                      </button>
                    )}
                  </div>
                </div>
                <div className="under">
                  <ModePicker
                    mode={mode}
                    change={changeMode}
                    project={!!project}
                    disabled={!available}
                  />
                  {mode !== "normal" && (
                    <span className="safe-mode">
                      <Eye size={14} /> Только чтение
                    </span>
                  )}
                  {project && mode === "normal" && (
                    <label className="source" title="Разрешения Codex">
                      {write ? <PencilLine size={15} /> : <Eye size={16} />}
                      <span className="truncate">
                        {write ? "Правки в проекте" : "Только чтение"}
                      </span>
                      <ChevronDown size={13} />
                      <select
                        aria-label="Разрешения Codex"
                        value={write ? "write" : "read"}
                        onChange={(e) => setWrite(e.target.value === "write")}
                      >
                        <option value="write">Правки в проекте</option>
                        <option value="read">Только чтение</option>
                      </select>
                    </label>
                  )}

                  {(connected.length > 1 || account) && (
                    <label className="source" title="Аккаунт для запроса">
                      <UserRound size={14} />
                      <span className="truncate">
                        {account
                          ? connected.find((c) => c.id === account)?.label ||
                            "Недоступен"
                          : "По очереди"}
                      </span>
                      <ChevronDown size={12} />
                      <select
                        aria-label="Аккаунт для запроса"
                        value={account}
                        onChange={(e) => setAccount(e.target.value)}
                      >
                        <option value="">По очереди</option>
                        {account &&
                          !connected.some((c) => c.id === account) && (
                            <option disabled value={account}>
                              Недоступен
                            </option>
                          )}
                        {connected.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {web && (
                    <button className="search-on" onClick={() => setWeb(false)}>
                      Веб-поиск <X size={12} />
                    </button>
                  )}
                  {empty && !web && (
                    <button
                      className="keyhint ml-auto"
                      title="Горячие клавиши"
                      onClick={() => show("keys")}
                    >
                      <kbd>Shift</kbd>
                      <kbd>Enter</kbd> новая строка
                    </button>
                  )}
                </div>
                {empty &&
                  !loading &&
                  !draft &&
                  !files.length &&
                  mode === "normal" && (
                    <div className="starters">
                      <button onClick={() => changeMode("plan")}>
                        <ListChecks size={15} />
                        Составить план
                      </button>
                      {project ? (
                        <button
                          onClick={() => {
                            changeMode("review");
                            setDraft(
                              "Проверь незакоммиченные изменения. Найди ошибки и укажи файлы и строки.",
                            );
                          }}
                        >
                          <GitPullRequest size={15} />
                          Проверить код
                        </button>
                      ) : (
                        <button onClick={() => input.current?.click()}>
                          <FileText size={15} />
                          Разобрать файл
                        </button>
                      )}
                      <button
                        aria-pressed={web}
                        onClick={() => {
                          setWeb(!web);
                          box.current?.focus();
                        }}
                      >
                        <Globe size={15} />
                        Искать в сети
                      </button>
                    </div>
                  )}
              </>
            )}
          </div>
        </div>
      </main>
      {editing && project && (
        <Editor
          project={project}
          close={() => setEditing(false)}
          mention={(path) => {
            setDraft(
              (prev) =>
                prev + (prev ? " " : "") + "@" + JSON.stringify(path) + " ",
            );
            setEditing(false);
            box.current?.focus();
          }}
        />
      )}
      {dialog && (
        <dialog
          ref={modal}
          onCancel={() => show("")}
          aria-labelledby="modal-heading"
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) show("");
          }}
        >
          <section
            className={
              dialog === "browser"
                ? "accounts-panel"
                : dialog === "git" || dialog === "preview"
                  ? "git-panel"
                  : undefined
            }
          >
            <div className="modal-title flex items-center justify-between mb-4">
              <h2 id="modal-heading">
                {
                  {
                    browser: "Аккаунты ChatGPT",
                    keys: "Горячие клавиши",

                    search: "Поиск чатов",
                    preview: preview?.name,
                    remove: "Удалить чат?",
                    archive: "Архив",
                    chat: "Действия с чатом",
                    git: "Изменения Git",
                    projects: "Выбрать проект",
                    help: "Как пользоваться GPT Studio",
                  }[dialog]
                }
              </h2>
              <button className="icon" onClick={() => show("")} title="Закрыть">
                <X size={18} />
              </button>
            </div>
            {dialog === "search" || dialog === "archive" ? (
              <SearchChats
                chats={chats}
                archive={dialog === "archive"}
                choose={(id, turn) => choose(id, null, turn)}
              />
            ) : (
              <>
                {dialog === "git" && project && (
                  <GitPanel
                    id={project.id}
                    review={() => {
                      if (files.length) {
                        setError("Уберите вложения перед ревью кода.");
                        show("");
                        return;
                      }
                      show("");
                      changeMode("review");
                      setDraft(
                        (d) =>
                          d ||
                          "Проверь незакоммиченные изменения. Найди ошибки и укажи файлы и строки.",
                      );
                    }}
                  />
                )}
                {dialog === "preview" &&
                  preview &&
                  (preview.image ? (
                    <img
                      src={preview.image}
                      alt={preview.name}
                      className="max-h-[60vh] mx-auto"
                    />
                  ) : (
                    <pre className="preview-text">{preview.text}</pre>
                  ))}
                {dialog === "remove" && manageChat && (
                  <>
                    <p>
                      «{manageChat.title}» и его вложения исчезнут из локальной
                      истории GPT Studio. Восстановить чат нельзя. Ветки и
                      данные Codex CLI сохранятся.
                    </p>
                    <div className="flex justify-end gap-3">
                      <button onClick={() => show("chat")}>Отмена</button>
                      <button
                        className="primary"
                        onClick={async () => {
                          try {
                            await api("chats/" + manageChat.id + "/delete", {});
                            if (chat === manageChat.id)
                              await choose(undefined, manageChat.project);
                            drafts.current.delete(manageChat.id);
                            await list();
                            show("");
                          } catch (e) {
                            report((e as Error).message);
                          }
                        }}
                      >
                        Удалить чат
                      </button>
                    </div>
                    {feedback && <p role="alert">{feedback}</p>}
                  </>
                )}
                {dialog === "chat" && manageChat && (
                  <>
                    <form
                      className="rename"
                      onSubmit={(e) => {
                        e.preventDefault();
                        changeChat(manageChat, { title: newTitle });
                      }}
                    >
                      <input
                        aria-label="Имя чата"
                        maxLength={120}
                        value={newTitle}
                        onChange={(e) => rename(e.target.value)}
                      />
                      <button
                        className="primary"
                        disabled={
                          !newTitle.trim() || newTitle === manageChat.title
                        }
                      >
                        Сохранить
                      </button>
                    </form>
                    <button
                      className="row"
                      onClick={() =>
                        changeChat(manageChat, {
                          pinned: !manageChat.pinned ? 1 : 0,
                        })
                      }
                    >
                      {manageChat.pinned ? (
                        <>
                          <PinOff size={16} />
                          Открепить
                        </>
                      ) : (
                        <>
                          <Pin size={16} />
                          Закрепить
                        </>
                      )}
                    </button>
                    <button
                      className="row"
                      onClick={() =>
                        changeChat(manageChat, {
                          archived: manageChat.archived ? 0 : 1,
                        })
                      }
                    >
                      {manageChat.archived ? (
                        <>
                          <ArchiveRestore size={16} />
                          Вернуть из архива
                        </>
                      ) : (
                        <>
                          <Archive size={16} />В архив
                        </>
                      )}
                    </button>
                    <button
                      className="row"
                      onClick={() =>
                        api("chats/" + manageChat.id + "/export", {})
                          .then((d) => report("Сохранено в " + d.path))
                          .catch((e) => report(e.message))
                      }
                    >
                      <Download size={16} />
                      Экспорт в Markdown
                    </button>
                    <button
                      className="row remove-chat"
                      onClick={() => {
                        report("");
                        show("remove");
                      }}
                    >
                      <Trash2 size={16} />
                      Удалить…
                    </button>
                    {feedback && <p role="status">{feedback}</p>}
                  </>
                )}
                {dialog === "keys" && (
                  <dl className="keys">
                    {[
                      ["Новый чат", "Ctrl Shift O"],
                      ["Поиск чатов", "Ctrl K"],
                      ["Отправить сообщение", "Enter"],
                      ["Новая строка", "Shift Enter"],
                      ["Сохранить файл", "Ctrl S"],
                      ["Найти в файле", "Ctrl F"],
                      ["Справка", "F1"],
                      ["Закрыть окно диалога", "Esc"],
                    ].map(([label, keys]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>
                          {keys.split(" ").map((key) => (
                            <kbd key={key}>{key}</kbd>
                          ))}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
                {dialog === "projects" && (
                  <>
                    <p>
                      При смене папки откроется новый чат. Codex сможет менять
                      файлы в выбранном проекте.
                    </p>
                    <button className="row" onClick={pick}>
                      <FolderPlus size={17} />
                      Открыть папку
                    </button>
                    <button className="row" onClick={() => selectProject(null)}>
                      <MessageSquare size={17} />
                      Без проекта
                    </button>
                    {projects.map((p) => (
                      <button
                        className="row"
                        key={p.id}
                        onClick={() => selectProject(p.id)}
                      >
                        <Folder size={16} />
                        <span className="truncate" title={p.path}>
                          {p.path}
                        </span>
                      </button>
                    ))}
                  </>
                )}
                {dialog === "help" && (
                  <>
                    <p>
                      Сообщения отправляются по очереди через ваши аккаунты в
                      Codex CLI. GPT Studio хранит историю на этом компьютере и
                      передаёт следующему аккаунту пропущенные сообщения
                      текущего чата. Все включённые аккаунты с выбранной моделью
                      могут получить доступ к файлам проекта.
                    </p>
                    <p>
                      Откройте папку, чтобы Codex мог вносить правки. Для
                      анализа без записи выберите «Только чтение». Эта настройка
                      действует на Codex, вручную файлы можно сохранять в обоих
                      режимах.
                    </p>
                    <p>
                      Прикрепляйте до 6 файлов общим размером до 8 МБ.
                      Поддерживаются изображения PNG, JPEG, WebP, текст UTF-8,
                      PDF и DOCX с текстом до 60 000 символов. Вложения
                      сохраняются в локальной истории. При смене аккаунта
                      передаётся текст, изображения при необходимости прикрепите
                      ещё раз.
                    </p>
                    <p>
                      «План» и «Ревью» работают без записи. Поиск в сети
                      подключает инструмент Codex у совместимых моделей. Для
                      повторного запроса нажмите стрелку под ответом,
                      отредактируйте сообщение в новой ветке и отправьте его.
                    </p>
                    <p>
                      Enter отправляет запрос. Shift + Enter добавляет строку.
                      Ctrl + K открывает поиск, Ctrl + Shift + O создаёт чат.
                    </p>
                    <button className="primary" onClick={() => show("browser")}>
                      Аккаунты
                    </button>
                  </>
                )}
                {dialog === "browser" && (
                  <Accounts
                    accounts={accounts}
                    working={working}
                    network={network}
                    warning={warning}
                    manage={manage}
                  />
                )}
              </>
            )}
          </section>
        </dialog>
      )}
    </div>
  );
}
