#!/usr/bin/env python3
"""Private server-side Grayfall Player Hub bridge. Python 3 standard library only."""
import argparse
import json
import os
import pathlib
import sys
import time
import urllib.error
import urllib.request
from urllib.parse import urlparse

DEFAULT_REPORT = pathlib.Path.home() / "Zomboid" / "Lua" / "Grayfall-PlayerHub-v1.tsv"

def parse_snapshot(raw, captured_at):
    # The producer's END count rejects concurrent partial writes.
    text = raw.decode("utf-8-sig")
    lines = text.splitlines()
    if len(lines) < 2 or lines[0] != "GRAYFALL-PLAYER-HUB-1" or lines[-1] != f"END\t{len(lines)-2}" or len(lines)-2 > 200:
        raise ValueError("Incomplete report or invalid header")
    players = []
    seen = set()
    for line in lines[1:-1]:
        fields = line.split("\t")
        if len(fields) != 10:
            raise ValueError("Wrong number of fields")
        account, cid, name, job, dead, kills, hours, health, skills, code = fields
        if not account or not cid or dead not in ("0", "1") or (account, cid) in seen:
            raise ValueError("Invalid character record")
        seen.add((account, cid))
        def number(s):
            return float(s) if s else None
        values = {}
        for pair in filter(None, skills.split(",")):
            k, v = pair.split("=", 1)
            values[k] = int(v)
        players.append(dict(account=account,characterId=cid,name=name,profession=job,
                            dead=dead=="1",kills=number(kills),hours=number(hours),
                            health=number(health),skills=values,code=code))
    return dict(capturedAt=captured_at, players=players)

def read_report(path):
    before=path.stat()
    if before.st_size>300000:
        raise ValueError("Report too large")
    raw=path.read_bytes()
    after=path.stat()
    if (before.st_mtime_ns,before.st_size)!=(after.st_mtime_ns,after.st_size) or len(raw)!=after.st_size:
        raise ValueError("Report changed during read")
    captured=after.st_mtime_ns//1_000_000
    if time.time()*1000-captured>900000:
        raise ValueError("Report is older than 15 minutes; waiting for game server")
    return parse_snapshot(raw,captured)

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(req.full_url,code,"Redirect not allowed",headers,fp)

def send_report(origin,token,report):
    url=origin.rstrip("/")+"/api/team?playerhub=1&action=sync"
    req=urllib.request.Request(url,data=json.dumps(report,ensure_ascii=False,allow_nan=False).encode("utf-8"),
                               headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"},method="POST")
    with urllib.request.build_opener(NoRedirect()).open(req,timeout=20) as res:
        result=json.load(res)
        if res.status!=200 or not result.get("ok"):
            raise ValueError("API did not accept report")
        return result

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report",type=pathlib.Path,default=DEFAULT_REPORT)
    parser.add_argument("--origin",default="https://grayfall.pl")
    parser.add_argument("--once",action="store_true")
    args=parser.parse_args()
    token=os.environ.get("GRAYFALL_PLAYERHUB_TOKEN","")
    u=urlparse(args.origin)
    if u.scheme!="https" or not u.hostname or u.username or u.password or u.path not in ("","/") or u.query or u.fragment:
        parser.error("Use a trusted HTTPS origin without path")
    if len(token)!=64 or any(c not in "0123456789abcdef" for c in token):
        parser.error("Set GRAYFALL_PLAYERHUB_TOKEN in the private server process environment")
    last=None
    while True:
        try:
            report=read_report(args.report)
            stamp=report["capturedAt"]
            if stamp!=last:
                result=send_report(args.origin,token,report)
                last=stamp
                print(f"OK: {len(report['players'])} records, {result.get('linked',0)} linked, {result.get('saved',0)} saved",flush=True)
            if args.once:return 0
        except (OSError,ValueError,urllib.error.URLError) as ex:
            if isinstance(ex,urllib.error.HTTPError):
                print(f"API HTTP {ex.code}; check token, deployment and clock",file=sys.stderr,flush=True)
            else:
                print(f"Waiting: {type(ex).__name__} (check report path/format or connection)",file=sys.stderr,flush=True)
            if args.once:return 1
        time.sleep(20)

if __name__=="__main__":
    raise SystemExit(main())
