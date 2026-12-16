"""Rate-limit reads, rolling updates and missing data, without using an account."""
import asyncio
import sys
import time
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from accounts import Worker, limit_group
from codex_client import Problem
from storage import History


class TestClient:
    def __init__(self, _):
        self.count=0
        self.reset=int(time.time())+600

    async def rate_limits(self):
        self.count+=1
        await asyncio.sleep(0)
        if self.count>1:
            raise Problem("offline")
        return {"accountId":"private","rateLimitsByLimitId":{
            "extra":{"limitName":"Extra","primary":{"usedPercent":101}},
            "codex":{"primary":{"usedPercent":25,"windowDurationMins":300,"resetsAt":self.reset},
                     "secondary":{"usedPercent":0,"windowDurationMins":10080}}}}

    async def close(self):
        pass


async def test():
    assert not limit_group({"primary":{"usedPercent":None}})
    db=History(":memory:")
    w=Worker({"id":"a","label":"A"},db,None,TestClient,asyncio.Lock())
    w.enabled=True
    assert w.summary()["limitsLoading"]
    for _ in range(10):
        w.summary()
    await w.limit_task
    data=w.summary()
    assert "private" not in str(data)
    assert w.client.count==1
    codex,extra=data["limits"]
    assert codex["name"]=="Codex"
    assert codex["windows"][0]["remaining"]==75 and codex["windows"][1]["remaining"]==100
    assert extra["windows"][0]["remaining"]==0
    w.client.on_limits({"limitId":"codex","primary":{"usedPercent":90}})
    windows=w.summary()["limits"][0]["windows"]
    assert windows[0]["remaining"]==10 and windows[1]["remaining"]==100
    assert windows[0]["reset"]==w.client.reset and windows[0]["minutes"]==300
    w.next_read=0
    w.summary()
    await w.limit_task
    assert w.enabled and w.summary()["limitsFailed"]
    assert w.summary()["limits"][0]["windows"]==windows
    w.pause()
    w.summary()
    assert w.client.count==2
    await w.close()
    db.db.close()
    print("PASS multiple quotas, missing data, rolling updates, failed refresh and pause")


asyncio.run(test())