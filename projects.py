"""Manual editor for user-selected folders. All renderer paths are relative."""
import asyncio
import hashlib
import difflib
import json
import os
from pathlib import Path
import tempfile
import threading
import uuid

from fastapi import HTTPException
from pydantic import BaseModel

MAX_SIZE = 2 * 1024 * 1024
WRITE_LOCK = threading.Lock()


class FileRequest(BaseModel):
    path: str


class SaveRequest(FileRequest):
    digest: str
    text: str


def register(db, folder):
    path = Path(folder).resolve(strict=True)
    if not path.is_dir() or path.parent == path:
        raise HTTPException(400, "Выберите папку проекта внутри диска.")
    db.write("INSERT OR IGNORE INTO projects(id,path) VALUES (?,?)", str(uuid.uuid4()), str(path))
    return db.one("SELECT * FROM projects WHERE path=? COLLATE NOCASE", str(path))


def root_for(db, key):
    row = db.one("SELECT path FROM projects WHERE id=?", key)
    if not row:
        raise HTTPException(404, "Проект не найден.")
    root = Path(row["path"])
    if not root.is_dir() or root.resolve() != root:
        raise HTTPException(409, "Папка недоступна. Откройте её заново.")
    return root


def resolve(root, relative, create=False):
    if not root.is_dir() or root.resolve()!=root:
        raise HTTPException(409, "Папка проекта недоступна.")
    path = root
    if relative:
        for name in relative.split("/"):
            if (not name or name.endswith((".", " ")) or name.lower() in (".git",".codex",".agents")
                    or any(c in name for c in "\\:\0") or (os.name=="nt" and os.path.isreserved(name))):
                raise HTTPException(400, "Недопустимый путь.")
            path = path / name
            if path.is_symlink() or path.is_junction():
                raise HTTPException(403, "Переход по ссылке недоступен.")
    if not path.resolve(strict=not create).is_relative_to(root):
        raise HTTPException(403, "Файл вне проекта.")
    return path


def listing(root, relative):
    path = resolve(root, relative)
    entries = []
    for item in path.iterdir():
        if item.name.lower() in (".git",".codex",".agents") or item.is_symlink() or item.is_junction():
            continue
        if item.is_dir() or item.is_file():
            entries.append(dict(name=item.name, directory=item.is_dir()))
    return sorted(entries, key=lambda e: (not e["directory"],e["name"].casefold()))


def read(root, relative):
    path = resolve(root, relative)
    if not path.is_file():
        raise HTTPException(400, "Выберите текстовый файл.")
    with path.open("rb") as stream:
        raw = stream.read(MAX_SIZE+1)
    if len(raw) > MAX_SIZE:
        raise HTTPException(413, "В редакторе можно открыть файл до 2 МБ.")
    try:
        text = raw.decode("utf-8-sig")
        if "\0" in text:
            raise ValueError()
    except ValueError:
        raise HTTPException(415, "Редактор поддерживает текстовые файлы UTF-8.")
    return dict(text=text.replace("\r\n","\n"), digest=hashlib.sha256(raw).hexdigest(),
                bom=raw.startswith(b"\xef\xbb\xbf"), crlf="\r\n" in text)


def save(root, body):
    with WRITE_LOCK:
        return _save(root, body)


def _save(root, body):
    path = resolve(root, body.path)
    current = read(root, body.path)
    if current["digest"] != body.digest:
        raise HTTPException(409, "Файл изменился на диске. Скопируйте свои правки и перечитайте файл.")
    text = body.text.replace("\r\n","\n")
    raw = (text.replace("\n","\r\n") if current["crlf"] else text).encode(
        "utf-8-sig" if current["bom"] else "utf-8")
    if len(raw)>MAX_SIZE or b"\0" in raw:
        raise HTTPException(400, "Допустим текст UTF-8 до 2 МБ без нулевых байтов.")
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        temp = Path(tmp.name)
        try:
            tmp.write(raw)
            tmp.close()
            if read(root,body.path)["digest"] != body.digest:
                raise HTTPException(409, "Файл изменился во время записи.")
            temp.replace(path)
        finally:
            tmp.close()
            temp.unlink(missing_ok=True)
    return dict(text=text, digest=hashlib.sha256(raw).hexdigest())


def spec(name, description, *fields):
    return dict(type="function", name=name, description=description, deferLoading=False,
                inputSchema=dict(type="object", required=list(fields), additionalProperties=False,
                                 properties={f:{"type":"string"} for f in fields}))


TOOLS = [
    spec("project_list","List a project directory. Use an empty path for the root.", "path"),
    spec("project_read","Read UTF-8 text and digest. Use project-relative paths with /.", "path"),
    spec("project_write","Save complete UTF-8 text. Supply digest from project_read or 'new' to create a file in an existing folder.", "path","digest","text"),
]


def project_tool(root, writable, tool, args):
    """Run only named operations on the project bound to the active CLI turn."""
    relative = FileRequest(**args).path
    if tool == "project_list":
        return json.dumps(listing(root,relative)[:1000], ensure_ascii=False), ""
    if tool == "project_read":
        return json.dumps(read(root,relative), ensure_ascii=False), ""
    if tool != "project_write" or not writable:
        raise HTTPException(403,"Запись запрещена в этом режиме.")
    body = SaveRequest(**args)
    if body.digest == "new":
        # Validate even the last component, and use exclusive creation.
        path = resolve(root,relative, create=True)
        raw = body.text.encode("utf-8")
        if len(raw)>MAX_SIZE or b"\0" in raw:
            raise HTTPException(400,"Недопустимый размер или формат файла.")
        with path.open("xb") as stream:
            stream.write(raw)
        result = dict(text=body.text,digest=hashlib.sha256(raw).hexdigest())
        before, source = "", "/dev/null"
    else:
        before, source = read(root,relative)["text"], "a/"+relative
        result = save(root,body)
    diff = "\n".join(difflib.unified_diff(before.splitlines(),result["text"].splitlines(),
                                            source,"b/"+relative,lineterm=""))
    return "Saved. Digest: "+result["digest"], diff


def mount(app, db, picker):
    lock = asyncio.Lock()

    @app.get("/api/projects")
    async def projects():
        return db.rows("SELECT * FROM projects ORDER BY rowid DESC")

    @app.post("/api/projects")
    async def pick():
        if not picker:
            raise HTTPException(400,"Откройте настольное приложение для выбора папки.")
        if lock.locked():
            raise HTTPException(409,"Завершите выбор папки.")
        async with lock:
            folder = await asyncio.to_thread(picker)
            return register(db,folder) if folder else None

    async def run(key, operation, arg):
        try:
            return await asyncio.to_thread(operation,root_for(db,key),arg)
        except OSError:
            raise HTTPException(409,"Нет доступа к файлу или папке. Обновите список.")

    @app.post("/api/projects/{key}/list")
    async def files(key: str, body: FileRequest):
        return await run(key, listing, body.path)

    @app.post("/api/projects/{key}/read")
    async def load(key: str, body: FileRequest):
        return await run(key, read, body.path)

    @app.post("/api/projects/{key}/save")
    async def write(key: str, body: SaveRequest):
        return await run(key, save, body)
