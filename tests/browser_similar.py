"""Offline Chromium checks for the two installable scripts."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1] / "userscripts"
PAGE = """<nav id="headerNeue2"><a class="chl anime focus"></a></nav>
<div id="columnSubjectHomeB">
<div id="columnSubjectInHomeB">简介</div>
<div class="subject_section clearit" id="cast"><h2>角色介绍</h2>
<div><ul id="browserItemList" class="crtList"></ul></div><a>更多角色</a></div>
<div class="subject_section" id="native">关联条目</div></div>"""
ITEMS = [dict(subject_id=i, name="很长的动画名字" * 5, reasons=["校园", "音乐"], rating=8.1)
         for i in range(2, 12)]


def check(browser, host, filename):
    page = browser.new_page()
    errors, calls = [], []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    script = (ROOT / filename).read_text(encoding="utf8")
    page.route("**/*", lambda route: route.fulfill(content_type="text/html", body=PAGE))
    page.route("**/img/*", lambda route: route.abort())

    def respond(route):
        calls.append(route.request.url)
        route.fulfill(status=503 if len(calls) == 1 else 200,
                      headers={"Access-Control-Allow-Origin": "*"}, json={"similar": ITEMS})

    page.route("**/api/subject/1/similar", respond)
    page.add_init_script("""window.GM_xmlhttpRequest = async opts => {
      if (!opts.anonymous) throw Error('credentials');
      const r = await fetch(opts.url);
      opts.onload({status:r.status, responseText:await r.text()});
    }""")
    url = f"https://{host}/subject/1"
    page.goto(url + "/ep")
    page.add_script_tag(content=script)
    expect(page.locator("#bgmlikes-similar")).to_have_count(0)
    page.goto(url)
    page.locator(".anime").evaluate("a => a.className='chl book focus'")
    page.add_script_tag(content=script)
    assert not calls and not page.locator("#bgmlikes-similar").count()
    page.locator(".book").evaluate("a => a.className='chl anime focus'")
    page.add_script_tag(content=script)
    if host != "bgm.tv":
        expect(page.get_by_text("在 bgm.tv 查看本条目")).to_have_attribute("href", "https://bgm.tv/subject/1")
    page.get_by_text("重试").click(timeout=3000)
    cards = page.locator(".bgmlikes-card:visible")
    expect(cards).to_have_count(10)
    def check_cover():
        box = cards.first.locator(".bgmlikes-cover").bounding_box()
        assert abs(box["width"] - 85) < 1
        assert abs(box["height"] - box["width"] * 4 / 3) < 1

    check_cover()
    expect(page.locator("#cast + #bgmlikes-similar + #native")).to_have_count(1)
    expect(cards.first).to_contain_text("校园 · 音乐")
    expect(cards.first).to_contain_text("暂无封面")
    assert cards.first.locator("a").first.get_attribute("href") == "/subject/2"
    assert cards.first.locator("a").first.evaluate("link => link.host") == host
    expect(page.get_by_text("查看更多")).to_have_count(0)
    expect(cards).to_have_count(10)
    page.add_script_tag(content=script)
    expect(page.locator("#bgmlikes-similar")).to_have_count(1)
    page.get_by_text("折叠").click()
    expect(cards).to_have_count(0)
    page.get_by_text("展开").click()
    page.set_viewport_size({"width": 360, "height": 720})
    page.add_style_tag(content="body { color: #eee; background: #222 }")
    assert page.evaluate("document.body.scrollWidth <= innerWidth")
    check_cover()
    assert cards.nth(1).bounding_box()["y"] == cards.first.bounding_box()["y"]
    row = page.locator(".bgmlikes-grid")
    assert cards.last.bounding_box()["y"] == cards.first.bounding_box()["y"]
    assert cards.nth(1).bounding_box()["x"] - cards.first.bounding_box()["x"] == 100
    assert row.evaluate("el => { el.scrollLeft = el.scrollWidth; return el.scrollLeft > 0 }")
    expect(cards.last).to_be_in_viewport()
    expect(cards).to_have_count(10)
    assert not errors and len(calls) == 2, (errors, calls)
    headers = {"Access-Control-Allow-Origin": "*"}
    page.route("**/api/subject/1/similar", lambda route: route.fulfill(
        status=404, headers=headers, json={"detail": "Not Found"}))
    page.route("**/api/subject/1", lambda route: route.fulfill(
        headers=headers, json={"similar": [{"subject_id": 2, "name": "旧版结果"}]}))
    page.reload()
    page.locator("#cast").evaluate("el => el.remove()")
    page.add_script_tag(content=script)
    expect(cards).to_have_count(1)
    expect(page.locator("#columnSubjectInHomeB + #bgmlikes-similar")).to_have_count(1)
    expect(cards.first).to_contain_text("旧版结果")
    page.route("**/api/subject/1/similar", lambda route: route.fulfill(
        status=404, headers=headers, json={"detail": "条目不可用"}))
    page.reload()
    page.add_script_tag(content=script)
    expect(page.locator("#bgmlikes-similar")).to_contain_text("暂无相似动画")
    assert not errors
    page.close()


if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for host in ("bgm.tv", "bangumi.tv", "chii.in"):
            check(browser, host, "bgmlikes-gadget.js")
            check(browser, host, "bgmlikes-similar.user.js")
        browser.close()
        print("6 browser scenarios passed")
