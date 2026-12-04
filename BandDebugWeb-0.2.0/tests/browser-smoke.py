"""Optional browser smoke test: pip install playwright; set CHROMIUM_PATH if needed.
Run from project root after go build -o /tmp/banddebugweb .
"""
import json, os, subprocess, tempfile, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

base='http://127.0.0.1:18765'
password='browser-test-password-only'
token='browser-test-token-only-123456789'
with tempfile.TemporaryDirectory() as directory:
    process=subprocess.Popen([os.getenv('BD_TEST_BINARY','/tmp/banddebugweb')],env={**os.environ,'BD_ADDR':'127.0.0.1:18765','BD_DATA_DIR':directory,'BD_ADMIN_USER':'admin','BD_ADMIN_PASSWORD':password,'BD_DEVICE_TOKEN':token},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        for i in range(50):
            try:
                urllib.request.urlopen(base+'/healthz',timeout=.3).close();break
            except OSError:time.sleep(.1)
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
            context=browser.new_context(viewport={'width':1440,'height':1000},http_credentials={'username':'admin','password':password})
            page=context.new_page(); errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
            page.goto(base);page.wait_for_selector('#connection:text("服务端已连接")');page.wait_for_function("document.querySelector('#templateCount').textContent.includes('27')");page.locator('#safeSuite').click();page.wait_for_function("document.querySelector('#current').textContent.includes('一键基础安全测试')");page.locator('#template').select_option('t0');assert page.locator('#code').input_value()
            page.locator('#scriptName').fill('浏览器测试 · 震动');page.locator('#code').fill("log('browser smoke');");page.locator('#publish').click();page.wait_for_function("document.querySelector('#current').textContent.includes('浏览器测试')")
            def device(path,body=None):
                r=urllib.request.Request(base+path,data=None if body is None else json.dumps(body).encode(),headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'})
                with urllib.request.urlopen(r) as resp:return json.load(resp)
            script=device('/api/debug/script?runtime=js');assert script['code']=="log('browser smoke');"
            rows=[{'source':src,'run_id':'smoke-'+src,'script_id':script['script_id'],'seq':1,'timestamp':1796361600000,'level':level,'message':msg,'data':{'sample':True,'raw':77*256,'mode':'short'}} for src,level,msg in [('quickapp','INFO','api.call'),('plugin','INFO','HTTP response'),('lua','MANUAL','motor confirmation needed')]]
            for row in rows:assert device('/api/debug/logs',{'source':row['source'],'logs':[row]})['ok']
            fixture=os.getenv('BD_LUA_FIXTURE')
            if fixture:
                lines=Path(fixture).read_text().splitlines(); logs=[json.loads(l) for l in lines[1:-1] if l];assert device('/api/debug/logs',{'source':'lua','logs':logs})['ok'];print('Prior Lua fixture accepted:',len(logs),'records')
            page.locator('#refresh').click();page.wait_for_function("Number(document.querySelector('#total').textContent)>=3")
            page.locator('#source').select_option('plugin');page.wait_for_function("document.querySelector('#logCount').textContent.includes('1 条')");page.locator('summary').first.click();assert 'HTTP response' in page.locator('.entry pre').inner_text();page.locator('#reset').click();page.locator('#luaTab').click();page.wait_for_function("document.querySelector('#current').textContent.includes('无已发布脚本')")
            page.locator('#template').select_option('t0');assert page.locator('#code').input_value();page.locator('#jsTab').click();page.wait_for_function("document.querySelector('#current').textContent.includes('浏览器测试')");assert page.locator('#code').input_value()=="log('browser smoke');"
            if os.getenv('BD_SCREENSHOT'):page.screenshot(path=os.environ['BD_SCREENSHOT'],full_page=True)
            page.set_viewport_size({'width':390,'height':844});assert page.evaluate('document.documentElement.scrollWidth <= innerWidth');assert not errors,errors
            page.locator('#clearScript').click();page.wait_for_function("document.querySelector('#current').textContent.includes('无已发布脚本')");assert device('/api/debug/script?runtime=js')['script_id'] is None
            browser.close();print('Browser smoke PASS: publish, device fetch, upload, filter, details, runtime switch, mobile layout, clear')
    finally:
        process.terminate();process.wait(timeout=5)
