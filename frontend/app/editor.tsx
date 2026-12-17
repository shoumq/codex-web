import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  CodeXml,
  FileText,
  FolderClosed,
  FolderOpen,
  RefreshCw,
  Save,
  X,
} from "lucide-react";
import { basicSetup, EditorView } from "codemirror";
import { oneDark } from "@codemirror/theme-one-dark";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { api, basename, Project } from "./api";

type Entry = { name: string; directory: boolean };
type FileData = { path: string; digest: string; text: string };

function language(path: string) {
  const ext = path.split(".").pop()?.toLowerCase() || "";
  if (["js", "ts", "mjs", "cjs", "jsx", "tsx"].includes(ext))
    return javascript({
      jsx: ext.endsWith("x"),
      typescript: ext.startsWith("t"),
    });
  switch (ext) {
    case "py":
      return python();
    case "htm":
    case "html":
      return html();
    case "css":
      return css();
    case "json":
      return json();
    case "md":
      return markdown();
    default:
      return [];
  }
}

export default function Editor({
  project,
  close,
  mention,
}: {
  project: Project;
  close: () => void;
  mention: (path: string) => void;
}) {
  const [dir, setDir] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [file, setFile] = useState<FileData>();
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const baseline = useRef("");
  const digest = useRef("");
  const parent = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const base = "projects/" + project.id + "/";
  function discard() {
    return !dirty || window.confirm("Закрыть файл без сохранения правок?");
  }
  function exit() {
    if (!busy && discard()) close();
  }
  async function load(path: string, directory: boolean) {
    if (busy || (!directory && !discard())) return;
    setError("");
    setBusy(true);
    try {
      if (directory) {
        setEntries(await api(base + "list", { path }));
        setDir(path);
      } else {
        const data = await api(base + "read", { path });
        baseline.current = data.text;
        digest.current = data.digest;
        setFile({ path, ...data });
        setDirty(false);
        setSaved(false);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!editor.current || !file || !dirty || busy) return;
    const text = editor.current.state.doc.toString();
    setBusy(true);
    setError("");
    try {
      const result = await api(base + "save", {
        path: file.path,
        digest: digest.current,
        text,
      });
      digest.current = result.digest;
      baseline.current = text;
      setDirty(editor.current.state.doc.toString() !== text);
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const previous = document.title;
    if (file) document.title = (dirty ? "* " : "") + file.path + " — GPT Studio";
    return () => { document.title = previous };
  }, [dirty, file]);
  useEffect(() => {
    if (!dirty) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => {
    dialog.current?.showModal();
    load("", true);
  }, []);
  useEffect(() => {
    if (!file || !parent.current) return;
    const view = new EditorView({
      parent: parent.current,
      doc: file.text,
      extensions: [
        basicSetup,
        document.documentElement.dataset.theme === "light" ? [] : oneDark,
        language(file.path),
        EditorView.contentAttributes.of({ "aria-label": "Содержимое файла" }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            setDirty(update.state.doc.toString() !== baseline.current);
            setSaved(false);
          }
        }),
      ],
    });
    view.focus();
    editor.current = view;
    return () => {
      view.destroy();
      editor.current = null;
    };
  }, [file]);

  return (
    <dialog
      className="editor"
      ref={dialog}
      aria-label="Редактор проекта"
      data-dirty={dirty}
      onCancel={(e) => {
        e.preventDefault();
        exit();
      }}
      onKeyDownCapture={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.code === "KeyS") {
          e.preventDefault();
          save();
        }
      }}
    >
      <div className="files">
        <div className="toolbar">
          <FolderOpen size={17} />
          <strong className="truncate" title={project.path}>
            {basename(project.path)}
          </strong>
          <button
            className="icon ml-auto"
            disabled={busy}
            onClick={() => load(dir, true)}
            title="Обновить список"
          >
            <RefreshCw size={15} />
          </button>
        </div>
        {dir && (
          <button
            className="row"
            disabled={busy}
            onClick={() => load(dir.split("/").slice(0, -1).join("/"), true)}
          >
            <ArrowUp size={15} />
            <span className="truncate" dir="rtl">
              {dir}
            </span>
          </button>
        )}
        <div className="overflow-auto flex-1">
          {entries.map((item) => {
            const path = dir ? dir + "/" + item.name : item.name;
            return (
              <button
                key={item.name}
                title={path}
                disabled={busy}
                className={"row " + (file?.path === path ? "selected" : "")}
                onClick={() => load(path, item.directory)}
              >
                {item.directory ? (
                  <FolderClosed size={16} />
                ) : (
                  <FileText size={15} />
                )}
                <span className="truncate">{item.name}</span>
              </button>
            );
          })}
          {!entries.length && !busy && <p>Папка пуста</p>}
        </div>
      </div>
      <div className="file-body">
        <div className="toolbar">
          <strong className="truncate" title={file?.path}>
            {file?.path || "Файлы проекта"}
          </strong>
          {dirty && <span className="dot" title="Есть несохранённые правки" />}
          <span className="ml-auto" />
          {file && (
            <>
              <button
                className="icon"
                title="Перечитать файл с диска"
                disabled={busy}
                onClick={() => load(file.path, false)}
              >
                <RefreshCw size={15} />
              </button>
              <button
                className="mention"
                disabled={dirty || busy}
                onClick={() => mention(file.path)}
              >
                В чат
              </button>
              <button
                className="primary"
                title="Ctrl+S"
                disabled={!dirty || busy}
                onClick={save}
              >
                <Save size={15} />
                Сохранить
              </button>
            </>
          )}
          <button className="icon" title="Закрыть редактор" onClick={exit}>
            <X size={19} />
          </button>
        </div>
        {error && (
          <div role="alert" className="notice">
            {error}
          </div>
        )}
        {!file && (
          <div className="file-empty">
            <CodeXml size={36} />
            <p>Выберите файл слева</p>
          </div>
        )}
        <div className="code-surface" ref={parent} />
        <div className="file-status" role="status">
          {busy
            ? "Загрузка…"
            : dirty
              ? "Есть несохранённые правки"
              : saved
                ? "Сохранено"
                : file
                  ? "UTF-8"
                  : "Текстовые файлы UTF-8 до 2 МБ"}
          <span>Ctrl + S для сохранения</span>
        </div>
      </div>
    </dialog>
  );
}
