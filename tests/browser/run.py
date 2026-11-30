# Browser test: smooth, centred zoom and button placement on Netflix-style layouts (needs playwright + clip.mp4).
import json,sys
from playwright.sync_api import sync_playwright
import os
HERE=os.path.dirname(os.path.abspath(__file__))
fill=open(os.path.join(HERE,'..','..','extension','fill.js')).read()
shim="globalThis.browser={storage:{local:{get:async()=>({}),set(){}}},runtime:{sendMessage(){},onMessage:{addListener(f){window.__isaHandler=f}}}};"
page_html=open(os.path.join(HERE,'page.html')).read()
# A 20 s 1280x720 test clip: ffmpeg -f lavfi -i testsrc2=size=1280x720:rate=24 -t 20 -pix_fmt yuv420p clip.mp4
clip=open(os.path.join(HERE,'clip.mp4'),'rb').read()
def handle(route):
    u=route.request.url
    if u.endswith('/clip.mp4'): route.fulfill(status=200,body=clip,headers={'Content-Type':'video/mp4'})
    else: route.fulfill(status=200,body=page_html,headers={'Content-Type':'text/html'})
results={}
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ.get('CHROME') or None,args=['--autoplay-policy=no-user-gesture-required'])
    for layout in ['inset','translate','flex','yt','pos']:
        pg=b.new_page(viewport={'width':1400,'height':800})
        pg.route('https://www.netflix.com/**',handle)
        pg.add_init_script(shim)
        # watch for any floating button and record when the ISA button appears relative to the bar
        pg.add_init_script("""window.__float=0;new MutationObserver(()=>{if(document.querySelector('.isa-framex-float'))window.__float++;}).observe(document,{childList:true,subtree:true,attributes:true});""")
        pg.goto(f'https://www.netflix.com/watch/1?layout={layout}')
        pg.add_script_tag(content=fill)
        pg.wait_for_function("document.querySelector('video').readyState>=2")
        pg.wait_for_timeout(1300)   # bar appears at 1s
        # is the button in the bar, spaced like the others?
        place=pg.evaluate("""()=>{const bar=document.getElementById('bar');const kids=[...bar.children].map(c=>{const r=c.getBoundingClientRect();return [c.className.split(' ').filter(x=>x!=='isa-framex-part').join('.')||c.tagName, Math.round(r.left), Math.round(r.width), c.querySelector('button')?c.querySelector('button').getAttribute('data-uia')||'isa':''];});return kids;}""")
        # click: sample centre and width every frame through the glide
        anim=pg.evaluate("""async()=>{const v=document.querySelector('video');const b=document.querySelector('.isa-framex-btn');
          const c0=(r=>[r.left+r.width/2,r.top+r.height/2])(v.getBoundingClientRect());
          const sample=async ms=>{const out=[];const t0=performance.now();await new Promise(res=>{(function f(){const r=v.getBoundingClientRect();out.push([performance.now()-t0,r.width,r.left+r.width/2-c0[0],r.top+r.height/2-c0[1]]);if(performance.now()-t0<ms)requestAnimationFrame(f);else res();})();});return out;};
          b.click(); const on=await sample(600); await new Promise(r=>setTimeout(r,200)); b.click(); const off=await sample(700);
          const st=v.getAttribute('style')||'';
          const maxDrift=a=>Math.max(...a.map(x=>Math.max(Math.abs(x[2]),Math.abs(x[3]))));
          const mono=(a,up)=>a.every((x,i)=>i===0||(up?x[1]>=a[i-1][1]-0.5:x[1]<=a[i-1][1]+0.5));
          return {startW:Math.round(on[0][1]),firstFrameW:Math.round(on[1][1]),endW:Math.round(on[on.length-1][1]),frames:on.length,
            maxCentreDriftOn:+maxDrift(on).toFixed(2),maxCentreDriftOff:+maxDrift(off).toFixed(2),smoothOn:mono(on,true),smoothOff:mono(off,false),
            backW:Math.round(off[off.length-1][1]),inlineAfterOff:st};}""")
        pg.wait_for_timeout(3200)  # bar removed at 3s, back at 4s
        later=pg.evaluate("()=>({float:window.__float, inBar:!!document.querySelector('#bar .isa-framex-btn')})")
        results[layout]={'row':place,'anim':anim,'later':later}
        pg.close()
    b.close()
print(json.dumps(results,indent=1))
