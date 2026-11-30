# Browser test: hovering or clicking the site's full screen button must not enlarge the ISA FrameX button,
# and hovering the ISA FrameX button should give it the site's own hover look.
import os, json
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__))
fill=open(os.path.join(HERE,'..','..','extension','fill.js')).read()
shim="globalThis.browser={storage:{local:{get:async()=>({}),set(){}}},runtime:{sendMessage(){},onMessage:{addListener(f){window.__isaHandler=f}}}};"
page_html=open(os.path.join(HERE,'page.html')).read()
clip=open(os.path.join(HERE,'clip.mp4'),'rb').read()
def handle(route):
    if route.request.url.endswith('.mp4'): route.fulfill(status=200,body=clip,headers={'Content-Type':'video/mp4'})
    else: route.fulfill(status=200,body=page_html,headers={'Content-Type':'text/html'})
SIZE="""()=>{const b=document.querySelector('.isa-framex-btn');const r=b.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height),cls:b.className}}"""
FS="""()=>{const r=document.querySelector('[data-uia=control-fullscreen-enter]').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}"""
MINE="""()=>{const r=document.querySelector('.isa-framex-btn').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}"""
out={}
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ.get('CHROME') or None,args=['--autoplay-policy=no-user-gesture-required'])
    for mode in ['css','js']:
        pg=b.new_page(viewport={'width':1400,'height':800})
        pg.route('https://www.netflix.com/**',handle); pg.add_init_script(shim)
        pg.goto(f'https://www.netflix.com/watch/1?layout=translate&hover={mode}'); pg.add_script_tag(content=fill)
        pg.wait_for_function("document.querySelector('video').readyState>=2"); pg.wait_for_timeout(1500)
        r={'rest':pg.evaluate(SIZE)}
        fs=pg.evaluate(FS); pg.mouse.move(*fs); pg.wait_for_timeout(2300)       # two copy rounds while hovered
        r['whileFullscreenHovered']=pg.evaluate(SIZE)
        pg.mouse.move(200,200); pg.wait_for_timeout(300)
        r['afterLeaving']=pg.evaluate(SIZE)
        fs=pg.evaluate(FS); pg.mouse.click(*fs); pg.mouse.move(200,200); pg.wait_for_timeout(2300)
        r['afterClickingFullscreen']=pg.evaluate(SIZE)
        me=pg.evaluate(MINE); pg.mouse.move(*me); pg.wait_for_timeout(400)
        r['ownHover']=pg.evaluate(SIZE)
        r['ownHoverScale']=pg.evaluate("getComputedStyle(document.querySelector('.isa-framex-btn')).transform")
        pg.mouse.move(200,200); pg.wait_for_timeout(400)
        r['afterOwnHover']=pg.evaluate(SIZE)
        out[mode]=r; pg.close()
    b.close()
print(json.dumps(out,indent=1))
