import asyncio
import json
import os
import secrets
import socket
import webbrowser
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, PlainTextResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, StringConstraints

from codex_client import Client, Problem, cli_root
from storage import History, Conflict
from accounts import Worker
import projects
import uuid
from typing import Literal

HOST, PORT = "127.0.0.1", 8766
WEB = Path(__file__).parent / "frontend" / "out"
Key = Annotated[str, StringConstraints(pattern=r"^[a-f0-9-]{36}$")]


class Appearance(BaseModel):
    theme: Literal["light", "dark"]


def read_theme(directory):
    try:
        if (directory/"theme").read_bytes() == b"light":
            return "light"
    except OSError:
        pass
    return "dark"


class Submission(BaseModel):
    chat: Key
    id: Key
    project: Key | None = None
    model: str = ""
    effort: str = ""
    access: Literal["workspace-write","read-only"] = "read-only"
    prompt: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60000)]


def create_app(directory, secret, factory=Client, port=PORT, launch=False,accounts_dir=None, picker=None):
    origin = f"http://{HOST}:{port}"
    db = History(directory / "codex.sqlite3")
    workers = {}
    login_lock=asyncio.Lock()
    accounts_dir=accounts_dir or directory/"accounts"
    # Import the two authorized test slots by location, never by reading credentials.
    for n in (1,2):
        if (accounts_dir/f"slot-{n}").is_dir():
            db.write("""INSERT OR IGNORE INTO profiles(id,label,mode,resume,slot)
                        VALUES(?,?,'auto',1,?)""",str(uuid.uuid4()),f"Аккаунт {n}",n)

    def spawn(profile):
        key=profile["id"]
        w=Worker(profile,db,accounts_dir/f"slot-{profile['slot']}",factory,login_lock)
        workers[key]=w
        w.start()
        return w

    async def open_site():
        await asyncio.sleep(.6)
        await asyncio.to_thread(webbrowser.open, origin + "/#" + secret)

    @asynccontextmanager
    async def lifespan(app):
        for profile in db.profiles():
            spawn(profile)
        if launch:
            app.state.opener = asyncio.create_task(open_site())
        try:
            yield
        finally:
            await asyncio.gather(*(w.close() for w in workers.values()),return_exceptions=True)
            db.db.close()

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    projects.mount(app, db, picker)
    preview = {}
    preview_lock = asyncio.Lock()

    @app.get("/")
    @app.get("/index.html")
    async def index():
        # The private WebView gets a new origin on every launch. Render the
        # saved theme before first paint, independent of browser storage.
        html = (WEB/"index.html").read_text(encoding="utf-8")
        return HTMLResponse(html.replace('data-theme="dark"', f'data-theme="{read_theme(directory)}"', 1))

    @app.post("/api/appearance")
    async def appearance(body: Appearance):
        try:
            (directory/"theme").write_text(body.theme, encoding="ascii")
        except OSError as exc:
            raise HTTPException(500, "Не удалось сохранить тему.") from exc
        return body

    @app.get("/api/models")
    async def models():
        online = [w for w in workers.values() if w.enabled]
        if online:
            catalog = {k:v for w in online for k,v in w.catalog.items()}
            if not catalog:
                raise HTTPException(503,"Список недоступен. Можно использовать модель по умолчанию.")
            return list(catalog.values())
        async with preview_lock:
            if not preview:
                client = factory(directory/"catalog")
                try:
                    await client.open()
                    preview.update(await client.models())
                except (Problem, TimeoutError, OSError) as exc:
                    raise HTTPException(503,str(exc) or "Не удалось получить список моделей.")
                finally:
                    await client.close()
            return list(preview.values())

    @app.middleware("http")
    async def local_only(req: Request, call_next):
        h = req.headers
        if (not req.client or req.client.host != HOST or h.get("host") != f"{HOST}:{port}"
                or h.get("origin", origin) != origin or h.get("sec-fetch-site") == "cross-site"):
            return PlainTextResponse("Forbidden", 403)
        if req.url.path.startswith("/api"):
            if not secrets.compare_digest(h.get("x-relay-key", "").encode(), secret.encode()):
                return PlainTextResponse("Unauthorized", 401)
        res = await call_next(req)
        res.headers["X-Content-Type-Options"] = "nosniff"
        res.headers["Referrer-Policy"] = "no-referrer"
        res.headers["Cache-Control"] = "no-store"
        res.headers["Content-Security-Policy"] = (
            "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
            "connect-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; "
            "base-uri 'none'; form-action 'none'")
        return res

    @app.exception_handler(Exception)
    async def internal_error(req, exc):
        return PlainTextResponse("Local server error", 500)

    def find(pid):
        if pid not in workers:
            raise HTTPException(404,"Аккаунт не найден.")
        return workers[pid]

    @app.get("/api/status")
    async def status():
        updater = getattr(app.state, "updater", None)
        return {"accounts":[w.summary() for w in workers.values()],
                "update": updater.ready if updater else None}

    @app.post("/api/accounts")
    async def add_account():
        if any(w.state in ("login","opening") for w in workers.values()):
            raise HTTPException(409,"Сначала завершите текущий вход.")
        number = db.one("SELECT COALESCE(MAX(slot),0)+1 n FROM profiles")["n"]
        account = dict(id=str(uuid.uuid4()),label=f"Аккаунт {number}",slot=number)
        db.write("INSERT INTO profiles(id,label,mode,slot) VALUES(?,?,'auto',?)",
                 account["id"],account["label"],number)
        worker = spawn(account)
        try:
            await worker.action("open")
        except Problem as ex:
            raise HTTPException(409,str(ex))
        return worker.summary()

    @app.post("/api/accounts/{pid}/{action}")
    async def control(pid:Key, action:Literal["open","pause"]):
        worker=find(pid)
        try:
            await worker.action(action)
        except Problem as ex:
            raise HTTPException(409,str(ex))
        except OSError:
            worker.pause()
            raise HTTPException(503,"Не удалось открыть Codex. Проверьте соединение.")
        return worker.summary()

    @app.get("/api/chats")
    async def chats():
        return db.rows("""SELECT c.id,c.title,c.updated,c.project,
            (SELECT state FROM turns WHERE chat=c.id ORDER BY rowid DESC LIMIT 1) state
            FROM chats c ORDER BY updated DESC,c.rowid DESC""")

    @app.get("/api/chats/{chat}")
    async def history(chat: Key):
        return db.rows("""SELECT t.*,p.label FROM turns t JOIN profiles p ON p.id=t.account
                          WHERE t.chat=? ORDER BY t.rowid""",chat)

    @app.post("/api/send")
    async def send(body: Submission):
        if body.project:
            projects.root_for(db,body.project)
        connected={w.id for w in workers.values() if w.enabled and w.client.alive()}
        if body.effort and not body.model:
            raise HTTPException(400,"Сначала выберите модель.")
        if body.model and connected:
            connected = {key for key in connected if body.model in workers[key].catalog
                         and (not body.effort or body.effort in workers[key].catalog[body.model]["efforts"])}
            if not connected:
                raise HTTPException(409,"Эта модель или уровень рассуждений недоступны. Выберите другие.")
        try:
            turn=db.enqueue(body,connected)
        except Conflict as ex:
            raise HTTPException(409,str(ex))
        if turn["state"]=="queued":
            find(turn["account"]).signal.set()
        return turn

    @app.post("/api/stop/{key}")
    async def stop(key: Key):
        row=db.turn(key)
        if not row:
            raise HTTPException(404,"Задача не найдена.")
        if row["state"] in ("queued","manual"):
            db.save(key,"","stopped")
        else:
            for worker in workers.values():
                if worker.job and worker.job["id"]==key:
                    worker.cancel.set()
        return db.turn(key)


    @app.get("/api/events/{key}")
    async def events(key: Key):
        if not db.turn(key):
            raise HTTPException(404, "Сообщение не найдено.")

        async def stream():
            last = None
            idle = 0
            while True:
                row = db.turn(key)
                snapshot = {k: row[k] for k in ("state", "answer", "error","transferred","omitted","activity","diff")}
                if snapshot != last:
                    payload = snapshot.copy()
                    if last and last["diff"] == snapshot["diff"]:
                        payload.pop("diff")
                    yield "data: " + json.dumps(payload, ensure_ascii=False) + "\n\n"
                    last = snapshot
                    idle = 0
                elif idle >= 80:
                    yield ": keepalive\n\n"
                    idle = 0
                if row["state"] not in ("queued","pending", "streaming"):
                    break
                await asyncio.sleep(.12)
                idle += 1
        return StreamingResponse(stream(), media_type="text/event-stream",
                                 headers={"X-Accel-Buffering": "no"})

    app.mount("/", StaticFiles(directory=WEB, html=True))
    return app


def reopen_signal():
    """Signal an existing instance in this Windows session without passing the local key."""
    import ctypes
    from ctypes import wintypes as wt
    dll=ctypes.WinDLL("kernel32",use_last_error=True)
    dll.CreateEventW.argtypes=[wt.LPVOID,wt.BOOL,wt.BOOL,wt.LPCWSTR]
    dll.CreateEventW.restype=wt.HANDLE
    dll.WaitForSingleObject.argtypes=[wt.HANDLE,wt.DWORD]
    dll.WaitForSingleObject.restype=wt.DWORD
    dll.SetEvent.argtypes=[wt.HANDLE]
    dll.CloseHandle.argtypes=[wt.HANDLE]
    handle=dll.CreateEventW(None,False,False,r"Local\RelayCodexCLI_8766")
    if not handle:
        raise ctypes.WinError(ctypes.get_last_error())
    if ctypes.get_last_error()==183:
        dll.SetEvent(handle)
        dll.CloseHandle(handle)
        return None
    return dll,handle


async def run():
    data = cli_root()
    data.mkdir(parents=True, exist_ok=True)
    signal=None
    if os.name=="nt":
        signal=reopen_signal()
        if not signal:
            print("GPT Studio is already running. Opening another tab.")
            return
    with socket.socket() as sock:
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        sock.bind((HOST, PORT))
        secret=secrets.token_urlsafe(32)
        app = create_app(data, secret, launch=True)
        print(f"GPT Studio  http://{HOST}:{PORT}   |   Ctrl+C to exit")
        server = uvicorn.Server(uvicorn.Config(app, host=HOST, port=PORT, proxy_headers=False,
                                               access_log=False, log_level="critical", ws="none",
                                               timeout_graceful_shutdown=3))
        async def reopen():
            dll,handle=signal
            while True:
                await asyncio.sleep(.5)
                if server.started and dll.WaitForSingleObject(handle,0)==0:
                    await asyncio.to_thread(webbrowser.open,f"http://{HOST}:{PORT}/#"+secret)
        watcher=asyncio.create_task(reopen()) if signal else None
        try:
            await server.serve(sockets=[sock])
        finally:
            if watcher:
                watcher.cancel()
                await asyncio.gather(watcher,return_exceptions=True)
                signal[0].CloseHandle(signal[1])


if __name__ == "__main__":
    try:
        # Keep Windows' Proactor loop for Codex subprocesses.
        asyncio.run(run())
    except KeyboardInterrupt:
        pass
    except OSError:
        raise SystemExit("Cannot start GPT Studio. Check local port 8766 and folder permissions.")

