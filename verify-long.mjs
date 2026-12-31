// Deterministic lifecycle test using real SQLite. No network or DSH account needed.
import {NativeStories} from './native.mjs';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,statSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const dir=mkdtempSync(join(tmpdir(),'story-long-'));
const file=join(dir,'story.sqlite');
import {testOpening} from './fixtures.mjs';
const book=testOpening();
const session={id:'test',header:{cwd:'/test'},readEvents:async()=>[]};
const began=Date.now();
let instance=new NativeStories(file);
const api=(op,options={},s=session)=>instance.handle(s.id,{op,...options},s);
async function turn(n,override){
  const script=[JSON.stringify({version:1,scene:'大厅，晚班。',cast:['秦禾','方理'],newActors:[]}),
    '动作｜她抬起头。\n内心｜要记得带走笔记。\n对白｜请出示车票。','对白｜好，请稍等。'];
  if(n===1)script[1]+='\n对白｜等闭馆通知到了，我答应把木雕送给你。';
  const runtime={async *adapterStream(){
    yield {type:'text-delta',text:script.shift()};yield {type:'finish',reason:{kind:'stop'}};
  }};
  const fire=(type,data,offset)=>instance.event(session,{type,data,seq:n*10+offset});
  const text=override|| (n===1?'我来取翠竹邮票。':n===1000?'最后一个暗号是北斗星。':'今天是第'+n+'天。');
  fire('turn/start',{},0);
  fire('user/message',{source:{kind:'user'},id:'user'+n,content:[{type:'text',text}]},1);
  for await(const _ of instance.route(runtime,session,{},()=>assert.fail('unexpected fallback'))){/* consume */}
  fire('assistant/message',{message:{id:'answer'+n}},2);
  fire('turn/end',{},3);
}
try{
  const {book:id}=await api('importOpening',{data:book});
  const initial=await api('configure',{active:true,mode:'book:'+id,player:'',thoughts:false});
  const [a,b]=initial.actors.map(a=>a.id);
  for(let n=1;n<=1000;n++){
    await turn(n);
    if(n===500){instance.close();instance=new NativeStories(file)}
    if(n%250===0)console.log('rounds',n,'elapsed ms',Date.now()-began);
  }
  const head=await api('panel');
  assert.equal(head.tip,4000);
  assert.match(instance.db.context(head.branch,a,{live:true,query:'翠竹邮票'}),/翠竹邮票/);
  const cue={live:true,query:'闭馆通知到了。'};
  assert.match(instance.db.context(head.branch,a,cue),/约定待核对.*木雕/);
  assert.doesNotMatch(instance.db.context(head.branch,b,cue),/约定待核对/);
  assert.match(instance.db.context(head.branch,b,{live:true,query:'北斗星'}),/北斗星/);
  assert.doesNotMatch(instance.db.context(head.branch,b,{live:true,query:'笔记'}),/带走笔记/);
  const child={id:'cut',header:{isSeeded:true},inheritedEventCount:7503,
    readEvents:async()=>[{type:'assistant/message',data:{message:{id:'answer750'}}}]};
  const cut=await api('adopt',{parent:'test',messageId:'answer750',after:true},child);
  assert.equal(cut.tip,3000);
  assert.equal(instance.db.recall(cut.branch,a,'北斗星').length,0);
  assert.match(instance.db.context(cut.branch,b,{live:true,query:'翠竹邮票'}),/翠竹邮票/);
  const messages=await api('extras',{items:Array.from({length:64},(_,i)=>({messageId:'user'+(i+720)}))},child);
  assert.equal(messages.filter(v=>v.active).length,31);
  assert.ok(messages.every(v=>!v.parts));
  const {prompt}=await api('retry',{rev:head.rev,messageId:'answer751'});
  await turn(1001,prompt);
  instance.close();instance=new NativeStories(file);
  const again=await api('tree');
  assert.equal(again.rounds.length,751);
  assert.equal(again.versions.length,2);
  assert.equal((await api('extra',{messageId:'answer1000'})).hidden,true);
  assert.equal(instance.db.recall(again.current,a,'北斗星').length,0);
  assert.equal((await api('inspect',{messageId:'answer1001'})).calls.length,3);
  const info=await api('extra',{messageId:'answer1001'});
  assert.equal(info.index,1);
  await api('choosePath',{branch:info.options[0],rev:again.rev});
  const back=await api('tree');
  assert.equal(back.rounds.length,1000);
  assert.equal(back.current,head.branch);
  assert.match(instance.db.context(back.current,a,cue),/约定待核对.*木雕/);
  assert.equal((await api('extra',{messageId:'answer1001'})).hidden,true);
  assert.match(instance.db.context(back.current,b,{live:true,query:'北斗星'}),/北斗星/);
  console.log('OK: 1000 rounds, restart, recall, private thoughts, inherited history, batch of 64, same-session retry after 750, restart and restore');
}finally{
  instance.close();console.log('DB size',statSync(file).size);
  rmSync(dir,{recursive:true,force:true,maxRetries:5});
}
