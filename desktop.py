"""Windows WebView2 and macOS WKWebView host."""
import asyncio
import ctypes
import os
from pathlib import Path
import secrets
import socket
import sys
import threading
import traceback


def main(data=None, probe=None):
    import uvicorn
    import webview
    from updates import Updater
    from server import HOST, create_app, cli_root, reopen_signal, read_theme

    windows = os.name=="nt"
    signal = reopen_signal() if windows and not probe else None
    if windows and not signal and not probe:
        return
    data = data or cli_root()
    data.mkdir(parents=True, exist_ok=True)
    if not windows:
        import fcntl
        lock = (data/"instance.lock").open("a")
        try:
            fcntl.flock(lock,fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            lock.close()
            return
    secret = secrets.token_urlsafe(32)
    sock = socket.socket()
    if windows:
        sock.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
    sock.bind((HOST,0))
    port = sock.getsockname()[1]
    url = f"http://{HOST}:{port}/#{secret}"

    def pick():
        if not windows:
            paths=window.create_file_dialog(webview.FileDialog.FOLDER,directory=str(Path.home()))
            return str(paths[0]) if paths else None
        from System import Action
        paths = []
        def dialog():
            paths.extend(window.create_file_dialog(webview.FileDialog.FOLDER,
                                                   directory=str(Path.home())) or [])
        window.native.Invoke(Action(dialog))
        return paths[0] if paths else None

    # Create SQLite and all asyncio resources in the thread that serves requests.
    stop = threading.Event()
    updater = Updater(data, stop)
    ready = threading.Event()
    errors = []

    async def serve():
        app = create_app(data,secret,port=port,picker=pick)
        app.state.updater = updater
        server = uvicorn.Server(uvicorn.Config(app,host=HOST,port=port,proxy_headers=False,
            access_log=False,log_config=None,ws="none",timeout_graceful_shutdown=2))
        task = asyncio.create_task(server.serve(sockets=[sock]))
        while not task.done() and not stop.is_set():
            if server.started:
                ready.set()
                if signal and signal[0].WaitForSingleObject(signal[1],0)==0:
                    window.restore()
                    window.show()
            await asyncio.sleep(.15)
        server.should_exit = True
        await task

    def backend():
        try:
            asyncio.run(serve())
        except BaseException:
            errors.append(traceback.format_exc())
            ready.set()

    webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = True
    window = webview.create_window("GPT Studio",url,width=1280,height=820,
        min_size=(840,580),hidden=bool(probe),
        background_color="#ffffff" if read_theme(data) == "light" else "#1c1c1d")

    def confirm_unsaved():
        if sys.platform=="darwin":
            from webview.platforms.cocoa import BrowserView
            view = BrowserView.instances.get(window.uid)
            if view and str(view.webview.title()).startswith("* "):
                return BrowserView.display_confirmation_dialog("Закрыть","Отмена",
                    "Закрыть приложение без сохранения правок?")
            return True
        # Closing runs on the WinForms thread. Reading the native title avoids
        # waiting on a JavaScript callback from that same UI thread.
        core = window.native.browser.webview.CoreWebView2
        if core and core.DocumentTitle.startswith("* "):
            from System.Windows.Forms import MessageBox, MessageBoxButtons, DialogResult
            return MessageBox.Show("Закрыть приложение без сохранения правок?", "GPT Studio",
                                   MessageBoxButtons.YesNo) == DialogResult.Yes
        return True

    window.events.closing += confirm_unsaved
    worker = threading.Thread(target=backend,daemon=True)
    worker.start()

    def shutdown(notification=None):
        if stop.is_set():
            return
        stop.set()
        worker.join(timeout=9)
        sock.close()
        if not worker.is_alive() and not errors and not probe:
            updater.install()
        if signal:
            signal[0].CloseHandle(signal[1])
        if not windows:
            lock.close()

    observer = None
    try:
        if not ready.wait(30) or errors:
            raise RuntimeError(errors[0] if errors else "Сервер не запустился.")
        if not probe:
            updater.start()
            if sys.platform == "darwin":
                # Quit from the app menu may exit Cocoa without unwinding webview.start.
                from AppKit import NSApplicationWillTerminateNotification
                from Foundation import NSNotificationCenter
                center = NSNotificationCenter.defaultCenter()
                observer = center.addObserverForName_object_queue_usingBlock_(
                    NSApplicationWillTerminateNotification, None, None, shutdown)
        icon = Path(__file__).with_name("relay.ico")
        webview.start(probe, (window,) if probe else None, gui="edgechromium" if windows else "cocoa",
                      private_mode=True, icon=str(icon) if windows and icon.is_file() else None)
    finally:
        if observer is not None:
            center.removeObserver_(observer)
        shutdown()


if __name__ == "__main__":
    try:
        main()
    except Exception:
        from codex_client import cli_root
        log = (cli_root() if sys.platform=="darwin" else cli_root().parent)/"startup.log"
        log.parent.mkdir(exist_ok=True,parents=True)
        log.write_text(traceback.format_exc(),encoding="utf-8")
        if sys.platform=="darwin":
            from AppKit import NSAlert
            alert = NSAlert.alloc().init()
            alert.setMessageText_("Не удалось открыть GPT Studio")
            alert.setInformativeText_(f"Подробности в {log}")
            alert.runModal()
        else:
            ctypes.windll.user32.MessageBoxW(None,
                f"Не удалось открыть приложение. Проверьте WebView2. Подробности в {log}",
                "GPT Studio",16)
