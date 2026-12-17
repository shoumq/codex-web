"""Self-closing WebView2 / WKWebView smoke check. Only the interactive folder picker is substituted."""
from pathlib import Path
import sys
import tempfile
import time
import traceback

import webview
if "--bundled" not in sys.argv:
    sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import desktop

passed=[]


def probe(window):
    # WKWebView enforces the page CSP against evaluate_js's eval() wrapper.
    evaluate = window.run_js if sys.platform == "darwin" else window.evaluate_js

    def wait(expr):
        for i in range(150):
            if evaluate(expr):
                return
            time.sleep(.15)
        raise AssertionError((expr,evaluate("document.body.innerText.slice(0,800)")))

    try:
        assert window.events.loaded.wait(25)
        wait("document.querySelector('aside.open') && document.querySelectorAll('select option').length>1")
        assert evaluate("!!sessionStorage.getItem('relay') && !document.querySelector('[role=alert]')")
        wait("document.querySelector('.theme-toggle')?.getAttribute('aria-checked') === 'true'")
        assert evaluate("getComputedStyle(document.body).backgroundColor === 'rgb(255, 255, 255)'")
        for theme in ("dark", "light"):
            evaluate("document.querySelector('.theme-toggle').click()")
            wait(f"document.documentElement.dataset.theme === '{theme}' && !document.querySelector('.theme-toggle').disabled")
            assert (Path(d)/"theme").read_text() == theme
        evaluate("document.querySelector('header .model').click()")
        wait("!!document.querySelector('.open-files')")
        evaluate("document.querySelector('.open-files').click()")
        wait("!!document.querySelector('.files .row')")
        evaluate("document.querySelector('.files .row').click()")
        wait("document.querySelector('.cm-content')?.innerText.includes('hello')")
        assert evaluate("getComputedStyle(document.querySelector('.cm-editor')).backgroundColor === 'rgb(255, 255, 255)'")
        passed.append(True)
    except Exception:
        traceback.print_exc()
    finally:
        window.destroy()


with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
    (Path(d)/"theme").write_text("light")
    folder=Path(d)/"Проект"
    folder.mkdir()
    (folder/"hello.txt").write_text("hello")
    webview.Window.create_file_dialog=lambda *args,**kwargs:(str(folder),)
    desktop.main(Path(d),probe)
assert passed
print("PASS desktop startup, theme loading and switching, CLI models before login, folder callback and editor")
