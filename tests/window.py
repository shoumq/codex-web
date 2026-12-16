"""Self-closing WebView2 smoke check. Only the interactive folder picker is substituted."""
from pathlib import Path
import sys
import tempfile
import time
import traceback

import webview
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import desktop

passed=[]


def probe(window):
    def wait(expr):
        for i in range(150):
            if window.evaluate_js(expr):
                return
            time.sleep(.15)
        raise AssertionError((expr,window.evaluate_js("document.body.innerText.slice(0,800)")))

    try:
        assert window.events.loaded.wait(25)
        wait("document.querySelector('aside.open') && document.querySelectorAll('select option').length>1")
        assert window.evaluate_js("!!sessionStorage.getItem('relay') && !document.querySelector('[role=alert]')")
        window.evaluate_js("document.querySelector('header .model').click()")
        wait("!!document.querySelector('.open-files')")
        window.evaluate_js("document.querySelector('.open-files').click()")
        wait("!!document.querySelector('.files .row')")
        window.evaluate_js("document.querySelector('.files .row').click()")
        wait("document.querySelector('.cm-content')?.innerText.includes('hello')")
        passed.append(True)
    except Exception:
        traceback.print_exc()
    finally:
        window.destroy()


with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
    folder=Path(d)/"Проект"
    folder.mkdir()
    (folder/"hello.txt").write_text("hello")
    webview.Window.create_file_dialog=lambda *args,**kwargs:(str(folder),)
    desktop.main(Path(d),probe)
assert passed
print("PASS WebView2 startup, CLI models before login, folder callback and editor")