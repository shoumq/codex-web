import type { Account, LimitWindow } from "./api";

function period({ minutes, kind }: LimitWindow) {
  if (!minutes) return kind === "primary" ? "Основной" : "Доп.";
  if (minutes === 10080) return "Неделя";
  if (minutes % 1440 === 0) return minutes / 1440 + " дн.";
  if (minutes % 60 === 0) return minutes / 60 + " ч";
  return minutes + " мин";
}

function resetTime(timestamp: number) {
  const date = new Date(timestamp * 1000);
  const time = date.toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (date.toDateString() === new Date().toDateString())
    return "Сброс сегодня в " + time;
  const day = date.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "short",
  });
  return "Сброс " + day + " в " + time;
}

function Bar({
  limit,
  label,
  compact,
}: {
  limit: LimitWindow;
  label: string;
  compact: boolean;
}) {
  const { remaining, reset } = limit;
  const expired = reset !== null && reset * 1000 <= Date.now();
  const hint = expired ? "Ожидаем обновления" : reset ? resetTime(reset) : "";
  const value =
    remaining.toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + "%";
  return (
    <span className="limit-row" title={hint || undefined}>
      <span className="period">{!compact && limit.minutes === 300 ? "5 часов" : period(limit)}</span>
      {!compact && <span className="reset">{hint}</span>}
      {expired ? (
        <span className="limit-track" />
      ) : (
        <progress
          className={
            remaining <= 10 ? "critical" : remaining <= 25 ? "low" : ""
          }
          aria-label={label + " · " + period(limit) + " · остаток"}
          value={remaining}
          max={100}
        />
      )}
      <span className="remaining">{expired ? "—" : value}</span>
    </span>
  );
}

export function Limits({
  account,
  compact = false,
}: {
  account: Account;
  compact?: boolean;
}) {
  const groups = account.limits || [];
  if (!groups.length)
    return (
      <span className="limit-note">
        {account.limitsLoading ? "Проверяем лимиты…" : "Лимиты недоступны"}
      </span>
    );
  return (
    <span className={compact ? "limits compact" : "limits"}>
      {groups.slice(0, compact ? 1 : groups.length).map((group, i) => (
        <span className="limit-group" key={i}>
          {(!compact || group.name.toLowerCase() !== "codex") && (
            <span className="limit-name">
              {compact ? group.name : "Остаток лимитов " + group.name}
            </span>
          )}
          {group.windows.map((limit) => (
            <Bar
              key={limit.kind}
              limit={limit}
              label={account.label + " · " + group.name}
              compact={compact}
            />
          ))}
        </span>
      ))}
      {(!account.enabled || account.limitsFailed) && (
        <span className="limit-note">Последние данные · нет обновлений</span>
      )}
    </span>
  );
}
