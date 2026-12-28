import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Stage} from './stage.mjs';
import {azureSpeech,defaults} from './voices.mjs';
import {relationTerm} from './director.mjs';
import {handler} from './host.mjs';
import {NativeStories} from './native.mjs';

const output=text=>({text:JSON.stringify({version:1,parts:[{type:'dialogue',text}]})});
function fixture(t,config={},mode='blank'){
  const s=new Stage(':memory:',config);t.after(()=>s.close());
  let current;
  const run=async(op,params={})=>{
    const v=await s.handle('studio',{op,mode,rev:current?.rev,job:'request-test',showThoughts:true,...params});
    if(v.rev!==undefined)current=v;return v;
  };
  return {run,s};
}
test('本地索引按当前版本和听众召回。重建后同词检索不会命中被撤销的对白',async t=>{
  const prompts=[];
  const {run,s}=fixture(t,{generate:async({context})=>{prompts.push(context);return output('我想起来了。')}});
  await run('view');
  await run('role',{name:'甲',text:'店主'});
  const [a,b]=(await run('role',{name:'乙',text:'顾客'})).actors.map(x=>x.id);
  const initial=await run('say',{text:'这张纸给你。',hearers:[a]});
  const original=await run('reply',{actor:a,manual:true,text:'青铜钥匙藏在第七个信箱。',hearers:[]});
  for(let n=0;n<20;n++)await run('say',{text:'无关的问候'+n,hearers:[a,b]});
  await run('say',{text:'那把青铜钥匙呢？',hearers:[a,b]});
  await run('reply',{actor:a,hearers:[]});
  assert.match(prompts[0],/第七个信箱/);
  await run('reply',{actor:b,hearers:[]});
  assert.doesNotMatch(prompts[1],/第七个信箱/);
  const search=actor=>run('search',{actor,query:'信箱'});
  assert.equal((await search(b)).rows.length,0);
  assert.ok((await search(a)).rows.some(r=>r.tags.includes('对白')));
  await run('retry',{actor:a,manual:true,text:'我只见过铜镜。',n:original.tip});
  s.db.reindex();
  assert.equal((await search(a)).rows.length,0);
  await run('switch',{branch:original.branch});
  assert.equal((await search(a)).rows.length,1);
  await run('rewind',{cut:initial.tip});
  assert.equal((await search(a)).rows.length,0);
  assert.equal((await s.handle('other',{mode:'blank',op:'view'})).tip,0);
});
test('导演引入临时角色并依次接话，整场重试不泄漏旧角色、子会话和后续索引',async t=>{
  let count=0;const sessions=new Set(),calls=[];
  const {run}=fixture(t,{generate:async({actor,sessionId,context})=>{
    sessions.add(sessionId);calls.push(context);
    if(actor==='@director'){
      const first=count++===0;
      return {text:JSON.stringify(first?{version:1,scene:'展厅熄了灯。',cast:['管理员','访客'],newActors:[{name:'访客',card:'来还钥匙的人'}]}:
        {version:1,scene:'门外下雨了。',cast:['管理员'],newActors:[]})};
    }
    return output(count===1?(context.includes('来还钥匙')?'我来归还。':'谁拿走了钥匙？'):'雨停了。');
  }});
  await run('view');await run('role',{name:'管理员',text:'我在值班。'});
  const c=await run('say',{text:'门口有人吗？',hearers:[]});
  const v=await run('direct');
  assert.deepEqual(v.lines.slice(-3).map(x=>x.kind),['scene','reply','reply']);
  assert.equal(v.actors.length,2);
  assert.match(calls[2],/谁拿走了钥匙/);
  const w=await run('replan',{n:c.tip+1});
  assert.doesNotMatch(calls[3],/访客|熄了灯|归还|钥匙/);
  assert.doesNotMatch(calls[4],/访客|熄了灯|归还|钥匙/);
  assert.equal(w.actors.length,1);
  assert.equal(sessions.size,5);
  assert.equal((await run('switch',{branch:v.branch})).actors.length,2);
  assert.equal((await run('rewind',{cut:c.tip})).actors.length,1);
});
test('Azure 合成只发送被选台词，按角色分配声线，回退丢弃迟到语音',async t=>{
  const calls=[];
  const speech=azureSpeech({region:'eastasia',key:'test-only',transport:async(url,init)=>{
    calls.push({url,init});
    return new Response('test',{headers:{'Content-Type':'audio/mpeg'}});
  }});
  const {run}=fixture(t,{speech});
  const r=await run('view');
  const map=defaults([{id:'a',name:'测试甲'},{id:'b',name:'测试乙'}]);
  assert.equal(new Set(Object.values(map)).size,5);
  for(const [op,params,id] of [['role',{name:'测试甲',text:'秘密角色设定'},'@director'],['scene',{text:'雨声 <voice> & 风声',hearers:[]},'@narrator'],['say',{text:'有人吗？',hearers:[]},'@player']]){
    const c=await run(op,params);
    assert.equal((await run('speak',{n:c.tip,voice:r.defaults[id]})).speaker,id);
  }
  assert.match(calls[1].init.body,/&lt;voice&gt; &amp;/);
  assert.match(calls[1].init.body,/Xiaochen/);
  assert.doesNotMatch(JSON.stringify(calls),/秘密角色设定/);
  assert.match(calls[0].url,/^https:\/\/eastasia\.tts\.speech\.microsoft\.com/);
  const late=run('speak',{n:3,voice:map['@player']});
  await run('rewind',{cut:1});
  await assert.rejects(late,/取消朗读/);
  assert.equal(relationTerm({married:true}),'对象');
  assert.equal(relationTerm({married:true,gender:'女'}),'妻子');
  assert.equal(relationTerm({married:true,gender:'男',casual:true}),'老公');
});
test('宿主接口拒绝未附着的会话、故事外发言和旧版试演，普通会话默认关闭',async t=>{
  const s=new NativeStories(':memory:');
  t.after(()=>s.close());
  const route=handler(()=>s,id=>id==='ok'&&{id,header:{}});
  const call=async(op,sessionId='ok')=>{
    const response=await route(new Request('http://localhost/story',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({op,sessionId})}));
    const data=await response.json();
    if(data.error)throw Error(String(response.status)+' '+data.error);
    return data.value;
  };
  await assert.rejects(call('panel','no'),/403/);
  assert.equal((await call('status')).active,false);
  for(const op of ['next','say','retry'])await assert.rejects(call(op),/409/);
});

test('动作可见、对白可听、内心私有。拒绝多余权限字段，重试不泄漏旧想法',async t=>{
  const speech=[],prompts=[];
  const mixed={version:1,parts:[
    {type:'action',text:'把票根翻了过来。'},
    {type:'thought',text:'原来紫檀盒在旧戏院。'},
    {type:'dialogue',text:'我们进去吧。'}
  ]};
  let output=mixed;
  const {run}=fixture(t,{generate:async({context})=>{prompts.push(context);return {text:JSON.stringify(output)}},
    speech:async(text,voice)=>{speech.push({text,voice});return 'stub'}});
  await run('view');
  await run('role',{name:'小雨',text:'售票员'});
  const [a,b]=(await run('role',{name:'大江',text:'路人'})).actors.map(x=>x.id);
  await run('say',{text:'哪一场？',hearers:[a,b]});
  const v=await run('reply',{actor:a,hearers:[b]});
  const target=v.tip;
  const look=(actor,query)=>run('search',{actor,query});
  assert.deepEqual(v.lines.at(-1).parts,mixed.parts);
  const hidden=await run('view',{showThoughts:false});
  assert.doesNotMatch(JSON.stringify(hidden),/紫檀盒|旧戏院|thought/);
  assert.equal(hidden.lines.at(-1).parts[1].index,2);
  assert.equal((await run('search',{actor:a,query:'紫檀盒',showThoughts:false})).rows.length,0);
  assert.equal((await run('view')).rev,hidden.rev);
  assert.equal((await look(a,'紫檀盒')).rows.length,1);
  assert.equal((await look(b,'紫檀盒')).rows.length,0);
  assert.match((await look(b,'票根')).rows[0].body,/票根/);
  await assert.rejects(run('speak',{n:target,voice:v.voices[0]}),/不朗读/);
  await assert.rejects(run('speak',{n:target,part:1,voice:v.voices[0]}),/不朗读/);
  assert.equal((await run('speak',{n:target,part:0,voice:v.voices[0]})).speaker,'@narrator');
  assert.equal((await run('speak',{n:target,part:2,voice:v.voices[1]})).speaker,a);
  assert.deepEqual(speech.map(r=>r.text),[mixed.parts[0].text,mixed.parts[2].text]);
  output={version:1,parts:[{type:'dialogue',text:'好。'}]};
  await run('reply',{actor:b,hearers:[a]});
  assert.match(prompts.at(-1),/小雨的动作.*票根/);
  assert.match(prompts.at(-1),/小雨说.*进去/);
  assert.doesNotMatch(prompts.at(-1),/紫檀盒|旧戏院/);
  output={version:1,parts:[{type:'thought',text:'错发',owner:b}]};
  await assert.rejects(run('retry',{n:target}),/格式不符/);
  const keep=await run('view');
  assert.equal(keep.versions.length,1);
  assert.equal(keep.tip,target+1);
  output={version:1,parts:[{type:'thought',text:'还是算了。'}]};
  await run('retry',{n:target});
  assert.doesNotMatch(prompts.at(-1),/紫檀盒|旧戏院|我们进去/);
  assert.equal((await look(b,'票根')).rows.length,0);
  assert.equal((await look(a,'紫檀盒')).rows.length,0);
  output={version:1,parts:[{type:'dialogue',text:'等下再说。'}]};
  await run('retry',{n:target});
  assert.match((await look(b,'等下再说')).rows[0].body,/等下/);
});
