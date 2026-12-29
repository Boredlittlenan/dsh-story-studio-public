import test from 'node:test';
import assert from 'node:assert/strict';
import {createReader,watchTurns} from './ui/reading.mjs';

test('只响应当前前台会话的新回合，不响应重挂载、补页和断线重放',()=>{
  let change,handle,enabled=false,selected=0;
  const done=[];
  const off=watchTurns({subscribe:fn=>{handle=fn;return ()=>{handle=null}},getSnapshot:()=>({change})},{
    start:()=>enabled,finish:(seq,armed)=>{if(armed)done.push(seq)},preset:()=>selected++
  });
  function send(kind,seq,...types){
    change={kind,entries:types.map(type=>({event:{type,seq:seq++}}))};
    handle();
  }
  send('replace',0,'turn/start','turn/end');
  send('append',2,'agent-preset/selected','turn/start');
  enabled=true;
  send('append',4,'turn/end');
  send('prepend',0,'turn/start','turn/end');
  send('append',5,'turn/start','turn/end');
  send('append',5,'turn/start','turn/end');
  send('append',7,'turn/start');
  send('replace',7,'turn/start');
  send('append',8,'turn/end');
  assert.deepEqual(done,[6]);assert.equal(selected,1);
  off();assert.equal(handle,null);
});

function fixture(){
  const sent=[],played=[];
  let current=4,visible=true;
  const parts=['input','direction','scene','dialogue','thought','action','dialogue'].map((type,i)=>({type,n:i+1,i,actor:i===6?'B':'A'}));
  const api=async(id,op,p)=>{
    if(op==='finished')return {ready:p.seq===12,rev:4,messageId:'a'};
    if(op==='panel')return {speech:true,rev:current,config:{active:true,voices:{B:'saved'}},defaults:{'@director':'d','@narrator':'n','@player':'p',A:'a',B:'b'}};
    if(op==='extra')return {active:true,hidden:!visible,rev:current,parts};
    if(op==='speak'||op==='previewVoice'){sent.push(p);return {audio:p.voice}}
    throw Error(op);
  };
  const makeAudio=()=>({play(){played.push(this.src.split(',')[1]);queueMicrotask(()=>this.onended?.())},pause(){}});
  return {api,played,sent,makeAudio,hide:()=>{visible=false},advance:()=>{current++}};
}
test('场景和动作走旁白，角色各用对应声线，只读对白可跳过旁白，独白不会请求音频',async()=>{
  const f=fixture(),r=createReader(f);
  await r.play('a',{seq:12});
  assert.deepEqual(f.played,['n','a','n','saved']);
  assert.deepEqual(f.sent.map(p=>p.n),[3,4,6,7]);
  await r.play('a',{seq:12,kind:'dialogue'});
  assert.deepEqual(f.played.slice(4),['a','saved']);
  await r.play('a',{preview:'candidate'});
  assert.deepEqual(f.sent.at(-1),{voice:'candidate'});
  assert.equal(f.played.at(-1),'candidate');
  f.hide();
  await r.play('a',{seq:12});
  await r.play('a',{seq:10});
  f.advance();await r.play('a',{seq:12});
  assert.equal(f.played.length,7);
});
test('取消和试音抢占未完成请求，迟到的声音不能响起',async()=>{
  const f=fixture(),gate=Promise.withResolvers(),ready=Promise.withResolvers();
  const r=createReader({...f,async api(id,op,p){
    if(op==='speak'){ready.resolve();await gate.promise}
    return f.api(id,op,p);
  }});
  const started=r.play('a',{seq:12});
  await ready.promise;
  await r.play('a',{preview:'listen'});
  gate.resolve();await started;
  assert.deepEqual(f.played,['listen']);
  assert.equal(r.current(),null);
});
test('浏览器拒绝自动播放时中止队列并给用户恢复入口',async()=>{
  const f=fixture();
  const r=createReader({...f,makeAudio:()=>({play(){throw new DOMException('blocked','NotAllowedError')},pause(){}})});
  await assert.rejects(r.play('a',{seq:12}),/浏览器限制/);
  assert.equal(f.sent.length,1);
  assert.equal(r.current(),null);
});
test('分段顺序播放，只预取下一句，停止后取消未完成的请求',async()=>{
  const f=fixture(),loaded=[],begun=Promise.withResolvers(),played=[];
  let audio,signal;
  const reader=createReader({...f,makeAudio:()=>audio={play(){played.push(this.src.split(',')[1]);return Promise.resolve()},pause(){}},
    api:async(id,op,p,attempt,abort)=>{
      if(op!=='speak')return f.api(id,op,p);
      loaded.push(p.n);
      if(loaded.length===1)return {audio:['one','two']};
      signal=abort;
      begun.resolve();
      return new Promise((resolve,reject)=>abort.addEventListener('abort',()=>reject(abort.reason)));
    }});
  const promise=reader.play('a',{seq:12});
  await begun.promise;
  assert.equal(loaded.length,2);
  assert.deepEqual(played,['one']);
  audio.onended();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(played,['one','two']);
  assert.equal(loaded.length,2);
  reader.stop('a');
  await promise;
  assert.ok(signal.aborted);
  assert.equal(reader.current(),null);
});

test('试听已经生成的候选直接使用音频，不重复请求云端',async()=>{
  const f=fixture(),reader=createReader({...f,api:()=>assert.fail('不应产生请求')});
  await reader.play('a',{preview:'candidate',clip:'test-clip'});
  assert.deepEqual(f.played,['test-clip']);
});
