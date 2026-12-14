// YouTube: the popup shows what is actually being decoded (from the player's own stats), the lock asks for the top
// quality, and YouTube's own quality setting is set to the highest before the player starts.
const vm=require('vm'),fs=require('fs'),assert=require('assert');
function run(opts){
  const L=[],P=[],T=[],store={};const set=[];
  const v={offsetWidth:1280,offsetHeight:720,videoWidth:opts.vw,videoHeight:opts.vh,paused:false};
  const player={getAvailableQualityLevels:()=>['hd2160','hd1440','hd1080','hd720','auto'],getPlaybackQuality:()=>opts.q,
    setPlaybackQualityRange:(a,b)=>set.push([a,b]),setPlaybackQuality(){},
    getStatsForNerds:()=>({codecs:opts.codecs,resolution:opts.res,color:opts.color||'bt709'}),
    getPlayerResponse:()=>({streamingData:{adaptiveFormats:[{itag:401,bitrate:26000000,averageBitrate:24632000,fps:60,width:3840,height:2160},{itag:399,bitrate:4000000,averageBitrate:3500000,fps:24,width:1920,height:1080},{itag:251,bitrate:160000,averageBitrate:130000,audioChannels:2}]}})};
  const ctx={localStorage:{getItem:k=>store[k]===undefined?(k==='isaFrameXQuality'?opts.lockSetting||null:null):store[k],setItem:(k,x)=>{store[k]=x}},
    location:{origin:'o',hostname:'www.youtube.com'},console,setInterval:(f)=>T.push(f),setTimeout(){},performance:{now:()=>0},
    document:{documentElement:{setAttribute(){}},getElementById:id=>id==='movie_player'?player:null,querySelectorAll:()=>[v]},
    addEventListener:(t,f)=>L.push(f),postMessage:m=>P.push(m)};
  ctx.window=ctx;ctx.MediaSource=function(){};ctx.MediaSource.prototype.addSourceBuffer=()=>1;vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(__dirname+'/../extension/page.js','utf8'),ctx);
  T.forEach(f=>f());
  const w=vm.runInContext('window',ctx);L.forEach(f=>f({source:w,data:'isa-ask:z'}));
  return {r:JSON.parse(P[0].slice(12)),store,set};
}
// Asked for 1080 a moment ago but YouTube is already decoding the 4K HDR stream: show the 4K stream.
let a=run({vw:3840,vh:2160,q:'hd2160',codecs:'vp09.02.51.10 (401) / opus (251)',res:'3840x2160@60 / 3840x2160@60',color:'bt2020 / smpte2084'});
console.log(a.r.quality,a.r.width+'x'+a.r.height,a.r.kbps,a.r.extra.value,a.r.codec);
assert.strictEqual(a.r.quality,'2160p60 HDR');assert.strictEqual(a.r.kbps,24632);assert.strictEqual(a.r.extra.value,'2160p ✓');
assert.strictEqual(JSON.parse(JSON.parse(a.store['yt-player-quality']).data).quality,4320,'YouTube setting asks for the top');
assert.strictEqual(a.set.length,0,'already at the top: nothing to change');
// Playing 1080p24 while 4K is offered: the lock asks for 4K, the popup says 1080p without a tick.
let b=run({vw:1920,vh:1080,q:'hd1080',codecs:'av01.0.08M.08 (399) / opus (251)',res:'1920x1080@24 / 3840x2160@24'});
console.log(b.r.quality,b.r.extra.value,b.set);
assert.strictEqual(b.r.quality,'1080p');assert.strictEqual(b.r.extra.value,'2160p');assert.deepStrictEqual(b.set[0],['hd2160','hd2160']);
// Widescreen 4K film (3840x1608) is still "2160p".
let c=run({vw:3840,vh:1608,q:'hd2160',codecs:'vp09.00.51.08 (401) / opus (251)',res:'3840x1608@24 / 3840x1608@24'});
assert.strictEqual(c.r.quality,'2160p');assert.strictEqual(c.r.extra.value,'2160p ✓');
// Lock switched off: YouTube's own setting is left alone and nothing is asked for.
let d=run({vw:1920,vh:1080,q:'hd1080',codecs:'av01.0.08M.08 (399) / opus (251)',res:'1920x1080@24 / 3840x2160@24',lockSetting:'off'});
assert.strictEqual(d.store['yt-player-quality'],undefined);assert.strictEqual(d.set.length,0);
console.log('YOUTUBE PASS');
