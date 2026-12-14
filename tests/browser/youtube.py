# Browser test: on a YouTube-style player that keeps rewriting the video's inline size, the zoom from the
# player button must stay exactly where it was put (no creeping, no snapping back and gliding up again),
# also after the page scrolls, until the button is clicked again. Needs playwright + clip.mp4.
import json,os,sys
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__))
fill=open(os.path.join(HERE,'..','..','extension','fill.js')).read()
shim="globalThis.browser={storage:{local:{get:async()=>({}),set(){}}},runtime:{sendMessage(){},onMessage:{addListener(f){window.__isaHandler=f}}}};"
html=open(os.path.join(HERE,'youtube.html')).read()
clip=open(os.path.join(HERE,'clip.mp4'),'rb').read()
def handle(route):
    if '/clip' in route.request.url: route.fulfill(status=200,body=clip,headers={'Content-Type':'video/mp4'})
    else: route.fulfill(status=200,body=html,headers={'Content-Type':'text/html'})
WATCH="""()=>{const v=document.querySelector('video'),p=document.getElementById('movie_player');window.__s=[];
 (function f(){const r=v.getBoundingClientRect(),q=p.getBoundingClientRect();
  window.__s.push([r.width,r.left+r.width/2-(q.left+q.width/2),r.top+r.height/2-(q.top+q.height/2)]);requestAnimationFrame(f);})();}"""
ok=True
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROME') or None,args=['--autoplay-policy=no-user-gesture-required'])
    pg=b.new_page(viewport={'width':1280,'height':800})
    pg.route('https://www.youtube.com/**',handle)
    pg.add_init_script(shim)
    pg.goto('https://www.youtube.com/watch?v=test')
    pg.add_script_tag(content=fill)
    pg.wait_for_function("document.querySelector('video').readyState>=2")
    pg.wait_for_timeout(1300)
    pg.hover('.isa-framex-btn'); pg.click('.isa-framex-btn')
    pg.wait_for_timeout(800)
    w0=pg.evaluate("document.querySelector('video').getBoundingClientRect().width")
    pg.evaluate(WATCH)
    # use the page: hover and click elsewhere, scroll, wait through the player's own re-layouts
    for i in range(6):
        pg.mouse.move(100+i*150,700); pg.wait_for_timeout(150)
        pg.mouse.move(500,300); pg.wait_for_timeout(150)
    pg.click('#elsewhere'); pg.mouse.wheel(0,300); pg.wait_for_timeout(600)
    pg.mouse.move(400,200); pg.wait_for_timeout(1500)
    # YouTube plays the next video in the same player: the zoom must not change (it used to jump up while the
    # new video had not been sampled yet). Same clip under a new address = a new, unsampled video.
    pg.evaluate("()=>{const v=document.querySelector('video');v.src='/clip-next.mp4?'+Date.now();v.play();}")
    pg.wait_for_timeout(2500)
    s=pg.evaluate("window.__s")
    cls=pg.evaluate("document.querySelector('.isa-framex-btn').className")
    writes=pg.evaluate("window.__ytWrites")
    ws=[x[0] for x in s]; drift=max(max(abs(x[1]),abs(x[2])) for x in s)
    res={'zoomedWidth':round(w0,1),'minWidth':round(min(ws),1),'maxWidth':round(max(ws),1),'frames':len(s),
         'playerWrites':writes,'buttonClass':cls,'maxCentreDrift':round(drift,2)}
    # Full screen and back, twice: the frame must come back to exactly where it was (it used to end up moved up,
    # because YouTube lays the player out again after ISA FrameX had already measured it).
    RECT="()=>{const r=document.querySelector('video').getBoundingClientRect(),q=document.getElementById('movie_player').getBoundingClientRect();return [r.width,r.height,r.left-q.left,r.top-q.top].map(x=>Math.round(x*10)/10)}"
    pg.evaluate("scrollTo(0,0)"); pg.wait_for_timeout(300)
    before=pg.evaluate(RECT); fs=[]; trips=[]
    # The player box is overflow: hidden but can still be scrolled by script/focus (YouTube did this on leaving
    # full screen, moving the picture up). It must snap straight back.
    pg.evaluate("()=>{const p=document.getElementById('movie_player');p.scrollTop=141;p.scrollLeft=40;}"); pg.wait_for_timeout(300)
    res['afterPlayerScrolled']=pg.evaluate(RECT); res['playerScrollTop']=pg.evaluate("document.getElementById('movie_player').scrollTop")
    # Smooth: once the player has its new size, every frame must already show the picture filling it (no
    # shrinking back to the bars and zooming in again). Frames where the player itself hasn't settled are skipped.
    WATCHFS="""(go)=>new Promise(res=>{const v=document.querySelector('video'),p=document.getElementById('movie_player');const out=[];const t0=performance.now();
      go==='in'?p.requestFullscreen():document.exitFullscreen();
      (function f(){const r=v.getBoundingClientRect(),q=p.getBoundingClientRect();out.push([r.width,r.height,q.width,q.height]);
        if(performance.now()-t0<1200)requestAnimationFrame(f);else res(out);})();})"""
    bumps=[]
    for i in range(2):
        fin_=None; sin=pg.evaluate(WATCHFS,'in')
        fs.append(pg.evaluate(RECT)+[pg.evaluate("innerWidth"),pg.evaluate("innerHeight")])
        sout=pg.evaluate(WATCHFS,'out')
        trips.append(pg.evaluate(RECT))
        for seq in (sin,sout):
            # frames after the player reached its final size where the picture doesn't cover it, or changes size
            fin=seq[-1]; settled=[x for x in seq if abs(x[2]-fin[2])<1 and abs(x[3]-fin[3])<1]
            bumps.append(sum(1 for x in settled if x[0]<x[2]-1 or x[1]<x[3]-1 or abs(x[0]-fin[0])>1))
    res['fullscreenBumpFrames']=bumps
    if os.environ.get('DEBUG'): res['seqIn']=[[round(y) for y in x] for x in sin]; res['seqOut']=[[round(y) for y in x] for x in sout]
    res['beforeFullscreen']=before; res['inFullscreen']=fs; res['afterFullscreen']=trips
    fsOk=all(max(abs(a-b) for a,b in zip(t,before))<1 for t in trips+[res['afterPlayerScrolled']]) and res['playerScrollTop']==0
    # in full screen the picture covers the screen, centred
    fsOk=fsOk and all(f[0]>=f[4]-1 and f[1]>=f[5]-1 and abs(f[2]+f[0]/2-f[4]/2)<1 and abs(f[3]+f[1]/2-f[5]/2)<1 for f in fs)
    res['fullscreenOk']=fsOk and max(bumps)<=1
    pg.click('.isa-framex-btn'); pg.wait_for_timeout(900)
    res['offWidth']=round(pg.evaluate("document.querySelector('video').getBoundingClientRect().width"),1)
    b.close()
res['pass']=res['fullscreenOk'] and cls.count('isa-framex-btn')==1 and w0>960*1.1 and max(ws)-min(ws)<1 and drift<1 and abs(res['offWidth']-960)<1
print(json.dumps(res,indent=1))
sys.exit(0 if res['pass'] else 1)
