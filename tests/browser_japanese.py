"""Run against the local fixture: uvicorn tests.preview_app:app --port 8767."""
from pathlib import Path
import sys
import secrets
import os
from playwright.sync_api import sync_playwright

BASE='http://127.0.0.1:'+os.environ.get('JAPANESE_PREVIEW_PORT','8768')

def main():
    output=Path('test-results');output.mkdir(exist_ok=True)
    with sync_playwright() as p:
        try: browser=p.chromium.launch(headless=True)
        except Exception: browser=p.chromium.launch(headless=True,channel='chrome')
        page=browser.new_page(viewport={'width':1440,'height':1000})
        errors=[]
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.goto(BASE+f'/__test_login?user_id={secrets.randbelow(1000000000)+1000}');page.wait_for_load_state('networkidle')
        page.get_by_role('heading',name='今日学习',exact=True).wait_for()
        page.locator('[data-task="lesson"]').click()
        page.locator('[data-choice="1"]').click()
        page.get_by_text('已加入错题',exact=False).wait_for()
        page.locator('#close-dialog').click()
        page.get_by_role('link',name='词汇复习',exact=True).click()
        page.get_by_role('button',name='再练一次',exact=True).click()
        page.locator('[data-choice="0"]').click()
        page.get_by_text('回答正确，记录已保存。',exact=False).wait_for()
        page.locator('#close-dialog').click()
        page.get_by_text('暂无待巩固错题。',exact=False).wait_for()

        page.get_by_role('link',name='我的材料',exact=True).click()
        title='阅读器验证材料'
        text='今日は新しい物語を読みます。主人公は小さな町に住んでいます。\n友達と一緒に旅に出ました。どんなことが起きるのでしょうか。\n<script>window.BAD=true</script>最後まで自分で読んでみましょう。'
        page.get_by_label('标题或作品出处').fill(title)
        page.get_by_label('日文原文或学习摘记').fill(text)
        page.get_by_role('button',name='保存材料',exact=True).click()
        summary=page.locator('#materials summary').filter(has_text=title).first
        summary.wait_for();summary.click()
        page.get_by_role('button',name='打开阅读器',exact=True).first.click()
        page.locator('.reader-paragraph').first.wait_for()
        assert page.evaluate('window.BAD') is None
        page.locator('.reader-paragraph .material-text').first.evaluate('''element => {
            const range=document.createRange();range.setStart(element.firstChild,0);range.setEnd(element.firstChild,3);
            const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
        }''')
        page.get_by_role('button',name='收藏选中的表达',exact=True).click()
        page.get_by_label('中文意思',exact=True).last.fill('今天')
        page.get_by_role('button',name='保存复习卡',exact=True).click()
        page.get_by_text('表达已加入复习',exact=True).wait_for()
        page.get_by_role('button',name='标记第1段读完',exact=True).click()
        page.get_by_text('阅读位置已保存',exact=True).wait_for()
        page.locator('#close-dialog').click()
        page.get_by_role('button',name='用于今日练习',exact=True).first.click()
        page.locator('#reading-position').wait_for()
        assert '1/3' in page.locator('#reading-position').inner_text()
        page.get_by_role('button',name='标记第3段读完',exact=True).click()
        page.get_by_text('本篇读完',exact=False).wait_for()
        page.get_by_role('button',name='完成这项任务',exact=True).click()
        page.locator('.task.done').wait_for()
        page.reload();page.wait_for_load_state('networkidle')
        assert page.locator('.task.done').count()==1

        page.get_by_role('link',name='教材课程',exact=True).click()
        page.get_by_text('第18课',exact=False).first.click()
        chapter=page.locator('details.panel').filter(has=page.locator('summary',has_text='第18课'))
        chapter.get_by_role('button',name='用于今日学习',exact=True).first.click()
        page.get_by_role('button',name='在页面中打开教材',exact=True).click()
        page.locator('iframe').wait_for()
        assert '/media/lesson18' in page.locator('iframe').get_attribute('src')
        page.get_by_text('本课音频，按教材编号选择',exact=False).click()
        page.locator('audio').first.evaluate('async el => {el.muted=true;await el.play();}')
        assert page.locator('audio').first.evaluate('el => el.readyState')>=2
        page.locator('audio').first.evaluate('el => el.pause()')
        assert page.locator('[data-choice]').count()==0
        page.get_by_role('button',name='完成这项任务',exact=True).click()
        page.get_by_role('link',name='学习记录',exact=True).click()
        page.get_by_role('heading',name='理解与阅读',exact=True).wait_for()
        assert '已作答 2 次，其中答对 1 次；已读完 1 篇' in page.locator('#content').inner_text()
        page.screenshot(path=str(output/'japanese-stats.png'),full_page=True)

        page.get_by_role('link',name='教材课程',exact=True).click()
        page.screenshot(path=str(output/'japanese-course.png'),full_page=True)
        page.set_viewport_size({'width':390,'height':844})
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.screenshot(path=str(output/'japanese-course-mobile.png'),full_page=True)
        assert not errors,errors
        browser.close()
    print('Browser checks passed: quiz/mistakes, private reader, word selection, persisted reading, daily task selection, chapter18 PDF+MP3, stats and mobile.')

if __name__=='__main__': main()
