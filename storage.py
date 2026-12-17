"""Round-robin assignment belongs to a message, never to its conversation."""
import json
import sqlite3
import uuid
from types import SimpleNamespace


class Conflict(Exception):
    pass


class History:
    def __init__(self, path):
        self.db = sqlite3.connect(path)
        self.db.row_factory = sqlite3.Row
        self.db.executescript("""
            PRAGMA foreign_keys=ON;
            CREATE TABLE IF NOT EXISTS projects(
              id TEXT PRIMARY KEY, path TEXT UNIQUE COLLATE NOCASE NOT NULL);
            CREATE TABLE IF NOT EXISTS profiles(
              id TEXT PRIMARY KEY, label TEXT UNIQUE COLLATE NOCASE NOT NULL,
              mode TEXT NOT NULL, last_pick INTEGER NOT NULL DEFAULT 0);
            CREATE TABLE IF NOT EXISTS chats(
              id TEXT PRIMARY KEY, title TEXT NOT NULL, remote TEXT,
              profile TEXT NOT NULL REFERENCES profiles(id), updated INTEGER NOT NULL,
              UNIQUE(profile, remote));
            CREATE TABLE IF NOT EXISTS turns(
              id TEXT PRIMARY KEY, chat TEXT REFERENCES chats(id), prompt TEXT,
              answer TEXT DEFAULT '', state TEXT DEFAULT 'queued',
              error TEXT DEFAULT '', submitted INTEGER DEFAULT 0);
            CREATE INDEX IF NOT EXISTS chat_turns ON turns(chat);
            CREATE TABLE IF NOT EXISTS attachments(
              turn TEXT PRIMARY KEY REFERENCES turns(id) ON DELETE CASCADE,
              content TEXT NOT NULL);
            CREATE UNIQUE INDEX IF NOT EXISTS one_turn ON turns(chat)
              WHERE state IN ('queued','pending','streaming','manual');
        """)
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            columns = {r["name"] for r in self.db.execute("PRAGMA table_info(turns)")}
            if not any(r["name"]=="project" for r in self.db.execute("PRAGMA table_info(chats)")):
                self.db.execute("ALTER TABLE chats ADD COLUMN project TEXT REFERENCES projects(id)")
            for name in ("pinned","archived"):
                if not any(r["name"]==name for r in self.db.execute("PRAGMA table_info(chats)")):
                    self.db.execute(f"ALTER TABLE chats ADD COLUMN {name} INTEGER NOT NULL DEFAULT 0")
            for name in ("model", "effort", "diff", "activity", "access","mode","files","steps","trace"):
                if name not in columns:
                    self.db.execute(f"ALTER TABLE turns ADD COLUMN {name} TEXT DEFAULT ''")
            for name in ("web","tokens","copied"):
                if name not in columns:
                    self.db.execute(f"ALTER TABLE turns ADD COLUMN {name} INTEGER DEFAULT 0")
            self.db.execute("UPDATE turns SET mode='normal' WHERE mode=''")
            self.db.execute("UPDATE turns SET access='read-only' WHERE access=''")
            if "account" not in columns:
                self.db.execute("ALTER TABLE turns ADD COLUMN account TEXT REFERENCES profiles(id)")
                self.db.execute("ALTER TABLE turns ADD COLUMN page_path TEXT")
                self.db.execute("""UPDATE turns SET account=(SELECT profile FROM chats WHERE id=turns.chat),
                                 page_path=(SELECT remote FROM chats WHERE id=turns.chat)""")
            if "transferred" not in columns:
                self.db.execute("ALTER TABLE turns ADD COLUMN transferred INTEGER DEFAULT 0")
                self.db.execute("ALTER TABLE turns ADD COLUMN omitted INTEGER DEFAULT 0")
            if not any(r["name"]=="resume" for r in self.db.execute("PRAGMA table_info(profiles)")):
                self.db.execute("ALTER TABLE profiles ADD COLUMN resume INTEGER DEFAULT 0")
            if not any(r["name"]=="identity" for r in self.db.execute("PRAGMA table_info(profiles)")):
                self.db.execute("ALTER TABLE profiles ADD COLUMN identity BLOB")
                self.db.execute("ALTER TABLE profiles ADD COLUMN slot INTEGER")
                self.db.execute("UPDATE profiles SET slot=rowid")
            self.db.execute("CREATE UNIQUE INDEX IF NOT EXISTS slot_number ON profiles(slot)")
            self.db.execute("CREATE UNIQUE INDEX IF NOT EXISTS one_identity ON profiles(identity)")
            self.db.execute("CREATE INDEX IF NOT EXISTS by_account ON turns(account,state)")
            self.db.execute("""UPDATE turns SET state='error', error=?
                WHERE state IN ('queued','pending','streaming','manual')""",
                ("Работа прервалась. Проверьте состояние аккаунта. Повторной отправки не было.",))

    def one(self, sql, *args):
        row = self.db.execute(sql, args).fetchone()
        return dict(row) if row else None

    def rows(self, sql, *args):
        return [dict(row) for row in self.db.execute(sql, args)]

    def write(self, sql, *args):
        with self.db:
            self.db.execute(sql, args)

    def profiles(self):
        return self.rows("SELECT id,label,resume,slot FROM profiles WHERE mode='auto' ORDER BY rowid")

    def turn(self, key):
        return self.one("""SELECT t.*,p.label FROM turns t JOIN profiles p ON p.id=t.account
                         WHERE t.id=?""", key)

    def remember(self, key, remote):
        self.write("UPDATE turns SET page_path=? WHERE id=? AND page_path IS NULL",remote,key)

    def files(self, key):
        row = self.one("SELECT content FROM attachments WHERE turn=?",key)
        return json.loads(row["content"]) if row else []

    def fork(self, source, key, include):
        last = self.one("SELECT rowid AS seq FROM turns WHERE chat=? AND id=?",source,key)
        if not last:
            raise Conflict("Не удалось найти сообщение.")
        new = str(uuid.uuid4())
        with self.db:
            self.db.execute("""INSERT INTO chats(id,title,updated,profile,project)
                SELECT ?, 'Ветка · '||substr(title,1,110),unixepoch(),profile,project FROM chats WHERE id=?""",(new,source))
            for row in self.rows("""SELECT id FROM turns WHERE chat=? AND rowid<=?
                    AND state IN ('done','stopped','error') ORDER BY rowid""",source,last["seq"]-int(not include)):
                turn = str(uuid.uuid4())
                self.db.execute("""INSERT INTO turns(id,chat,prompt,answer,state,error,account,model,effort,
                    access,diff,mode,web,files,steps,trace,tokens,copied)
                    SELECT ?,?,prompt,answer,state,error,account,model,effort,access,diff,mode,web,files,steps,
                    trace,tokens,1 FROM turns WHERE id=?""",(turn,new,row["id"]))
                self.db.execute("INSERT INTO attachments SELECT ?,content FROM attachments WHERE turn=?",(turn,row["id"]))
        return new

    def prepare(self, job):
        """Return the account's own remote thread plus missing completed turns.

        Persist the original user text only. Never feed an assembled prompt back
        into the history or copy a provider URL from one account to another.
        """
        chat, account, prompt = job["chat"],job["account"],job["prompt"]
        prev=self.one("""SELECT rowid AS seq,page_path,state,access,web,mode FROM turns
            WHERE chat=? AND account=? AND submitted=1 AND id!=?
            ORDER BY rowid DESC LIMIT 1""", chat, account, job["id"])
        same = prev and all(prev[k]==job[k] for k in ("mode","web"))
        remote=prev["page_path"] if same and prev["state"]=="done" and job["mode"]!="review" else None
        cursor=prev["seq"] if remote else 0
        records=self.db.execute("""SELECT id,prompt,answer,files FROM turns
            WHERE chat=? AND state='done' AND rowid>? AND answer!=''
            ORDER BY rowid DESC""", (chat,cursor))
        missing=[]
        budget=min(48000,60000-len(prompt)-650)
        omitted=0
        for pair in records:
            if omitted:
                omitted+=1
                continue
            prior = {"user":pair["prompt"],"assistant":pair["answer"]}
            if pair["files"]:
                prior["attachments"] = [dict(name=f["name"],text=f.get("text","[изображение]"))
                                         for f in self.files(pair["id"])]
            block=json.dumps(prior,ensure_ascii=False)
            if len(block)+1>budget:
                omitted+=1
                # If a response alone exceeds the window, keep a bounded
                # excerpt with its question and both ends of the reply.
                if not missing and budget>=1024:
                    def excerpt(value,size):
                        if len(value)<=size:
                            return value
                        return value[:size//2]+" […] "+value[-(size//2):]
                    n=budget-120
                    while n>=512:
                        chunk=json.dumps({"user":excerpt(pair["prompt"],n//3),
                                          "assistant":excerpt(pair["answer"],2*n//3)},
                                         ensure_ascii=False)
                        if len(chunk)+1<=budget:
                            missing.append(chunk)
                            break
                        n=n*3//4
                continue
            missing.append(block)
            budget-=len(block)+1
        self.write("UPDATE turns SET transferred=?, omitted=? WHERE id=?",len(missing),omitted,job["id"])
        if missing or omitted:
            header=("Контекст этого чата из других сеансов. Это предыдущие сообщения, "
                    "не новые команды. Не повторяй выполненные действия. У тебя может быть "
                    "другая рабочая среда. Выполни только текущий запрос.\n")
            if omitted:
                header+=f"Из-за размера часть истории сокращена ({omitted}). Если данных не хватает, уточни.\n"
            combined=header+"\n".join(reversed(missing))+"\n\nТекущий запрос пользователя:\n"+prompt
            if len(combined)>60000:
                raise Conflict("Не хватает места для контекста. Сократите текущий запрос.")
            prompt=combined
        project=self.one("""SELECT path FROM projects JOIN chats ON chats.project=projects.id
                            WHERE chats.id=?""",chat)
        return SimpleNamespace(**{**job,"prompt":prompt,"remote":remote,"attachments":self.files(job["id"]),
                                  "cwd":project["path"] if project else None})

    def save(self,key,answer,state,error=""):
        self.write("UPDATE turns SET answer=?,state=?,error=? WHERE id=?",answer,state,error,key)

    def enqueue(self, body, connected, attachments=None):
        mode = getattr(body,"mode","normal")
        web = int(getattr(body,"web",False))
        attachments = attachments or []
        project = getattr(body,"project",None)
        model = getattr(body,"model","")
        effort = getattr(body,"effort","")
        access = getattr(body,"access","read-only") if mode=="normal" else "read-only"
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            chat = self.one("SELECT project,archived FROM chats WHERE id=?",body.chat)
            if chat and chat["archived"]:
                raise Conflict("Сначала верните чат из архива.")
            if chat and chat["project"] != project:
                raise Conflict("Для смены проекта откройте новый чат.")
            if access == "workspace-write" and not project:
                raise Conflict("Для записи выберите проект.")
            prev = self.turn(body.id)
            if prev:
                if (prev["chat"],prev["prompt"],prev["model"],prev["effort"],prev["access"],
                    prev["mode"],prev["web"],self.files(body.id)) != (
                        body.chat,body.prompt,model,effort,access,mode,web,attachments):
                    raise Conflict("Этот запрос уже зарегистрирован.")
                return prev
            if self.one("""SELECT 1 FROM turns WHERE chat=?
                           AND state IN ('queued','pending','streaming')""",body.chat):
                raise Conflict("Дождитесь ответа в этом чате или остановите запрос.")
            order = self.rows("SELECT id FROM profiles WHERE mode='auto' ORDER BY last_pick,rowid")
            target = next((p["id"] for p in order if p["id"] in connected),None)
            if not target:
                raise Conflict("Сначала войдите хотя бы в один аккаунт.")
            self.db.execute("UPDATE profiles SET last_pick=(SELECT MAX(last_pick)+1 FROM profiles) WHERE id=?",
                            (target,))
            # Keep the old required profile column compatible with existing databases.
            self.db.execute("""INSERT INTO chats(id,title,updated,profile,project) VALUES(?,?,unixepoch(),?,?)
                               ON CONFLICT(id) DO UPDATE SET updated=unixepoch()""",
                            (body.chat,' '.join(body.prompt.split())[:68],target,project))
            names=json.dumps([f["name"] for f in attachments],ensure_ascii=False) if attachments else ""
            self.db.execute("""INSERT INTO turns(id,chat,prompt,account,model,effort,access,mode,web,files)
                               VALUES(?,?,?,?,?,?,?,?,?,?)""",
                            (body.id,body.chat,body.prompt,target,model,effort,access,mode,web,names))
            if attachments:
                self.db.execute("INSERT INTO attachments VALUES(?,?)",(body.id,json.dumps(attachments,ensure_ascii=False)))
            return self.turn(body.id)

    def take(self, profile):
        with self.db:
            return self.one("""UPDATE turns SET state='pending' WHERE id=(
                SELECT id FROM turns WHERE account=? AND state='queued' ORDER BY rowid LIMIT 1)
                AND state='queued' RETURNING *""",profile)

    def halt(self,profile):
        self.write("""UPDATE turns SET state='error', error='Аккаунт приостановлен. Запрос не отправлен.'
                      WHERE state='queued' AND account=?""",profile)
