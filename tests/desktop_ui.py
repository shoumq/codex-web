"""Offline desktop UI check. Uses a temporary project and a fake account."""
import asyncio
import subprocess
from unittest.mock import patch
from pathlib import Path
import secrets
import socket
import sys
import tempfile
import time

import uvicorn
from playwright.async_api import async_playwright,expect

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from server import create_app


class Fake:
    def __init__(self, path):
        self.opened = False

    async def open(self):
        self.opened = True

    async def close(self):
        self.opened = False

    def alive(self):
        return self.opened

    async def identity(self):
        return b"fixture"

    async def rate_limits(self):
        now=int(time.time())
        return {"rateLimits":{"primary":dict(usedPercent=28,windowDurationMins=300,resetsAt=now+7200),
                              "secondary":dict(usedPercent=83,windowDurationMins=10080,resetsAt=now+172800)}}

    async def models(self):
        return {name:dict(id=name,name=name,efforts=["medium","high"],defaultEffort="medium")
                for name in ("Test-1","Test-2")}

    async def generate(self,db,body,cancel):
        self.on_limits({"limitId":"codex","primary":dict(usedPercent=31,windowDurationMins=300)})
        if body.mode=="plan":
            assert body.web and body.access=="read-only" and body.attachments==[dict(name="example.txt",text="привет")]
            db.write("UPDATE turns SET steps=?,tokens=342 WHERE id=?",'[{"step":"Проверка","status":"completed"}]',body.id)
            db.save(body.id,"Готовый план для проверки.","done")
            return
        assert Path(body.cwd).name == "example" and body.model=="Test-2"
        assert body.access=="workspace-write" and body.effort=="high"
        db.write("UPDATE turns SET diff=? WHERE id=?",
                 "--- a/app.py\n+++ b/app.py\n@@ -1 +1 @@\n-print(2)\n+print(3)",body.id)
        db.save(body.id,"Готово.","done")


async def test(root):
    project=root/"example"
    project.mkdir()
    target=project/"app.py"
    target.write_bytes(b"\xef\xbb\xbfprint(1)\r\n")
    (project/"src").mkdir()
    (root/"accounts/slot-1").mkdir(parents=True)
    sock=socket.socket()
    sock.bind(("127.0.0.1",0))
    key=secrets.token_urlsafe(32)
    port=sock.getsockname()[1]
    app=create_app(root,key,factory=Fake,port=port,picker=lambda:project)
    server=uvicorn.Server(uvicorn.Config(app,access_log=False,log_level="critical",ws="none"))
    task=asyncio.create_task(server.serve(sockets=[sock]))
    async def shot(name):
        if "--shots" in sys.argv:
            Path(".local").mkdir(exist_ok=True)
            await page.screenshot(path=f".local/{name}.png")
    try:
        while not server.started:
            if task.done():
                await task
            await asyncio.sleep(.05)
        async with async_playwright() as pw:
            driver=await pw.chromium.launch(channel="msedge" if sys.platform=="win32" else None)
            page=await driver.new_page(viewport={"width":1200,"height":780})
            page.set_default_timeout(7000)
            page.on("pageerror",lambda e: print(e))
            await page.goto(f"http://127.0.0.1:{port}/#{key}")
            button=lambda label:page.get_by_role("button",name=label,exact=True)
            await page.locator("aside.open").wait_for()
            brand = page.get_by_role("img", name="GPT Studio")
            await expect(brand).to_be_visible()
            await expect(brand).to_have_js_property("naturalWidth", 180)
            await expect(page).to_have_title("GPT Studio — Codex CLI")
            meters=page.locator(".rail-limits progress")
            await expect(meters).to_have_count(2)
            await expect(meters.first).to_have_attribute("value","72")
            await expect(meters.last).to_have_attribute("value","17")
            await page.locator(".limit-link").click()
            await expect(page.locator("dialog .reset").first).to_contain_text("Сброс")
            await shot("limits")
            await page.keyboard.press("Escape")
            await page.keyboard.press("Control+k")
            await expect(page.get_by_label("Название чата")).to_be_focused()
            await page.keyboard.press("Escape")
            await expect(page.locator("dialog")).to_have_count(0)
            resize=page.get_by_role("separator",name="Ширина панели")
            await resize.press("ArrowRight")
            assert await page.locator("aside").evaluate("a=>a.offsetWidth")>255
            await resize.press("Home")
            await button("Открыть папку").click()
            await page.get_by_label("Модель",exact=True).select_option("Test-2")
            await page.get_by_label("Уровень рассуждений").select_option("high")
            await page.locator(".open-files").wait_for()
            await shot("project")
            await button("Файлы").click()
            await button("app.py").click()
            code=page.locator(".cm-content")
            await expect(code).to_contain_text("print(1)")
            await code.press("ControlOrMeta+a")
            await page.keyboard.insert_text("print(2)\n")
            await code.press("ControlOrMeta+s")
            await expect(page.locator(".file-status")).to_contain_text("Сохранено")
            assert target.read_bytes()==b"\xef\xbb\xbfprint(2)\r\n"
            await shot("editor")
            await button("В чат").click()
            await expect(page.get_by_label("Сообщение")).to_have_value('@"app.py" ')
            await button("Отправить").click()
            await page.locator("summary").click()
            await expect(page.locator(".byline img").first).to_have_js_property("naturalWidth", 36)
            await expect(page.locator(".diff pre")).to_contain_text("+print(3)")
            await expect(meters.first).to_have_attribute("value","69")
            await expect(meters.last).to_have_attribute("value","17")
            await expect(page.locator(".patch .file")).to_have_text("app.py")
            await expect(page.locator(".patch .add span").last).to_have_attribute("data-line","1")
            await page.get_by_title("Скрыть чаты").click()
            await expect(page.locator(".chat-row")).to_have_count(0)
            await page.get_by_title("Показать чаты").click()
            await expect(page.locator(".chat-row")).to_have_count(1)
            await page.set_viewport_size({"width":840,"height":580})
            await shot("diff")
            await button("Файлы").click()
            await button("app.py").click()
            await expect(code).to_contain_text("print(2)")
            target.write_bytes(b"external")
            await code.press("ControlOrMeta+a")
            await page.keyboard.insert_text("my draft")
            await code.press("ControlOrMeta+s")
            await expect(page.locator("dialog .notice")).to_contain_text("изменился")
            await expect(code).to_contain_text("my draft")
            assert target.read_bytes()==b"external"
            page.once("dialog",lambda dialog: asyncio.create_task(dialog.accept()))
            await page.get_by_title("Закрыть редактор").click()
            await button("Новый чат").click()
            await page.locator(".theme-toggle").click()
            await expect(page.locator("html")).to_have_attribute("data-theme","light")
            await button("Составить план").click()
            await page.get_by_title("Поиск в интернете").click()
            await page.locator('input[type=file]').set_input_files(
                {"name":"example.txt","mimeType":"text/plain","buffer":"привет".encode()})
            await page.get_by_label("Сообщение",exact=True).fill("Составь этапы")
            await expect(page.locator(".file-strip")).to_contain_text("example.txt")
            await shot("planned")
            await button("Отправить").click()
            await expect(page.locator(".markdown")).to_contain_text("Готовый план")
            await expect(page.locator(".steps")).to_contain_text("Проверка")
            await page.locator(".sent-files button").click()
            await expect(page.locator(".preview-text")).to_contain_text("привет")
            await page.keyboard.press("Escape")
            await page.get_by_title("Действия с чатом").click()
            await page.get_by_label("Имя чата").fill("Тестовая задача")
            await button("Сохранить").click()
            await expect(page.locator("header")).to_contain_text("Тестовая задача")
            await page.get_by_title("Действия с чатом").click()
            await button("Закрепить").click()
            await expect(page.locator(".thread-link .lucide-pin")).to_be_visible()
            await page.keyboard.press("Control+k")
            await page.get_by_label("Название чата").fill("ГОТОВЫЙ ПЛАН")
            await page.locator(".search-hit").click()
            await expect(page.locator(".markdown")).to_contain_text("Готовый план")
            await page.get_by_title("Создать ветку после ответа").click()
            await expect(page.locator("header")).to_contain_text("Ветка")
            await expect(page.locator(".markdown")).to_contain_text("Готовый план")
            await page.get_by_title("Действия с чатом").click()
            with patch.object(Path,"home",return_value=root):
                await button("Экспорт в Markdown").click()
                await expect(page.locator("dialog")).to_contain_text("Сохранено в")
            assert "Готовый план" in next((root/"Downloads").glob("*.md")).read_text()
            await button("В архив").click()
            await button("Архив").click()
            await page.locator(".search-hit").click()
            await button("Вернуть из архива").click()
            await page.get_by_title("Изменить и повторить в новой ветке").click()
            await expect(page.get_by_label("Сообщение",exact=True)).to_have_value("Составь этапы")
            await expect(page.locator(".file-strip")).to_contain_text("example.txt")
            await page.get_by_title("Убрать example.txt").click()
            subprocess.run(["git","init","-q"],cwd=project,check=True)
            await page.get_by_title("Изменения Git").click()
            await expect(page.locator(".git-list").first).to_contain_text("app.py")
            await button("Подготовить ревью").click()
            await expect(page.get_by_label("Режим Codex")).to_have_value("review")
            await expect(page.locator(".safe-mode")).to_be_visible()
            await page.get_by_title("Действия с чатом").click()
            await button("Удалить…").click()
            await button("Удалить чат").click()
            await expect(page.get_by_role("dialog")).to_have_count(0)
            await expect(page.locator(".thread-link")).to_have_count(3)
            await page.get_by_label("Сообщение",exact=True).fill("Черновой текст")
            await button("Новый чат").click()
            await page.get_by_title("Продолжить черновик").click()
            await expect(page.get_by_label("Сообщение",exact=True)).to_have_value("Черновой текст")
            await driver.close()
            print("PASS plans, files, web, search, pins, branch, export, archive, retry, Git and review")
            print("PASS project, models, effort, Ctrl+S, BOM/CRLF, diff, external change")
    finally:
        server.should_exit=True
        await task


with tempfile.TemporaryDirectory() as folder:
    asyncio.run(test(Path(folder)))
