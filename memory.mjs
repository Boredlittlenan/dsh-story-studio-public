// The index is disposable. All evidence stays in the append-only event log.
const segmenter=new Intl.Segmenter('zh-CN',{granularity:'word'});
const stop=new Set('我把 她把 你把 他把 我说 我们 你说 一个 最后 什么 怎么 我们 你们 他们 之前 以后 还是 可以 能不能 那天 时候 这个 那个 但是 就是 这里 那里 自己 已经 知道 这次 想起 记得 记不记得 当时 事情 那次 现在 还有 一下 真的 怎么样 今天'.split(' '));
const labels={
  promise:'承诺',resolved:'履行',relationship:'关系',belief:'推测',correction:'修正',world:'世界',
  observation:'亲历',hearsay:'转述',speech:'对白',action:'行动',thought:'内心',summary:'摘要',profile:'设定'
};
const topics=[['时间',/明早|明天|今晚|下周|[一二三四五六七八九十\d]+[年月日点时]/u],['线索',/线索|秘密|藏在|钥匙|密码/u],['约定',/答应|约好|约定|承诺|保证/u],['地点',/车站|停车场|大厅|别墅|办公室/u],['称呼',/改口|称呼|叫我|叫你/u],['交接',/交给|转交|送给|带给/u]];
export function keywords(value,limit=32,grams=true){
  const s=value.normalize('NFKC').toLowerCase().slice(0,3000);
  const out=new Set(),runs=new Set();
  for(const part of segmenter.segment(s)){
    if(part.isWordLike&&part.segment.length>1&&part.segment.length<=36&&!stop.has(part.segment))out.add(part.segment);
    if(out.size>=limit)break;
  }
  if(!grams)return [...out];
  // Supplement the segmenter where a proper name or a compound is split differently.
  for(const [run] of s.matchAll(/[\p{Script=Han}]{2,}/gu)){
    for(let i=0;i<run.length-1&&runs.size<limit;i++){
      const pair=run.slice(i,i+2);
      if(!stop.has(pair)&&!/[的了着吗啊呢吧是有我你他她在]/u.test(pair))runs.add(pair);
    }
    if(runs.size>=limit)break;
  }
  return [...new Set([...out,...runs])].slice(0,limit);
}
export function memoryLimit(e){
  const short=e.kind==='observation'&&(e.n===0||e.slot?.startsWith('manual.observation.'));
  return Math.max(e.body.length,short?4000:8192);
}
export function metadata(e,custom={}){
  if(!labels[e.kind]||e.owner==='@director')return null;
  const tags=custom.tags??[labels[e.kind],...e.key?.startsWith('away-')?['场外']:[],
    .../^(?:inbox|outbox)-/.test(e.key)?['通讯','私信']:[],...topics.filter(([,p])=>p.test(e.body)).map(([k])=>k)];
  // Extract a short verbatim cue for browsing. Keep the entire event as evidence.
  const sentences=e.body.match(/[^。！？!?\n]+[。！？!?]?/gu)??[];
  const cue=sentences.find(s=>topics.some(([,pattern])=>pattern.test(s)))||sentences[0]||e.body;
  const source=cue+' '+e.body;
  const words=custom.words??keywords(source,32,false);
  const tokens=custom.words??keywords(source,64);
  return {words,tokens,tags,custom};
}
export const schema=`
  CREATE TABLE IF NOT EXISTS recollection(src TEXT,key TEXT,words TEXT,tags TEXT,PRIMARY KEY(src,key),FOREIGN KEY(src,key) REFERENCES events);
  CREATE TABLE IF NOT EXISTS postings(term TEXT,owner TEXT,src TEXT,key TEXT,PRIMARY KEY(term,owner,src,key),FOREIGN KEY(src,key) REFERENCES events) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS memory_changes(
    id INTEGER PRIMARY KEY,src TEXT,key TEXT,body TEXT,meta TEXT,FOREIGN KEY(src,key) REFERENCES events);
  CREATE TABLE IF NOT EXISTS memory_map(
    branch TEXT REFERENCES saves,actor TEXT,key TEXT,at_n INTEGER,change_id INTEGER REFERENCES memory_changes,
    PRIMARY KEY(branch,actor,key,at_n));
  CREATE VIEW IF NOT EXISTS memory_latest AS
    SELECT r.branch,r.actor,r.key,c.id,c.body,c.meta FROM memory_map r JOIN memory_changes c ON c.id=r.change_id
    WHERE r.at_n=(SELECT max(t.at_n) FROM memory_map t WHERE t.branch=r.branch AND t.actor=r.actor AND t.key=r.key);
  CREATE INDEX IF NOT EXISTS memory_by_key ON postings(src,key);
`;
export function indexEvent(sql,src,e){
  const m=metadata(e);
  if(!m)return;
  sql('INSERT INTO recollection VALUES(?,?,?,?)').run(src,e.key,JSON.stringify(m.words),JSON.stringify(m.tags));
  const add=sql('INSERT INTO postings VALUES(?,?,?,?)');
  for(const term of new Set([...m.tokens,...m.tags]))add.run(term,e.owner,src,e.key);
}
// Bind actor first, then branch and actor. Even shared evidence can be remembered differently.
// Before 0.3.2, automatic proposals attached to player speech could be saved
// as public. Restrict that legacy row at read time, retaining its original proof.
export const sceneOnly=origin=>`(e.kind='world' AND e.owner='@world' AND e.slot LIKE 'manual.world.%'
  AND EXISTS(SELECT 1 FROM events line WHERE line.save=${origin} AND line.n=e.n AND line.pos=0 AND line.kind='input'))`;
export const effective=`WITH effective AS (
  SELECT e.save,e.origin,e.n,e.pos,e.key,e.kind,e.owner,e.slot,e.links,
    CASE WHEN d.id IS NULL THEN e.body ELSE d.body END AS body,d.meta,d.id AS edit
  FROM history e LEFT JOIN memory_latest d ON d.branch=e.save AND d.actor=? AND d.key=e.key
  WHERE e.save=? AND e.owner IN (?, '@world') AND (d.id IS NULL OR d.body IS NOT NULL)
    AND NOT ${sceneOnly('e.origin')}
)`;
export const active=`(e.slot IS NULL OR e.slot='@scene' OR EXISTS(
  SELECT 1 FROM heads h WHERE h.save=e.save AND h.owner=e.owner AND h.slot=e.slot AND h.origin=e.origin AND h.key=e.key
))`;
export function recall(sql,id,owner,query,limit=6,includeThoughts=true,offset=0){
  const words=keywords(query,24),literal=query.trim();
  const args=[owner,id,owner];
  let rank='0',matches='',join='';
  if(literal){
    // Replacements never fall back to the old postings. Exact matching also covers
    // single characters and text beyond the keyword budget.
    const terms=JSON.stringify([...new Set([...words,literal.normalize('NFKC').toLowerCase()])]);
    matches=`, matched AS MATERIALIZED (
      SELECT p.src,p.key,count(*) AS hits FROM postings p JOIN ancestry a ON a.src=p.src
      WHERE a.branch=? AND p.term IN (SELECT value FROM json_each(?)) AND p.owner IN (?, '@world')
      GROUP BY p.src,p.key)`;
    join='LEFT JOIN matched f ON e.origin=f.src AND e.key=f.key';
    rank=`(CASE WHEN instr(lower(e.body),?)>0 THEN 50 ELSE 0 END +
      CASE WHEN e.edit IS NULL THEN coalesce(f.hits,0)
      ELSE (SELECT count(*) FROM (SELECT value FROM json_each(e.meta,'$.tokens') UNION SELECT value FROM json_each(e.meta,'$.tags'))
        WHERE lower(value) IN (SELECT value FROM json_each(?))) END)`;
    args.push(id,terms,owner,literal.toLowerCase(),terms);
  }
  const rows=sql(`${effective}${matches}, ranked AS (
    SELECT e.n,e.pos,e.key,e.kind,e.owner,e.body,e.slot,e.edit,
      coalesce(json_extract(e.meta,'$.words'),m.words) AS words,
      coalesce(json_extract(e.meta,'$.tags'),m.tags) AS tags,${rank} AS hits
    FROM effective e JOIN recollection m ON m.src=e.origin AND m.key=e.key ${join}
    WHERE ${active} ${includeThoughts?'':"AND e.kind<>'thought'"}
  ) SELECT * FROM ranked ${literal?'WHERE hits>0':''} ORDER BY hits DESC,n DESC,pos DESC LIMIT ? OFFSET ?`).all(...args,limit,offset);
  return rows.map(r=>({...r,tags:JSON.parse(r.tags),words:JSON.parse(r.words)}));
}
