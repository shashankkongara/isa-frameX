const assert=require('assert'),vm=require('vm'),fs=require('fs');
const E=__dirname+'/../extension/';
// 1. stream list trimming
const {process:proc}=require(__dirname+'/../extension/page.js');
const c=(p,b,h,extra={})=>Object.assign({contentProfile:p,bitrate:b,resW:Math.round(h*16/9),resH:h},extra);
const d={result:{videoTracks:[{streams:[c('av1-main',500,540),c('av1-main',1063,1080,{vmaf:95,framerateValue:24000,framerateScale:1001}),c('hevc-main',800,720),c('hevc-main',4000,1080)]}],
 audioTracks:[{streams:[{contentProfile:'heaac-2',bitrate:64,channels:'2.0'},{contentProfile:'heaac-2',bitrate:128,channels:'2.0'}]}]}};
let i=proc(d,true);
assert.deepStrictEqual(d.result.videoTracks[0].streams.map(s=>s.bitrate),[1063,4000]);
assert.strictEqual(i.allVideo.length,4); assert.strictEqual(i.audio[0].kbps,128);
const d2=JSON.parse(JSON.stringify(d)); d2.result.videoTracks[0].streams.push(c('x',1,240),c('x',2,240));
proc(d2,false); assert.strictEqual(d2.result.videoTracks[0].streams.length,4); // lock off: untouched
// 2. page world: metrics through postMessage
const listeners=[],posted=[];
const video={offsetWidth:100,offsetHeight:50,videoWidth:1920,videoHeight:1080,paused:false,getVideoPlaybackQuality:()=>({totalVideoFrames:100})};
const ctx={localStorage:{getItem:()=>null},location:{origin:'https://www.netflix.com',hostname:'www.netflix.com'},console,setInterval(){},performance:{now:()=>0},
 document:{documentElement:{setAttribute(){}},querySelectorAll:()=>[video]},
 addEventListener:(t,f)=>listeners.push(f),postMessage:(m)=>posted.push(m)};
ctx.window=ctx;ctx.MediaSource=function(){};ctx.MediaSource.prototype.addSourceBuffer=function(){return 1};
vm.createContext(ctx);vm.runInContext(fs.readFileSync(E+'page.js','utf8'),ctx);
vm.runInContext(`new MediaSource().addSourceBuffer('video/mp4;codecs="av01.0.04M.08"');new MediaSource().addSourceBuffer('audio/mp4;codecs="mp4a.40.5"')`,ctx);
vm.runInContext(`JSON.parse(${JSON.stringify(JSON.stringify(Object.assign(d,{pad:'x'.repeat(3000)})).replace(/"__nbm":true,?/g,''))})`,ctx);
console.log('listeners',listeners.length);const win=vm.runInContext('window',ctx);listeners.forEach(f=>f({source:win,data:'isa-ask:abc'}));
const m=JSON.parse(posted[0].slice('isa-reply:abc:'.length));
console.log(m);
assert.strictEqual(m.kbps,1063); assert.strictEqual(m.codec,'AV1'); assert.strictEqual(m.vmaf,95);
assert.strictEqual(m.audioCodec,'AAC'); assert.strictEqual(m.audioKbps,128); assert.strictEqual(Math.round(m.nominalFps*1000),23976);
console.log('ALL PASS');
