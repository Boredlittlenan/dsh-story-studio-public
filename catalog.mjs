// Only explicitly saved library material belongs here. Neither metadata nor
// template drafts are part of an actor's context or an opening's content hash.
import {randomUUID,createHash} from 'node:crypto';
import {format,prepareOpening} from './openings.mjs';

const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const conflict='资料已在另一处修改，请刷新后重试';
const fields=['portrait','sound'];
const brief=(x,n)=>{
  check(typeof x==='string'&&x.length<=n&&!x.includes('\0'),'资料文字无效或过长');
  return x.trim();
};
export function cardIdentity(storyId,body){
  return (storyId?storyId+':':'')+'card:'+createHash('sha256').update(body).digest('hex');
}
const identity=(opening,index)=>{
  const c=opening.characters[index];
  check(c&&Number.isSafeInteger(index),'请重新选择来源角色');
  return cardIdentity(opening.storyId,c.name+'\n'+c.card);
};

export class Catalog {
  constructor(journal){
    this.j=journal;
    this.db=journal.db;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS story_labels(kind TEXT,id TEXT,rev INTEGER NOT NULL,data TEXT NOT NULL,PRIMARY KEY(kind,id));
      CREATE TABLE IF NOT EXISTS story_templates(id TEXT PRIMARY KEY,rev INTEGER NOT NULL,summary TEXT NOT NULL,data TEXT NOT NULL);
    `);
  }
  index(){
    const archived=new Set(this.j.archived('template'));
    const templates=this.db.prepare('SELECT id,rev,summary FROM story_templates ORDER BY rowid DESC').all()
      .map(({id,rev,summary})=>({id,rev,...JSON.parse(summary),archived:archived.has(id)}));
    const labels=this.db.prepare('SELECT * FROM story_labels').all()
      .map(({kind,id,rev,data})=>({kind,id,rev,...JSON.parse(data)}));
    return {templates,labels};
  }
  // Revisions of one independent story share the cover and description.
  // Legacy archives have no stable family ID. Do not merge them by title.
  key(kind,id){
    check(typeof id==='string','请选择资料');
    if(kind==='opening'){
      const row=this.db.prepare('SELECT summary FROM openings WHERE id=?').get(id);
      check(row,'开局已失效');
      return JSON.parse(row.summary).storyId??id;
    }
    check(kind==='book'||kind==='template','请选择有效资料类型');
    const sql=kind==='book'?'SELECT 1 FROM story_worldbooks WHERE id=?':'SELECT 1 FROM story_templates WHERE id=?';
    check(this.db.prepare(sql).get(id),'请刷新资料');
    return id;
  }
  annotate({kind,item,version,details}){
    const id=this.key(kind,item);
    check(Number.isSafeInteger(version)&&version>=0&&details&&typeof details==='object','请选择资料版本');
    const {category='',description='',tags=[],favorite=false,cover='night'}=details;
    check(Array.isArray(tags)&&tags.length<=12&&typeof favorite==='boolean'&&['lake','sunset','night','forest'].includes(cover),'请检查封面、收藏和标签，最多 12 个标签');
    const data=JSON.stringify({category:brief(category,32),description:brief(description,500),tags:[...new Set(tags.map(t=>brief(t,24)).filter(Boolean))],favorite,cover});
    const r=version===0?this.db.prepare('INSERT OR IGNORE INTO story_labels VALUES(?,?,1,?)').run(kind,id,data):
      this.db.prepare('UPDATE story_labels SET rev=rev+1,data=? WHERE kind=? AND id=? AND rev=?').run(data,kind,id,version);
    check(r.changes,conflict);
    return {kind,id,rev:version+1,...JSON.parse(data)};
  }
  template(id,version){
    check(typeof id==='string','请选择模板');
    const row=this.db.prepare('SELECT rev,data FROM story_templates WHERE id=?').get(id);
    check(row&&row.rev===version,conflict);
    return JSON.parse(row.data);
  }
  saveTemplate({item,version,card},origin){
    const valid=prepareOpening({format,title:'角色模板',characters:[card]}).data.characters[0];
    const id=item??randomUUID();
    check(typeof id==='string','请选择模板');
    const data=JSON.stringify(valid);
    const summary=JSON.stringify({name:valid.name,memories:valid.memories.length,origin,updated:Date.now()});
    if(item===undefined){
      this.db.prepare('INSERT INTO story_templates VALUES(?,1,?,?)').run(id,summary,data);
    }else{
      check(Number.isSafeInteger(version)&&version>0,conflict);
      check(this.db.prepare('UPDATE story_templates SET rev=rev+1,summary=json_set(?,\'$.origin\',json_extract(summary,\'$.origin\')),data=? WHERE id=? AND rev=?')
        .run(summary,data,id,version).changes,conflict);
    }
    return {id,version:item===undefined?1:version+1};
  }
  // Resolve local media only in the owning session or a saved public-to-the-
  // workspace opening. Never accept a client-supplied media key or remote SID.
  copies(selected,env){
    if(selected===undefined)return [];
    check(Array.isArray(selected)&&selected.length<=160,'复制角色数量无效');
    const taken=new Set(),sources=new Map();
    let local;
    return selected.map(row=>{
      check(Number.isSafeInteger(row?.index)&&row.index>=0&&!taken.has(row.index),'目标角色重复或无效');
      taken.add(row.index);
      const src=row.source;
      check(src&&typeof src==='object','请选择角色来源');
      let values;
      if(src.kind==='opening'){
        if(!sources.has(src.id)){
          check(sources.size<160&&typeof src.id==='string','开局来源无效');
          const opening=env.readOpening(src.id);
          sources.set(src.id,opening.characters.map((_,i)=>identity(opening,i)));
        }
        const keys=sources.get(src.id);
        check(Number.isSafeInteger(src.index)&&keys[src.index],'请重新选择来源角色');
        values=this.j.defaults(keys[src.index]);
      }else{
        check(src.kind==='branch'&&src.branch===env.branch&&src.rev===env.rev,'来源分支已变化，请重新选择');
        local??=env.current();
        check(local.actors.some(a=>a.id===src.actor),'来源角色已变化');
        const sound=local.sound,cast=sound.casting[src.actor],azure=sound.voices[src.actor];
        values={portrait:sound.faces[src.actor],sound:cast||azure?{cast,azure}:null};
      }
      return {index:row.index,values:fields.filter(f=>row[f]===true&&values[f]).map(f=>[f,values[f]])};
    });
  }
  // Invoked inside the same transaction as the new opening and its volumes.
  applyCopies(opening,copies){
    let count=0;
    for(const {index,values} of copies){
      const key=identity(opening,index);
      for(const [field,value] of values){this.j.setDefault(key,field,value);count++}
    }
    return count;
  }
}
