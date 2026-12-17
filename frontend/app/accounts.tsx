import { useEffect, useRef } from "react";
import {
  ArrowUpRight,
  LoaderCircle,
  LogIn,
  Pause,
  Play,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";
import { Account, labels } from "./api";
import { Limits } from "./limits";

// Pixel portraits echo the tabby on the composer. The account order is stable.
const coats = [
  ["#ffe6c8", "#efa059", "#b35f32", "#ffe4ba"],
  ["#e0e9fa", "#95a6c4", "#566a90", "#f7f8ff"],
  ["#e4f0e2", "#ac846f", "#704c3b", "#fff1db"],
  ["#f1e5f7", "#b29cc9", "#786091", "#f9eeff"],
];

function Portrait({ index }: { index: number }) {
  const [back, fur, stripe, bib] = coats[index % coats.length];
  return (
    <svg className="portrait" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill={back} />
      <g shapeRendering="crispEdges">
        <path
          fill={fur}
          d="M4 5h2v1h2v1h1v1h6V7h1V6h2V5h2v8h1v4h-1v2h-2v1H6v-1H4v-2H3v-4h1z"
        />
        <path
          fill={stripe}
          d="M5 7h1v1h1v1H5zM19 7h-1v1h-1v1h2zM9 8h1v2H9zM11 8h2v3h-2zM14 8h1v2h-1zM3 14h3v1H3zM18 14h3v1h-3zM3 16h2v1H3zM19 16h2v1h-2z"
        />
        <path fill={bib} d="M6 17h3v-1h2v-1h2v1h2v1h3v2h-2v1H8v-1H6z" />
        <path fill="#412e2b" d="M7 13h2v2H7zM15 13h2v2h-2zM11 16h2v1h-2z" />
      </g>
    </svg>
  );
}

const plurals = new Intl.PluralRules("ru");

function requests(count: number) {
  switch (plurals.select(count)) {
    case "one":
      return "запрос";
    case "few":
      return "запроса";
    default:
      return "запросов";
  }
}

type Props = {
  accounts: Account[];
  working: string;
  warning: string;
  network: string;
  manage: (id: string, action: "open" | "pause") => void;
};

export function Accounts({
  accounts,
  working,
  warning,
  network,
  manage,
}: Props) {
  const list = useRef<HTMLUListElement>(null);
  const previous = useRef(accounts.length);
  const empty = accounts.length === 0;
  const connecting = accounts.some(
    (p) => p.state === "opening" || p.state === "login",
  );
  useEffect(() => {
    if (previous.current && accounts.length > previous.current) {
      list.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
    }
    previous.current = accounts.length;
  }, [accounts.length]);

  const add = (
    <button
      className="primary account-add"
      disabled={!!network || !!working || connecting}
      onClick={() => manage("", "open")}
    >
      {working === "add" ? (
        <LoaderCircle className="animate-spin" size={16} />
      ) : (
        !empty && <Plus size={16} />
      )}
      {empty ? "Войти через ChatGPT" : "Добавить аккаунт"}
      {empty && !working && <ArrowUpRight size={16} />}
    </button>
  );

  return (
    <>
      {empty ? (
        <div className="account-welcome">
          <div className="portrait-group">
            <Portrait index={1} />
            <Portrait index={0} />
            <Portrait index={2} />
          </div>
          <h3>Подключите первый аккаунт</h3>
          <p>Завершите вход в браузере и вернитесь в GPT Studio.</p>
          {add}
        </div>
      ) : (
        <>
          <p className="account-intro">
            Активные аккаунты получают запросы по очереди.
          </p>
          <ul
            className="account-list"
            ref={list}
            aria-label="Подключения ChatGPT"
          >
            {accounts.map((p, index) => {
              const login = p.state === "login";
              const paused = p.state === "paused";
              const pending = working === p.id || p.state === "opening";
              const action = p.enabled
                ? "Пауза"
                : login
                  ? "Отмена"
                  : paused
                    ? "Возобновить"
                    : "Войти";
              const Icon = p.enabled
                ? Pause
                : login
                  ? X
                  : paused
                    ? Play
                    : LogIn;
              return (
                <li
                  className="account"
                  key={p.id}
                  id={"account-" + p.id}
                  data-state={p.state}
                >
                  <div className="account-head">
                    <Portrait index={index} />
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate" title={p.label}>
                        {p.label}
                      </h3>
                      <div className="account-status">
                        <span>
                          <i className={p.enabled ? "dot ready" : "dot"} />
                          {p.active
                            ? "Отвечает"
                            : p.enabled
                              ? "В сети"
                              : labels[p.state] || "Ожидание"}
                        </span>
                        {p.assigned > 0 && (
                          <span>
                            {p.assigned} {requests(p.assigned)}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      className="account-action"
                      aria-label={action + " · " + p.label}
                      disabled={
                        !!working ||
                        !!p.active ||
                        (connecting && !p.enabled && !login)
                      }
                      onClick={() =>
                        manage(p.id, p.enabled || login ? "pause" : "open")
                      }
                    >
                      {pending ? (
                        <LoaderCircle className="animate-spin" size={14} />
                      ) : (
                        <Icon size={14} />
                      )}
                      {p.state === "opening" ? "Вход…" : action}
                    </button>
                  </div>
                  {(p.enabled || p.limits?.length > 0) && (
                    <Limits account={p} />
                  )}
                  {p.message && !p.enabled && (
                    <p className="account-message">{p.message}</p>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {(network || warning) && (
        <div className="notice" role="alert">
          {network || warning}
        </div>
      )}
      <footer className="account-footer">
        <p className="sharing-note">
          <ShieldCheck size={16} />
          Все подключённые аккаунты могут получить переписку и данные проекта.
        </p>
        {!empty && add}
      </footer>
    </>
  );
}
