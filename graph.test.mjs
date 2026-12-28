import {test} from 'node:test';
import assert from 'node:assert/strict';
import {arrange,graphData} from './ui/graph.mjs';

test('全局图按人物对合并，保留双向关系、称呼和孤立节点',()=>{
  const actors=Array.from({length:15},(_,i)=>({id:'r'+i,name:'角色'+i}));
  const fields=[
    {kind:'relationship',owner:'r0',slot:'tie.r1',body:'角色1是我的同事'},
    {kind:'relationship',owner:'r1',slot:'tie.r0',body:'角色0是我的导师'},
    {kind:'address',owner:'r1',body:JSON.stringify({target:'r0',scene:'办公室',forms:[{name:'老师'},{name:'组长'}]})},
    {kind:'address',owner:'r2',body:JSON.stringify({target:'r0',scene:'公园',forms:[{name:'前辈'}]})}
  ];
  const links=graphData(actors,fields);
  assert.equal(links.length,2);
  assert.deepEqual(links[0].relations.map(x=>[x.from,x.to,x.text]),[['r0','r1','同事'],['r1','r0','导师']]);
  assert.deepEqual(links[0].addresses[0].forms,['老师','组长']);
  assert.equal(links[1].relations.length,0);
  for(const narrow of [false,true]){
    const {positions,adj}=arrange(actors,links,narrow);
    assert.equal(positions.size,15);
    assert.equal(adj.get('r0').size,2);
    assert.equal(adj.get('r14').size,0);
    assert.deepEqual(arrange(actors,links,narrow).positions,positions);
    for(const [id,a] of positions)for(const [other,b] of positions){
      if(id!==other)assert.ok(Math.abs(a.x-b.x)>=90||Math.abs(a.y-b.y)>=85);
    }
  }
});
