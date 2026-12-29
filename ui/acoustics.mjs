// Offline rendering keeps both providers on the same interruptible audio element.
// Everything here runs on the listener's device, including the room impulse.
const profiles={
  近耳:{pan:0,gain:.92,bass:2.2},
  左耳:{pan:-.77,gain:.84,bass:2},
  右耳:{pan:.77,gain:.84,bass:2},
  远处:{gain:.48,cut:5300,room:.55,wet:.16},
  隔门:{gain:.39,cut:1480,room:.37,wet:.13}
};
function impulse(ctx,duration){
  const b=ctx.createBuffer(2,Math.ceil(duration*ctx.sampleRate),ctx.sampleRate);
  for(let ch=0;ch<2;ch++){
    let seed=93+ch;
    const a=b.getChannelData(ch);
    for(let i=Math.round(.022*ctx.sampleRate);i<a.length;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      a[i]=(seed/2147483648-1)*Math.exp(-6*i/a.length)*.028;
    }
    for(const [t,v] of [[.019,.43],[.036,.32],[.057,.2],[.085,.1]])
      a[Math.round((t+ch*.003)*ctx.sampleRate)]=v;
  }
  return b;
}
export function place(ctx,source,space){
  const profile=profiles[space];
  const filter=ctx.createBiquadFilter(),pan=ctx.createStereoPanner(),dry=ctx.createGain();
  filter.type=profile.cut?'lowpass':'lowshelf';
  filter.frequency.value=profile.cut||270;
  filter.Q.value=-3;
  filter.gain.value=profile.bass||0;
  dry.gain.value=profile.gain;
  pan.pan.value=profile.pan||0;
  source.connect(filter).connect(dry).connect(pan).connect(ctx.destination);
  if(profile.room){
    const wall=ctx.createConvolver(),wet=ctx.createGain();
    wall.normalize=false;
    wall.buffer=impulse(ctx,profile.room);
    wet.gain.value=profile.wet;
    filter.connect(wall).connect(wet).connect(ctx.destination);
  }
}
function pcmFile(result){
  const count=result.length,rate=result.sampleRate;
  const bytes=new ArrayBuffer(44+4*count),d=new DataView(bytes);
  for(const [i,s] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])
    for(let j=0;j<s.length;j++)d.setUint8(i+j,s.charCodeAt(j));
  for(const [p,v] of [[4,36+4*count],[16,16],[24,rate],[28,4*rate],[40,4*count]])d.setUint32(p,v,true);
  for(const [p,v] of [[20,1],[22,2],[32,4],[34,16]])d.setUint16(p,v,true);
  for(let ch=0;ch<2;ch++){
    const data=result.getChannelData(ch);
    for(let i=0;i<count;i++)d.setInt16(44+4*i+2*ch,32767*Math.max(-1,Math.min(1,data[i])),true);
  }
  return new Blob([bytes],{type:'audio/wav'});
}
export async function roomAudio(audio,space,signal){
  if(!Object.hasOwn(profiles,space)||typeof OfflineAudioContext==='undefined')return;
  const rate=24000;
  const raw=Uint8Array.from(atob(audio),x=>x.charCodeAt(0));
  const sample=await new OfflineAudioContext(1,1,rate).decodeAudioData(raw.buffer);
  signal.throwIfAborted();
  if(sample.duration>120)return;
  const room=new OfflineAudioContext(2,sample.length+Math.ceil((profiles[space].room||0)*rate),rate);
  const source=room.createBufferSource();
  source.buffer=sample;
  place(room,source,space);
  source.start();
  const result=await room.startRendering();
  signal.throwIfAborted();
  return pcmFile(result);
}
