import {advancePins,references,excerpts} from './continuity.mjs';
import {trackCommitments,relevantCommitments} from './commitments.mjs';
import {envelopes,receipt} from './mail.mjs';
// Versioned SQLite storage. The caller is the trusted director, never a tool exposed to a character.
import {validateParts,eventType} from './script.mjs';
import {schema,indexEvent,recall,effective,active,metadata,memoryLimit,sceneOnly} from './memory.mjs';
import {exportSettings,prepareOpening,helpForDirector} from './openings.mjs';
import {recoverPhases} from './milestones.mjs';
import { Journal } from './journal.mjs';
import {cardIdentity} from './catalog.mjs';
import { DatabaseSync,backup } from "node:sqlite";
import { createHash, randomUUID } from "node:crypto";
import { addressSlot, validateAddress, describeAddress, applicableForms } from "./address.mjs";

const digest = s => createHash("sha256").update(s).digest("hex");
const must = (ok, why) => { if (!ok) throw new Error(why) };
const valid = s => typeof s === "string" && s.length > 0 && s.length <= 240 && !s.includes("\0");
const kinds = new Set(["role","world","observation","hearsay","belief","correction","relationship","promise","resolved","action","profile","speech","summary","plan","address","input","reply","scene","direction","thought"]);
const origins = new Set(["seed","player","director","dialogue","import"]);
const special = new Set(["@world","@director"]);
const visible = (owner,other) => owner === other || other === "@world" || owner === "@director";

export class StoryStore {
  #db;
  #bookSummaries=new Map();
  #running = new Map();
  #prepared = new Map();
  #commitments = new Map();
  constructor(file) {
    this.#db = new DatabaseSync(file);
    this.#db.exec(
      "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;" +
      "CREATE TABLE IF NOT EXISTS packs(id TEXT PRIMARY KEY,data TEXT NOT NULL);" +
      "CREATE TABLE IF NOT EXISTS saves(id TEXT PRIMARY KEY,pack TEXT NOT NULL REFERENCES packs,tip INTEGER NOT NULL);" +
      "CREATE TABLE IF NOT EXISTS turns(save TEXT REFERENCES saves,n INTEGER,request TEXT NOT NULL,checksum TEXT NOT NULL,source TEXT NOT NULL,PRIMARY KEY(save,n),UNIQUE(save,request));" +
      "CREATE TABLE IF NOT EXISTS events(save TEXT,n INTEGER,pos INTEGER,key TEXT,owner TEXT,kind TEXT,slot TEXT,body TEXT,links TEXT,PRIMARY KEY(save,key),UNIQUE(save,n,pos),FOREIGN KEY(save,n) REFERENCES turns);" +
      "CREATE INDEX IF NOT EXISTS by_owner ON events(save,owner,n DESC,pos DESC);" +
      "CREATE INDEX IF NOT EXISTS by_state ON events(save,owner,slot,n DESC,pos DESC);" +
      "CREATE TABLE IF NOT EXISTS current(save TEXT,owner TEXT,slot TEXT,key TEXT NOT NULL,PRIMARY KEY(save,owner,slot),FOREIGN KEY(save,key) REFERENCES events);"
    );
    this.#db.exec(schema);
    this.journal=new Journal(this.#db);
    this.#db.exec(`
      CREATE TABLE IF NOT EXISTS story_worldbooks(id TEXT PRIMARY KEY,title TEXT NOT NULL,count INTEGER NOT NULL,data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS story_role_history ON events(save,n,pos) WHERE kind='role';
      CREATE INDEX IF NOT EXISTS story_settled ON events(save,n,pos) WHERE owner='@director' AND kind='plan' AND key GLOB 'settled-*';
      CREATE INDEX IF NOT EXISTS story_mail_history ON events(save,n,pos) WHERE owner='@director' AND kind='plan' AND key GLOB 'mail-*';
      CREATE TABLE IF NOT EXISTS openings(id TEXT PRIMARY KEY,summary TEXT NOT NULL,data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS cue(save TEXT,n INTEGER,options TEXT,PRIMARY KEY(save,n),FOREIGN KEY(save,n) REFERENCES turns);
      CREATE TABLE IF NOT EXISTS ancestry(branch TEXT REFERENCES saves,src TEXT REFERENCES saves,lo INTEGER,hi INTEGER,PRIMARY KEY(branch,src));
      CREATE TABLE IF NOT EXISTS heads(save TEXT REFERENCES saves,owner TEXT,slot TEXT,origin TEXT,key TEXT NOT NULL,PRIMARY KEY(save,owner,slot),FOREIGN KEY(origin,key) REFERENCES events);
      CREATE VIEW IF NOT EXISTS history AS SELECT a.branch AS save,e.save AS origin,e.n,e.pos,e.key,e.owner,e.kind,e.slot,e.body,e.links
        FROM ancestry a JOIN events e ON e.save=a.src AND e.n BETWEEN a.lo AND a.hi;
      CREATE VIEW IF NOT EXISTS turn_log AS SELECT a.branch AS save,t.n,t.request,t.checksum
        FROM ancestry a JOIN turns t ON t.save=a.src AND t.n BETWEEN a.lo AND a.hi;
      CREATE TABLE IF NOT EXISTS bookshelf(root TEXT PRIMARY KEY REFERENCES saves,branch TEXT REFERENCES saves,rev INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS editions(root TEXT REFERENCES saves,branch TEXT PRIMARY KEY REFERENCES saves,parent TEXT REFERENCES saves,cut INTEGER,action TEXT);
      CREATE TABLE IF NOT EXISTS story_branch_info(branch TEXT PRIMARY KEY REFERENCES editions(branch),title TEXT NOT NULL DEFAULT '',deleted INTEGER NOT NULL DEFAULT 0);
      BEGIN IMMEDIATE;
      INSERT OR IGNORE INTO ancestry SELECT id,id,0,tip FROM saves;
      INSERT OR IGNORE INTO heads SELECT save,owner,slot,save,key FROM current;
      COMMIT;
    `);
    if(this.#db.prepare("PRAGMA user_version").get().user_version<2){
      this.reindex();
    }
  }
  reindex(){
    this.#atomic(()=>{
      this.#db.exec("DELETE FROM postings; DELETE FROM recollection;");
      const get=this.#sql("SELECT rowid,save,key,owner,kind,body FROM events WHERE rowid>? ORDER BY rowid LIMIT 250");
      let seq=0;
      while(true){
        const batch=get.all(seq);if(!batch.length)break;
        for(const e of batch){indexEvent(q=>this.#sql(q),e.save,e);seq=e.rowid}
      }
      const update=this.#sql('UPDATE memory_changes SET meta=? WHERE id=?');
      for(const e of this.#sql(`SELECT c.id,c.body,c.meta,e.kind,e.owner,e.key FROM memory_changes c
        JOIN events e ON e.save=c.src AND e.key=c.key WHERE c.body IS NOT NULL`).all()){
        update.run(JSON.stringify(metadata(e,JSON.parse(e.meta).custom)),e.id);
      }
      this.#db.exec("PRAGMA user_version=2");
    });
  }
  recall(id,owner,query="",limit=6,{includeThoughts=true,offset=0}={}){
    must(this.#isRole(id,owner)&&typeof query==="string"&&Number.isInteger(limit)&&limit>=1&&limit<=50,"invalid recall");
    must(Number.isSafeInteger(offset)&&offset>=0,'invalid offset');
    return recall(q=>this.#sql(q),id,owner,query,limit,includeThoughts,offset);
  }
  changeMemory(c,actor,key,body,{includeThoughts=false,words,tags}={}){
    return this.#transition(c,()=>{
      must(this.#isRole(c.branch,actor)&&valid(key),'请选择角色和记忆');
      const e=this.#sql(`${effective} SELECT e.* FROM effective e JOIN recollection m
        ON m.src=e.origin AND m.key=e.key WHERE e.key=? AND ${active}`).get(actor,c.branch,actor,key);
      must(e&&(includeThoughts||e.kind!=='thought'),'当前角色没有这条可见记忆');
      let meta=null;
      if(body!==null){
        must(typeof body==='string'&&body.trim()&&body.length<=memoryLimit(e),'请检查记忆内容和长度');
        body=body.trim();
        const custom=body===e.body&&e.meta?JSON.parse(e.meta).custom:{};
        for(const [name,list] of Object.entries({words,tags})){
          if(list===undefined)continue;
          must(Array.isArray(list)&&list.length<=32&&list.every(v=>typeof v==='string'&&v.trim()&&v.length<=48),'关键词和标签各限 32 个，每个最多 48 字');
          custom[name]=[...new Set(list.map(v=>v.trim().normalize('NFKC')))];
        }
        if(e.body===body&&words===undefined&&tags===undefined)return c;
        meta=JSON.stringify(metadata({...e,body},custom));
      }
      const branch=this.#edition(c,c.tip,body===null?'forget':'editMemory');
      const {lastInsertRowid}=this.#sql('INSERT INTO memory_changes(src,key,body,meta) VALUES(?,?,?,?)').run(e.origin,key,body,meta);
      this.#sql('INSERT OR REPLACE INTO memory_map VALUES(?,?,?,?,?)').run(branch,actor,key,c.tip,lastInsertRowid);
      return this.#select(c.root,branch);
    });
  }
  #sql(q) {
    if (!this.#prepared.has(q)) this.#prepared.set(q,this.#db.prepare(q));
    return this.#prepared.get(q);
  }
  #atomic(fn) {
    this.#db.exec("BEGIN IMMEDIATE");
    try { const v=fn(); this.#db.exec("COMMIT"); return v }
    catch (err) { this.#db.exec("ROLLBACK"); throw err }
  }
  close() { for(const root of this.#running.keys())this.#stop(root);this.#prepared.clear();this.#commitments.clear(); this.#db.close() }
  info(id) {
    const row=this.#sql("SELECT pack,tip FROM saves WHERE id=?").get(id);
    must(row,"unknown save"); return row;
  }
  create(id, pack={}, initial=[]) {
    must(valid(id),"invalid save id");
    const data=JSON.stringify(pack), hash=digest(data);
    return this.#atomic(()=>{
      this.#sql("INSERT OR IGNORE INTO packs VALUES (?,?)").run(hash,data);
      this.#sql("INSERT INTO saves VALUES (?,?,-1)").run(id,hash);
      this.#sql("INSERT INTO ancestry VALUES(?,?,0,-1)").run(id,id);
      this.#write(id,{expected:-1,request:"@seed",source:"seed",events:initial});
      return hash;
    });
  }
  // A turn can contain any number of speaker, narrator and per-witness changes.
  commit(id,turn) {
    must(turn?.source!=="seed","seed is immutable");
    return this.#atomic(()=>{
      must(!this.#sql("SELECT 1 FROM editions WHERE branch=?").get(id),"use story cursor");
      return this.#write(id,turn);
    });
  }
  #isRole(id,owner) {
    return valid(owner) && !owner.startsWith("@") &&
      !!this.#sql("SELECT 1 FROM heads h JOIN events e ON e.save=h.origin AND e.key=h.key WHERE h.save=? AND h.owner=? AND h.slot='@role' AND e.kind='role'").get(id,owner);
  }
  #write(id,{expected,request,source,events},manual=false) {
    must(origins.has(source)&&valid(request)&&Array.isArray(events),"bad turn");
    const hash=digest(JSON.stringify([source,events]));
    const found=this.#sql("SELECT n,checksum FROM turn_log WHERE save=? AND request=?").get(id,request);
    if(found){must(found.checksum===hash,"request conflict");return found.n}
    const tip=this.info(id).tip;
    must(tip===expected,"stale save");
    const n=tip+1;
    this.#sql("UPDATE ancestry SET hi=? WHERE branch=? AND src=?").run(n,id,id);
    this.#sql("INSERT INTO turns VALUES (?,?,?,?,?)").run(id,n,request,hash,source);
    for (const [i,e] of events.entries()) {
      const {key,owner,kind,slot=null,body,links=[]}=e;
      must(valid(key)&&valid(owner)&&(kinds.has(kind)||manual&&kind==="clear")&&Array.isArray(links),"bad event");
      must(typeof body==="string"&&body.trim()&&body.length<=1000000,"empty or oversized body");
      must(slot===null||valid(slot),"invalid slot");
      must(!this.#sql("SELECT 1 FROM history WHERE save=? AND key=?").get(id,key),"duplicate event");
      if(kind==="input"||kind==="reply")must(owner==="@director"&&i===0&&slot===null&&source===(kind==="input"?"player":"dialogue"),"invalid message boundary");
      if(kind==="direction"||kind==="scene")must(owner==="@director"&&i===0&&slot===null&&source==="director","invalid direction");
      if(kind==='clear'&&manual){
        must(slot&&this.#sql('SELECT 1 FROM heads WHERE save=? AND owner=? AND slot=?').get(id,owner,slot),'设置已变化');
      } else if(kind==="role"){
        must(!owner.startsWith("@")&&slot==="@role"&&(manual||!this.#isRole(id,owner)),"duplicate or invalid role");
      } else {
        must(slot!=="@role"&&(special.has(owner)||this.#isRole(id,owner)),"unknown role");
      }
      if(kind==="thought")must(this.#isRole(id,owner)&&slot===null,"private thought only");
      if(kind==="plan")must(owner==="@director","private plan");
      if(kind==="address"){
        const rule=validateAddress(e);
        must(this.#isRole(id,rule.target),"unknown addressee");
        if(rule.basis==="prior")must(source==="seed"||source==="import","invalid prior");
        if(rule.basis==="player")must(manual||source==="player"||events[0]?.kind==="direction","player confirmation required");
      }else must(kind==="clear"||!slot?.startsWith("@address:"),"reserved address slot");
      if(kind==="world")must(special.has(owner),"invalid world audience");
      for(const ref of links){
        must(valid(ref),"invalid reference");
        const from=this.#sql("SELECT owner FROM history WHERE save=? AND key=?").get(id,ref);
        must(from&&visible(owner,from.owner),"reference missing or private");
      }
      this.#sql("INSERT INTO events VALUES(?,?,?,?,?,?,?,?,?)").run(id,n,i,key,owner,kind,slot,body,JSON.stringify(links));
      indexEvent(q=>this.#sql(q),id,e);
      if(slot!==null) this.#sql("INSERT INTO heads VALUES(?,?,?,?,?) ON CONFLICT(save,owner,slot) DO UPDATE SET origin=excluded.origin,key=excluded.key").run(id,owner,slot,id,key);
    }
    this.#sql("UPDATE saves SET tip=? WHERE id=?").run(n,id);
    return n;
  }
  // Caller binds the speaker. History is for inspection only; model reads one active form list.
  addresses(id,actor,scope,{history=false}={}) {
    must(this.#isRole(id,actor),"unknown role");
    const slot=addressSlot(scope);
    if(!history&&this.#sql("SELECT e.kind FROM heads h JOIN events e ON e.save=h.origin AND e.key=h.key WHERE h.save=? AND h.owner=? AND h.slot=?").get(id,actor,slot)?.kind==='clear')return [];
    const sql="SELECT n,key,body,links FROM history WHERE save=? AND owner=? AND kind='address' AND slot=? ORDER BY n DESC,pos DESC";
    return this.#sql(sql+(history?"":" LIMIT 1")).all(id,actor,slot)
      .map(({n,key,body,links})=>({n,key,...JSON.parse(body),links:JSON.parse(links)}));
  }
  // Edits, rewinds and retries fork, so a given branch only grows. A cold
  // read (old saves included) rebuilds the same projection from that branch.
  commitments(id,actor){
    const tip=this.info(id).tip,key=JSON.stringify([id,actor]);
    const prior=this.#commitments.get(key);
    if(prior?.tip===tip)return prior.open;
    const rows=this.#sql(`${effective} SELECT e.n,e.pos,e.key,e.kind,e.body,e.links,
      CASE WHEN e.key GLOB 'heard-*' THEN CASE t.kind WHEN 'input' THEN '@player'
        WHEN 'reply' THEN (SELECT s.owner FROM events s WHERE s.save=e.origin AND s.n=e.n AND s.pos=1) END
        WHEN e.key GLOB 'said-*' AND json_extract(c.options,'$.player') IS NOT NULL
          AND json_array_length(c.options,'$.audience')=0 THEN '@player' END AS peer,
      json_extract(c.options,'$.player') AS player
      FROM effective e
      LEFT JOIN events t ON t.save=e.origin AND t.n=e.n AND t.pos=0
      LEFT JOIN cue c ON c.save=e.origin AND c.n=e.n
      WHERE e.owner=? AND e.n>? AND (e.kind IN ('speech','action') OR e.key GLOB 'inbox-*' OR e.key GLOB 'outbox-*')
      UNION ALL SELECT n,pos,key,kind,body,links,NULL,NULL FROM history
        WHERE save=? AND owner='@director' AND kind='plan' AND key GLOB 'settled-*' AND n>? AND json_extract(body,'$.actor')=?
      UNION ALL SELECT h.n,h.pos,h.key,h.kind,'',h.links,NULL,NULL FROM memory_latest d
        JOIN history h ON h.save=d.branch AND h.key=d.key AND h.owner=d.actor
        WHERE d.branch=? AND d.actor=? AND d.body IS NULL AND d.key GLOB 'outbox-*' AND h.links!='[]' AND h.n>?
      ORDER BY 1,2`).iterate(actor,id,actor,actor,prior?.tip??0,id,prior?.tip??0,actor,id,actor,prior?.tip??0);
    // Look up only the endpoints of an existing personal copy. Joining all
    // of history here would scan every story on each actor's turn.
    const endpoints=this.#sql(`SELECT json_extract(body,'$.from') AS sender,
      json_extract(body,'$.to') AS recipient,json_extract(body,'$.player') AS player,json_extract(body,'$.pledgeHash') AS hash
      FROM history WHERE save=? AND key=? AND owner='@director' AND kind='plan'`);
    const open=trackCommitments(prior?.open??[],Iterator.from(rows).map(row=>{
      if(row.key.startsWith('settled-'))return {...row,hash:JSON.parse(row.body).hash};
      if(!/^(inbox|outbox)-/.test(row.key))return row;
      const mail=endpoints.get(id,row.key.replace(/^[^-]+-/,'mail-'));
      return {...row,player:mail?.player,peer:row.key.startsWith('outbox-')?mail?.recipient:mail?.sender,hash:mail?.hash};
    }),digest);
    this.#commitments.delete(key);
    if(this.#commitments.size>=128)this.#commitments.delete(this.#commitments.keys().next().value);
    this.#commitments.set(key,{tip,open});
    return open;
  }
  dismissCommitment(c,actor,key){
    return this.#transition(c,()=>{
      const item=this.#isRole(c.branch,actor)&&this.commitments(c.branch,actor).find(r=>r.key===key);
      must(item,'该角色已没有这项待办');
      const next=this.#edition(c,c.tip,'settings');
      this.#write(next,{expected:c.tip,source:'director',request:randomUUID(),events:[
        {owner:'@director',kind:'plan',body:JSON.stringify({actor,hash:digest(item.body)}),key:'settled-'+randomUUID(),links:[key]}
      ]});
      return this.#select(c.root,next);
    });
  }
  // Drop internal event IDs, slot names and metadata before model injection.
  context(id,actor,{query="",limit=12,maxChars=6000,address=null,live=false,updates=[],trail=null,player}={}) {
    must(this.#isRole(id,actor),"unknown role");
    must(Number.isInteger(limit)&&limit>=1&&limit<=60&&Number.isInteger(maxChars)&&maxChars>=1&&maxChars<=80000&&typeof query==="string","invalid limits");
    const pinned=this.#sql(`${effective} SELECT e.key,e.n,e.kind,e.body,e.owner,e.slot FROM effective e JOIN heads c
      ON e.save=c.save AND e.origin=c.origin AND e.key=c.key AND e.owner=c.owner AND e.slot=c.slot
      WHERE e.kind NOT IN ('address','clear') ORDER BY CASE WHEN e.kind='role' THEN 0 WHEN e.kind='promise' THEN 1 ELSE 2 END,e.n DESC,e.pos DESC`).all(actor,id,actor);
    for(let i=pinned.length-1;i>=0;i--){
      const r=pinned[i];
      if(updates.some(e=>e.owner===r.owner&&e.slot===r.slot))pinned.splice(i,1);
      else if(r.n>0&&r.kind==="world"&&r.slot.startsWith("manual.world."))r.body=r.slot.slice(13)+" · "+r.body;
    }
    if(address){
      const current=this.addresses(id,actor,address)[0];
      const forms=applicableForms(current?.forms??[],address.facts);
      if(forms.length)pinned.push({n:current.n,kind:"address",body:describeAddress({...current,forms})});
    }
    const recent=this.#sql(`${effective} SELECT key,n,pos,kind,body FROM effective WHERE slot IS NULL
      AND instr(body,?)>0 ORDER BY n DESC,pos DESC LIMIT ?`).all(actor,id,actor,live?'':query,limit);
    // Keep the most recent witnessed round intact. Consecutive directions
    // also start rounds, so they cannot grow the mandatory tail without bound.
    const required=live?this.#sql(`${effective} SELECT key,n,pos,kind,body FROM effective WHERE owner=? AND kind IN ('speech','thought','action') AND n>=(
      SELECT max(n) FROM history WHERE save=? AND owner='@director' AND kind IN ('input','direction')) ORDER BY n,pos`).all(actor,id,actor,actor,id):[];
    const keys=query||required.slice(-2).map(r=>r.body).join(" ");
    const related=live&&keys?this.recall(id,actor,keys,10).filter(r=>r.slot===null||r.slot==='@scene'&&!pinned.some(p=>p.key===r.key)):[];
    const follow=live&&keys?relevantCommitments(this.commitments(id,actor),keys,player):[];
    const used=new Set(required.map(r=>r.key));
    const refs=new Set(trail?references(trail):[]);
    const witnessed=live&&trail?this.#sql(`${effective} SELECT key,n,pos,kind,slot,body FROM effective WHERE owner=?
      AND (kind IN ('speech','action') OR slot='@scene') AND (n>=(SELECT max(n)-44 FROM history WHERE save=?)
      OR n IN (SELECT value FROM json_each(?))) ORDER BY n DESC,pos DESC`).all(actor,id,actor,actor,id,JSON.stringify([...refs])):[];
    const heard=new Set([...required,...recent,...related,...witnessed].filter(r=>r.key.startsWith('heard-')).map(r=>r.n));
    const speakers=new Map();
    if(heard.size)for(const r of this.#sql(`SELECT t.n,t.kind,e.owner FROM history t LEFT JOIN events e
      ON e.save=t.origin AND e.n=t.n AND e.pos=1 WHERE t.save=? AND t.n IN (SELECT value FROM json_each(?)) AND t.pos=0`)
      .all(id,JSON.stringify([...heard])))speakers.set(r.n,r);
    const speakerNames=new Map();
    const label=r=>{
      if(r.key?.startsWith('inbox-'))return '收到私信，非亲历';
      if(r.key?.startsWith('outbox-'))return '我的私信，仅给收件人';
      if(r.key?.startsWith('away-'))return "场外 · 我独自做过，未必有人知道";
      if(r.kind==="belief")return "我的推测，未经证实";
      if(r.kind==="thought")return "仅我所想，未说出口";
      if(r.kind!=="speech"&&r.kind!=="action"||!r.key)return r.kind;
      if(r.key.startsWith("said-"))return r.kind==="action"?"我的动作":"我说";
      if(!r.key.startsWith("heard-"))return "对白";
      const row=speakers.get(r.n);
      if(row?.kind==="input")return r.kind==="action"?"亲眼见到":"玩家说";
      if(row?.kind!=="reply")return "听到";
      if(!speakerNames.has(row.owner)){
        const role=this.#sql(`SELECT e.body FROM heads h JOIN events e ON e.save=h.origin AND e.key=h.key
          WHERE h.save=? AND h.owner=? AND h.slot='@role'`).get(id,row.owner);
        speakerNames.set(row.owner,role?.body.split("\n")[0]||"对方");
      }
      return speakerNames.get(row.owner)+(r.kind==="action"?"的动作":"说");
    };
    const render=(rows,hints=true)=>rows.map(r=>"["+r.n+" · "+label(r)+
      (hints&&follow.some(item=>item.key===r.key)?" · 约定待核对，先确认条件、取消或履行情况，不重复执行":"")+"] "+r.body).join("\n");
    const out=render(pinned);
    // Never silently turn a missing mandatory trait into permission to improvise.
    must(out.length<=maxChars,"mandatory state too large; narrow scope before generation");
    const tail=required.map(r=>render([r],false));
    const parts=[]; let spent=out.length+tail.reduce((n,s)=>n+s.length+1,0);
    must(spent<=maxChars,"live dialogue too large; increase the context budget");
    // Optional retrieval hints cannot push an otherwise valid live turn
    // over budget or displace its required dialogue.
    for(const item of follow){
      const i=required.findIndex(r=>r.key===item.key);
      if(i<0)continue;
      const text=render([required[i]]),cost=text.length-tail[i].length;
      if(spent+cost<=maxChars){spent+=cost;tail[i]=text}
    }
    const add=(row,budget)=>{
      if(used.has(row.key)||row.slot==='@scene'&&pinned.some(p=>p.key===row.key))return;
      if(row.slot==='@scene')row.kind='现场';
      const cost=render([row]).length+1;
      if(spent+cost>budget)return;
      spent+=cost;parts.push(row);used.add(row.key);
    };
    for(const row of [...recent.slice(0,3),...follow,...related,...recent.slice(3)])add(row,maxChars);
    const budget=Math.min(maxChars,spent+6500);
    for(const row of witnessed)if(refs.has(row.n))add(row,budget);
    for(const row of witnessed)add(row,budget);
    parts.sort((a,b)=>a.n-b.n||a.pos-b.pos);
    return [out,...parts.map(r=>render([r])),...tail].join("\n");
  }
  // Inspection by the director or the role's UI. Private links are checked on write.
  memorySpeaker(id,n,owner){
    const msg=this.#sql(`SELECT h.kind,e.owner FROM history h LEFT JOIN events e
      ON e.save=h.origin AND e.n=h.n AND e.pos=1 WHERE h.save=? AND h.n=? AND h.pos=0`).get(id,n);
    if(msg?.kind==='input')return '玩家';
    if(msg?.kind==='scene')return '旁白';
    if(msg?.kind!=='reply')return '';
    return msg.owner===owner?'本人':this.roleCard(id,msg.owner).split('\n')[0];
  }
  trace(id,owner,key,limit=80) {
    must(owner==="@director"||this.#isRole(id,owner),"unknown role");
    must(Number.isInteger(limit)&&limit>=1&&limit<=500,"invalid limit");
    const seen=new Set(), result=[], todo=[key];
    while(todo.length&&result.length<limit){
      const k=todo.pop();
      if(seen.has(k))continue;
      seen.add(k);
      const row=owner==='@director'?
        this.#sql("SELECT e.*,t.source FROM history e JOIN turns t ON t.save=e.origin AND t.n=e.n WHERE e.save=? AND e.key=?").get(id,k):
        this.#sql(`${effective} SELECT e.*,t.source FROM effective e JOIN turns t ON t.save=e.origin AND t.n=e.n WHERE e.key=?`).get(owner,id,owner,k);
      if(!row||!visible(owner,row.owner))continue;
      row.links=JSON.parse(row.links);result.push(row);todo.push(...row.links);
    }
    return result;
  }
  // Prefixes reference immutable ranges; forking never copies old message bodies.
  #fork(id,to,n) {
    const {tip,pack}=this.info(id);
    must(valid(to)&&Number.isInteger(n)&&n>=0&&n<=tip,"invalid turn");
    this.#sql("INSERT INTO saves VALUES(?,?,?)").run(to,pack,n);
    this.#sql("INSERT INTO ancestry SELECT ?,src,lo,min(hi,?) FROM ancestry WHERE branch=? AND lo<=? AND lo<=hi").run(to,n,id,n);
    this.#sql("INSERT INTO ancestry VALUES(?,?,?,?)").run(to,to,n+1,n);
    this.#sql("INSERT INTO memory_map SELECT ?,actor,key,at_n,change_id FROM memory_map WHERE branch=? AND at_n<=?").run(to,id,n);
    this.#sql("INSERT INTO heads SELECT ?,owner,slot,origin,key FROM (SELECT owner,slot,origin,key,row_number() OVER(PARTITION BY owner,slot ORDER BY n DESC,pos DESC) AS rank FROM history WHERE save=? AND slot IS NOT NULL) WHERE rank=1").run(to,to);
  }
  fork(id,to,n){return this.#atomic(()=>this.#fork(id,to,n))}

  inheritStory(c,root,cut,save,source=c.branch){
    return this.#atomic(()=>{
      this.#guard(c);
      must(this.#sql('SELECT 1 FROM editions WHERE root=? AND branch=?').get(c.root,source),'分支不属于来源故事');
      this.#fork(source,root,cut);
      this.#sql("INSERT INTO bookshelf VALUES(?,?,0)").run(root,root);
      this.#sql("INSERT INTO editions VALUES(?,?,NULL,0,'original')").run(root,root);
      save();
      return this.cursor(root);
    });
  }
  // A replay has a private staging cursor. Only a durable completion can publish it.
  prepareReplay(parent,cut){
    return this.#atomic(()=>{
      this.#guard(parent);
      const id='pending-'+randomUUID();
      this.#fork(parent.branch,id,cut);
      this.#sql('INSERT INTO bookshelf VALUES(?,?,0)').run(id,id);
      return {...this.cursor(id),parent};
    });
  }
  discardReplay(c){
    if(!c?.parent)return;
    this.#atomic(()=>{
      if(!this.#sql("DELETE FROM bookshelf WHERE root=? AND branch=?").run(c.branch,c.branch).changes)return;
      for(const [table,key] of [['memory_map','branch'],['heads','save'],['ancestry','branch'],['saves','id']])
        this.#sql('DELETE FROM '+table+' WHERE '+key+'=?').run(c.branch);
    });
  }
  // The entire cast is committed at the durable DSH assistant boundary.
  recordRound(c,round,save){
    return this.#transition(c,()=>{
      if(c.parent){
        this.#guard(c.parent);
        this.#sql('DELETE FROM bookshelf WHERE root=?').run(c.root);
        this.#sql("INSERT INTO editions VALUES(?,?,?,?,?)").run(c.parent.root,c.branch,c.parent.branch,c.tip,c.action??'retry');
      }
      const scene=round[1];
      if(scene?.events[0]?.kind==='scene'){
        const pins=advancePins(this.storyPins(c.branch),round,c.tip);
        scene.events=[...scene.events.filter(e=>e.slot!=='story-pins'),{
          key:randomUUID(),owner:'@director',kind:'plan',slot:'story-pins',body:JSON.stringify(pins)
        }];
      }
      let n=c.tip;
      // Preserve who was playing at the time. Replaying a branch must not
      // attribute earlier cancellations or handovers to today's player.
      for(const {source,events,parts,audience,player} of round){
        this.#write(c.branch,{expected:n++,request:randomUUID(),source,events});
        if(parts||player!=null)this.#sql('INSERT INTO cue VALUES(?,?,?)').run(c.branch,n,JSON.stringify({opts:{},audience,parts,player}));
      }
      save(n);
      return this.#select(c.parent?.root??c.root,c.branch);
    });
  }
  // Opening library is shared locally. Running stories point to their own frozen seed.
  library(){
    return this.#sql('SELECT summary FROM openings ORDER BY rowid DESC').all().map(x=>JSON.parse(x.summary));
  }
  installOpening(input,onInsert){
    const {data,summary}=prepareOpening(input);
    return this.#atomic(()=>{
      for(const book of data.books??[])this.saveWorldbook(book);
      const result=this.#sql('INSERT OR IGNORE INTO openings VALUES(?,?,?)').run(summary.id,JSON.stringify(summary),JSON.stringify(data));
      if(result.changes)onInsert?.(data);
      return {...summary,added:result.changes===1};
    });
  }
  readOpening(id){
    const entry=this.#sql('SELECT data FROM openings WHERE id=?').get(id);
    must(entry,'没有找到这个开局包');
    return JSON.parse(entry.data);
  }
  exportSettings(c,current=false){
    this.#guard(c);
    const id=c.branch,pack=this.#pack(id,current);
    const rows=current?this.#currentFields(id):this.#sql('SELECT * FROM history WHERE save=? AND n=0 ORDER BY pos').all(id);
    return exportSettings(pack,rows,{current});
  }
  // A director book is a timeline event. Forks before the change use the old
  // rules, while identities, public facts and the opening export remain frozen.
  worldId(id,cut=Infinity){
    if(Number.isFinite(cut))return this.#sql("SELECT body FROM history WHERE save=? AND owner='@director' AND slot='@lore' AND n<=? ORDER BY n DESC LIMIT 1").get(id,cut)?.body;
    return this.#sql("SELECT e.body FROM heads h JOIN events e ON e.save=h.origin AND e.key=h.key WHERE h.save=? AND h.owner='@director' AND h.slot='@lore'").get(id)?.body;
  }
  updateWorld(c,book){
    return this.#transition(c,()=>{
      const base=this.#pack(c.branch,false).opening;
      const next=this.readOpening(book);
      const roster=o=>JSON.stringify(o.characters.map(x=>x.name).sort());
      must(base&&base.storyId===next.storyId&&base.title===next.title&&roster(base)===roster(next),'仅可更新同一故事中同名、人物名单相同的世界书');
      must(next.world.some(w=>w.scope==='director'),'该版本没有导演条目');
      const dest=this.#edition(c,c.tip,'world');
      this.#write(dest,{expected:c.tip,request:randomUUID(),source:'import',events:[
        {key:randomUUID(),kind:'plan',owner:'@director',slot:'@lore',body:book}
      ]});
      return this.#select(c.root,dest);
    });
  }
  // Library records are immutable. Only a versioned list of references and
  // actor IDs belongs to a playthrough. Replacing a book never rewrites a save.
  worldbooks(){
    return this.#sql("SELECT id,title,count FROM story_worldbooks ORDER BY rowid DESC").all().map(b=>{
      const summary=this.#bookSummaries.get(b.id);
      if(summary)return {...summary};
      const {world}=this.readWorldbook(b.id);
      const restricted=world.every(w=>!w.performers?.includes('*'));
      const result=restricted?{...b,eligible:[...new Set(world.flatMap(w=>w.performers??[]))]}:b;
      this.#bookSummaries.set(b.id,result);
      return {...result};
    });
  }
  saveWorldbook(input){
    must(input?.format==='dsh-story/worldbook-v1'&&Array.isArray(input.world)&&input.world.length,'请选择独立世界书');
    const names=new Set();
    for(const w of input.world){
      must(w&&(!w.scope||w.scope==='director')&&(!w.performers||Array.isArray(w.performers)),'独立世界书只接受导演条目');
      for(const name of w.performers??[])if(name!=='*')names.add(name);
    }
    // Validate the same fields and limits as a full opening without creating
    // characters in this story or persisting placeholder cards.
    const characters=Array.from(names,name=>({name,card:'关联范围'}));
    const {data:{title,world}}=prepareOpening({format:'dsh-story/opening-v1',title:input.title,characters,world:input.world});
    const data=JSON.stringify({format:input.format,title,world}),id=digest(data);
    const r=this.#sql('INSERT OR IGNORE INTO story_worldbooks VALUES(?,?,?,?)').run(id,title,world.length,data);
    return {id,title,count:world.length,added:r.changes===1};
  }
  readWorldbook(id){
    must(typeof id==='string'&&/^[0-9a-f]{64}$/.test(id),'世界书编号无效');
    const r=this.#sql('SELECT data FROM story_worldbooks WHERE id=?').get(id);
    must(r,'请重新选择世界书');
    return JSON.parse(r.data);
  }
  worldLinks(id,cut=Infinity){
    const q=Number.isFinite(cut)?
      this.#sql("SELECT body FROM history WHERE save=? AND owner='@director' AND slot='@shelf' AND n<=? ORDER BY n DESC LIMIT 1").get(id,cut):
      this.#sql("SELECT e.body FROM heads h JOIN events e ON e.save=h.origin AND e.key=h.key WHERE h.save=? AND h.owner='@director' AND h.slot='@shelf'").get(id);
    return q?JSON.parse(q.body):[];
  }
  setWorldLinks(c,selection){
    return this.#transition(c,()=>{
      must(Array.isArray(selection)&&selection.length<=24,'同时启用的独立世界书最多 24 本');
      const used=new Set(),links=[],aliases=this.roleNames(c.branch),titles=new Set(),existing=new Set(this.worldLinks(c.branch).map(x=>x.id));
      let bytes=0;
      const names=new Map(this.snapshot(c.branch).actors.map(a=>[a.id,a.name]));
      for(const row of selection){
        must(row&&!used.has(row.id)&&Array.isArray(row.actors)&&row.actors.every(x=>names.has(x)),'关联角色已变化或有重复的书');
        const source=this.readWorldbook(row.id);
        const prior=titles.has(source.title);
        must(!prior||existing.has(row.id)&&links.filter(l=>this.readWorldbook(l.id).title===source.title).every(l=>existing.has(l.id)),'已有同名世界书，请先取消旧版或替换关联');
        titles.add(source.title);
        bytes+=Buffer.byteLength(JSON.stringify(source));
        must(bytes<=4*1024*1024,'独立世界书合计超过 4 MiB');
        must(row.actors.every(id=>source.world.some(w=>w.performers?.includes('*')||w.performers?.includes(names.get(id))||aliases.some(a=>a.id===id&&w.performers?.includes(a.name)))),'条目范围不含所选角色');
        used.add(row.id);
        links.push({id:row.id,actors:[...new Set(row.actors)].sort()});
      }
      if(JSON.stringify(this.worldLinks(c.branch))===JSON.stringify(links))return c;
      const dest=this.#edition(c,c.tip,'world');
      this.#write(dest,{expected:c.tip,request:randomUUID(),source:'import',events:[
        {key:randomUUID(),kind:'plan',owner:'@director',slot:'@shelf',body:JSON.stringify(links)}
      ]});
      const entries=this.activeWorld(dest);
      must(entries.length<=1000&&Buffer.byteLength(JSON.stringify(entries,null,2))<=4*1024*1024,'合并后条目超过 1000 条或 4 MiB，请减少启用的书');
      return this.#select(c.root,dest);
    });
  }
  #overlay(id,cut,base,cast,mapNames=w=>w){
    const links=this.worldLinks(id,cut);
    if(!links.length)return [];
    const actors=cast??(Number.isFinite(cut)?this.#snapshotAt(id,cut):this.snapshot(id)).actors;
    const names=new Map(actors.map(a=>[a.id,a.name]));
    const signature=w=>JSON.stringify({...w,performers:w.performers?.slice().sort()});
    const seen=new Set(base.map(signature)),extra=[];
    for(const link of links){
      const book=this.readWorldbook(link.id);
      const selected=link.actors.map(a=>names.get(a)).filter(Boolean);
      for(const source of book.world){
        const {performers,temperament,...entry}=mapNames({...source});
        const to=selected.filter(n=>performers?.includes('*')||performers?.includes(n));
        // A missing performers field is director-only (see lore in openings).
        // Explicit names narrow the book audience, never widen it.
        if(to.length){
          if(temperament)entry.temperament=temperament;
          entry.performers=to;
        }
        const key=signature(entry);
        if(seen.has(key))continue;
        seen.add(key);
        extra.push({...entry,sourceBook:link.id});
      }
    }
    return extra;
  }
  activeWorld(id,cast){const pack=this.#pack(id,true,Infinity,cast);return [...pack.opening?.world??[],...pack.supplements??[]]}
  phaseState(id,world=this.activeWorld(id),cut=Number.MAX_SAFE_INTEGER,replies){
    const rows=this.#sql("SELECT n,slot,body FROM history WHERE save=? AND owner='@director' AND slot GLOB '@step.*' AND n<=? ORDER BY n,pos").all(id,cut);
    const marks=new Map(rows.map(r=>[r.slot.slice(6),r]));
    const witnesses=recoverPhases(q=>this.#sql(q),id,cut,world,marks,replies);
    const recovered=new Set(witnesses.keys());
    for(const [name,{n,body}] of marks){
      if(body==='0')continue;
      const seen=body.startsWith('[')?JSON.parse(body):[];
      // Editing away a witnessed action changes only that person's access,
      // not the player's permanent milestone or another observer's memory.
      const changed=seen.length?this.#sql(`SELECT h.owner FROM history h JOIN memory_map m
        ON m.branch=h.save AND m.actor=h.owner AND m.key=h.key JOIN memory_changes c ON c.id=m.change_id
        WHERE h.save=? AND h.n=? AND h.kind='action' AND h.key GLOB 'heard-*'
          AND m.at_n<=? AND c.body IS NOT h.body`).all(id,n,cut):[];
      witnesses.set(name,seen.filter(actor=>!changed.some(r=>r.owner===actor)));
    }
    return {done:new Set(witnesses.keys()),witnesses,recovered};
  }
  milestones(id,cut=Infinity){
    if(!Number.isFinite(cut))return this.phaseState(id).done;
    const pack=this.#pack(id,true,cut);
    return this.phaseState(id,[...pack.opening?.world??[],...pack.supplements??[]],cut).done;
  }
  witnesses(id){return this.phaseState(id).witnesses}
  progress(id,world=this.activeWorld(id)){
    const names=new Set(world.filter(w=>w.enabled&&(w.until||w.after)).map(w=>w.until||w.after));
    const {done,recovered}=this.phaseState(id,world);
    return [...names].map(name=>({name,done:done.has(name),...recovered.has(name)?{recovered:true}:{}}));
  }
  setMilestone(c,name,done){
    return this.#transition(c,()=>{
      const row=this.progress(c.branch).find(m=>m.name===name);
      must(row&&typeof done==='boolean','该进度在当前分支不可用');
      if(done===row.done)return c;
      const dest=this.#edition(c,c.tip,'world');
      this.#write(dest,{expected:c.tip,request:randomUUID(),source:'import',events:[
        {key:randomUUID(),kind:'plan',owner:'@director',slot:'@step.'+name,body:done?'1':'0'}
      ]});
      return this.#select(c.root,dest);
    });
  }
  #pack(id,current=true,cut=Infinity,cast){
    const pack=JSON.parse(this.#sql('SELECT data FROM packs WHERE id=?').get(this.info(id).pack).data);
    const ref=current&&pack.opening&&this.worldId(id,cut);
    if(ref)pack.opening.world=[...pack.opening.world.filter(w=>w.scope==='public'),
      ...this.readOpening(ref).world.filter(w=>w.scope==='director')];
    if(current){
      const at=Number.isFinite(cut)?cut:Number.MAX_SAFE_INTEGER;
      const changed=this.#sql("SELECT n,owner,slot,body,kind FROM history WHERE save=? AND (slot='@role' OR slot GLOB '@entry.*' OR (owner='@world' AND slot GLOB 'manual.world.*')) AND n<=? ORDER BY n,pos").all(id,at);
      const aliases=new Map(),roles=new Map(),hidden=new Set(),rules=new Map();
      for(const e of changed){
        if(e.slot==='@role'){
          const name=e.body.split('\n')[0];aliases.set(name,e.owner);roles.set(e.owner,e.kind==='clear'?'':name);
        }else if(e.owner==='@world'){
          if(e.kind==='clear')hidden.add(e.slot);else hidden.delete(e.slot);
        }else rules.set(e.slot,JSON.parse(e.body));
      }
      const rename=name=>aliases.has(name)?roles.get(aliases.get(name)):name;
      const mapNames=w=>{
        if(w.subject)w.subject=rename(w.subject)||w.subject;
        if(w.performers){
          w.performers=w.performers.map(rename).filter(Boolean);
          if(!w.performers.length){delete w.temperament;delete w.performers}
        }
        return w;
      };
      if(pack.opening){
        const prefix='@entry.'+(this.worldId(id,cut)||'seed')+'.';
        let i=0;
        pack.opening.world=pack.opening.world.filter(w=>w.scope!=='public'||!hidden.has('manual.world.'+w.title))
          .map(w=>mapNames(w.scope==='director'?{...w,...rules.get(prefix+i++)}:w));
      }
      pack.supplements=this.#overlay(id,cut,pack.opening?.world??[],cast,mapNames);
    }
    return pack;
  }
  backupTo(file){return backup(this.#db,file)}
  // Director inspection, never included wholesale in a model request.
  #snapshotAt(id,cut){
    if(this.info(id).tip===cut)return this.snapshot(id);
    this.#db.exec("SAVEPOINT cast_preview");
    try{
      const temp=randomUUID();
      this.#fork(id,temp,cut);
      return this.snapshot(temp);
    }finally{this.#db.exec("ROLLBACK TO cast_preview; RELEASE cast_preview")}
  }
  #currentFields(id){
    // Observations are personal. Editing one's recollection of a shared fact
    // does not rename a relationship or change the world for the whole cast.
    return this.#sql(`SELECT e.n,e.kind,CASE WHEN ${sceneOnly('e.save')} THEN '@director' ELSE e.owner END AS owner,e.slot,e.key,coalesce(d.body,e.body) AS body
      FROM heads c JOIN events e ON e.save=c.origin AND e.key=c.key
      LEFT JOIN memory_latest d ON d.branch=c.save AND d.actor=c.owner AND d.key=c.key AND e.kind='observation'
      WHERE c.save=? AND (d.id IS NULL OR d.body IS NOT NULL) AND e.kind<>'clear' ORDER BY e.n,e.pos`).all(id);
  }
  snapshot(id,{withCards=false}={}){
    const {pack}=this.info(id);
    const data=JSON.parse(this.#sql("SELECT data FROM packs WHERE id=?").get(pack).data);
    const rows=this.#currentFields(id);
    const roles=rows.filter(r=>r.kind==='role');
    const actors=roles.map(r=>({
      id:r.owner,name:data.seed?.actors?.find(a=>a.id===r.owner)?.name??r.body.split("\n")[0]
    }));
    return {mode:data.mode,actors,fields:rows.filter(r=>r.kind!=='role'&&r.kind!=='plan'),
      ...withCards?{cards:new Map(roles.map(r=>[r.owner,r.body]))}:{}};
  }
  // Story mode owns its head. A persisted revision prevents late replies and A→B→A races.
  openStory(root){
    return this.#atomic(()=>{
      this.info(root);
      must(!this.#sql("SELECT 1 FROM editions WHERE branch=? AND root<>?").get(root,root),"use the original story root");
      this.#sql("INSERT OR IGNORE INTO bookshelf VALUES(?,?,0)").run(root,root);
      this.#sql("INSERT OR IGNORE INTO editions VALUES(?,?,NULL,0,'original')").run(root,root);
      return this.cursor(root);
    });
  }
  cursor(root){
    const row=this.#sql("SELECT root,branch,rev,tip FROM bookshelf JOIN saves ON saves.id=bookshelf.branch WHERE root=?").get(root);
    must(row,"story not open");return {...row};
  }
  versions(root,removed=false){
    return this.#sql(`SELECT e.branch,parent,cut,action,tip,coalesce(title,'') AS title,coalesce(deleted,0) AS deleted,
      row_number() OVER (ORDER BY e.rowid) AS number FROM editions e JOIN saves ON saves.id=e.branch
      LEFT JOIN story_branch_info b ON b.branch=e.branch WHERE root=? ORDER BY e.rowid`).all(root).filter(v=>!!v.deleted===removed);
  }
  #guard(c){
    const now=this.cursor(c.root);
    must(now.rev===c.rev && now.branch===c.branch && now.tip===c.tip,"stale story version");
  }
  #select(root,id){
    must(this.#sql("SELECT 1 FROM editions LEFT JOIN story_branch_info USING(branch) WHERE root=? AND branch=? AND coalesce(deleted,0)=0").get(root,id),"unrelated version");
    this.#sql("UPDATE bookshelf SET branch=?,rev=rev+1 WHERE root=?").run(id,root);
    return this.cursor(root);
  }
  #stop(root){
    this.#running.get(root)?.abort();
    this.#running.delete(root);
  }
  #transition(c,fn){
    const next=this.#atomic(()=>{this.#guard(c);return fn()});
    this.#stop(c.root);return next;
  }
  switchTo(c,id){
    return this.#transition(c,()=>this.#select(c.root,id));
  }
  // Record inverses as new heads, never mutate evidence or rebuild the other branches.
  editSetting(c,p,player){
    return this.#transition(c,()=>{
      const {actors,fields}=this.snapshot(c.branch),events=[];
      const actor=actors.find(a=>a.id===p.actor);
      const put=(owner,kind,slot,body)=>events.push({key:randomUUID(),owner,kind,slot,body});
      const retire=r=>put(r.owner,'clear',r.slot,'-');
      const text=(x,n)=>{must(typeof x==='string'&&x.trim()&&x.trim().length<=n,'内容不能为空，最多 '+n+' 字');return x.trim()};
      const unique=(r,slot)=>must(!fields.some(f=>f.owner===r.owner&&f.slot===slot&&f.key!==r.key),'已有同名条目，请直接编辑原条目');
      const incoming=(r,id)=>r.kind==='relationship'&&r.slot==='tie.'+id||r.kind==='address'&&JSON.parse(r.body).target===id;
      if(p.type==='role'){
        must(actor,'未找到角色');
        const id=actor.id,base=this.#sql("SELECT body FROM history WHERE save=? AND owner=? AND kind='role' ORDER BY n LIMIT 1").get(c.branch,id);
        if(p.remove){
          must(id!==player,'请先更换玩家身份');
          for(const r of fields)if(r.owner===id||incoming(r,id))retire(r);
          const links=this.worldLinks(c.branch);
          if(links.some(l=>l.actors.includes(id)))put('@director','plan','@shelf',JSON.stringify(links.map(l=>({...l,actors:l.actors.filter(a=>a!==id)}))));
          const contacts=this.contacts(c.branch);
          if(contacts?.includes(id))put('@director','plan','@contacts',JSON.stringify(contacts.filter(a=>a!==id)));
          put(id,'clear','@role',this.roleCard(c.branch,id));
        }else{
          const name=p.reset?base.body.split('\n')[0]:text(p.name,40);
          must(!/[\r\n]/.test(name)&&!this.roleNames(c.branch).some(r=>r.id!==id&&r.name===name),'姓名已被其他角色使用');
          const body=p.reset?base.body:name+'\n'+text(p.text,32000);
          if(name!==actor.name)for(const r of fields){
            if(r.kind==='relationship'&&incoming(r,id)&&r.body.startsWith(actor.name+'是我的'))
              put(r.owner,r.kind,r.slot,name+r.body.slice(actor.name.length));
          }
          put(id,'role','@role',body);
        }
      }else if(p.type==='rule'){
        const rules=this.#pack(c.branch).opening?.world??[],r=rules[p.index];
        must(r?.scope==='director'&&r.title===p.title,'请重新选择导演条目');
        const slot='@entry.'+(this.worldId(c.branch)||'seed')+'.'+rules.slice(0,p.index).filter(w=>w.scope==='director').length;
        put('@director','plan',slot,p.reset?'null':JSON.stringify(p.remove?{enabled:false}:{text:text(p.text,50000),enabled:p.enabled!==false}));
      }else{
        const r=fields.find(f=>f.key===p.key);
        must(r&&['address','profile','world','relationship','observation'].includes(r.kind),'条目已变化');
        must(r.kind!=='observation'||r.slot.startsWith('manual.observation.'),'请在记忆页修改');
        if(p.reset){
          const seed=this.#sql('SELECT kind,body FROM history WHERE save=? AND n=0 AND owner=? AND slot=?').get(c.branch,r.owner,r.slot);
          if(seed){
            const event={...seed,key:randomUUID(),owner:r.owner,slot:r.slot};
            if(r.kind==='relationship'){
              const target=actors.find(a=>a.id===r.slot.slice(4));
              if(target)event.body=target.name+'是我的'+seed.body.split('是我的').slice(1).join('是我的');
            }
            events.push(event);
          }else retire(r);
        }else if(p.remove)retire(r);
        else if(r.kind==='address'){
          const old=JSON.parse(r.body),scene=text(p.scene,48);
          const slot=addressSlot({target:old.target,scene,use:p.use});
          unique(r,slot);
          if(slot!==r.slot)retire(r);
          must(Array.isArray(p.forms)&&p.forms.length,'请保留至少一个称呼，或移除整组');
          const forms=p.forms.map(x=>({name:text(x.name,32),when:text(x.when,80),...x.if?{if:x.if}:{}}));
          put(r.owner,'address',slot,JSON.stringify({target:old.target,scene,use:p.use,forms,basis:'player',reason:'手动修改'}));
        }else if(r.kind==='relationship'){
          const target=actors.find(a=>a.id===r.slot.slice(4));
          must(target,'关系对象已离场');
          put(r.owner,r.kind,r.slot,target.name+'是我的'+text(p.text,240));
        }else{
          const manual='manual.'+r.kind+'.';
          const slot=r.slot.startsWith(manual)?manual+text(p.title, r.kind==='world'?160:46):r.slot;
          unique(r,slot);
          if(slot!==r.slot)retire(r);
          put(r.owner,r.kind,slot,text(p.text,r.kind==='world'?50000:r.kind==='observation'?4000:1800));
        }
      }
      const dest=this.#edition(c,c.tip,'settings');
      this.#write(dest,{expected:c.tip,request:randomUUID(),source:'import',events},true);
      return this.#select(c.root,dest);
    });
  }
  roleNames(id,cut=Number.MAX_SAFE_INTEGER){
    return this.#sql("SELECT owner AS id,body FROM history WHERE save=? AND kind='role' AND n<=? ORDER BY n").all(id,cut).map(r=>({id:r.id,name:r.body.split('\n')[0]}));
  }
  changePath(c,op,{branch,title='',cut}){
    return this.#transition(c,()=>{
      must(typeof title==='string'&&title.trim().length<=60&&!/[\r\n]/.test(title),'分支名最多 60 字');
      if(op==='forkPath'){
        branch=this.#edition(c,cut,'fork');
        if(cut===0)this.#sql('DELETE FROM memory_map WHERE branch=?').run(branch);
        this.#sql('INSERT INTO story_branch_info(branch,title) VALUES(?,?)').run(branch,title.trim());
        return this.#select(c.root,branch);
      }
      const restore=op==='restorePath',remove=op==='deletePath';
      const versions=this.versions(c.root,restore),v=versions.find(x=>x.branch===branch);
      must(v&&(restore||remove||op==='renamePath'),'分支不存在或已变化');
      let next=restore?branch:c.branch;
      if(remove&&c.branch===branch){
        must(versions.length>1,'至少保留一个分支');
        const all=[...versions,...this.versions(c.root,true)];
        const parents=new Map(all.map(x=>[x.branch,x.parent]));
        const available=new Set(versions.map(x=>x.branch));
        let parent=v.parent;
        while(parent&&!available.has(parent))parent=parents.get(parent);
        if(!parent){
          // If every ancestor is hidden, prefer the closest surviving
          // descendant before picking a sibling or another unrelated path.
          const children=new Map();
          for(const e of all){
            if(!children.has(e.parent))children.set(e.parent,[]);
            children.get(e.parent).push(e.branch);
          }
          const queue=[branch];
          for(const id of queue){
            if(id!==branch&&available.has(id)){parent=id;break}
            for(const child of children.get(id)??[])queue.push(child);
          }
        }
        next=parent??versions.find(x=>x.branch!==branch&&x.parent===v.parent)?.branch??versions.find(x=>x.branch!==branch).branch;
      }
      // Only hide this endpoint. Descendants may still depend on its events.
      this.#sql('INSERT OR REPLACE INTO story_branch_info VALUES(?,?,?)').run(branch,op==='renamePath'?title.trim():v.title,Number(remove));
      return this.#select(c.root,next);
    });
  }
  #edition(c,cut,action){
    const dest=randomUUID();
    this.#fork(c.branch,dest,cut);
    this.#sql("INSERT INTO editions VALUES(?,?,?,?,?)").run(c.root,dest,c.branch,cut,action);
    return dest;
  }
  rewind(c,cut){
    // Inclusive cut, zero means seed. UI can use message.n - 1 to edit a player line.
    return this.#transition(c,()=>{
      const id=this.#edition(c,cut,"rewind");
      if(cut===0)this.#sql('DELETE FROM memory_map WHERE branch=?').run(id);
      return this.#select(c.root,id);
    });
  }
  transcript(c,lo=0,hi=c.tip,only=null){
    this.#guard(c);
    return this.#sql(`SELECT t.n,t.kind,t.body,t.key,e.owner AS actor,json_extract(c.options,'$.parts') AS parts FROM history t
      LEFT JOIN cue c ON t.origin=c.save AND t.n=c.n
      LEFT JOIN events e ON t.kind='reply' AND e.save=t.origin AND e.n=t.n AND e.pos=1 AND e.kind IN ('speech','action','thought')
      WHERE t.save=? AND ${only?'t.n IN (SELECT value FROM json_each(?))':'t.n BETWEEN ? AND ?'} AND t.owner='@director' AND t.kind IN ('input','reply','scene','direction') ORDER BY t.n,t.pos`).all(c.branch,...only?[JSON.stringify(only)]:[lo,hi]).map(r=>({...r,parts:r.parts?JSON.parse(r.parts):null}));
  }
  // Rebuild one immutable round. The client can change text, never ownership,
  // witness lists, links, private thoughts, casting or recorded state updates.
  reviseRound(c,r,edits){
    must(Array.isArray(edits)&&edits.length>0&&edits.length<=256,'请选择要修改的段落');
    const pending=new Map();
    for(const e of edits){
      must(Number.isSafeInteger(e?.n)&&Number.isSafeInteger(e.i)&&(e.remove===true||typeof e.text==='string'&&e.text.trim()&&e.text.length<=2000),'每段请输入 1 至 2000 字');
      pending.set(e.n+':'+e.i,e.remove===true?null:e.text.trim());
    }
    const lines=this.transcript(c,r.beforeN+1,r.afterN);
    must(lines.length===r.afterN-r.beforeN&&['input','direction'].includes(lines[0]?.kind)&&
      lines[1]?.kind==='scene'&&lines.slice(2).every(x=>x.kind==='reply'),'不支持改写这轮旧记录');
    const round=lines.map(({n,kind,parts,actor})=>{
      let events=this.#sql('SELECT key,owner,kind,slot,body,links FROM history WHERE save=? AND n=? ORDER BY pos').all(c.branch,n);
      for(const e of events)e.links=JSON.parse(e.links);
      // A changed scene can invalidate a sender's reason for writing. Retain
      // the player's words and earlier deliveries, not the old AI exchange.
      const drop=new Set(events.filter(e=>e.key.startsWith('mail-')&&JSON.parse(e.body).from!=='@player').map(e=>e.key.slice(5)));
      if(drop.size)events=events.filter(e=>!drop.has(e.key.replace(/^(mail|seen|inbox|outbox)-/,'')));
      const take=i=>{const key=n+':'+i,text=pending.get(key);pending.delete(key);return text};
      if(kind==='scene'){
        const text=take(0);
        must(text!==null,'本轮场景不可删除，请编辑场景内容');
        if(text)for(const e of events)if(e.kind==='scene'||e.slot==='@scene')e.body=text;
      }
      const player=this.#sql(`SELECT json_extract(c.options,'$.player') AS player FROM history h
        JOIN cue c ON c.save=h.origin AND c.n=h.n WHERE h.save=? AND h.n=? AND h.pos=0`).get(c.branch,n)?.player;
      if(kind!=='reply')return {events,source:kind==='input'?'player':'director',player};
      must(parts&&actor,'本轮缺少角色记录');
      const audience=new Set(),kept=[],remaining=[events[0]];
      let pos=1;
      for(const [i,p] of parts.entries()){
        const text=p.type==='thought'?undefined:take(i);
        if(text&&text!==p.text){p.text=text;delete p.mood;delete p.delivery;delete p.space}
        must(events[pos]?.owner===actor&&events[pos].kind===eventType[p.type],'角色记录不完整');
        if(text!==null){
          kept.push(p);remaining.push({...events[pos],body:p.text});
        }
        pos++;
        while(events[pos]?.key.startsWith('heard-')){
          if(text!==null){
            audience.add(events[pos].owner);
            remaining.push({...events[pos],body:p.text});
          }
          pos++;
        }
      }
      must(pos===events.length,'听众记录不完整');
      if(!kept.length)return null;
      remaining[0].body=kept.map(p=>p.text).join('\n');
      return {source:'dialogue',events:remaining,player,parts:validateParts(kept),audience:[...audience],name:this.roleCard(c.branch,actor).split('\n')[0]};
    }).filter(Boolean);
    must(pending.size===0,'只能修改当前轮的公开正文');
    return round;
  }
  say(c,{text,hearers=[],events=[],request=randomUUID(),kind="input",versioned=false}){
    must(["input","direction","scene"].includes(kind),"invalid speaker");
    // An empty audience means a director-only input.
    return this.#transition(c,()=>{
      const heard=[...new Set(hearers)].map((owner,i)=>{
        must(this.#isRole(c.branch,owner),"invalid witness");
        return {owner,kind:"speech",body:text,key:"heard-"+request+"-"+i};
      });
      const dest=versioned?this.#edition(c,c.tip,'settings'):c.branch;
      this.#write(dest,{expected:c.tip,request,source:kind==="input"?"player":"director",events:[
        {owner:"@director",kind,body:text,key:kind+"-"+request},...heard,...events]});
      return this.#select(c.root,dest);
    });
  }
  async direct(c,{replace,generate}){
    const reroll=replace!==undefined;
    const cut=reroll?replace-1:c.tip;
    const {story,ticket}=this.#atomic(()=>{
      this.#guard(c);
      must(cut>0&&Number.isSafeInteger(cut),"need input");
      if(reroll)must(this.transcript(c).some(x=>x.n===replace&&x.kind==="scene"),"bad scene");
      const story=this.directorContext(c,cut);
      return {story,ticket:this.#select(c.root,c.branch)};
    });
    this.#stop(c.root);
    const controller=new AbortController();
    this.#running.set(c.root,controller);
    try{
      const {scene,cast,created}=await generate(story,controller.signal);
      controller.signal.throwIfAborted();
      return this.#atomic(()=>{
        this.#guard(ticket);
        const dest=reroll?this.#edition(ticket,cut,"regenerate"):ticket.branch;
        const names=new Map(this.snapshot(dest).actors.map(a=>[a.name,a.id]));
        for(const e of created)names.set(e.body.split("\n")[0],e.owner);
        const actors=cast.map(name=>names.get(name));
        const key=randomUUID();
        const events=[{key,kind:'scene',owner:'@director',body:scene},...created,
          {key:key+'-cast',kind:'plan',owner:'@director',slot:'onstage',body:JSON.stringify(actors)},
          ...actors.map((owner,i)=>({key:key+'-'+i,kind:'observation',slot:'@scene',owner,body:scene}))];
        this.#write(dest,{expected:cut,request:key,source:"director",events});
        return {cursor:this.#select(c.root,dest),actors};
      });
    }finally{
      if(this.#running.get(c.root)===controller)this.#running.delete(c.root);
    }
  }
  recentPerformance(c,actor,extended=false){
    if(!this.#isRole(c.branch,actor))return [];
    // A short window in the selected version, after per-actor edits/deletions.
    return this.#sql(`${effective} SELECT n,pos,key,kind,slot,body FROM effective
      WHERE owner=? AND n BETWEEN ? AND ? AND (kind IN ('speech','action') OR slot='@scene')
      ORDER BY n DESC,pos DESC LIMIT ?`).all(actor,c.branch,actor,actor,Math.max(1,c.tip-(extended?95:16)),c.tip,extended?384:72).reverse();
  }
  // A branch's player address book is a timeline setting, never an actor
  // memory. Forks and temporary replay cursors inherit it at the chosen cut.
  // null keeps unrestricted contact for older stories. [] allows no one.
  contacts(id,player=''){
    const row=this.#sql("SELECT e.body FROM heads h JOIN events e ON e.save=h.origin AND e.key=h.key WHERE h.save=? AND h.owner='@director' AND h.slot='@contacts'").get(id);
    const contacts=row?JSON.parse(row.body):null;
    return contacts===null?null:contacts.filter(actor=>actor!==player);
  }
  setContacts(c,selection,player){
    return this.#transition(c,()=>{
      let contacts=null;
      if(selection!==null){
        const actors=new Set(this.snapshot(c.branch).actors.map(a=>a.id));
        actors.delete(player);
        must(Array.isArray(selection)&&selection.length<=actors.size&&selection.every(a=>actors.has(a))
          &&new Set(selection).size===selection.length,'请选择当前分支中有效且不重复的联系人');
        contacts=selection.slice().sort();
      }
      const body=JSON.stringify(contacts);
      if(body===JSON.stringify(this.contacts(c.branch)))return c;
      const dest=this.#edition(c,c.tip,'settings');
      this.#write(dest,{expected:c.tip,request:randomUUID(),source:'import',events:[
        {key:randomUUID(),kind:'plan',owner:'@director',slot:'@contacts',body}
      ]});
      return this.#select(c.root,dest);
    });
  }
  mail(c,filter){
    this.#guard(c);
    return envelopes(q=>this.#sql(q),c,filter);
  }
  mailPeers(c){
    this.#guard(c);
    // Envelopes in transit to the player are absent even from the peer list.
    // Return aggregates only, never a preview of the latest unread message.
    return this.#sql(`WITH player AS MATERIALIZED (
      SELECT json_extract(m.body,'$.from') sender,json_extract(m.body,'$.to') recipient,
        CASE WHEN json_extract(m.body,'$.delayed') AND json_extract(m.body,'$.to')='@player'
          THEN (SELECT n FROM history d WHERE d.save=m.save AND d.key='drop-'||substr(m.key,6) AND d.owner='@director')
          ELSE m.n END delivered,
        EXISTS(SELECT 1 FROM history d WHERE d.save=m.save AND d.key='seen-'||substr(m.key,6) AND d.owner='@director') opened
      FROM history m WHERE m.save=? AND m.owner='@director' AND m.kind='plan' AND m.key GLOB 'mail-*'
        AND (json_extract(m.body,'$.from')='@player' OR json_extract(m.body,'$.to')='@player')
    ) SELECT CASE WHEN sender='@player' THEN recipient ELSE sender END peer,
      SUM(recipient='@player' AND NOT opened) AS count FROM player WHERE delivered IS NOT NULL
      GROUP BY peer ORDER BY MAX(delivered) DESC,peer`).all(c.branch);
  }
  mailSource(c,id){
    this.#guard(c);
    must(valid(id),'请选择消息');
    const envelope=key=>this.#sql(`SELECT body,n FROM history WHERE save=? AND owner='@director'
      AND kind='plan' AND key=?`).get(c.branch,'mail-'+key);
    const raw=envelope(id);
    must(raw,'本分支没有这条消息');
    const item=JSON.parse(raw.body),rows=[];
    const actor=item.from==='@player'?item.player:item.from;
    if(item.replyTo){
      const original=envelope(item.replyTo);
      if(original){
        const first=JSON.parse(original.body);
        const playerMail=first.from==='@player'||first.to==='@player';
        if(first.from===item.to&&first.to===item.from&&original.n<=raw.n&&(!playerMail||first.player===item.player))
          rows.push({label:'回复的原信 · '+first.sender,text:first.text,n:original.n});
      }
    }
    if(actor){
      const personal=key=>this.#sql(`${effective} SELECT n,kind,slot,body,edit FROM effective
        WHERE owner=? AND key=?`).get(actor,c.branch,actor,actor,key);
      // A dispatch remains on this branch even if its sender later forgets it.
      // Read only its link, then check the effective source text separately.
      const copy=this.#sql('SELECT links FROM history WHERE save=? AND owner=? AND key=?')
        .get(c.branch,actor,'outbox-'+id);
      const origin=copy&&JSON.parse(copy.links)[0];
      if(origin){
        const record=personal(origin);
        if(record&&record.n<raw.n&&(item.pledgeHash?digest(record.body)===item.pledgeHash:!record.edit))rows.push({label:'发信人当时的约定',text:record.body,n:record.n});
        else rows.push({label:'约定来源',text:'当前分支已无法核对这条记忆。'});
      }
      if(item.witness){
        const record=personal(item.witness.key);
        if(record&&digest(record.body)===item.witness.hash){
          const label=record.slot==='@scene'?'现场见闻':record.kind==='action'?'亲历动作':'现场发言';
          rows.push({label,text:record.body,n:record.n});
        }else rows.push({label:'现场依据',text:'原记录已编辑或删除，无法核对。'});
      }
    }
    return rows;
  }
  openMail(c,id){
    return this.#transition(c,()=>{
      must(valid(id),'请选择消息');
      const row=envelopes(q=>this.#sql(q),c,{director:true,id,limit:1})[0];
      must(row?.to==='@player'&&row.status==='已送达','当前分支没有这条未读消息');
      if(row.player&&!this.#isRole(c.branch,row.player))row.player='';
      this.#write(c.branch,{expected:c.tip,request:randomUUID(),source:'director',events:receipt(row)});
      return this.#select(c.root,c.branch);
    });
  }
  lastPresent(id){
    const row=this.#sql("SELECT e.body FROM heads h JOIN events e ON e.save=h.origin AND e.key=h.key WHERE h.save=? AND h.owner='@director' AND h.slot='present'").get(id);
    return row?JSON.parse(row.body):this.lastCast(id);
  }
  // Optional cutaways are personal memories on the scene row. The history
  // view supplies the selected ancestors, memory_latest that branch's edits.
  away(c,{before=c.tip+1,from=1,actor='',limit=12}={}){
    this.#guard(c);
    return this.#sql(`SELECT e.n,e.owner AS actor,e.key,
      CASE WHEN d.id IS NULL THEN e.body ELSE d.body END AS text,
      e.key GLOB 'away-meet-*' AND d.id IS NULL AS meet,
      EXISTS(SELECT 1 FROM history seen WHERE seen.save=e.save AND seen.owner=e.owner
        AND seen.slot='@scene' AND seen.n>e.n) AS returned
      FROM history e LEFT JOIN memory_latest d ON d.branch=e.save AND d.actor=e.owner AND d.key=e.key
      WHERE e.save=? AND e.kind='observation' AND e.key GLOB 'away-*'
        AND e.n>=? AND e.n<? AND (?='' OR e.owner=?) AND (d.id IS NULL OR d.body IS NOT NULL)
      ORDER BY e.n DESC LIMIT ?`).all(c.branch,from,before,actor,actor,limit);
  }
  // A player's transcript is projected on the server. Even counts and
  // pagination boundaries come from public scenes, never from private events.
  viewpoints(c,{director=false,before=c.tip+1}={}){
    this.#guard(c);
    must(Number.isSafeInteger(before)&&before>0&&before<=c.tip+1,'请刷新场景');
    const ns=this.#sql("SELECT n FROM history WHERE save=? AND owner='@director' AND kind='scene' AND n<? ORDER BY n DESC LIMIT 13").all(c.branch,before);
    const more=ns.length>12;
    const first=ns[Math.min(11,ns.length-1)]?.n;
    if(!first)return {rows:[],more:false,rev:c.rev};
    const byScene=new Map(),names=new Map(this.snapshot(c.branch).actors.map(a=>[a.id,a.name]));
    let current;
    for(const r of this.transcript(c,first,before-1)){
      if(r.kind==='scene'){
        current={n:r.n,scene:r.body,speakers:[]};
        byScene.set(r.n,current);
      }else if(current&&r.kind==='reply'){
        const parts=(r.parts||[]).filter(p=>p.type==='dialogue'||p.type==='action');
        const sample=parts.find(p=>p.type==='dialogue')||parts[0];
        if(sample)current.speakers.push({actor:r.actor,name:names.get(r.actor),type:sample.type,text:sample.text.slice(0,260)});
      }
    }
    if(director)for(const a of this.away(c,{before,from:first})){
      const row=byScene.get(a.n);
      if(row)row.away={...a,name:names.get(a.actor)};
    }
    return {rows:[...byScene.values()].reverse(),more,rev:c.rev};
  }
  // An actor's last observation may be from a much earlier scene.
  storyPins(id){
    const row=this.#sql("SELECT e.body FROM heads h JOIN events e ON e.save=h.origin AND e.key=h.key WHERE h.save=? AND h.owner='@director' AND h.slot='story-pins'").get(id);
    if(row)return JSON.parse(row.body);
    // Existing editions predate the bookmarks. The original encounter is
    // still useful without guessing which of its proposals are still open.
    const first=this.#sql("SELECT n FROM history WHERE save=? AND owner='@director' AND kind='scene' ORDER BY n LIMIT 1").get(id);
    return {origin:first?.n??0,settings:[],pending:[]};
  }
  storyTrail(c,pins,lines,names){
    const start=lines.at(0)?.[0]??c.tip+1;
    const refs=references(pins).filter(n=>n<start);
    const old=refs.length?this.transcript(c,1,c.tip,refs):[];
    const known=new Set(refs);
    const prior=this.transcript(c,Math.max(1,c.tip-44),start-1).filter(r=>!known.has(r.n));
    const earlier=excerpts([...old,...prior.slice(-20)]).sort(([a],[b])=>a-b)
      .map(([n,key,t])=>[n,names.get(key)||key,t]);
    // No actor's private revision should turn into common knowledge. When
    // accounts differ omit the original from the shared director prompt.
    const sources=[...earlier,...lines].map(([n])=>n);
    const views=this.#sql(`SELECT e.n,e.owner,max(d.id IS NOT NULL AND d.body IS NOT e.body) AS changed
      FROM history e LEFT JOIN memory_latest d ON d.branch=e.save AND d.actor=e.owner AND d.key=e.key
      WHERE e.save=? AND e.n IN (SELECT value FROM json_each(?)) AND
      (e.slot='@scene' OR (e.kind IN ('speech','action') AND (e.key LIKE 'said-%' OR e.key LIKE 'heard-%')))
      GROUP BY e.n,e.owner ORDER BY e.n,e.owner`).all(c.branch,JSON.stringify(sources));
    const changed=new Set(),audience=new Map();
    for(const {n,owner,changed:edited} of views){
      if(edited)changed.add(n);
      if(!audience.has(n))audience.set(n,[]);
      if(names.has(owner))audience.get(n).push(names.get(owner));
    }
    const visible=([n])=>!changed.has(n);
    const witnesses=[];
    for(const [n,who] of audience){
      if(changed.has(n))continue;
      const last=witnesses.at(-1);
      if(last&&last[1]+1===n&&JSON.stringify(last[2])===JSON.stringify(who))last[1]=n;
      else witnesses.push([n,n,who]);
    }
    return {motives:(pins.motives||[]).filter(n=>!changed.has(n)),pending:pins.pending.filter(n=>!changed.has(n)),earlier:earlier.filter(visible),lines:lines.filter(visible),witnesses};
  }
  lastFocus(id){
    return this.#sql("SELECT e.body FROM heads h JOIN events e ON e.save=h.origin AND e.key=h.key WHERE h.save=? AND h.owner='@director' AND h.slot='story-focus'").get(id)?.body;
  }
  lastBlocking(id,checkLegacy=false){
    // Read only the selected scene. A different path or a cancelled generation
    // must never supply a departure, even if it has the same turn number.
    const row=this.#sql(`SELECT e.n,a.body FROM heads h JOIN events e ON e.save=h.origin AND e.key=h.key
      LEFT JOIN events a ON a.save=e.save AND a.n=e.n AND a.owner='@director' AND a.slot='story-away'
      WHERE h.save=? AND h.owner='@director' AND h.slot='onstage'`).get(id);
    if(row?.body)return {away:JSON.parse(row.body)};
    if(!row||!checkLegacy)return {};
    const input=this.#sql("SELECT body FROM history WHERE save=? AND n=? AND owner='@director' AND kind='input' AND body LIKE '（%'").get(id,row.n-1);
    return {legacy:input?.body};
  }
  lastCast(id){
    const row=this.#sql("SELECT e.body FROM heads h JOIN events e ON e.save=h.origin AND e.key=h.key WHERE h.save=? AND h.owner='@director' AND h.slot='onstage'").get(id);
    return row?JSON.parse(row.body):[];
  }
  witnessed(id,actor,n,quote){
    if(!this.#isRole(id,actor))return;
    return this.#sql(`${effective} SELECT key FROM effective WHERE n=? AND owner=?
      AND kind IN ('speech','action') AND instr(body,?)>0`).get(actor,id,actor,n,actor,quote)?.key;
  }
  // A card uses its original identity, even if edited in this playthrough.
  // This key is local metadata only and is never put in an export or model request.
  cardKeys(branch){
    const cards=Object.create(null);
    const {pack}=this.info(branch);
    const opening=JSON.parse(this.#sql("SELECT data FROM packs WHERE id=?").get(pack).data).opening;
    for(const r of this.#sql("SELECT owner,body FROM history WHERE save=? AND slot='@role' AND kind='role' ORDER BY n,pos").all(branch))
      cards[r.owner]??=cardIdentity(opening?.storyId,r.body);
    if(opening){
      const family=opening.storyId??digest(JSON.stringify([opening.title,opening.characters.map(v=>v.name).sort()]));
      for(const key of ['@director','@narrator','@player'])cards[key]=key+':'+family;
    }
    return cards;
  }
  roleCard(id,actor){
    return this.#sql(`SELECT e.body FROM heads h JOIN events e ON e.save=h.origin AND e.key=h.key
      WHERE h.save=? AND h.owner=? AND h.slot='@role'`).get(id,actor)?.body??'';
  }
  directorContext(c,cut=c.tip,done){
    this.#guard(c);
    const {actors,fields}=this.#snapshotAt(c.branch,cut);
    // Long private conversations and read receipts must not push the last
    // public exchange out of the director's window.
    const recent=this.#sql("SELECT n FROM history WHERE save=? AND owner='@director' AND n<=? AND kind IN ('scene','input','reply') ORDER BY n DESC LIMIT 15")
      .all(c.branch,cut).map(r=>r.n);
    const lines=this.transcript(c,0,cut,recent).map(({n,kind,body,actor,parts})=>[n,actor?actors.find(r=>r.id===actor)?.name:kind,parts?parts.filter(p=>p.type!=="thought").map(({type,text})=>({type,text})):body.slice(-1000)]);
    const pack=this.#pack(c.branch,true,cut,actors);
    done??=this.phaseState(c.branch,[...pack.opening?.world??[],...pack.supplements??[]],cut).done;
    return {actors:actors.map(x=>x.name),lines,directorNotes:helpForDirector(pack,lines,{done}),privateWorld:fields.filter(f=>f.owner==='@director'&&f.kind==='world').slice(-12).map(f=>f.body.slice(0,500)),world:fields.filter(f=>f.owner==="@world").slice(-16).map(f=>(f.n>0&&f.slot?.startsWith("manual.world.")?f.slot.slice(13)+" · ":"")+f.body.slice(0,500))};
  }
  cancel(c){return this.switchTo(c,c.branch)}
  async reply(c,{actor,replace,hearers,options={},generate}){
    // Replay the prefix inside a savepoint. A failed draft leaves no branch or partial memory.
    const reroll=replace!==undefined;
    const cut=reroll?replace-1:c.tip;
    const {ticket,context}=this.#atomic(()=>{
      this.#guard(c);
      must(typeof generate==="function"&&Number.isInteger(cut)&&cut>=1,"missing input");
      if(reroll)must(this.#sql(`SELECT 1 FROM history t JOIN events e
        ON e.save=t.origin AND t.n=e.n AND e.pos=1 AND e.kind IN ('speech','action','thought')
        WHERE t.save=? AND t.n=? AND t.owner='@director' AND t.kind='reply' AND e.owner=?`).get(c.branch,replace,actor),"not a reply by this actor");
      if(reroll){
        const saved=this.#sql(`SELECT c.options FROM history t JOIN cue c ON c.save=t.origin AND c.n=t.n
            WHERE t.save=? AND t.n=? AND t.pos=0`).get(c.branch,replace);
        if(saved){
          const cue=JSON.parse(saved.options);
          options={...(cue.opts||cue),...options};
          if(hearers===undefined)hearers=cue.audience;
        }
      }
      if(reroll&&hearers===undefined){
        hearers=this.#sql(`SELECT e.owner FROM history e JOIN turns t ON t.save=e.origin AND t.n=e.n
          WHERE e.save=? AND e.n=? AND e.kind='speech' AND e.key GLOB 'heard-'||t.request||'-*'`).all(c.branch,replace).map(x=>x.owner);
      }
      hearers=[...new Set(hearers??[])].filter(id=>id!==actor);
      let context;
      const build=branch=>{
        const binding=options.address?this.snapshot(branch).actors.find(x=>x.id===options.address.target):null;
        const address=binding?options.address:null;
        const context=this.context(branch,actor,{...options,live:true,address});
        return binding?"本次对话对象是"+binding.name+"。\n"+context:context;
      };
      if(reroll){
        this.#db.exec("SAVEPOINT preview");
        const transient=randomUUID();
        this.#fork(c.branch,transient,cut);
        context=build(transient);
        this.#db.exec("ROLLBACK TO preview; RELEASE preview");
      }else context=build(c.branch);
      const ticket=this.#select(c.root,c.branch);
      return {ticket,context};
    });
    this.#stop(c.root);
    const controller=new AbortController();
    this.#running.set(c.root,controller);
    try{
      const sessionId=randomUUID();
      const {text,parts,events=[]}=await generate({context,sessionId,signal:controller.signal,actor});
      controller.signal.throwIfAborted();
      must(typeof text==="string"&&text.trim()&&Array.isArray(events),"invalid draft");
      const blocks=parts?validateParts(parts):[{type:"dialogue",text}];
      const body=blocks.map(p=>p.text).join("\n");
      return this.#atomic(()=>{
        this.#guard(ticket);
        const dest=reroll?this.#edition(ticket,cut,"regenerate"):ticket.branch;
        const key="reply-"+sessionId;
        const perceived=[];
        for(const [pos,part] of blocks.entries()){
          const kind=eventType[part.type];
          perceived.push({owner:actor,kind,key:"said-"+sessionId+"-"+pos,body:part.text});
          if(kind==="thought")continue;
          for(const [i,owner] of hearers.entries()){
            must(this.#isRole(dest,owner),"invalid witness");
            perceived.push({owner,kind,key:"heard-"+sessionId+"-"+pos+"-"+i,body:part.text});
          }
        }
        this.#write(dest,{expected:cut,source:"dialogue",request:sessionId,events:[
          {owner:"@director",kind:"reply",key,body},...perceived,...events]});
        this.#sql("INSERT INTO cue VALUES(?,?,?)").run(dest,cut+1,JSON.stringify({opts:options,audience:hearers,parts:blocks}));
        return this.#select(c.root,dest);
      });
    }finally{
      if(this.#running.get(c.root)===controller)this.#running.delete(c.root);
    }
  }
}
