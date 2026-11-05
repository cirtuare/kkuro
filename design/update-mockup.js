const page = await figma.getNodeByIdAsync('17:64');
await figma.setCurrentPageAsync(page);
const nodes = page.findAll();
const texts = nodes.filter(n => n.type === 'TEXT');
const fonts = new Map();
for (const n of texts) for (const s of n.getStyledTextSegments(['fontName'])) fonts.set(JSON.stringify(s.fontName), s.fontName);
await Promise.all([...fonts.values()].map(f => figma.loadFontAsync(f)));
const collections = await figma.variables.getLocalVariableCollectionsAsync();
const collection = collections.find(c => c.modes.some(m => m.modeId === '17:0'));
const vars = await figma.variables.getLocalVariablesAsync();
const rgb = h => ({r:parseInt(h.slice(0,2),16)/255,g:parseInt(h.slice(2,4),16)/255,b:parseInt(h.slice(4,6),16)/255});
const tokens = {primary:'2B52A3',secondary:'B3C4E9',ink:'192B4C',white:'FFFFFF',surface:'F4F7FD',border:'DBE3F2',muted:'62708A'};
const roles = {};
const changedVariables = [];
for (const [name,hex] of Object.entries(tokens)) {
  let primitive = vars.find(v=>v.variableCollectionId===collection.id && v.name==='primitive/'+name);
  if(!primitive) primitive=figma.variables.createVariable('primitive/'+name,collection,'COLOR');
  primitive.setValueForMode(collection.defaultModeId,{...rgb(hex),a:1});
  primitive.scopes=['ALL_FILLS','STROKE_COLOR'];
  let semantic=vars.find(v=>v.variableCollectionId===collection.id && v.name==='color/'+name);
  if(!semantic) semantic=figma.variables.createVariable('color/'+name,collection,'COLOR');
  semantic.setValueForMode(collection.defaultModeId,figma.variables.createVariableAlias(primitive));
  semantic.scopes=['ALL_FILLS','STROKE_COLOR'];
  semantic.setVariableCodeSyntax('WEB','var(--'+name+')');
  roles[name]=semantic;
  changedVariables.push(primitive.id,semantic.id);
}
const paint = name => figma.variables.setBoundVariableForPaint({type:'SOLID',color:rgb(tokens[name])},'color',roles[name]);
const hex = c => [c.r,c.g,c.b].map(v=>Math.round(v*255).toString(16).padStart(2,'0')).join('').toUpperCase();
const changed=[];
for (const n of nodes) {
  for (const field of ['fills','strokes']) {
    if (!(field in n) || !Array.isArray(n[field])) continue;
    let touched=false;
    const next=n[field].map(p=>{
      if(p.type!=='SOLID') return p;
      const c=hex(p.color); let role;
      if(field==='strokes') role=c==='000000'?'primary':'border';
      else if(c==='000000') role=(n.type==='FRAME'||n.type==='INSTANCE'||n.type==='COMPONENT')?'primary':'ink';
      else if(c==='FFFFFF') role='white';
      else if(['C5B0F4','F4ECD6','C8E6CD','DCEEB1','EFD4D4','F3C9B6'].includes(c)) role='secondary';
      else if(c==='F7F7F5'||c==='F1F1F1') role='surface';
      else if(c==='E6E6E6') role='border';
      if(!role) return p;
      touched=true; return {...paint(role),opacity:p.opacity??1,visible:p.visible??true};
    });
    if(touched) {n[field]=next; changed.push(n.id);}
  }
}
const styles=await figma.getLocalTextStylesAsync();
const styled=new Map();
const sizes=[12,14,16,20,24,32,48];
for(const n of texts) {
  if(typeof n.fontSize!=='number'||typeof n.fontName!=='object') continue;
  const size=sizes.find(s=>s>=n.fontSize)||48;
  const weight=n.fontName.style;
  const key=size+'/'+weight;
  let s=styled.get(key);
  if(!s) {
    const name='꾸로/Mockup/type/'+key;
    s=styles.find(s=>s.name===name)||figma.createTextStyle();
    s.name=name;s.fontName=n.fontName;s.fontSize=size;
    s.lineHeight={unit:'PERCENT',value:size>=24?125:150};
    s.letterSpacing={unit:'PIXELS',value:-0.2};
    s.description='Target family: Pretendard. Figma cloud currently uses Noto Sans KR until Pretendard is available. CSS size: '+size+'px.';
    styled.set(key,s);
  }
  await n.setTextStyleIdAsync(s.id);
  if(n.parent && n.parent.name.startsWith('버튼') && n.parent.layoutMode!=='NONE') {
    n.resize(Math.max(20,n.parent.width-n.parent.paddingLeft-n.parent.paddingRight),n.height);
    n.textAutoResize='HEIGHT';
  }
  changed.push(n.id);
}
const copy={
  '17:197':'사진·이야기·태그를 함께 저장하고 피드로 돌아가요.',
  '50:337':'종류, 태그, 기간, 순서를 선택해 목록에 적용',
  '50:339':'파일·제목·태그를 함께 저장해 내 기록에 추가',
  '41:736':'연결한 원본이 바뀌었거나 공개 범위가 달라졌어요. 원본을 확인한 뒤 사용할 자료를 다시 선택해주세요.',
  '50:340':'연결한 원본을 다시 확인해야 하면',
  '50:444':'주요 색상 #2B52A3 · #B3C4E9 / Pretendard 12·14·16·20·24·32·48 / 기록 → 회고 → 나의 웹사이트',
};
for(const [id,value] of Object.entries(copy)){const n=await figma.getNodeByIdAsync(id);n.characters=value;n.textAutoResize='HEIGHT';changed.push(id);}
return {mutatedNodeIds:[...new Set(changed)],changedVariableIds:changedVariables,createdOrUpdatedStyleIds:[...styled.values()].map(s=>s.id),fontStatus:'Pretendard is specified; cloud font application blocked by missing family',textNodes:texts.length};
