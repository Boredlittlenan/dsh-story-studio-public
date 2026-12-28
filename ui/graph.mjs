// Pair opposite statements without losing the direction used in the inspector.
export function graphData(actors,fields){
  const names=new Map(actors.map(x=>[x.id,x.name])),pairs=new Map();
  for(const f of fields){
    if(!['relationship','address'].includes(f.kind))continue;
    const term=f.kind==='address'?JSON.parse(f.body):null;
    const from=f.owner,to=term?.target??f.slot.slice(4);
    if(!names.has(from)||!names.has(to)||from===to)continue;
    const [a,b]=[from,to].sort(),key=JSON.stringify([a,b]);
    if(!pairs.has(key))pairs.set(key,{key,a,b,relations:[],addresses:[]});
    const edge=pairs.get(key);
    if(term)edge.addresses.push({from,to,scene:term.scene,forms:term.forms.map(x=>x.name)});
    else edge.relations.push({from,to,text:f.body.replace(names.get(to)+'是我的','')});
  }
  return [...pairs.values()];
}

// Place highly connected people first on a staggered grid. Swapping grid cells
// keeps labels separate even for dense networks. Coordinates are deterministic.
export function arrange(actors,edges,narrow=false){
  const adj=new Map(actors.map(x=>[x.id,new Set()]));
  for(const {a,b} of edges){adj.get(a).add(b);adj.get(b).add(a)}
  const order=[...actors].sort((a,b)=>adj.get(b.id).size-adj.get(a.id).size);
  const cols=Math.max(2,Math.ceil(Math.sqrt(actors.length*(narrow?.73:1.34))));
  const rows=Math.max(2,Math.ceil(actors.length/cols));
  const step=narrow?100:130,dy=narrow?96:104;
  const width=step*(cols+.38),height=dy*rows+28;
  const cells=Array.from({length:cols*rows},(_,i)=>{
    const row=Math.floor(i/cols),col=i%cols;
    return {x:(col+.5+(row%2)*.38)*step,y:(row+.5)*dy+14};
  });
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const center={x:width/2,y:height/2},positions=new Map();
  while(order.length){
    let best=0,max=-1;
    for(const [i,v] of order.entries()){
      const ns=[...adj.get(v.id)],score=ns.filter(n=>positions.has(n)).length*50+ns.length;
      if(score>max){max=score;best=i}
    }
    const [actor]=order.splice(best,1);
    const near=[...adj.get(actor.id)].filter(n=>positions.has(n));
    const score=cell=>near.reduce((v,id)=>v+distance(cell,positions.get(id)),0)+distance(cell,center)*(near.length?.18:1);
    cells.sort((a,b)=>score(a)-score(b));
    positions.set(actor.id,cells.shift());
  }
  const energy=(id,p,except)=>[...adj.get(id)].reduce((sum,n)=>sum+(n===except?0:distance(p,positions.get(n))),0);
  for(let k=0;k<3&&actors.length<=75;k++){
    for(const {id:a} of actors)for(const {id:b} of actors){
      if(a>=b)continue;
      const x=positions.get(a),y=positions.get(b);
      if(energy(a,y,b)+energy(b,x,a)+2<energy(a,x,b)+energy(b,y,a)){
        positions.set(a,y);positions.set(b,x);
      }
    }
  }
  return {positions,width,height,adj};
}
