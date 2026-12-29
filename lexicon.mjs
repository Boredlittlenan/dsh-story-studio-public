import data from './lexicon.json' with {type:'json'};

// Only literal phrases are configurable. Grammar, negation and scene boundaries
// live in the engine. An empty slot must never match the empty string.
const slots=['direct','overture','activity','proposal','reserved','low','restraint','feeling','drive','restless','details','outfit','fabric','gesture','moods','invite','kiss','touch','flirt'];
export function vocabulary(source){
  if(!source||typeof source!=='object'||Array.isArray(source))throw Error('词表须为 JSON 对象');
  const table=new Map();
  for(const [key,words] of Object.entries(source)){
    if(!slots.includes(key)||!Array.isArray(words)||words.length>128||
      words.some(w=>typeof w!=='string'||!/^[\p{L}\p{N}]{1,24}$/u.test(w)))
      throw Error('词表字段或短语不符合规范 · '+key);
    table.set(key,[...new Set(words)]);
  }
  const get=key=>{
    if(!slots.includes(key))throw Error('未知词表字段 · '+key);
    return table.get(key)??[];
  };
  return {words:get,pattern:(template,flags='')=>new RegExp(template.replace(/\{\{([a-z]+)\}\}/g,(_,key)=>{
    const values=get(key);
    return values.length?'(?:'+values.join('|')+')':'(?!)';
  }),flags)};
}
export const {words,pattern}=vocabulary(data);
