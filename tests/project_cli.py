"""Offline end-to-end CLI test with a local Responses fixture, no login or subscription."""
import asyncio
import base64
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import sys
import tempfile
import threading
import uuid

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from codex_client import Client, command
from server import Submission
from projects import register, project_tool, resolve
from storage import History
from fastapi import HTTPException


class Responses(BaseHTTPRequestHandler):
    requests = []

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        self.requests.append(body)
        n = len(self.requests)
        self.send_response(200)
        self.send_header("Content-Type","text/event-stream")
        self.end_headers()

        def send(key,**kwargs):
            self.wfile.write(("data: "+json.dumps(dict(type=key,**kwargs))+"\n\n").encode())
            self.wfile.flush()

        send("response.created",response={"id":f"r{n}"})
        if n in (1,3):
            old = b"old\n" if n==1 else b"new\n"
            args = dict(path="file.txt",text="new\n" if n==1 else "denied",
                        digest=hashlib.sha256(old).hexdigest())
            item=dict(type="function_call",id=f"fc_{n}",name="project_write",
                      call_id=f"write{n}",arguments=json.dumps(args))
        else:
            item=dict(type="message",role="assistant",id=f"msg{n}",
                      content=[dict(type="output_text",text="OK")])
        send("response.output_item.added",item=item,output_index=0)
        send("response.output_item.done",item=item,output_index=0)
        send("response.completed",response={"id":f"r{n}","status":"completed","output":[item]})


def launch(directory):
    args,env,cwd=command(directory)
    url = f"http://127.0.0.1:{fixture.server_port}/v1"
    args+=["-c",'model_provider="fixture"',"-c",'model_providers.fixture.name="Fixture"',
           "-c",f'model_providers.fixture.base_url="{url}"',"-c",'model_providers.fixture.wire_api="responses"']
    return args,env,cwd


async def test(root):
    project=root.resolve()/"Проект"
    project.mkdir()
    target=project/"file.txt"
    target.write_bytes(b"old\n")
    for path in ["../file.txt","/file.txt","C:/file.txt",".git/config","file.txt:ads",r"..\file.txt"]:
        try:
            resolve(project,path,create=True)
        except HTTPException:
            continue
        raise AssertionError(path)
    project_tool(project,True,"project_write",dict(path="new.txt",digest="new",text="hello"))
    assert (project/"new.txt").read_text()=="hello"
    db=History(root/"test.db")
    db.write("INSERT INTO profiles(id,label,mode) VALUES('a','test','auto')")
    pr=register(db,project)
    client=Client(root/"client",launch)
    try:
        await client.open()
        models=await client.models()
        chat=str(uuid.uuid4())
        for i,access in enumerate(("workspace-write","read-only")):
            model=list(models)[i]
            effort=models[model]["defaultEffort"]
            sub=Submission(chat=chat,id=str(uuid.uuid4()),prompt="update file.txt",model=model,
                           effort=effort,project=pr["id"],access=access)
            db.enqueue(sub,{"a"})
            await asyncio.wait_for(client.generate(db,db.prepare(db.take("a")),asyncio.Event()),45)
            result=db.turn(sub.id)
            assert result["state"]=="done",result["error"]
            assert target.read_bytes()==b"new\n"
            assert Responses.requests[2*i]["model"]==model
            assert Responses.requests[2*i]["reasoning"]["effort"]==effort
            assert len(Responses.requests)==2*i+2
            if i==0:
                assert "-old\n+new" in result["diff"]
                thread=result["page_path"]
            else:
                assert thread==result["page_path"] and not result["diff"]
                assert "Запись запрещена" in str(Responses.requests[-1]["input"])
        for mode,web in [("plan",False),("normal",True),("normal",False),("review",False)]:
            sub=Submission(chat=chat,id=str(uuid.uuid4()),prompt="check file.txt",model="gpt-5.4",
                           project=pr["id"],access="workspace-write",mode=mode,web=web)
            docs=[{"name":"a.txt","text":"ATTACHED"}]
            if web:
                png=Path(__file__).resolve().parents[1]/"assets/branding/gpt-studio-mark.png"
                docs.append({"name":png.name,"image":"data:image/png;base64,"+base64.b64encode(png.read_bytes()).decode()})
            db.enqueue(sub,{"a"},docs if mode!="review" else [])
            body=db.prepare(db.take("a"))
            assert body.access==("workspace-write" if mode=="normal" else "read-only")
            await asyncio.wait_for(client.generate(db,body,asyncio.Event()),30)
            result=db.turn(sub.id)
            assert result["state"]=="done",result["error"]
            r=Responses.requests[-1]
            assert any(t["type"]=="web_search" for t in r.get("tools",[]))==web
            if mode!="review":
                assert "ATTACHED" in str(r["input"])
            if web:
                assert "input_image" in str(r["input"])
            if mode=="plan":
                assert "plan mode" in str(r["input"]).lower()
            assert target.read_bytes()==b"new\n"
        print("PASS plans, review, attached text, web search on and off")
        print("PASS path checks, file creation, CLI write, diff, resume, model switch and read-only")
    finally:
        await client.close()
        db.db.close()


with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d, ThreadingHTTPServer(("127.0.0.1",0),Responses) as fixture:
    threading.Thread(target=fixture.serve_forever,daemon=True).start()
    try:
        asyncio.run(test(Path(d)))
    finally:
        fixture.shutdown()