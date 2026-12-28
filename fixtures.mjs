// Minimal synthetic records for automated tests. Never shipped or installed.
export function testOpening(){
  return {format:'dsh-story/opening-v1',title:'测试开局',
    characters:[{name:'秦禾',card:'测试甲',memories:['没署名']},{name:'方理',card:'测试乙'}],
    world:[{title:'旧电影院',scope:'public',text:'两间票窗 排片表'},{title:'信封',text:'信封的封口完好',scope:'director',keys:['信封','来信']}],
    relationships:[{from:'方理',to:'秦禾',relation:'同事'}],
    addresses:[{from:'方理',to:'秦禾',scene:'日常',forms:[{name:'秦姐',when:'单独',if:{旁人:false}},{name:'秦老师',when:'工作'}]}]
  };
}
