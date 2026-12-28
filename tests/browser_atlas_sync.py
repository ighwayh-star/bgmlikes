"""Exercise independent browser contexts against an in-memory account fixture."""
from pathlib import Path
from playwright.sync_api import sync_playwright


def check(browser):
    record = dict(owner=123, revision=0, subscribed=True, updated=0)
    def personal(route):
        if route.request.method == "PUT":
            body = route.request.post_data_json
            assert body["owner"] == 123
            if body["revision"] != record["revision"]:
                return route.fulfill(status=409, json={"detail":"另一设备已更新记录"})
            record.update(revision=record["revision"]+1, data=body["data"])
        route.fulfill(json=record)

    def device():
        page = browser.new_page()
        page.route("**/pilgrimage/me", lambda r:r.fulfill(json=dict(uid=123,username="demo",prefs={})))
        page.route("**/pilgrimage/personal?*", personal)
        page.route("**/pilgrimage/personal", personal)
        page.route("**/pilgrimage/map-config",lambda r:r.fulfill(json={"key":"local-test","mapId":"stub"}))
        page.route("https://maps.googleapis.com/maps/api/js?*", lambda r:r.fulfill(
            path=Path(__file__).with_name("atlas_google_stub.js"),content_type="text/javascript"))
        page.route("https://image.anitabi.cn/**",lambda r:r.abort())
        page.goto("http://127.0.0.1:8793/atlas",wait_until="domcontentloaded")
        page.wait_for_function("ready && !syncing")
        return page
    a = device()
    a.evaluate("card(all[0])")
    a.click('#detail [data-a=visit]')
    a.fill("#visitNote","test note")
    a.click("#visitForm .primary")
    a.wait_for_function("revision===1 && !dirty")
    b = device()
    assert b.evaluate("state.visits[state.check[0]].note") == "test note"
    b.evaluate("togglePointAction('heart', all[1])")
    b.wait_for_function("revision===2")
    a.evaluate("togglePointAction('route', all[2])")
    a.check('#tripPicker [data-index="0"]')
    a.click("#tripPicker .trip-save")
    a.wait_for_function("!!conflict?.remote")
    a.click('nav [data-a=account]')
    assert a.is_visible('#journal')
    a.on("dialog",lambda dialog:dialog.accept())
    a.click('#journal [data-a=merge]')
    a.wait_for_function("revision===3 && !dirty")
    b.evaluate("syncJournal()")
    assert b.evaluate("state.heart.length===1 && state.check.length===1 && trip().ids.length===1")
    b.evaluate("openJournal()")
    with b.expect_download() as download:
        b.click("#journal [data-a=backup]")
    guest = device()
    guest.route("**/pilgrimage/me", lambda r:r.fulfill(json={}))
    guest.reload(wait_until="domcontentloaded")
    guest.wait_for_function("ready && !viewer.uid")
    guest.evaluate("openJournal()")
    guest.on("dialog", lambda dialog:dialog.accept())
    guest.set_input_files("#journalImport",download.value.path())
    guest.wait_for_function("state.heart.length===1 && trip().ids.length===1")
    assert guest.evaluate("state.visits[state.check[0]].note") == "test note"
    assert record["revision"] == 3
    print("Journal sync and migration OK")


if __name__=="__main__":
    with sync_playwright() as p:
        check(p.chromium.launch(channel="chrome"))
