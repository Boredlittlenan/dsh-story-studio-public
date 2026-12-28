// Passive import only. Never evaluate templates, regex scripts, extensions or greetings.
export function importFiles(files){
  if(!files.length)throw Error('请先选择资料文件');
  if(files.length===1&&files[0].format)return files[0];
  const characters=[],world=[],seen=new Set();
  let title;
  for(const file of files){
    const card=['chara_card_v2','chara_card_v3'].includes(file?.spec)?file.data:null;
    const book=card?card.character_book:file;
    if(card){
      const profile=[card.description,card.personality].filter(s=>typeof s==='string'&&s.trim()).join('\n');
      characters.push({name:card.name,card:profile});
    }else if(!book?.entries||typeof book.entries!=='object'||Array.isArray(file)){
      throw Error('请单独导入故事 JSON，或同时选择角色卡和世界书 JSON');
    }
    if(!book?.entries)continue;
    title||=book.name;
    for(const w of Object.values(book.entries)){
      const text=w.content;
      if(typeof text!=='string'||!text.trim())continue;
      const item={title:w.comment||w.name||'词条 '+(world.length+1),text,scope:'director',
        enabled:w.enabled!==false&&!w.disable,constant:w.constant===true,keys:w.keys??w.key??[]};
      const secondary=w.secondary_keys??w.keysecondary??[];
      if(!item.constant&&item.keys.length&&w.selective!==false&&secondary.length)item.secondaryKeys=secondary;
      const key=JSON.stringify(item);
      if(!seen.has(key)){world.push(item);seen.add(key)}
    }
  }
  return {format:'dsh-story/opening-v1',title:title||characters[0]?.name||'导入资料',characters,world};
}
