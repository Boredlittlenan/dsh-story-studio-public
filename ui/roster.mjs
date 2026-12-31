// Cards are copied by value. Never spread a session actor, the rest of an
// opening, or a memory search result into a new story.
export function copyCard({name,card,memories=[]},includeInitial=false){
  return {name,card,memories:includeInitial?[...memories]:[]};
}

export function branchCard(data,id){
  const actor=data.actors.find(a=>a.id===id);
  const body=data.cards.find(a=>a.id===id)?.body;
  if(!actor||!body?.startsWith(actor.name+'\n'))return null;
  return copyCard({name:actor.name,card:body.slice(actor.name.length+1)});
}

export function canReceive(book,name){
  return book.world.some(w=>w.performers?.includes('*')||w.performers?.includes(name));
}

export function setRecipients(links,id,actors){
  if(!actors)return links.filter(l=>l.id!==id);
  const item={id,actors:[...new Set(actors)].sort()};
  return links.some(l=>l.id===id)?links.map(l=>l.id===id?item:l):[...links,item];
}

// Changing one actor's selection must not revoke anybody else's, disable
// the director, or disturb precedence of previously linked books.
export function toggleVolume(links,book,actor,original=links){
  const link=links.find(l=>l.id===book);
  if(!link)return [...links,{id:book,actors:[actor]}];
  const actors=link.actors.includes(actor)?link.actors.filter(id=>id!==actor):[...link.actors,actor].sort();
  if(!actors.length&&!original.some(l=>l.id===book))return links.filter(l=>l!==link);
  return setRecipients(links,book,actors);
}

// The only related records eligible for a batch copy are directed edges
// whose two endpoints were selected in this batch, never a matching name
// that was already present in the destination.
export function appendCards(draft,cards,source){
  const names=new Set(draft.characters.map(c=>c.name.trim()));
  if(names.size>160||draft.characters.length+cards.length>160)throw Error('一个开局最多 160 位角色。');
  if(!cards.length)throw Error('请先选择角色。');
  for(const c of cards){
    if(names.has(c.name.trim()))throw Error(c.name?'本故事已有「'+c.name+'」。请先改名，原卡没有被覆盖。':'请先填写上一张卡的姓名。');
    names.add(c.name.trim());
  }
  const updates={characters:[...draft.characters,...cards]};
  if(source){
    const chosen=new Set(cards.map(c=>c.name));
    for(const field of ['relationships','addresses']){
      const edges=(source[field]??[]).filter(r=>chosen.has(r.from)&&chosen.has(r.to));
      if(edges.length)updates[field]=[...draft[field]??[],...structuredClone(edges)];
    }
  }
  return updates;
}

export function parallelDraft(source,id,options={}){
  const cards=source.characters.map((c,index)=>({
    ...copyCard(c,options.memories===true),
    transfer:{source:{kind:'opening',id,index},portrait:!!options.portrait,sound:!!options.sound}
  }));
  return {
    format:source.format,title:source.title.slice(0,72)+' · 平行故事',
    world:JSON.stringify(source.world,null,2),
    books:options.books?structuredClone(source.books??[]):[],
    ...cards.length?appendCards({characters:[]},cards,options.relations?source:null):{characters:[]}
  };
}
export function compileDraft(draft){
  const personal=[];
  const characters=draft.characters.map(({transfer,...c},index)=>{
    if(transfer&&(transfer.portrait||transfer.sound))personal.push({index,...transfer});
    return c;
  });
  return {data:{...draft,characters,world:JSON.parse(draft.world)},personal};
}

export function relink(draft,oldName,newName){
  if(newName==='*')throw Error('星号代表全体接收者，请使用其他姓名。');
  const updates={books:(draft.books??[]).map(b=>({...b,actors:b.actors.filter(n=>n!==oldName)}))};
  for(const field of ['relationships','addresses']){
    if(!draft[field]?.length)continue;
    updates[field]=draft[field].filter(r=>newName!==null||r.from!==oldName&&r.to!==oldName)
      .map(r=>({...r,from:r.from===oldName?newName:r.from,to:r.to===oldName?newName:r.to}));
  }
  // This draft owns the base rules. Keep explicit references bound to the
  // edited person. Never rewrite prose, keywords or shared book contents.
  if(typeof draft.world==='string'){
    let world;
    try{world=JSON.parse(draft.world)}catch{}
    if(!Array.isArray(world))throw Error('先修正开局世界条目的 JSON，再改名或移除角色。');
    let changed=false;
    for(const w of world){
      if(Array.isArray(w?.performers)&&w.performers.includes(oldName)){
        changed=true;
        w.performers=newName===null?w.performers.filter(n=>n!==oldName):w.performers.map(n=>n===oldName?newName:n);
        if(!w.performers.length){
          w.enabled=false;
          delete w.temperament;
        }
      }
      if(w?.subject===oldName){
        changed=true;
        if(newName===null){w.enabled=false;delete w.subject}
        else w.subject=newName;
      }
    }
    if(changed)updates.world=JSON.stringify(world,null,2);
  }
  return updates;
}
export function reorder(items,i,direction){
  const to=i+direction;
  if(i<0||i>=items.length||to<0||to>=items.length)return items;
  const out=items.slice();
  [out[i],out[to]]=[out[to],out[i]];
  return out;
}

// A batch edits recipients only. It cannot enable books, reorder them or
// silently add a player, even if the entire shelf is selected.
export function assignReaders(links,shelf,actors,player,selected,add){
  const people=actors.filter(a=>a.id!==player&&selected.includes(a.id));
  const books=new Map(shelf.map(b=>[b.id,b]));
  return links.map(link=>{
    const book=books.get(link.id);
    if(!book)return link;
    const next=new Set(link.actors);
    for(const a of people){
      if(!add)next.delete(a.id);
      else if(!book.eligible||book.eligible.includes(a.name))next.add(a.id);
    }
    return next.size===link.actors.length?link:{id:link.id,actors:[...next].sort()};
  });
}

// These are possible collisions, not an inference about what a scene will
// trigger. Use the effective audience from the saved branch overlay.
export function bookConflicts(world,progress=[]){
  const done=new Set(progress.filter(m=>m.done).map(m=>m.name)),groups=new Map();
  for(const entry of world){
    if(entry.enabled===false||entry.scope==='public'||entry.until&&done.has(entry.until)||entry.after&&!done.has(entry.after))continue;
    const key=entry.title.trim().normalize('NFKC').toLowerCase();
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(entry);
  }
  return [...groups.values()].filter(group=>new Set(group.map(w=>w.sourceBook)).size>1&&new Set(group.map(w=>w.text.trim())).size>1);
}
