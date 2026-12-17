"""One standard-IO App Server per local account, with serialized browser login."""
import asyncio
import math
import time
from codex_client import Problem
from storage import Conflict


def limit_group(snapshot, previous=None):
    """Expose just the numeric windows and label. Notifications may omit either window."""
    group = dict(previous or {})
    if not isinstance(snapshot,dict):
        return group
    name = snapshot.get("limitName")
    if isinstance(name,str) and name:
        group["name"] = name
    for key in ("primary","secondary"):
        window = snapshot.get(key)
        if not isinstance(window,dict):
            continue
        used = window.get("usedPercent")
        if type(used) not in (int,float) or not math.isfinite(used):
            continue
        prior = group.get(key,{})
        minutes = window.get("windowDurationMins") or prior.get("minutes")
        reset = window.get("resetsAt")
        if not reset and minutes == prior.get("minutes") and (prior.get("reset") or 0)>time.time():
            reset = prior["reset"]
        group[key] = dict(remaining=max(0,min(100,100-used)),
                          minutes=minutes if type(minutes) is int and minutes>0 else None,
                          reset=reset if type(reset) is int and reset>0 else None)
    return group


class Worker:
    def __init__(self, account, db, folder, factory, login_lock):
        self.id = account["id"]
        self.label = account["label"]
        self.db = db
        self.client = factory(folder)
        self.restore = bool(account.get("resume"))
        self.login_lock = login_lock
        self.enabled = False
        self.catalog = {}
        self.limits = {}
        self.limit_task = None
        self.next_read = 0
        self.limits_failed = False
        if hasattr(self.client, "rate_limits"):
            self.client.on_limits = self.update_limits
        self.renew_login = False
        self.state = "closed"
        self.message = ""
        self.job = None
        self.cancel = asyncio.Event()
        self.signal = asyncio.Event()
        self.process = self.activation = None

    def start(self):
        self.process = asyncio.create_task(self.run())
        if self.restore:
            self.activate(False)

    def pause(self, state="paused",message=""):
        self.enabled = False
        if self.limit_task:
            self.limit_task.cancel()
        self.next_read = 0
        self.state,self.message = state,message
        self.db.write("UPDATE profiles SET resume=0 WHERE id=?", self.id)
        self.db.halt(self.id)

    async def close(self):
        tasks=[t for t in (self.activation,self.process,self.limit_task) if t]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks,return_exceptions=True)
        await self.client.close()

    def activate(self, interactive):
        if self.activation and not self.activation.done():
            raise Problem("Дождитесь окончания входа.")
        if interactive and self.login_lock.locked():
            raise Problem("Сначала завершите вход в другом окне.")
        self.state="opening"
        self.message=""
        self.activation=asyncio.create_task(self.connect(interactive))

    def verify(self, identity):
        if not identity:
            return "Войдите в свою учётную запись ChatGPT."
        saved=self.db.one("SELECT identity FROM profiles WHERE id=?",self.id)["identity"]
        if saved and saved!=identity:
            return "Для этой истории требуется исходная учётная запись."
        if self.db.one("SELECT 1 FROM profiles WHERE identity=? AND id!=?",identity,self.id):
            return "Этот аккаунт уже добавлен. Выберите другой при входе."
        return ""

    async def connect(self, interactive):
        try:
            await self.client.open()
            ident=await self.client.identity()
            if (self.renew_login or self.verify(ident)) and interactive:
                async with self.login_lock:
                    self.state="login"
                    self.message="Завершите вход в обычном браузере. Для каждого подключения выберите отдельный аккаунт."
                    ident=await self.client.sign_in()
                    self.renew_login=False
            issue=self.verify(ident)
            if issue:
                self.pause("closed",issue)
                await self.client.close()
                return
            self.db.write("UPDATE profiles SET resume=1,identity=? WHERE id=?",ident,self.id)
            if hasattr(self.client, "models"):
                try:
                    self.catalog = await self.client.models()
                except (Problem, TimeoutError):
                    self.catalog = {}
            self.state,self.message="ready",""
            self.enabled=True
            self.limits = {}
            self.limits_failed = False
            self.refresh_limits()
            self.signal.set()
        except Problem as ex:
            self.pause("closed",str(ex))
            await self.client.close()
        except Exception:
            self.pause("closed","Вход не завершён. Проверьте подключение и повторите вход.")
            await self.client.close()

    async def action(self,action):
        if self.job:
            raise Problem("Остановите активный ответ или дождитесь его завершения.")
        if action=="pause":
            if self.activation and not self.activation.done():
                self.activation.cancel()
                await asyncio.gather(self.activation,return_exceptions=True)
            self.pause()
            await self.client.close()
        elif not self.enabled:
            self.activate(True)

    def update_limits(self, snapshot):
        if not self.enabled or not isinstance(snapshot,dict):
            return
        key = snapshot.get("limitId") or "codex"
        if isinstance(key,str):
            self.limits[key] = limit_group(snapshot,self.limits.get(key))
            for name in ("primary","secondary"):
                reset = self.limits[key].get(name,{}).get("reset")
                if reset and reset>time.time():
                    self.next_read = min(self.next_read,reset+1)

    def refresh_limits(self):
        if not self.enabled or not hasattr(self.client,"rate_limits"):
            return
        if self.limit_task and not self.limit_task.done():
            return
        if time.time() >= self.next_read:
            self.limit_task = asyncio.create_task(self.read_limits())

    async def read_limits(self):
        # A status poll must never block on a network call or interrupt generation.
        original = self.limits.copy()
        try:
            result = await self.client.rate_limits()
            main = result.get("rateLimits") or {}
            buckets = dict(result.get("rateLimitsByLimitId") or {})
            if main:
                buckets.setdefault(main.get("limitId") or "codex",main)
            fresh = {key:limit_group(value) for key,value in buckets.items() if value}
            # Keep any rolling notification that arrived during the read.
            for key,group in self.limits.items():
                if group is not original.get(key):
                    prior = original.get(key,{})
                    for field,value in group.items():
                        if field not in fresh.get(key,{}) or prior.get(field) is not value:
                            fresh.setdefault(key,{})[field] = value
            self.limits = fresh
            self.limits_failed = False
        except (Problem,TimeoutError,OSError,ValueError,TypeError,AttributeError):
            self.limits_failed = True
        now = time.time()
        deadlines = [now + (60 if self.limits_failed else 300)]
        for group in self.limits.values():
            for key in ("primary","secondary"):
                reset = group.get(key,{}).get("reset")
                if reset and reset>now:
                    deadlines.append(reset+1)
        self.next_read = min(deadlines)

    def summary(self):
        self.refresh_limits()
        groups = []
        for key in sorted(self.limits,key=lambda k:k!="codex"):
            group = self.limits[key]
            windows = [dict(kind=k,**group[k]) for k in ("primary","secondary") if k in group]
            if windows:
                groups.append(dict(name=group.get("name") or ("Codex" if key=="codex" else key),
                                   windows=windows))
        totals=self.db.one("""SELECT COUNT(*) AS assigned,
            COALESCE(SUM(state='queued'),0) AS waiting FROM turns WHERE account=? AND copied=0""",self.id)
        return dict(id=self.id,label=self.label,state=self.state,enabled=self.enabled,
                    limits=groups,limitsFailed=self.limits_failed,
                    limitsLoading=bool(self.limit_task and not self.limit_task.done()),
                    active=self.job and self.job["chat"],**totals,message=self.message)

    async def process_one(self,job):
        self.job=job
        self.cancel.clear()
        try:
            issue=self.verify(await self.client.identity())
            if issue:
                raise Problem(issue)
            body=self.db.prepare(job)
            if not body.model:
                default = next((m for m in self.catalog.values() if m.get("default")),None)
                if default:
                    body.model = default["id"]
                    body.effort = default["defaultEffort"]
            await self.client.generate(self.db,body,self.cancel)
        except (Problem,Conflict) as exc:
            self.db.save(job["id"],self.db.turn(job["id"])["answer"],"error",str(exc))
        except Exception:
            self.db.save(job["id"],self.db.turn(job["id"])["answer"],"error",
                         "Ошибка процесса Codex. Запрос не повторялся.")
        finally:
            self.job=None
            self.next_read = min(self.next_read,time.time()+5)
        row=self.db.turn(job["id"])
        if row["state"]=="error":
            self.renew_login = "повторно войти" in row["error"]
            self.pause("error",row["error"])

    async def run(self):
        while True:
            self.signal.clear()
            if self.enabled:
                if not self.client.alive():
                    self.pause("closed","Процесс Codex остановлен.")
                elif job:=self.db.take(self.id):
                    await self.process_one(job)
                    continue
            try:
                await asyncio.wait_for(self.signal.wait(),2)
            except TimeoutError:
                pass
