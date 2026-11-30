const vm=require('vm'),fs=require('fs'),assert=require('assert');
function setup(W,H){
const st={};const style={getPropertyValue:p=>st[p]||'',getPropertyPriority:p=>st[p]?'important':'',setProperty:(p,v)=>st[p]=v,removeProperty:p=>delete st[p]};
const num=(p,d)=>st[p]?parseFloat(st[p]):d;
const v={offsetWidth:W,offsetHeight:H,videoWidth:1920,videoHeight:1080,paused:false,readyState:4,currentSrc:'a',currentTime:5,style,parentElement:null,
 buffered:{length:1,start:()=>4.8,end:()=>240},getVideoPlaybackQuality:()=>({droppedVideoFrames:0,totalVideoFrames:1}),
 getBoundingClientRect:()=>({left:num('left',0),top:num('top',0),width:num('width',W),height:num('height',H)})};
let handler;
const ctx={location:{hostname:'www.netflix.com',origin:'o',reload(){}},innerWidth:W,innerHeight:H,localStorage:{getItem:()=>null,setItem(){}},
 document:{querySelectorAll:()=>[v],body:{},documentElement:{},addEventListener(){},createElement:()=>({getContext:()=>({drawImage(){},getImageData:(a,b,w,h)=>({data:new Uint8Array(w*h*4)})})})},
 getComputedStyle:()=>({objectFit:'contain',position:'absolute',left:'0px',top:'0px'}),addEventListener(){},removeEventListener(){},postMessage(){},setInterval(){},setTimeout:f=>f(),clearTimeout(){},requestAnimationFrame:f=>f(),
 browser:{storage:{local:{get:async()=>({netflixmax:0}),set(){}}},runtime:{sendMessage(){},onMessage:{addListener:f=>handler=f}}}};
ctx.globalThis=ctx;vm.createContext(ctx);ctx.window=vm.runInContext('this',ctx);ctx.window.top=ctx.window;
vm.runInContext(fs.readFileSync(__dirname+'/../extension/fill.js','utf8'),ctx);
const centre=()=>{const w=num('width',W),h=num('height',H);return [num('left',0)+w/2,num('top',0)+h/2]};
return {st,centre,ask:m=>new Promise(r=>assert.strictEqual(handler(m,null,r),true))};}
(async()=>{
 const {st,centre,ask}=setup(1512,982);
 await new Promise(r=>setTimeout(r,5));
 let r=await ask({cmd:'get'});
 assert.strictEqual(r.state.fill,false); assert.strictEqual(Object.keys(st).length,0);
 assert.strictEqual(Math.round(r.basic.bufferSec),235);
 console.log('off: marks',Object.entries(r.ratioZoom).map(([k,v])=>k+'='+Math.round(v*100)+'%').join(' '));
 // pick 2.39 while off, then switch on -> must start at 16:9
 await ask({cmd:'set',changes:{mode:'ratio',shape:2.39}});
 assert.strictEqual(Object.keys(st).length,0,'picking a ratio while off changes nothing');
 r=await ask({cmd:'set',changes:{fill:true}});
 assert(Math.abs(r.state.shape-16/9)<1e-9 && r.state.mode==='ratio'); console.log('switch on ->16:9, zoom',Math.round(r.zoomNow*100)+'%');
 // manual zoom: centred at every step
 for (const z of [1.05,1.3,1.6,2.0]) {
   r=await ask({cmd:'set',changes:{fill:true,mode:'zoom',zoom:z}});
   const [cx,cy]=centre(); assert(Math.abs(cx-756)<1 && Math.abs(cy-491)<1,'centred');
   assert(Math.abs(parseFloat(st.width)/1512-z)<0.01);
   assert(Math.abs(r.zoomNow-z)<1e-9);
 }
 console.log('slider 105%..200%: picture stays centred, size matches');
 // slider at the 2.39 mark equals choosing 2.39
 const z239=r.ratioZoom['2.3900'];
 r=await ask({cmd:'set',changes:{mode:'zoom',zoom:z239}}); const wZoom=st.width;
 r=await ask({cmd:'set',changes:{mode:'ratio',shape:2.39}}); assert.strictEqual(st.width,wZoom); console.log('2.39 mark = 2.39 button:',wZoom);
 r=await ask({cmd:'set',changes:{fill:false}}); assert.strictEqual(Object.keys(st).length,0); console.log('off -> restored');
 console.log('ZOOM PASS');
})();
