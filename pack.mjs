import {readFileSync} from "node:fs";
import {join} from "node:path";
import {addressChange} from "./address.mjs";

export function initialPack(root){
  const load=relative=>JSON.parse(readFileSync(join(root,relative+".json"),"utf8"));
  const seed=load("director/initial");
  const cards=load("library/cards");
  const world=load("library/worldbooks").find(b=>b.id===seed.worldId);
  if(seed.events.length||Object.keys(seed.overrides).length||!world)throw Error("Not an opening pack");
  const name=id=>seed.actors.find(a=>a.id===id).name;
  const initial=seed.actors.map(({id,name},i)=>{
    const card=cards.find(c=>c.id===id);
    // Standalone greetings, embedded books, route ideas and scenario text stay out of NPC prompts.
    return {key:"c"+i,owner:id,slot:"@role",kind:"role",body:[name,card.description,card.personality].join("\n")};
  });
  for(const [i,r] of seed.relations.entries()){
    initial.push({key:"r"+i,owner:r.subject,slot:"tie."+r.target,kind:"relationship",body:name(r.target)+"是我的"+r.kind});
  }
  for(const [i,m] of seed.privateMemories.entries()){
    initial.push({key:"p"+i,owner:m.owner,slot:"past."+i,kind:"observation",body:m.text});
  }
  const idOf = name=>seed.actors.find(a=>a.name===name)?.id;
  for (const [i,rule] of (seed.addresses??[]).entries()){
    const {from,to,scene,use,forms,reason}=rule;
    const speaker=idOf(from),target=idOf(to);
    if(!speaker||!target)throw Error("请核对初始称呼的双方姓名");
    initial.push(addressChange({key:"term"+i,speaker,target,scene,use,forms,basis:"prior",reason}));
  }
  return {pack:{seed,cards,world},initial};
}
