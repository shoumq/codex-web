"""Check two local App Server sessions. --login opens official browser login sequentially."""
import asyncio
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from codex_client import Client, cli_root, Problem


async def check(base,login=False):
    clients=[Client(base/("slot-"+str(n))) for n in (1,2)]
    try:
        await asyncio.gather(*(c.open() for c in clients))
        ids=[await c.identity() for c in clients]
        print("APP_SERVERS_READY",len(clients),"SIGNED_IN",sum(bool(i) for i in ids),flush=True)
        if login:
            for n,c in enumerate(clients):
                if not ids[n]:
                    print("SIGN_IN",n+1,flush=True)
                    ids[n]=await c.sign_in()
                    if not ids[n]:
                        raise Problem("Вход не подтверждён.")
                    print("SIGNED_IN",n+1,flush=True)
            if ids[0]==ids[1]:
                raise Problem("Дважды выбран один аккаунт. Выберите другой для второго входа.")
            await clients[0].close()
            await clients[0].open()
            assert ids==[await c.identity() for c in clients]
            print("PASS independent identities after restart")
        else:
            assert ids==[None,None]
            assert clients[0].proc.pid!=clients[1].proc.pid
            print("PASS isolated unregistered sessions")
    finally:
        await asyncio.gather(*(c.close() for c in clients))


if __name__=="__main__":
    try:
        if "--login" in sys.argv:
            asyncio.run(check(cli_root()/"accounts",True))
        else:
            temp = tempfile.TemporaryDirectory()
            try:
                asyncio.run(check(Path(temp.name)))
            finally:
                # Windows may retain a handle while Codex helpers shut down.
                for retry in range(25):
                    try:
                        temp.cleanup()
                        break
                    except PermissionError:
                        if retry == 24:
                            raise
                        time.sleep(.2)
    except Problem as ex:
        sys.exit(str(ex))
    except TimeoutError:
        sys.exit("Время ожидания Codex истекло.")
