import {test} from 'node:test';
import assert from 'node:assert/strict';
import {vocabulary} from './lexicon.mjs';

test('空词表不产生空匹配，保留共享条件',()=>{
  const {pattern}=vocabulary({});
  const re=pattern(String.raw`{{outfit}}|袖口`);
  assert.ok(re.test('袖口'));
  assert.ok(!re.test('普通话'));
  assert.ok(!re.test(''));
});
test('互动短语的四个字段独立可选，不会借用其他字段或命中空串',()=>{
  const extra={invite:['散步'],kiss:['碰杯'],touch:['击掌'],flirt:['眨眼']};
  for(const key of Object.keys(extra)){
    const template='^{{'+key+'}}$';
    const rule=vocabulary(extra).pattern(template,'u');
    const empty=vocabulary({}).pattern(template,'u');
    for(const [other,[word]] of Object.entries(extra)){
      assert.equal(rule.test(word),key===other);
      assert.equal(empty.test(word),false);
    }
    assert.equal(empty.test(''),false);
  }
});
test('自定义短语仅在指定位置匹配，不能插入表达式',()=>{
  const {pattern,words}=vocabulary({outfit:['手套','手套','围巾']});
  assert.deepEqual(words('outfit'),['手套','围巾']);
  const re=pattern('^穿戴{{outfit}}$','u');
  assert.ok(re.test('穿戴围巾'));
  assert.ok(!re.test('围巾'));
  for(const value of [null,{},['.*'],[''],['|'],['a b'],[7],['长'.repeat(25)],Array(129).fill('词')])
    assert.throws(()=>vocabulary({direct:value}));
  assert.throws(()=>vocabulary({unknown:[]}));
  assert.throws(()=>pattern('{{unknown}}'));
});
