"""Run in an isolated temporary database using the project's Python backend."""
import secrets
import subprocess
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

SERVER = """
import tempfile,uvicorn
from pathlib import Path
from fastapi import FastAPI
from src.pilgrimage import register_map
with tempfile.TemporaryDirectory() as tmp:
    app=FastAPI()
    register_map(app,Path(tmp)/'map.db',lambda req:None,set())
    uvicorn.run(app,host='127.0.0.1',port=18794,log_level='warning')
"""
url = "http://127.0.0.1:18794/atlas"
if __name__=="__main__":
    import os
    python = ".venv/Scripts/python.exe" if os.name=="nt" else ".venv/bin/python"
    server = subprocess.Popen([python,"-c",SERVER])
    try:
        for _ in range(60):
            if server.poll() is not None:
                raise RuntimeError("isolated server failed")
            try:
                urllib.request.urlopen(url,timeout=1).close()
                break
            except OSError:
                time.sleep(1)
        with sync_playwright() as pw:
            b=pw.chromium.launch(channel="chrome")
            t=b.new_page()
            t.set_default_timeout(10000)
            t.route("**/pilgrimage/map-config",lambda r:r.fulfill(json={"key":"local-test","mapId":"stub"}))
            t.route("https://maps.googleapis.com/maps/api/js?*",lambda r:r.fulfill(
                path=Path(__file__).with_name("atlas_google_stub.js"),content_type="text/javascript"))
            t.goto(url)
            password=secrets.token_urlsafe(6)[:6]
            for step in ("register","login"):
                t.wait_for_function("ready && !viewer.uid")
                t.click("nav [data-a=account]")
                if step=="register":
                    t.click("#atlasAccount [data-a=register]")
                    t.fill("[name=repeat]",password)
                t.fill("[name=username]","testuser")
                t.fill("[name=password]",password[:5])
                assert t.locator("[name=password]").evaluate("el => el.validity.tooShort")
                t.fill("[name=password]",password)
                t.click("#atlasAccount form .primary")
                if step=="register":
                    t.wait_for_selector("#atlasAccount code")
                    t.click("#atlasAccount .primary")
                t.wait_for_function("typeof ready !== 'undefined' && ready && viewer.username==='testuser'")
                if step=="register":
                    t.evaluate("""() => addWorks([123,456].map(id=>({
                        id, title:"Test "+id, points:[{id:"a",geo:[35,139],color:"#111111"}]
                    })))""")
                    t.click("nav [data-a=film]")
                    t.click("#libraryActions button")
                    t.click("#pickTools [data-a=begin]")
                    t.click("#pickTools [data-a=all]")
                    t.click("#pickActions [data-a=include]")
                    t.wait_for_function("!batch && included(123) && included(456)")
                else:
                    assert t.evaluate("included(123) && included(456)")
                t.click("nav [data-a=account]")
                t.click("#journal [data-a=library]")
                assert t.is_visible("#source")
                t.click("nav [data-a=account]")
                t.click("#journal [data-a=logout]")
                t.wait_for_function("typeof ready !== 'undefined' && ready && !viewer.uid")
            b.close()
            print("Register, login, library, logout OK")
    finally:
        server.terminate()
        server.wait()
