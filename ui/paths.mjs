// A version is an endpoint. Two retries of one round share a predecessor,
// regardless of the order their storage editions were created in.
export function pathLayout(tree,{horizontal=false,detail=false}={}){
  const opening={key:'start',turn:0,shared:0,children:[],active:true};
  const rounds=new Map();
  for(const item of tree.nodes){
    const parent=rounds.get(item.previous)??opening;
    const node={key:'r:'+item.answerId,turn:parent.turn+1,round:item,children:[],active:!!item.selected};
    // Count shared rounds by ancestry, even when two versions have the same text.
    node.shared=node.active?node.turn:parent.shared;
    parent.children.push(node);
    rounds.set(item.answerId,node);
  }
  for(const version of tree.versions){
    const parent=rounds.get(version.end)??opening;
    parent.children.push({key:'v:'+version.branch,turn:parent.turn,round:parent.round,children:[],
      version,active:version.branch===tree.current});
  }
  const nodes=[],stack=[[opening,null]];
  let lanes=0,maxDepth=0;
  while(stack.length){
    let [node,parent]=stack.pop();
    if(node!==opening){
      while(node.children.length===1&&(!detail||node.children[0].version))node=node.children[0];
    }
    const depth=parent?parent.depth+1:0;
    const item={...node,parent,depth,children:[]};
    if(parent)parent.children.push(item);
    nodes.push(item);
    maxDepth=Math.max(depth,maxDepth);
    if(!node.children.length)item.lane=lanes++;
    for(let i=node.children.length-1;i>=0;i--)stack.push([node.children[i],item]);
  }
  const width=164,height=82,gutter=16,dx=width+(horizontal?52:16),dy=height+(horizontal?16:44);
  for(let i=nodes.length-1;i>=0;i--){
    const n=nodes[i];
    if(n.children.length)n.lane=(n.children[0].lane+n.children.at(-1).lane)/2;
    n.x=gutter+(horizontal?n.depth:n.lane)*dx;
    n.y=gutter+(horizontal?n.lane:n.depth)*dy;
  }
  // Orthogonal shared trunks keep the split readable even for very wide trees.
  for(const n of nodes){
    if(!n.parent)continue;
    const p=n.parent;
    const ax=p.x+width/2,ay=p.y+height/2,bx=n.x+width/2,by=n.y+height/2;
    n.d=horizontal?'M'+(ax+width/2)+' '+ay+'H'+((ax+bx)/2)+'V'+by+'H'+n.x:
      'M'+ax+' '+(ay+height/2)+'V'+((ay+by)/2)+'H'+bx+'V'+n.y;
  }
  return {nodes,rounds,width:2*gutter+width+(horizontal?maxDepth:lanes-1)*dx,
    height:2*gutter+height+(horizontal?lanes-1:maxDepth)*dy};
}
