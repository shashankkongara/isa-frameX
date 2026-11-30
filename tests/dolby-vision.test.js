// Dolby Vision playback should show its codec and match the DV stream's bitrate.
const vm=require('vm'),fs=require('fs'),assert=require('assert');const L=[],P=[];
const v={offsetWidth:1,offsetHeight:1,videoWidth:3840,videoHeight:2160,paused:true};
const ctx={localStorage:{getItem:()=>null},location:{origin:'o',hostname:'www.netflix.com'},console,setInterval(){},performance:{now:()=>0},document:{documentElement:{setAttribute(){}},querySelectorAll:()=>[v]},addEventListener:(t,f)=>L.push(f),postMessage:m=>P.push(m)};
ctx.window=ctx;ctx.MediaSource=function(){};ctx.MediaSource.prototype.addSourceBuffer=()=>1;vm.createContext(ctx);
vm.runInContext(fs.readFileSync(__dirname+'/../extension/page.js','utf8'),ctx);
vm.runInContext(`new MediaSource().addSourceBuffer('video/mp4;codecs=dvhe.05.01');new MediaSource().addSourceBuffer('audio/mp4;codecs=ec-3')`,ctx);
const m={result:{videoTracks:[{streams:[{contentProfile:'hevc-dv5-main10-L51',bitrate:9000,resW:3840,resH:2160},{contentProfile:'hevc-dv5-main10-L51',bitrate:18800,resW:3840,resH:2160,vmaf:102}]}],audioTracks:[{streams:[{contentProfile:'ddplus-5.1-dash',bitrate:640,channels:'5.1'}]}]},pad:'x'.repeat(3000)};
vm.runInContext(`JSON.parse(${JSON.stringify(JSON.stringify(m))})`,ctx);
const w=vm.runInContext('window',ctx);L.forEach(f=>f({source:w,data:'isa-ask:z'}));
const r=JSON.parse(P[0].slice(12));console.log(r.codec,r.kbps,r.vmaf,r.audioCodec,r.channels);
assert.strictEqual(r.codec,'HEVC · Dolby Vision');assert.strictEqual(r.kbps,18800);assert.strictEqual(r.audioCodec,'Dolby DD+');console.log('DV PASS');
