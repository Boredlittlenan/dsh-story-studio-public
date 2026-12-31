import {deflateRawSync,inflateRawSync} from 'node:zlib';
// This journal shares the transaction and backup boundary of the story log.
export class Journal {
  constructor(db){
    this.db=db;
    db.exec(`
      CREATE TABLE IF NOT EXISTS story_defaults(identity TEXT PRIMARY KEY, sound TEXT, portrait TEXT);
      CREATE TABLE IF NOT EXISTS story_local_sound(sid TEXT,mode TEXT,settings TEXT,PRIMARY KEY(sid,mode));
      CREATE TABLE IF NOT EXISTS story_archive(kind TEXT,id TEXT,PRIMARY KEY(kind,id));
      CREATE TABLE IF NOT EXISTS story_visits(sid TEXT PRIMARY KEY,played INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS story_bindings(sid TEXT PRIMARY KEY, options TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS story_projects(cwd TEXT PRIMARY KEY, created INTEGER, options TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS story_rounds(
        sid TEXT, userId TEXT, answerId TEXT, startSeq INTEGER, endSeq INTEGER,
        beforeN INTEGER, afterN INTEGER, prompt TEXT,
        PRIMARY KEY(sid,userId), UNIQUE(sid,answerId));
      CREATE TABLE IF NOT EXISTS story_paths(sid TEXT, answerId TEXT, origin TEXT, previous TEXT, PRIMARY KEY(sid,answerId));
      CREATE TABLE IF NOT EXISTS story_drafts(
        sid TEXT, userId TEXT, origin TEXT, beforeN INTEGER, rewriteCut INTEGER, prompt TEXT, superseded INTEGER DEFAULT 0,
        PRIMARY KEY(sid,userId));
      CREATE INDEX IF NOT EXISTS story_by_origin ON story_paths(sid,origin);
      CREATE TABLE IF NOT EXISTS story_inspections(sid TEXT, answerId TEXT, payload BLOB, PRIMARY KEY(sid,answerId));
      CREATE TABLE IF NOT EXISTS story_faces(sid TEXT, actor TEXT, photo TEXT, PRIMARY KEY(sid,actor));
      CREATE INDEX IF NOT EXISTS inherited_answer ON story_rounds(answerId);
      CREATE INDEX IF NOT EXISTS story_sequence ON story_rounds(sid,endSeq);
    `);
  }
  get(sid){
    const row=this.db.prepare('SELECT options FROM story_bindings WHERE sid=?').get(sid);
    return row&&JSON.parse(row.options);
  }
  interrupted(sid,{userId,text,rewriteCut},c){
    this.db.prepare('INSERT OR IGNORE INTO story_drafts(sid,userId,origin,beforeN,rewriteCut,prompt) VALUES(?,?,?,?,?,?)')
      .run(sid,userId,c.branch,c.tip,rewriteCut??null,text);
  }
  draft(sid,userId,c){
    const row=this.db.prepare('SELECT * FROM story_drafts WHERE sid=? AND userId=?').get(sid,userId);
    if(!row)return;
    return {...row,hidden:!!row.superseded||row.origin!==c.branch||row.beforeN>c.tip};
  }
  supersede(sid,userId){
    const change=this.db.prepare("UPDATE story_drafts SET superseded=1,prompt='' WHERE sid=? AND userId=? AND superseded=0")
      .run(sid,userId);
    if(!change.changes)throw Error('这条未完成的消息已经被替换');
  }
  put(sid,config){
    this.db.prepare('INSERT OR REPLACE INTO story_bindings VALUES(?,?)').run(sid,JSON.stringify(config));
  }
  project(cwd){
    const row=cwd&&this.db.prepare('SELECT * FROM story_projects WHERE cwd=?').get(cwd);
    return row&&{created:row.created,config:JSON.parse(row.options)};
  }
  setProject(cwd,config){
    if(config)this.db.prepare('INSERT OR REPLACE INTO story_projects VALUES(?,?,?)').run(cwd,Date.now(),JSON.stringify(config));
    else this.db.prepare('DELETE FROM story_projects WHERE cwd=?').run(cwd);
  }
  add(sid,{userId,startSeq,text,calls},answer,before,after,c){
    this.db.prepare('INSERT OR REPLACE INTO story_visits VALUES(?,?)').run(sid,Date.now());
    this.db.prepare('INSERT INTO story_rounds VALUES(?,?,?,?,?,?,?,?)')
      .run(sid,userId,answer.data.message.id,startSeq,answer.seq,before,after,text);
    const key=answer.data.message.id;
    const prior=this.lastVisible(sid,c.branch,before);
    this.db.prepare('INSERT INTO story_paths VALUES(?,?,?,?)').run(sid,key,c.branch,prior?.answerId??null);
    if(calls?.length)this.db.prepare('INSERT INTO story_inspections VALUES(?,?,?)').run(sid,key,deflateRawSync(JSON.stringify(calls),{level:4}));
  }
  // Record the immutable segment containing each old answer, including inherited prefixes.
  indexLegacy(sid,c){
    const tail=this.last(sid);
    if(!tail||this.db.prepare('SELECT 1 FROM story_paths WHERE sid=? AND answerId=?').get(sid,tail.answerId))return;
    this.db.prepare(`INSERT OR IGNORE INTO story_paths
      SELECT r.sid,r.answerId,a.src,lag(r.answerId) OVER(ORDER BY r.endSeq)
      FROM story_rounds r JOIN ancestry a ON a.branch=? AND r.afterN BETWEEN a.lo AND a.hi WHERE r.sid=?`).run(c.branch,sid);
  }
  lastVisible(sid,branch,cut){
    return this.db.prepare(`SELECT r.* FROM story_rounds r JOIN story_paths p USING(sid,answerId)
      JOIN ancestry a ON a.branch=? AND a.src=p.origin AND r.afterN BETWEEN a.lo AND a.hi
      WHERE r.sid=? AND r.afterN<=? ORDER BY r.endSeq DESC LIMIT 1`).get(branch,sid,cut);
  }
  paths(sid,c){
    const rows=this.db.prepare(`SELECT r.userId,r.answerId,r.beforeN,r.afterN,r.endSeq,p.origin,p.previous,case when v.branch is null then ? else p.origin end as destination,
        CASE WHEN a.src IS NULL THEN 0 ELSE 1 END AS selected
      FROM story_paths p JOIN story_rounds r USING(sid,answerId) LEFT JOIN editions v ON p.origin=v.branch AND v.root=? LEFT JOIN ancestry a ON
        a.branch=? AND p.origin=a.src AND r.afterN BETWEEN a.lo AND a.hi
      WHERE p.sid=? ORDER BY r.endSeq`).all(c.root,c.root,c.branch,sid);
    const removed=new Set(this.db.prepare('SELECT branch FROM story_branch_info JOIN editions USING(branch) WHERE root=? AND deleted=1').all(c.root).map(x=>x.branch));
    const retained=new Map();
    if(removed.size){
      const segments=this.db.prepare(`SELECT a.* FROM ancestry a JOIN editions e ON e.branch=a.branch
        LEFT JOIN story_branch_info b ON b.branch=a.branch WHERE e.root=? AND coalesce(b.deleted,0)=0 ORDER BY e.rowid`).all(c.root);
      for(const seg of segments){
        if(!retained.has(seg.src))retained.set(seg.src,[]);
        retained.get(seg.src).push(seg);
      }
    }
    const groups=new Map(),map=new Map();
    for(const row of rows){
      if(removed.has(row.destination)){
        const target=row.selected?c.branch:retained.get(row.origin)?.find(x=>x.lo<=row.afterN&&row.afterN<=x.hi)?.branch;
        if(!target)continue;
        row.destination=target;
      }
      if(!groups.has(row.previous))groups.set(row.previous,[]);
      const options=groups.get(row.previous);
      row.index=options.length;
      row.options=options;
      options.push(row.destination);
      map.set(row.answerId,row);
    }
    return map;
  }
  endings(sid,root){
    const rows=this.db.prepare(`SELECT a.branch,r.answerId,max(r.endSeq) AS seq FROM story_paths p JOIN story_rounds r USING(sid,answerId)
      JOIN ancestry a ON p.origin=a.src AND r.afterN BETWEEN a.lo AND a.hi JOIN editions e ON e.branch=a.branch
      WHERE e.root=? AND p.sid=? GROUP BY a.branch`).all(root,sid);
    return new Map(rows.map(x=>[x.branch,x.answerId]));
  }
  calls(sid,id){
    const row=this.db.prepare('SELECT payload FROM story_inspections WHERE sid=? AND answerId=?').get(sid,id);
    return row?JSON.parse(inflateRawSync(row.payload).toString()):[];
  }
  voiceInUse(id){
    const selected=cast=>cast?.voice===id;
    for(const {sound} of this.db.prepare('SELECT sound FROM story_defaults WHERE sound IS NOT NULL').iterate())
      if(selected(JSON.parse(sound).cast))return true;
    for(const {settings} of this.db.prepare('SELECT options AS settings FROM story_bindings UNION ALL SELECT settings FROM story_local_sound').iterate())
      if(Object.values(JSON.parse(settings).casting||{}).some(selected))return true;
    return false;
  }
  defaults(identity){
    const row=this.db.prepare('SELECT sound,portrait FROM story_defaults WHERE identity=?').get(identity);
    return {sound:row?.sound?JSON.parse(row.sound):null,portrait:row?.portrait};
  }
  setDefault(identity,field,value){
    if(!identity||!['sound','portrait'].includes(field))throw Error('请先选择开局或角色卡');
    this.db.prepare('INSERT INTO story_defaults(identity,'+field+') VALUES(?,?) ON CONFLICT(identity) DO UPDATE SET '+field+'=excluded.'+field)
      .run(identity,value?(field==='sound'?JSON.stringify(value):value):null);
    this.db.prepare('DELETE FROM story_defaults WHERE identity=? AND sound IS NULL AND portrait IS NULL').run(identity);
  }
  switchSound(sid,config,mode){
    const {voices={},casting={}}=config;
    this.db.prepare('INSERT OR REPLACE INTO story_local_sound VALUES(?,?,?)').run(sid,config.mode,JSON.stringify({voices,casting}));
    // Move unscoped legacy portraits to their original opening before leaving it.
    this.db.prepare("UPDATE OR IGNORE story_faces SET actor=?||actor WHERE sid=? AND actor NOT LIKE '%/%'").run(config.mode+'/',sid);
    const row=this.db.prepare('SELECT settings FROM story_local_sound WHERE sid=? AND mode=?').get(sid,mode);
    return row?JSON.parse(row.settings):{voices:{},casting:{}};
  }
  archived(kind){
    return this.db.prepare('SELECT id FROM story_archive WHERE kind=?').all(kind).map(r=>r.id);
  }
  sessions(ids){
    return this.db.prepare(`SELECT b.sid AS id,substr(json_extract(b.options,'$.mode'),6) AS book,coalesce(v.played,0) AS played
      FROM story_bindings b LEFT JOIN story_visits v USING(sid)
      WHERE b.sid IN (SELECT value FROM json_each(?)) AND json_extract(b.options,'$.mode') LIKE 'book:%'
      ORDER BY played DESC`).all(JSON.stringify(ids));
  }
  archive(kind,id,remove){
    this.db.prepare(remove?'INSERT OR IGNORE INTO story_archive VALUES(?,?)':'DELETE FROM story_archive WHERE kind=? AND id=?').run(kind,id);
  }
  portrait(sid,actor,photo){
    if(photo)this.db.prepare('INSERT OR REPLACE INTO story_faces VALUES(?,?,?)').run(sid,actor,photo);
    else this.db.prepare('DELETE FROM story_faces WHERE sid=? AND actor=?').run(sid,actor);
  }
  faces(sid){
    return Object.fromEntries(this.db.prepare('SELECT actor,photo FROM story_faces WHERE sid=?').all(sid).map(x=>[x.actor,x.photo]));
  }
  descriptions(sid){
    // The raw prompt may include private addresses, thoughts or directions.
    // A branch preview can use only the public projection recorded for the turn.
    return this.db.prepare(`SELECT r.answerId,coalesce(nullif(substr(u.body,1,64),''),'未公开发言') AS label,substr(e.body,1,72) AS sample,
      (SELECT substr(json_extract(piece.value,'$.text'),1,64)
       FROM cue c,json_each(c.options,'$.parts') piece
       WHERE c.save=p.origin AND c.n BETWEEN r.beforeN+1 AND r.afterN
       AND json_extract(piece.value,'$.type')='dialogue' ORDER BY c.n,piece.key LIMIT 1) AS reply
      FROM story_rounds r JOIN story_paths p USING(sid,answerId)
      LEFT JOIN events u ON u.save=p.origin AND u.n=r.beforeN+1 AND u.pos=0 AND u.kind='input' AND u.owner='@director'
      LEFT JOIN events e ON e.save=p.origin AND e.n=r.beforeN+2 AND e.pos=0 AND e.kind='scene'
      WHERE r.sid=? ORDER BY r.endSeq`).all(sid);
  }
  round(sid,id){
    return this.db.prepare('SELECT * FROM story_rounds WHERE sid=? AND (userId=? OR answerId=?)').get(sid,id,id);
  }
  previous(sid,cut){
    return this.db.prepare('SELECT endSeq FROM story_rounds WHERE sid=? AND afterN<=? ORDER BY endSeq DESC LIMIT 1').get(sid,cut);
  }
  at(sid,seq){
    return this.db.prepare('SELECT * FROM story_rounds WHERE sid=? AND endSeq=?').get(sid,seq);
  }
  last(sid){
    return this.db.prepare('SELECT * FROM story_rounds WHERE sid=? ORDER BY endSeq DESC LIMIT 1').get(sid);
  }
  owner(id){
    return this.db.prepare('SELECT * FROM story_rounds WHERE answerId=? ORDER BY rowid LIMIT 1').get(id);
  }
  // Positions repeat on sibling branches. Match the original answer, including
  // inherited prefixes whose event owner belongs to a different story root.
  sourceBranch(sid,c,answerId){
    return this.db.prepare(`SELECT a.branch FROM story_rounds r JOIN story_paths p USING(sid,answerId)
      JOIN ancestry a ON a.src=p.origin AND r.afterN BETWEEN a.lo AND a.hi
      JOIN editions v ON v.branch=a.branch AND v.root=?
      WHERE r.sid=? AND r.answerId=?
      ORDER BY a.branch=? DESC, a.branch=p.origin DESC, v.rowid LIMIT 1`)
      .get(c.root,sid,answerId,c.branch)?.branch;
  }
  inherit(parent,sid,cut,config,branch){
    this.put(sid,{...config,parent,active:true});
    this.db.prepare(`INSERT INTO story_rounds SELECT ?,r.userId,r.answerId,r.startSeq,r.endSeq,r.beforeN,r.afterN,r.prompt
      FROM story_rounds r JOIN story_paths p USING(sid,answerId) JOIN ancestry a ON a.src=p.origin
      AND r.afterN BETWEEN a.lo AND a.hi WHERE a.branch=? AND r.sid=? AND r.afterN<=?`).run(sid,branch,parent,cut);
    this.db.prepare(`INSERT INTO story_paths SELECT ?,p.answerId,p.origin,p.previous FROM story_paths p
      JOIN story_rounds r ON r.sid=? AND r.answerId=p.answerId WHERE p.sid=?`).run(sid,sid,parent);
    this.db.prepare(`INSERT INTO story_inspections SELECT ?,i.answerId,i.payload FROM story_inspections i
      JOIN story_rounds r ON r.sid=? AND r.answerId=i.answerId WHERE i.sid=?`).run(sid,sid,parent);
    this.db.prepare('INSERT INTO story_faces SELECT ?,actor,photo FROM story_faces WHERE sid=?').run(sid,parent);
  }
}
