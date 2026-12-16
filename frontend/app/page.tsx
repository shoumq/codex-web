"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  ArrowDown,
  PanelLeft,
  Plus,
  Search,
  MessageSquare,
  Users,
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
import { Limits } from "./limits";
import dynamic from "next/dynamic";
import { Answer, CopyText, Logo, DeskCat } from "./visual";
import {
  api,
  init,
  stream,
  pending,
  labels,
  Turn,
  Chat,
  Account,
  Project,
  Model,
  basename,
} from "./api";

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
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [network, setNetwork] = useState("");
  const [working, setWorking] = useState("");
  const [warning, warn] = useState("");
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [query, search] = useState("");
  const [panel, setPanel] = useState(false);
  const [dialog, show] = useState("");
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog) return;
    modal.current?.showModal();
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
  const available = !loading && !sending && !picking;
  const empty = !turns.length;
  const connected = accounts.filter((p) => p.enabled);
  const ready = connected.length > 0;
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
    if (turns.length) {
      const unsent = draft;
      await choose();
      setDraft(unsent);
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
      setAccounts((await api("status")).accounts);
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
  async function choose(id?: string, keep: string | null = projectId) {
    if (sendingRef.current) return;
    const next = id || crypto.randomUUID();
    setFolder(id ? null : keep);
    reveal(id ? chats.find((c) => c.id === id)?.project || null : keep);
    setLoading(!!id);
    setWrite(true);
    current.current = next;
    setChat(next);
    setTurns([]);
    setError("");
    setDraft("");
    expand(false);
    search("");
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
          if (last) {
            setWrite(last.access === "workspace-write");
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
    if (follow.current) toEnd();
  }, [turns]);
  async function send() {
    if (!draft.trim() || sendingRef.current || active) return;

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
      prompt: draft.trim(),
      project: projectId,
      model,
      effort,
      access: project && write ? "workspace-write" : "read-only",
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
  const loose = chats.filter((c) => !c.project);
  function chatRow(c: Chat) {
    return (
      <button
        key={c.id}
        title={c.title}
        onClick={() => choose(c.id)}
        aria-current={c.id === chat ? "page" : undefined}
        className={"row chat-row " + (c.id === chat ? "selected" : "")}
      >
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
              search("");
              show("search");
            }}
          >
            <Search size={17} />
            Поиск чатов<kbd className="ml-auto">Ctrl K</kbd>
          </button>
        </nav>
        <div className="history flex-1 overflow-y-auto">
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
            const threads = chats.filter((c) => c.project === p.id);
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
                onClick={() => show("browser")}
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
            </>
          )}
          <span className="ml-auto" />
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
                <article key={t.id}>
                  <div className="bubble">{t.prompt}</div>
                  <div className="byline flex gap-2 items-center">
                    <Logo size={19} />
                    {t.model || "Codex CLI"}
                    <small className="by-account">{t.label}</small>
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
                    <div className="flex items-center gap-3 mt-2 text-xs text-zinc-400">
                      {t.answer && <CopyText text={t.answer} />}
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
            <div className={"composer " + (expanded ? "expanded" : "")}>
              <textarea
                ref={box}
                aria-label="Сообщение"
                rows={1}
                placeholder={
                  project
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
                {draft.length > 5000 && <small>{draft.length} / 60000</small>}
                <button
                  className="icon"
                  onClick={() => {
                    expand(!expanded);
                    box.current?.focus();
                  }}
                  title={expanded ? "Свернуть" : "Развернуть"}
                >
                  {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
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
                    disabled={!draft.trim() || sending || loading || picking}
                    onClick={send}
                  >
                    <ArrowUp size={19} strokeWidth={2.25} />
                  </button>
                )}
              </div>
            </div>
            <div className="under">
              {project && (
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

              {!project && <span>Чат без проекта</span>}
              {connected.length > 1 && (
                <button onClick={() => show("browser")}>Общая история</button>
              )}
              {empty && (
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
          <section>
            <div className="flex items-center justify-between mb-4">
              <h2 id="modal-heading">
                {
                  {
                    browser: "Аккаунты ChatGPT",
                    keys: "Горячие клавиши",

                    search: "Поиск чатов",
                    projects: "Выбрать проект",
                    help: "Как пользоваться GPT Studio",
                  }[dialog]
                }
              </h2>
              <button className="icon" onClick={() => show("")} title="Закрыть">
                <X size={18} />
              </button>
            </div>
            {dialog === "search" ? (
              <>
                <input
                  value={query}
                  onChange={(e) => search(e.target.value)}
                  aria-label="Название чата"
                  placeholder="Название чата"
                />
                {chats
                  .filter((c) =>
                    c.title.toLowerCase().includes(query.toLowerCase()),
                  )
                  .map((c) => (
                    <button
                      key={c.id}
                      className="row"
                      onClick={() => choose(c.id)}
                    >
                      <MessageSquare size={16} />
                      <span className="truncate">{c.title}</span>
                    </button>
                  ))}
                {!chats.some((c) =>
                  c.title.toLowerCase().includes(query.toLowerCase()),
                ) && <p>Чаты не найдены</p>}
              </>
            ) : (
              <>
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
                      Enter отправляет запрос. Shift + Enter добавляет строку.
                      Ctrl + K открывает поиск, Ctrl + Shift + O создаёт чат.
                    </p>
                    <button className="primary" onClick={() => show("browser")}>
                      Аккаунты
                    </button>
                  </>
                )}
                {dialog === "browser" && (
                  <>
                    <p>
                      {accounts.length
                        ? "Запросы распределяются по очереди между активными аккаунтами."
                        : "Войдите через браузер. После авторизации вернитесь в GPT Studio."}
                    </p>
                    <div className="account-list">
                      {accounts.map((p) => (
                        <div key={p.id} className="account">
                          <div className="flex items-center gap-3">
                            <span className="avatar">
                              <Users size={17} />
                            </span>
                            <div className="min-w-0 flex-1">
                              <strong className="block truncate">
                                {p.label}
                              </strong>
                              <div className="flex items-center gap-2 text-xs mt-1 text-zinc-400">
                                <i
                                  className={
                                    "dot " + (p.enabled ? "ready" : p.state)
                                  }
                                />
                                {p.active
                                  ? "Отвечает"
                                  : p.enabled
                                    ? "В сети"
                                    : labels[p.state] || "Ожидание"}
                                {p.assigned > 0 && " · Запросов " + p.assigned}
                              </div>
                            </div>
                            {working === p.id ? (
                              <LoaderCircle
                                className="animate-spin"
                                size={16}
                              />
                            ) : (
                              <button
                                disabled={
                                  !!working ||
                                  !!p.active ||
                                  p.state === "opening"
                                }
                                onClick={() =>
                                  manage(
                                    p.id,
                                    p.enabled || p.state === "login"
                                      ? "pause"
                                      : "open",
                                  )
                                }
                              >
                                {p.enabled
                                  ? "Пауза"
                                  : p.state === "login"
                                    ? "Отмена"
                                    : p.state === "paused"
                                      ? "Вернуть"
                                      : "Войти"}
                              </button>
                            )}
                          </div>
                          {(p.enabled || p.limits?.length > 0) && (
                            <Limits account={p} />
                          )}
                          {p.message && !p.enabled && <p>{p.message}</p>}
                        </div>
                      ))}
                    </div>
                    {warning && (
                      <div className="notice" role="alert">
                        {warning}
                      </div>
                    )}
                    <button
                      className="primary w-full mt-4"
                      disabled={
                        !!network ||
                        !!working ||
                        accounts.some((p) =>
                          ["opening", "login"].includes(p.state),
                        )
                      }
                      onClick={() => manage("", "open")}
                    >
                      {working === "add" ? (
                        <LoaderCircle className="animate-spin" size={16} />
                      ) : (
                        <Plus size={17} />
                      )}
                      {accounts.length
                        ? "Добавить аккаунт"
                        : "Войти через ChatGPT"}
                    </button>
                    <p className="sharing-note">
                      Все подключённые аккаунты могут получить переписку и
                      данные проекта.
                    </p>
                  </>
                )}
              </>
            )}
          </section>
        </dialog>
      )}
    </div>
  );
}
