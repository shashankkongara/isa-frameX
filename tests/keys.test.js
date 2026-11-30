// Simulate key presses on the page: + and - should move zoom by 1%, centred, clamped to 100..200%.
const vm=require('vm'),fs=require('fs'),assert=require('assert');
const st={};const style={getPropertyValue:p=>st[p]||'',getPropertyPriority:p=>st[p]?'important':'',setProperty:(p,v)=>st[p]=v,removeProperty:p=>delete st[p]};
const num=(p,d)=>st[p]?parseFloat(st[p]):d,W=1512,H=982;
const v={offsetWidth:W,offsetHeight:H,videoWidth:1920,videoHeight:1080,paused:false,readyState:4,currentSrc:'a',currentTime:5,style,parentElement:null,
 buffered:{length:0},getVideoPlaybackQuality:()=>({droppedVideoFrames:0,totalVideoFrames:1}),
 getBoundingClientRect:()=>({left:num('left',0),top:num('top',0),width:num('width',W),height:num('height',H)})};
const keys=[];let handler;
const el=()=>({style:{},appendChild(){},set textContent(x){this.t=x},get textContent(){return this.t}});
const ctx={location:{hostname:'www.netflix.com',origin:'o',reload(){}},innerWidth:W,innerHeight:H,localStorage:{getItem:()=>null,setItem(){}},
 document:{querySelectorAll:()=>[v],body:{},documentElement:{tagName:'HTML',appendChild(n){n.parentNode=this}},addEventListener(){},createElement:(t)=>t==='canvas'?{getContext:()=>({drawImage(){},getImageData:(a,b,w,h)=>({data:new Uint8Array(w*h*4)})})}:el()},
 getComputedStyle:()=>({objectFit:'contain',position:'absolute',left:'0px',top:'0px'}),addEventListener:(t,f)=>{if(t==='keydown')keys.push(f)},removeEventListener(){},postMessage(){},setInterval(){},setTimeout:(f)=>{f();return 0},clearTimeout(){},requestAnimationFrame:f=>f(),
 browser:{storage:{local:{get:async()=>({}),set(){}}},runtime:{sendMessage(){},onMessage:{addListener:f=>handler=f}}}};
ctx.globalThis=ctx;vm.createContext(ctx);ctx.window=vm.runInContext('this',ctx);ctx.window.top=ctx.window;
vm.runInContext(fs.readFileSync(__dirname+'/../extension/fill.js','utf8'),ctx);
const press=(key)=>{let stopped=false;keys.forEach(f=>f({key,code:'',target:{tagName:'DIV'},preventDefault(){},stopImmediatePropagation(){stopped=true}}));return stopped;};
const zoom=()=>new Promise(r=>handler({cmd:'get'},null,x=>r(x.zoomNow)));
(async()=>{
 press('+'); assert(Math.abs(await zoom()-1.05)<1e-9); console.log('+ from off -> 105%, width',st.width);
 for(let i=0;i<7;i++) press('=');
 assert(Math.abs(await zoom()-1.40)<1e-9); const c=[num('left',0)+num('width',W)/2,num('top',0)+num('height',H)/2];
 assert(Math.abs(c[0]-756)<1&&Math.abs(c[1]-491)<1); console.log('7 more presses -> 140%, still centred');
 for(let i=0;i<200;i++) press('+'); assert(Math.abs(await zoom()-2)<1e-9); console.log('capped at 200%');
 press('-'); assert(Math.abs(await zoom()-1.95)<1e-9);
 for(let i=0;i<300;i++) press('-'); assert(Math.abs(await zoom()-1)<1e-9); console.log('- down to 100% floor');
 // ratio mode: + starts from that ratio's zoom
 await new Promise(r=>handler({cmd:'set',changes:{mode:'ratio',shape:2.39}},null,r));
 press('+'); console.log('2.39 (155%) then + ->',Math.round(await zoom()*100)+'%');
 // typing in a text field is ignored; Cmd/Ctrl/Alt combos (browser zoom etc.) are left alone
 assert.strictEqual(keys.map(f=>{let s=false;f({key:'+',code:'',target:{tagName:'INPUT'},preventDefault(){},stopImmediatePropagation(){s=true}});return s;}).some(x=>x),false);
 assert.strictEqual(keys.map(f=>{let s=false;f({key:'+',metaKey:true,code:'',target:{tagName:'DIV'},preventDefault(){},stopImmediatePropagation(){s=true}});return s;}).some(x=>x),false);
 console.log('KEYS PASS');
})();
