// Default and toggle behaviour, including a stored "on" from an earlier session.
const vm=require('vm'),fs=require('fs'),assert=require('assert');
const st={};const style={getPropertyValue:p=>st[p]||'',getPropertyPriority:p=>st[p]?'important':'',setProperty:(p,v)=>st[p]=v,removeProperty:p=>delete st[p]};
const num=(p,d)=>st[p]?parseFloat(st[p]):d,W=1512,H=982;
const v={offsetWidth:W,offsetHeight:H,videoWidth:1920,videoHeight:1080,paused:false,readyState:4,currentSrc:'a',currentTime:5,style,parentElement:null,
 buffered:{length:0},getVideoPlaybackQuality:()=>({droppedVideoFrames:0,totalVideoFrames:1}),
 getBoundingClientRect:()=>({left:num('left',0),top:num('top',0),width:num('width',W),height:num('height',H)})};
const keys=[];let handler;const el=()=>({style:{},appendChild(){}});
const ctx={location:{hostname:'www.netflix.com',origin:'o',reload(){}},innerWidth:W,innerHeight:H,localStorage:{getItem:()=>null,setItem(){}},
 document:{querySelectorAll:()=>[v],body:{},documentElement:{tagName:'HTML',appendChild(n){n.parentNode=this}},addEventListener(){},createElement:t=>t==='canvas'?{getContext:()=>({drawImage(){},getImageData:(a,b,w,h)=>({data:new Uint8Array(w*h*4)})})}:el()},
 getComputedStyle:()=>({objectFit:'contain',position:'absolute',left:'0px',top:'0px'}),addEventListener:(t,f)=>{if(t==='keydown')keys.push(f)},removeEventListener(){},postMessage(){},setInterval(){},setTimeout:f=>{f();return 0},clearTimeout(){},requestAnimationFrame:f=>f(),
 browser:{storage:{local:{get:async()=>({'netflixmax:www.netflix.com':{fill:true,mode:'zoom',zoom:1.6,shape:2.39}}),set(){}}},runtime:{sendMessage(){},onMessage:{addListener:f=>handler=f}}}};
ctx.globalThis=ctx;vm.createContext(ctx);ctx.window=vm.runInContext('this',ctx);ctx.window.top=ctx.window;
vm.runInContext(fs.readFileSync(__dirname+'/../extension/fill.js','utf8'),ctx);
const ask=m=>new Promise(r=>handler(m,null,r));
const press=k=>keys.forEach(f=>f({key:k,code:'',target:{tagName:'DIV'},preventDefault(){},stopImmediatePropagation(){}}));
(async()=>{
 await new Promise(r=>setImmediate(r));
 let r=await ask({cmd:'get'});
 assert.strictEqual(r.state.fill,false); assert(Math.abs(r.state.shape-16/9)<1e-9); assert.strictEqual(Object.keys(st).length,0);
 console.log('page load (last time it was on at 160%): off, 16:9, video untouched');
 press('-'); r=await ask({cmd:'get'}); assert.strictEqual(r.state.fill,false); assert.strictEqual(Object.keys(st).length,0); console.log('- while off: nothing happens');
 r=await ask({cmd:'set',changes:{fill:true}}); assert(r.state.fill&&r.state.mode==='ratio'&&Math.abs(r.state.shape-16/9)<1e-9);
 console.log('toggle on: 16:9 selected, zoom',Math.round(r.zoomNow*100)+'%', st.width);
 r=await ask({cmd:'set',changes:{fill:false}}); assert.strictEqual(Object.keys(st).length,0); console.log('toggle off: restored');
 press('+'); r=await ask({cmd:'get'}); assert(r.state.fill&&Math.abs(r.zoomNow-1.05)<1e-9); console.log('+ while off: switches on at 105%');
 press('+'); r=await ask({cmd:'get'}); assert(Math.abs(r.zoomNow-1.10)<1e-9); console.log('+ again: 110%');
 r=await ask({cmd:'set',changes:{fill:false}}); r=await ask({cmd:'set',changes:{fill:true}}); assert(r.state.mode==='ratio'&&Math.abs(r.state.shape-16/9)<1e-9);
 console.log('off then on again: back to 16:9');
 console.log('DEFAULTS PASS');
})();
