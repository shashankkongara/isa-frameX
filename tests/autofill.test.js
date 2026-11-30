// Player button: auto fill covers the player box (window or screen), falls back to 2.39 when the frame
// already matches and the picture can't be read, and re-fits after full screen changes.
const vm=require('vm'),fs=require('fs'),assert=require('assert');
function setup(W,H){
 const st={};const style={getPropertyValue:p=>st[p]||'',getPropertyPriority:p=>st[p]?'important':'',setProperty:(p,v)=>st[p]=v,removeProperty:p=>delete st[p]};
 const num=(p,d)=>st[p]?parseFloat(st[p]):d;
 const v={tagName:'VIDEO',offsetWidth:W,offsetHeight:H,videoWidth:1920,videoHeight:1080,paused:false,readyState:4,currentSrc:'a',currentTime:5,style,parentElement:null,
  buffered:{length:0},getVideoPlaybackQuality:()=>({droppedVideoFrames:0,totalVideoFrames:1}),
  getBoundingClientRect:()=>({left:num('left',0),top:num('top',0),width:num('width',W),height:num('height',H),right:num('left',0)+num('width',W),bottom:num('top',0)+num('height',H)})};
 let handler;const docL={};
 const mk=()=>{const n={style:{cssText:''},children:[],querySelector:()=>null,classList:{add(){},remove(){},toggle(){},contains:()=>false},setAttribute(){},appendChild(c){c.parentNode=n;c.parentElement=n},addEventListener(){},matches:()=>false,getBoundingClientRect:()=>({left:0,top:0,width:40,height:40})};return n;};
 const ctx={location:{hostname:'www.netflix.com',origin:'o',reload(){}},innerWidth:W,innerHeight:H,localStorage:{getItem:()=>null,setItem(){}},
  document:{querySelectorAll:()=>[v],querySelector:()=>null,getElementById:()=>null,head:mk(),body:{},documentElement:Object.assign(mk(),{tagName:'HTML'}),
   addEventListener:(t,f)=>{(docL[t]=docL[t]||[]).push(f)},createElementNS:()=>mk(),
   createElement:t=>t==='canvas'?{getContext:()=>({drawImage(){},getImageData:(a,b,w,h)=>({data:new Uint8Array(w*h*4)})})}:mk()},
  getComputedStyle:()=>({objectFit:'contain',position:'absolute',left:'0px',top:'0px'}),addEventListener(){},removeEventListener(){},postMessage(){},setInterval(){},setTimeout:f=>{f();return 0},clearTimeout(){},requestAnimationFrame:f=>f(),
  browser:{storage:{local:{get:async()=>({}),set(){}}},runtime:{sendMessage(){},onMessage:{addListener:f=>handler=f}}}};
 ctx.globalThis=ctx;vm.createContext(ctx);ctx.window=vm.runInContext('this',ctx);ctx.window.top=ctx.window;
 vm.runInContext(fs.readFileSync(__dirname+'/../extension/fill.js','utf8'),ctx);
 const ask=m=>new Promise(r=>handler(m,null,r));
 return {st,ask,ctx,docL};
}
(async()=>{
 // MacBook window (taller than 16:9): fill covers it -> 115%
 let t=setup(1512,982); await new Promise(r=>setImmediate(r));
 let r=await t.ask({cmd:'set',changes:{fill:true,mode:'fill'}});
 assert.strictEqual(Math.round(r.zoomNow*100),115); console.log('MacBook window: auto fill',Math.round(r.zoomNow*100)+'%');
 // 16:9 screen, 16:9 frame, unreadable picture (Netflix film): falls back to 2.39 -> 134%
 t=setup(1920,1080); await new Promise(r=>setImmediate(r));
 r=await t.ask({cmd:'set',changes:{fill:true,mode:'fill'}});
 assert.strictEqual(Math.round(r.zoomNow*100),134); assert.strictEqual(r.state.mode,'fill'); console.log('16:9 screen: bars in the film, auto fill crops to 2.39 ->',Math.round(r.zoomNow*100)+'%');
 // custom zoom, then full screen changes: back to auto fill for the new size
 r=await t.ask({cmd:'set',changes:{mode:'zoom',zoom:1.8}}); assert.strictEqual(Math.round(r.zoomNow*100),180);
 t.ctx.innerWidth=1512; t.ctx.innerHeight=982;
 t.docL.fullscreenchange.forEach(f=>f());
 r=await t.ask({cmd:'get'}); assert.strictEqual(r.state.mode,'fill'); console.log('after full screen change: custom 180% -> auto fill',Math.round(r.zoomNow*100)+'%');
 r=await t.ask({cmd:'set',changes:{fill:false}}); assert.strictEqual(Object.keys(t.st).length,0); console.log('off: restored');
 console.log('AUTOFILL PASS');
})();
