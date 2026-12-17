export type Mode = "normal" | "plan" | "review";
export type Upload = {
  name: string;
  data: string;
  size: number;
  image?: string;
};
export type Question = {
  request: string;
  questions: {
    id: string;
    header: string;
    question: string;
    options?: { label: string; description: string }[];
  }[];
};
export type Turn = {
  files: string;
  mode: Mode;
  web: number;
  tokens: number;
  trace: string;
  steps: string;
  question?: Question;

  model: string;
  effort: string;
  activity: string;
  diff: string;
  access: string;
  label: string;
  account: string;
  transferred: number;
  omitted: number;
  id: string;
  chat: string;
  prompt: string;
  answer: string;
  error: string;
  state: string;
};
export type Chat = {
  archived: number;
  pinned: number;
  snippet?: string;
  turn?: string;

  project: string | null;
  updated: number;
  id: string;
  title: string;
  state: string;
};
export type Project = { id: string; path: string };
export type Model = {
  id: string;
  name: string;
  efforts: string[];
  defaultEffort: string;
  default: boolean;
};
export const basename = (path: string) => path.split(/[\\/]/).pop();
export type LimitWindow = {
  kind: "primary" | "secondary";
  remaining: number;
  minutes: number | null;
  reset: number | null;
};
export type Account = {
  limits: { name: string; windows: LimitWindow[] }[];
  limitsLoading: boolean;
  limitsFailed: boolean;
  id: string;
  label: string;
  assigned: number;
  state: string;
  enabled: boolean;
  active?: string;
  waiting: number;
  message: string;
};
export const labels: Record<string, string> = {
  closed: "Нет подключения",
  paused: "На паузе",
  error: "Приостановлен",
  login: "Требуется вход",
  opening: "Подключаем…",
  outside: "Вне Codex",
  unknown: "Проверьте окно",
  challenge: "Проверка безопасности",
  limit: "Лимит",
};
export const pending = (t: Turn) =>
  ["queued", "pending", "streaming"].includes(t.state);
export function init() {
  const hash = window.location.hash.slice(1);
  if (hash) {
    sessionStorage.setItem("relay", hash);
    history.replaceState(null, "", "/");
  }
}
async function request(path: string, body?: object, signal?: AbortSignal) {
  const r = await fetch("/api/" + path, {
    signal,
    method: body ? "POST" : "GET",
    headers: {
      "X-Relay-Key": sessionStorage.getItem("relay") || "",
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 401)
    throw Error("Нет ключа этой сессии. Перезапустите GPT Studio.");
  if (!r.ok) {
    const detail = (await r.json().catch(() => ({}))).detail;
    throw Error(
      typeof detail === "string"
        ? detail
        : "Запрос не выполнен. Проверьте локальный сервер.",
    );
  }
  return r;
}
export async function api(path: string, body?: object) {
  return (await request(path, body)).json();
}
export async function stream(
  id: string,
  signal: AbortSignal,
  update: (value: Partial<Turn>) => void,
) {
  const res = await request("events/" + id, undefined, signal);
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) throw Error("Поток прервался.");
    buffer += value;
    const frames = buffer.split("\n\n");
    buffer = frames.pop()!;
    for (const frame of frames) {
      if (!frame.startsWith("data: ")) continue;
      const data = JSON.parse(frame.slice(6));
      update(data);
      if (!pending(data)) {
        await reader.cancel();
        return;
      }
    }
  }
}
