"""User-selected attachments and read-only views of a selected repository."""
import base64
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile
import xml.etree.ElementTree as ET

from fastapi import HTTPException

MAX_BYTES = 8 * 1024 * 1024
MAX_TEXT = 60000


def document(raw, name):
    suffix = Path(name).suffix.lower()
    if suffix == ".pdf":
        from pypdf import PdfReader
        pdf = PdfReader(io.BytesIO(raw))
        if pdf.is_encrypted or len(pdf.pages) > 100:
            raise ValueError()
        result = ""
        for page in pdf.pages:
            result += page.extract_text() + "\n"
            if len(result) > MAX_TEXT:
                break
        return result
    if suffix == ".docx":
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            part = archive.getinfo("word/document.xml")
            if part.file_size > MAX_BYTES:
                raise ValueError()
            xml = archive.read(part)
            if b"<!DOCTYPE" in xml.upper():
                raise ValueError()
            root = ET.fromstring(xml)
            return "\n".join(
                "".join(t.text or "" for t in p.findall(".//{*}t")) for p in root.findall(".//{*}p"))
    return raw.decode("utf-8-sig")


def attachments(files):
    result = []
    remaining, chars = MAX_BYTES, MAX_TEXT
    for file in files:
        name = file.name
        if not name.strip() or any(ord(c)<32 or c in "/\\" for c in name):
            raise HTTPException(400,"У файла недопустимое имя.")
        try:
            raw = base64.b64decode(file.data, validate=True)
        except ValueError:
            raise HTTPException(400,"Не удалось прочитать вложение.")
        remaining -= len(raw)
        if remaining < 0:
            raise HTTPException(413,"Выберите файлы общим размером до 8 МБ.")
        mime = None
        if raw.startswith(b"\x89PNG\r\n\x1a\n"):
            mime = "image/png"
        elif raw.startswith(b"\xff\xd8\xff"):
            mime = "image/jpeg"
        elif raw.startswith(b"RIFF") and raw[8:12]==b"WEBP":
            mime = "image/webp"
        if mime:
            result.append(dict(name=name,image=f"data:{mime};base64,{file.data}"))
            continue
        try:
            text = document(raw,name)
            if not text.strip() or "\0" in text:
                raise ValueError()
        except Exception as exc:
            raise HTTPException(415,f"Не удалось прочитать «{name}». Нужен текст UTF-8, DOCX, PDF с текстом до 100 страниц, PNG, JPEG или WebP.") from exc
        chars -= len(text)
        if chars < 0:
            raise HTTPException(413,"Во вложениях больше 60 000 символов. Выберите меньший фрагмент.")
        result.append(dict(name=name,text=text))
    return result


def git_view(root):
    git = shutil.which("git")
    if not git:
        raise HTTPException(409,"Установите Git и перезапустите GPT Studio.")
    def run(*args, optional=False):
        with tempfile.TemporaryFile() as output:
            try:
                result = subprocess.run([git,"--no-pager","--no-optional-locks","-c","core.fsmonitor=false",
                    "-c","core.hooksPath="+os.devnull,"-c","core.quotePath=false","-c","color.ui=false",
                    *args], cwd=root, stdin=subprocess.DEVNULL, stdout=output, stderr=subprocess.DEVNULL,
                    timeout=12, creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0),
                    env={k:v for k,v in os.environ.items() if not k.startswith("GIT_")})
            except (OSError,subprocess.TimeoutExpired):
                raise HTTPException(409,"Не удалось прочитать репозиторий за 12 секунд.")
            if result.returncode:
                if optional:
                    return ""
                raise HTTPException(409,"Не удалось прочитать Git. Откройте корневую папку репозитория.")
            output.seek(0)
            return output.read(250001).decode("utf-8","replace")
    if Path(run("rev-parse","--show-toplevel").strip()).resolve()!=root:
        raise HTTPException(409,"Выберите корневую папку репозитория.")
    status = run("status","--short","--branch","--ignore-submodules=all","--untracked-files=normal").splitlines()
    def diff(*extra):
        return run("diff","--no-ext-diff","--no-textconv","--ignore-submodules=all",*extra,"--")
    return dict(branch=status[0][3:] if status else "",files=status[1:201],
                staged=diff("--cached"),patch=diff(),
                log=run("log","-8","--no-show-signature","--format=%h %s",optional=True).splitlines())


def export_chat(title, turns):
    folder = Path.home()/"Downloads"
    folder.mkdir(exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w",encoding="utf-8",dir=folder,prefix="GPT Studio ",suffix=".md",delete=False) as out:
        out.write("# "+title+"\n")
        for turn in turns:
            out.write("\n## Вы\n\n"+turn["prompt"]+"\n")
            if turn["files"]:
                out.write("\nВложения — "+", ".join(json.loads(turn["files"]))+"\n")
            out.write("\n## GPT Studio\n\n"+(turn["answer"] or turn["error"] or "—")+"\n")
            if turn["diff"]:
                out.write("\n```diff\n"+turn["diff"]+"\n```\n")
        return {"path":out.name}
