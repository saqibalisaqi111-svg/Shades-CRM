const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=v=>{const x=Number(v);return isFinite(x)?x:0};
const r3=x=>Math.round(x*1000)/1000;
const NF=new Intl.NumberFormat('en-US',{minimumFractionDigits:0,maximumFractionDigits:3});
const f=v=>{if(v===null||v===undefined||v==='')return '';const x=num(v);return NF.format(Math.abs(x)<0.0005?0:x)};
const fs=v=>{const x=num(v);return `<span class="${x<-0.0005?'neg':x>0.0005?'pos':''}">${f(x)}</span>`};
const dec=v=>v===''||v===undefined||v===null?null:(x=>isFinite(x)?x:null)(Number(String(v).replace(/,/g,'')));
const H=3600e3,DAY=24*H,COLL=new Intl.Collator('en',{numeric:true});
const isoDay=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const today=()=>ix().today;
const addDays=(s,n)=>{const d=new Date(String(s).slice(0,10)+'T12:00:00');d.setDate(d.getDate()+n);return isoDay(d)};
const dayOf=t=>t?(String(t).length>10?isoDay(new Date(ts(t))):String(t)):null;
const MON='JanFebMarAprMayJunJulAugSepOctNovDec';
const dt=s=>{if(!s)return '';const m=ix().dt;let v=m.get(s);if(v!==undefined)return v;const [y,m1,d]=dayOf(s).split('-');v=esc(d?`${d}-${MON.substr((m1-1)*3,3)}-${y.slice(2)}`:s);m.set(s,v);return v};
const dtm=s=>{if(!s)return '';const d=new Date(ts(s));return `${dt(s)} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`};
const dur=ms=>{ms=Math.abs(ms);const h=Math.floor(ms/H);if(h>=48)return `${Math.floor(h/24)}d ${h%24}h`;if(h>=1)return `${h}h ${Math.floor(ms%H/60000)}m`;return `${Math.max(0,Math.floor(ms/60000))}m`};
const uid=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const safeId=v=>String(v).trim().replace(/[^A-Za-z0-9_.~:@+-]/g,'-');
const byIdSort=(a,b)=>COLL.compare(String(a._id),String(b._id));
const records=v=>Array.isArray(v)?v.filter(x=>x&&typeof x==='object'&&!Array.isArray(x)):[];
function tidy(coll,d){
  if(coll==='jobs'){for(const k of ['items','drawings','statusLog','costRevs'])if(d[k]!==undefined&&d[k]!==null)d[k]=records(d[k]);
    if(d.costRevs)d.costRevs=d.costRevs.map(r=>({...r,lines:records(r.lines)}))}
  else if(coll==='requests')d.lines=records(d.lines);
  else if(coll==='variances')d.lines=records(d.lines);
  else if(coll==='suppliers')d.name=String(d.name??'');
  return d;
}

const CATS=[
  // Iron & Steel Fabrication
  'Iron / Mild Steel (MS)','Stainless Steel (SS)','Galvanizing (Hot-Dip / GI)','Welding Consumables & Grinding','Laser / CNC Cutting & Bending','Steel Fabrication (Outsourced)',
  // Aluminium Fabrication
  'Aluminium Profiles & Extrusions','Aluminium Louvers & Pergola Systems','Aluminium Cladding / ACP','Aluminium Motors & Automation',
  // Glass Fabrication
  'Tempered Glass','Laminated Glass','Glass Fittings & Spiders','Silicone, Sealants & Gaskets',
  // Shade Cloth & Tensile Membrane
  'HDPE Shade Cloth','PVC / PVDF Membrane','PTFE / Architectural Fabric','Awning Fabric','Wire Rope, Turnbuckles & Tensioning',
  // Sheets & Decking
  'Polycarbonate Sheets','Sandwich & Metal Roofing Sheets','WPC & Outdoor Decking',
  // Coatings & Painting
  'Powder Coating','Epoxy / Spray Painting','Primer & Anti-Rust Coating',
  // Civil Work
  'Excavation & Backfilling','Concrete & Ready-Mix','Rebar & Anchor Bolts (J-Bolts)','Interlock, Curbstones & Paving','Waterproofing & Masonry','Civil Work (General)',
  // Interior, Ceiling & Electrical (Separated)
  'Ceiling','Gypsum','Electrical & Lighting',
  // Fittings, Labour, Logistics & Site Operations (Separated)
  'Fittings & Fasteners','Labour','Installation','Transport','Crane','Scaffolding & Equipment Rental','Food','Fuel','Commission','3rd Party Goods (Finished)','Other'
];
const ELEMENTS={fab:'Fabrication',paint:'Painting / Coating',other:'Other / Logistics'};
const GATES={advance:'Advance',install:'Before installation',completion:'On completion'};
const ROLES={sales:'Sales',impl:'Implementation',accounts:'Accounts',admin:'Admin'};
const JOB_STATUSES=['Awaiting Costing','Costed / Material Order','In Fabrication','In Painting / Coating','Ready for Delivery','Delivered','In Installation','Installed / Handover','On Hold','Completed'];
const STATUS_TONES={'Awaiting Costing':'amber','Costed / Material Order':'blue','In Fabrication':'gold','In Painting / Coating':'blue','Ready for Delivery':'ok','Delivered':'ok','In Installation':'blue','Installed / Handover':'ok','On Hold':'red','Completed':'ok'};
const DRAWING_EXTS=['.png','.jpg','.jpeg','.webp','.gif','.pdf','.dwg','.dxf'];
const METHODS=['Bank transfer','Cash','Cheque','Petty cash'];
const DEFAULT_SALE_CHANNELS=[
  {key:'standard',label:'Standard Sales'},
  {key:'commercial_admin',label:'Commercial Sales Admin'},
  {key:'sales_admin',label:'Sales By Admin'}
];
const JOB_CATEGORIES=['Commercial Projects','Events','Residential','3rd Party Goods','General'];
const DEFAULT_SALE_CATS=[
  {key:'inhouse',label:'In-House Fabrication',needSupplier:false},
  {key:'thirdparty',label:'3rd Party',needSupplier:true},
  {key:'showroom',label:'Showroom',needSupplier:false},
  {key:'svc_in',label:'Services In-house',needSupplier:false},
  {key:'svc_out',label:'Services Outsource',needSupplier:true}
];
const DEFAULT_CATALOG=[
  {name:'Parking Shades',cat:'inhouse',items:[
    {name:'Cantilever Shade',sizes:['1 Bay','2 Bay','4 Bay','6 Bay','Custom Size']},
    {name:'Pyramidal / Cone Shade',sizes:['Single','Multi-Bay','Custom Size']},
    {name:'Arch / Dome Shade',sizes:['Single','Double','Custom Size']},
    {name:'Sail Shade',sizes:['Triangle','Square','Hypar','Custom Size']}]},
  {name:'Pergolas & Gazebos',cat:'inhouse',items:[
    {name:'Bioclimatic Louver Pergola',sizes:['3×3 m','4×3 m','5×4 m','Custom Size']},
    {name:'Fixed Aluminium Pergola',sizes:['Standard','Custom Size']},
    {name:'WPC / Steel Gazebo',sizes:['Standard','Custom Size']}]},
  {name:'Tensile Structures',cat:'inhouse',items:[
    {name:'Walkway Canopy',sizes:['Standard','Custom Size']},
    {name:'Courtyard Tensile',sizes:['Custom Size']},
    {name:'Rooftop Membrane',sizes:['Custom Size']}]},
  {name:'Awnings & Canopies',cat:'inhouse',items:[
    {name:'Retractable Awning',sizes:['Manual','Motorized','Custom Size']},
    {name:'Drop Arm / Window Canopy',sizes:['Standard','Custom Size']}]},
  {name:'Glass & Aluminium',cat:'inhouse',items:[
    {name:'Glass Canopy',sizes:['Laminated','Tempered','Custom Size']},
    {name:'Aluminium Louvers / Cladding',sizes:['Standard','Custom Size']}]},
  {name:'3rd Party',cat:'thirdparty',items:[]},
  {name:'Commercial & Event Services',cat:'svc_out',items:[]}
];
const catalog=()=>Array.isArray(S.settings.productCatalog)&&S.settings.productCatalog.length?S.settings.productCatalog:DEFAULT_CATALOG;
const costCats=()=>Array.isArray(S.settings.costCategories)&&S.settings.costCategories.length?S.settings.costCategories:Array.isArray(S.settings.materialCategories)&&S.settings.materialCategories.length?S.settings.materialCategories:CATS;
const saleCats=()=>Array.isArray(S.settings.saleCategories)&&S.settings.saleCategories.length?S.settings.saleCategories:DEFAULT_SALE_CATS;
const saleCatMap=()=>ix().saleCatMap;
const saleCatLabel=k=>saleCatMap()[k]||k||'';
const saleCatNeedsSup=k=>ix().saleCatSup.has(k);
const saleChannels=()=>Array.isArray(S.settings.saleChannels)&&S.settings.saleChannels.length?S.settings.saleChannels:DEFAULT_SALE_CHANNELS;
const saleChannelMap=()=>ix().saleChannelMap;
const catalogProduct=name=>catalog().find(p=>p.name===name);
const lineCat=it=>saleCatMap()[it?.category]?it.category:it?.itemType==='supplier'?'svc_out':it?.itemType==='service'?'svc_in':(saleCats()[0]?.key||'inhouse');
const DEFAULTS={slaCostHours:12,slaOrderHours:48,slaRequestHours:12,fabDays:10,paintDays:3,deliverDays:25,countStart:'first',salesSeesCost:false,brand:'Shades Oman CRM',currency:'OMR',vatRate:5};
const COLS=['jobs','stages','costs','payments','suppliers','materials','requests','receipts','log','cashbooks','extras','variances'];
const EXTRA_KINDS={material:'Extra Material',delivery:'Delivery / Crane',fixing:'Fixing / Site Work',other:'Other Extra'};
const EXTRA_CAT={material:'Other',delivery:'Transport',fixing:'Installation',other:'Other'};
const CB_TYPES=['Cash','Bank','Petty Cash','Other'];

const S={jobs:{},stages:{},costs:{},payments:{},suppliers:{},materials:{},requests:{},receipts:{},log:{},roles:{},members:{},cashbooks:{},extras:{},variances:{},settings:{},cash:{}};
let db=null,userCap=null,canWrite=true,myId=null,myName='',isOwner=false,viewAs='';
const who={get value(){return myName||'User'}};
const list=k=>ix().lists[k]||(ix().lists[k]=Object.values(S[k]));
function setting(k){
  if(S.settings[k]!==undefined&&S.settings[k]!==null&&S.settings[k]!=='')return S.settings[k];
  return DEFAULTS[k];
}
const CUR=()=>String(setting('currency')||'OMR').replace(/[<>&"']/g,'');
const vatRatePct=()=>Math.max(0,num(setting('vatRate')));
const vatFactor=()=>1+vatRatePct()/100;

/* ---------- permissions & names ---------- */
function baseRole(){if(isOwner)return 'admin';const r=myId&&S.roles[myId];return r&&ROLES[r.role]?r.role:null}
function role(){const b=baseRole();return b==='admin'&&viewAs?viewAs:b}
const ROLE_OPT_GROUPS=[
  ['Visibility & Pages',[
    ['seeCost','View Cost, GP & Job Summary'],
    ['viewRequests','Payment Requests page'],
    ['viewCash','Cash Flow & Forecast page'],
    ['viewSuppliers','Suppliers page'],
    ['viewMaterials','Materials & Products page']
  ]],
  ['Sales, Costing & Execution',[
    ['sale','Book & Edit Provisional Sales'],
    ['cost','Manage Cost Sheet & Re-costing'],
    ['extra','Add Extra Costs'],
    ['status','Inline Status, Remarks & Job Log Notes'],
    ['stage','Update Job Stages & Delivery Dates']
  ]],
  ['Finance, Receipts & Reconciliation',[
    ['request','Raise & Cancel Payment Requests'],
    ['pay','Confirm Payments Done'],
    ['postReceipt','Post Client Receipts for Approval'],
    ['receipt','Record & Approve Client Receipts'],
    ['tally','Enter Actual Tally Exp on Closed Jobs'],
    ['variance','Book Job-Wise Cost Variance'],
    ['cash','Manage Opening Cash & Payment Ledgers']
  ]],
  ['Masters & Reports',[
    ['master','Add/Edit Materials, Categories, Products & Suppliers'],
    ['export','Export Excel & PDF Reports']
  ]]
];
const DEFAULT_ROLE_OPTS={
  sales:['sale','extra','status','postReceipt'],
  impl:['seeCost','viewRequests','viewCash','viewSuppliers','viewMaterials','cost','extra','status','stage','request','postReceipt','master','export'],
  accounts:['seeCost','viewRequests','viewCash','viewSuppliers','pay','postReceipt','receipt','tally','variance','cash','export']
};
function roleOpts(r){
  if(!r||r==='admin')return [];
  const saved=S.settings.roleOptions;
  if(saved&&typeof saved==='object'&&Array.isArray(saved[r]))return saved[r];
  const base=DEFAULT_ROLE_OPTS[r]?[...DEFAULT_ROLE_OPTS[r]]:[];
  if(r==='sales'&&setting('salesSeesCost')&&!base.includes('seeCost'))base.push('seeCost');
  return base;
}
function hasOpt(opt,r=role()){if(!r)return false;return r==='admin'||roleOpts(r).includes(opt)}
function can(a){const r=role();if(!r)return false;if(a!=='export'&&!canWrite)return false;return hasOpt(a,r)}
const isAdmin=()=>role()==='admin';
const seesCost=()=>hasOpt('seeCost');
const canPostReceipt=()=>can('receipt')||can('postReceipt');
const names={},wantNames=new Set();
function nm(id,fallback){if(id){if(names[id])return esc(names[id]);wantNames.add(id)}return esc(fallback==='Import'?'From sheet':fallback||(id?'User':''))}
const byWho=r=>nm(r&&r.byId,r&&r.byName);

/* ---------- duplicate sales number check (O(1) via IX) ---------- */
function jobNoExists(raw,excludeId){
  const target=String(raw||'').trim().toLowerCase();
  if(!target)return false;
  const hits=ix().jobsLower.get(target);
  if(!hits)return false;
  const excl=String(excludeId||'').trim().toLowerCase();
  if(!excl)return true;
  for(const id of hits)if(String(id).trim().toLowerCase()!==excl)return true;
  return false;
}

/* ---------- single-pass render cache (IX) ---------- */
let IX=null;
function ts(s){if(!s)return NaN;const m=ix().ts;let v=m.get(s);if(v===undefined){v=Date.parse(s);m.set(s,v)}return v}
function ix(){
  if(IX)return IX;
  const costsByJob={},stagesByJob={},paysByCost={},paysByJob={},reqByCost={},reqsByJob={},firstReqAtByJob={},paysByReqLine={},paidByCost={},paidByJob={},varsByJob={};
  const recsByJob={},pendRecByJob={},pendRecByStage={},appRecByStage={},extrasByJob={},jobsLower=new Map();
  const hasPayOrReq=new Set(),tsMap=new Map();
  const dNow=new Date(),now=dNow.getTime(),todayStr=isoDay(dNow);
  const sCats=saleCats(),sCatMap=Object.fromEntries(sCats.map(c=>[c.key,c.label])),sCatSup=new Set(sCats.filter(c=>c.needSupplier).map(c=>c.key));
  const sChans=saleChannels(),sChanMap=Object.fromEntries(sChans.map(c=>[c.key,c.label]));
  for(const [id,j] of Object.entries(S.jobs)){
    for(const raw of [id,j?.job]){const k=String(raw||'').trim().toLowerCase();if(!k)continue;let set=jobsLower.get(k);if(!set)jobsLower.set(k,set=new Set());set.add(id)}
  }
  for(const c of Object.values(S.costs))(costsByJob[c.job]=costsByJob[c.job]||[]).push(c);
  for(const k in costsByJob)costsByJob[k].sort(byIdSort);
  for(const s of Object.values(S.stages))(stagesByJob[s.job]=stagesByJob[s.job]||[]).push(s);
  for(const k in stagesByJob)stagesByJob[k].sort((a,b)=>String(a.due||'9999').localeCompare(String(b.due||'9999'))||byIdSort(a,b));
  for(const p of Object.values(S.payments)){
    const a=num(p.amount);
    (paysByCost[p.costId]=paysByCost[p.costId]||[]).push(p);
    (paysByJob[p.job]=paysByJob[p.job]||[]).push(p);
    paidByCost[p.costId]=(paidByCost[p.costId]||0)+a;
    paidByJob[p.job]=(paidByJob[p.job]||0)+a;
    hasPayOrReq.add(p.job);
    if(p.requestId){const k=p.requestId+'|'+p.costId;(paysByReqLine[k]=paysByReqLine[k]||[]).push(p)}
  }
  for(const v of Object.values(S.variances))(varsByJob[v.job]=varsByJob[v.job]||[]).push(v);
  for(const x of Object.values(S.extras))(extrasByJob[x.job]=extrasByJob[x.job]||[]).push(x);
  for(const r of Object.values(S.receipts)){
    (recsByJob[r.job]=recsByJob[r.job]||[]).push(r);
    if(r.status==='pending'){
      (pendRecByJob[r.job]=pendRecByJob[r.job]||[]).push(r);
      (pendRecByStage[r.stageId]=pendRecByStage[r.stageId]||[]).push(r);
    }else if(r.status==='approved'){
      appRecByStage[r.stageId]=(appRecByStage[r.stageId]||0)+num(r.amount);
    }
  }
  const reqs=Object.values(S.requests).filter(r=>r.lines).sort((a,b)=>a.at===b.at?0:a.at<b.at?1:-1);
  for(const r of reqs){
    const seenJobs=new Set();
    for(const l of r.lines){
      (reqByCost[l.costId]=reqByCost[l.costId]||[]).push({r,l});
      if(!seenJobs.has(l.job)){seenJobs.add(l.job);(reqsByJob[l.job]=reqsByJob[l.job]||[]).push(r)}
      if(!l.cancelled){
        hasPayOrReq.add(l.job);
        if(r.at&&(!firstReqAtByJob[l.job]||r.at<firstReqAtByJob[l.job]))firstReqAtByJob[l.job]=r.at;
      }
    }
  }
  return IX={
    now,today:todayStr,ts:tsMap,dt:new Map(),lists:{},
    saleCatMap:sCatMap,saleCatSup:sCatSup,saleChannelMap:sChanMap,jobsLower,
    costsByJob,stagesByJob,paysByCost,paysByJob,reqByCost,reqsByJob,firstReqAtByJob,paysByReqLine,paidByCost,paidByJob,varsByJob,
    recsByJob,pendRecByJob,pendRecByStage,appRecByStage,extrasByJob,
    reqsSorted:reqs,hasPayOrReq,
    lineState:new Map(),openReq:{},costFlag:{},
    costState:{},clock:{},openRec:{},jobCalc:{},sched:{},deliv:{},prod:{},alerts:null,
    jobsSorted:null,activeJobs:null,saleJobs:null
  };
}
const linesOf=j=>ix().costsByJob[j]||[];
const stagesOf=j=>ix().stagesByJob[j]||[];
const varsOf=j=>ix().varsByJob[j]||[];
const sum=(a,fn)=>a.reduce((t,x)=>t+num(fn(x)),0);
const costPaid=id=>r3(ix().paidByCost[id]||0);
const costVariance=c=>r3(num(c?.varianceBooked));
const dueOf=c=>Math.max(0,r3(num(c.total)-costPaid(c._id)-costVariance(c)));
const PAINT_CATS=['Powder Coating','Epoxy / Spray Painting','Primer & Anti-Rust Coating','Powder coating / painting'];
const OTHER_CATS=['Transport','Crane','Scaffolding & Equipment Rental','Food','Fuel','Commission','3rd Party Goods (Finished)','Transport / crane','Food and fuel'];
function elementOf(c){
  if(ELEMENTS[c.element])return c.element;
  if(PAINT_CATS.includes(c.cat))return 'paint';
  if(OTHER_CATS.includes(c.cat))return 'other';
  return 'fab';
}
const typeOf=c=>c.type||(c.cat==='Steel Fabrication (Outsourced)'||c.cat==='Outsourced fabrication'||c.cat==='3rd Party Goods (Finished)'||(c.supplier&&!c.materialId)?'third':'material');
const channelOf=j=>{const m=saleChannelMap();return m[j?.saleChannel]?j.saleChannel:(saleChannels()[0]?.key||'standard')};
const channelLabel=j=>saleChannelMap()[j?.saleChannel]||saleChannelMap()[channelOf(j)]||j?.saleChannel||'Standard Sales';
const categoryOf=j=>JOB_CATEGORIES.includes(j?.jobCategory)?j.jobCategory:'General';
function itemsSummaryText(items){
  return (items||[]).map(it=>{
    if(!it||!it.product)return '';
    const bits=[it.itemName||it.product,it.variation,it.narration||it.customSpec].filter(Boolean);
    const q=num(it.qty);
    return bits.join(' · ')+(q&&q!==1?` × ${q}`:'');
  }).filter(Boolean).join('; ');
}

/* ---------- payment requests ---------- */
function lineState(r,l){
  const cache=ix().lineState,key=r._id+'|'+l.costId,hit=cache.get(key);
  if(hit)return hit;
  const x=ix(),ps=x.paysByReqLine[key]||[],paid=r3(sum(ps,p=>p.amount)),c=S.costs[l.costId];
  const own=(q,y)=>y.cancelled?0:Math.max(0,r3(num(y.amount)-sum(x.paysByReqLine[q._id+'|'+y.costId]||[],p=>p.amount)));
  const ra=String(r.at||''),ri=String(r._id||'');
  const claimed=sum((x.reqByCost[l.costId]||[]).filter(y=>{if(y.r._id===r._id)return false;const qa=String(y.r.at||'');return qa<ra||(qa===ra&&String(y.r._id||'')<ri)}),y=>own(y.r,y.l));
  const pending=l.cancelled||!c?0:Math.max(0,Math.min(own(r,l),r3(dueOf(c)-claimed)));
  let lastAt=null;for(const p of ps)if(p.at&&(!lastAt||p.at>lastAt))lastAt=p.at;
  const start=ts(r.at),age=pending>0.0005?x.now-start:lastAt?ts(lastAt)-start:0;
  const level=l.cancelled?0:age>48*H?2:age>24*H?1:0;
  const label=level?(pending>0.0005?(level===2?'Late funds might affect delivery':'Late payment'):(level===2?'Late funds received, might affect delivery':'Late payment received')):'';
  const status=l.cancelled?'Cancelled':paid>=num(l.amount)-0.0005?'Paid':!c?'Line removed':pending>0.0005?(paid>0.0005?'Part paid':'Pending'):dueOf(c)<=0.0005?'Settled':'Duplicate request';
  const out={paid,pending,lastAt,age,level,label,status};
  cache.set(key,out);return out;
}
function openReq(id){const m=ix().openReq;return m[id]!==undefined?m[id]:(m[id]=r3(sum(ix().reqByCost[id]||[],x=>lineState(x.r,x.l).pending)))}
const requestable=c=>Math.max(0,r3(dueOf(c)-openReq(c._id)));
function costFlag(id){
  const m=ix().costFlag;if(m[id]!==undefined)return m[id];
  let best=null;for(const x of ix().reqByCost[id]||[]){const s=lineState(x.r,x.l);if(s.level&&(!best||s.level>best.level||(s.level===best.level&&s.pending>0)))best=s}
  return m[id]=best;
}
function reqSummary(r){
  const ls=(r.lines||[]).map(l=>({l,s:lineState(r,l)}));
  const asked=sum(ls.filter(x=>!x.l.cancelled),x=>x.l.amount),paid=sum(ls,x=>x.s.paid),pending=sum(ls,x=>x.s.pending);
  const level=Math.max(0,...ls.map(x=>x.s.level));
  const status=ls.every(x=>x.l.cancelled)?'Cancelled':pending>0.0005?(paid>0.0005?'Part paid':'Pending'):paid>=asked-0.0005?'Paid':'Settled';
  let lastAt=null;for(const x of ls)if(x.s.lastAt&&(!lastAt||x.s.lastAt>lastAt))lastAt=x.s.lastAt;
  return {ls,asked,paid,pending,level,status,lastAt};
}
const reqsSorted=()=>ix().reqsSorted;
function jobDelayLevel(job,pendingOnly){
  let m=0;for(const c of linesOf(job))for(const x of ix().reqByCost[c._id]||[]){const s=lineState(x.r,x.l);if(!pendingOnly||s.pending>0.0005)if(s.level>m)m=s.level}
  return m;
}

/* ---------- money & GP (Sales - VAT = Net Sales; Net Sales - Cost (VAT incl.) = GP) ---------- */
function jobCalc(j){
  const cache=ix().jobCalc;if(cache[j.job])return cache[j.job];
  const sale=r3(num(j.sale)),net=r3(sale/vatFactor()),saleVat=r3(sale-net);
  const received=r3(sum(stagesOf(j.job),s=>s.receivedAmt));
  const hasT=j.tally!==null&&j.tally!==undefined&&j.tally!=='',receivable=hasT?r3(num(j.tally)):Math.max(0,r3(sale-received));
  const paid=r3(ix().paidByJob[j.job]||0),cs=linesOf(j.job);
  let budgetTotal=0,variance=0,payable=0;
  for(const c of cs){budgetTotal+=num(c.total);variance+=costVariance(c);payable+=dueOf(c)}
  budgetTotal=r3(budgetTotal);variance=r3(variance);payable=r3(payable);
  const total=r3(budgetTotal-variance);
  const done=costingState(j).done,pending=!done&&budgetTotal===0;
  const gp=(!done||total<=0||isOverhead(j))?null:r3(net-total);
  return cache[j.job]={sale,net,saleVat,received,receivable,paid,payable,budgetTotal,variance,total,ex:total,gp,gpPct:gp===null||!net?null:gp/net,pending,hasT};
}
function jobsSorted(){const x=ix();return x.jobsSorted||(x.jobsSorted=Object.values(S.jobs).sort((a,b)=>COLL.compare(String(a.job),String(b.job))))}
function activeJobs(){const x=ix();return x.activeJobs||(x.activeJobs=jobsSorted().filter(j=>!j.closed))}
const isOverhead=j=>j.job==='GEN';
function saleJobs(){const x=ix();return x.saleJobs||(x.saleJobs=jobsSorted().filter(j=>!isOverhead(j)))}
function totals(js){
  const t={sale:0,net:0,saleVat:0,received:0,receivable:0,paid:0,payable:0,budgetTotal:0,variance:0,total:0,ex:0,gp:0,gpNet:0};
  for(const j of js){const c=jobCalc(j);for(const k of ['sale','net','saleVat','received','receivable','paid','payable','budgetTotal','variance','total','ex'])t[k]+=c[k];if(c.gp!==null){t.gp+=c.gp;t.gpNet+=c.net}}
  for(const k of ['sale','net','saleVat','received','receivable','paid','payable','budgetTotal','variance','total','ex','gp','gpNet'])t[k]=r3(t[k]);
  return t;
}
function startDate(j){if(j.startOn)return j.startOn;if(j.bookedAt)return dayOf(j.bookedAt);const st=stagesOf(j.job);const a=st.map(s=>s.receivedDate).filter(Boolean).sort()[0]||st.map(s=>s.due).filter(Boolean).sort()[0];return a||j.createdAt&&dayOf(j.createdAt)||null}

function openReceipts(j){
  const cache=ix().openRec;if(cache[j.job])return cache[j.job];
  const sts=stagesOf(j.job),open=sts.map(s=>({s,amount:Math.max(0,r3(num(s.amount)-num(s.receivedAmt)))})).filter(x=>x.amount>0.0005);
  const c=num(j.tally),hasT=j.tally!==null&&j.tally!==undefined&&j.tally!=='';
  let left=hasT?c:Math.max(0,num(j.sale)-sum(sts,s=>s.receivedAmt));
  const out=[];
  for(let i=open.length-1;i>=0;i--){const a=Math.min(open[i].amount,left);if(a>0.0005){out.unshift({id:open[i].s._id,job:j.job,stage:open[i].s.stage,gate:open[i].s.gate||'',due:open[i].s.due||null,amount:r3(a)});left=r3(left-a)}}
  if(left>0.0005)out.push({id:null,job:j.job,stage:'Balance not in any payment stage',gate:'',due:null,amount:left});
  return cache[j.job]=out;
}
function expectedDate(j,x){if(x.due)return {date:x.due,from:''};const d=j.deliveryDate;if(d&&(x.gate==='install'||x.gate==='completion'))return {date:d,from:'delivery date'};return {date:null,from:''}}

/* ---------- job status & smart remarks inference ---------- */
function inferStatusFromRemarks(text){
  const t=String(text||'').trim().toLowerCase();
  if(!t)return '';
  if(/\b(on hold|hold|paused|pending client)\b/.test(t))return 'On Hold';
  if(/\b(installed|handover|handed over)\b/.test(t))return 'Installed / Handover';
  if(/\b(installing|installation|fixing on site|site work)\b/.test(t))return 'In Installation';
  if(/\b(delivered|dispatched)\b/.test(t))return 'Delivered';
  if(/\b(ready|ready for delivery)\b/.test(t))return 'Ready for Delivery';
  if(/\b(paint|painting|powder|coating|coated)\b/.test(t))return 'In Painting / Coating';
  if(/\b(fabricat|welding|cutting|steel|aluminium|assembly)\b/.test(t))return 'In Fabrication';
  if(/\b(ordered|material order|po issued)\b/.test(t))return 'Costed / Material Order';
  return '';
}
function effectiveStatus(j){
  if(j.closed)return 'Completed';
  if(j.jobStatus&&JOB_STATUSES.includes(j.jobStatus))return j.jobStatus;
  const inf=inferStatusFromRemarks(j.implRemarks||j.progress);
  if(inf)return inf;
  const st=stageName(j);
  return {Costing:'Awaiting Costing',Fabrication:'In Fabrication','Painting / Coating':'In Painting / Coating',Delivery:'Ready for Delivery',Installation:'In Installation',Closure:'Installed / Handover',Closed:'Completed'}[st]||'Awaiting Costing';
}
const statusTone=st=>STATUS_TONES[st]||'';

/* ---------- job clocks & stages ---------- */
const SLA_STEPS={cost:{name:'Costing',from:'sale',key:'slaCostHours'},order:{name:'Order material',from:'costing',key:'slaOrderHours'},request:{name:'Payment request',from:'material order',key:'slaRequestHours'}};
const slaHours=k=>num(setting(SLA_STEPS[k].key));
function jobClock(j){
  const cache=ix().clock;if(cache[j.job]!==undefined)return cache[j.job];
  if(!j.bookedAt||isOverhead(j)||j.closed||j.deliveredAt||j.installedAt)return cache[j.job]=null;
  const costed=j.firstCostedAt||j.costingDoneAt||null,now=ix().now;
  let paid=null;for(const p of ix().paysByJob[j.job]||[]){const d=p.at||p.date;if(d&&(!paid||d<paid))paid=d}
  const reqAt=ix().firstReqAtByJob[j.job]||null;
  const requested=reqAt||paid||null,ordered=j.materialOrderedAt||requested||null;
  const step=(k,from,done)=>{
    const limit=slaHours(k)*H,due=from?ts(from)+limit:null,late=!!due&&(done?ts(done):now)>due;
    return {k,...SLA_STEPS[k],hours:slaHours(k),start:from,done,due,state:done?'done':!from?'wait':late?'late':'run',late,over:late?(done?ts(done):now)-due:0,left:due&&!done?due-now:0};
  };
  return cache[j.job]=[
    step('cost',j.recostAt||j.bookedAt,j.recostAt?null:costed||(costingState(j).done?j.bookedAt:null)),
    step('order',costed,ordered),
    step('request',ordered,requested)
  ];
}
const lateSteps=j=>(jobClock(j)||[]).filter(s=>s.state==='late');
function costingState(j){
  const cache=ix().costState;if(cache[j.job])return cache[j.job];
  const now=ix().now,has=linesOf(j.job).some(c=>!c.extra),lim=slaHours('cost')*H,lvl=age=>age>=2*lim?3:age>=lim?2:1;
  let out;
  if(j.recostAt){const age=now-ts(j.recostAt),level=lvl(age);out={done:false,recost:true,level,age,label:level===3?'CRITICAL: waiting re-costing':level===2?'Re-costing overdue':'Re-costing'}}
  else if(j.costingDoneAt){const late=j.bookedAt&&ts(j.firstCostedAt||j.costingDoneAt)-ts(j.bookedAt)>lim;out={done:true,late,label:late?'Costed late':'Costed'}}
  else if(!j.bookedAt){const done=has&&!j.costingPending;out={done,label:done?'Costed':'Costing pending',level:0}}
  else{const age=now-ts(j.bookedAt),level=lvl(age);out={done:false,level,age,label:level===3?'CRITICAL: waiting costing':level===2?'Costing overdue':'Waiting for costing'}}
  return cache[j.job]=out;
}
const isCosted=j=>costingState(j).done&&jobCalc(j).budgetTotal>0;
const costLocked=j=>!isOverhead(j)&&costingState(j).done;
function prodState(j,el){
  const cache=ix().prod,key=j.job+'|'+el;if(cache[key])return cache[key];
  const lines=linesOf(j.job).filter(c=>elementOf(c)===el);
  const doneAt=j[el+'DoneAt']||j.deliveredAt;
  const days=num(j[el+'Days']??setting(el+'Days'));
  let out;
  if(doneAt)out={state:'done',at:doneAt,days};
  else if(!lines.length)out={state:'na',days};
  else{
    const allPaid=lines.every(c=>dueOf(c)<=0.0005),pays=lines.flatMap(c=>ix().paysByCost[c._id]||[]).map(p=>p.at||p.date).filter(Boolean).sort();
    if(!j.bookedAt)out={state:allPaid?'paid':pays.length?'run':'wait',days,legacy:true};
    else{
      const start=setting('countStart')==='all'?(allPaid?pays.slice(-1)[0]:null):pays[0];
      if(!start)out={state:'wait',days};
      else{const due=ts(start)+days*DAY,now=ix().now;out={state:now>due?'late':'run',start,due,left:due-now,days}}
    }
  }
  return cache[key]=out;
}
function prodText(p){
  if(p.state==='na')return 'No lines';
  if(p.state==='done')return 'Done '+dt(p.at);
  if(p.state==='wait')return 'Waiting for payment';
  if(p.legacy)return p.state==='paid'?'Paid, in progress':'Part paid, in progress';
  return p.state==='late'?`Overdue by ${dur(p.left)}`:`${dur(p.left)} left (due ${dt(p.due&&new Date(p.due).toISOString())})`;
}
function deliveryState(j){
  const cache=ix().deliv;if(cache[j.job])return cache[j.job];
  const st=costingState(j),cost=st.done||!!st.recost;
  const prodLines=linesOf(j.job).filter(c=>elementOf(c)!=='other'),allPaid=prodLines.every(c=>dueOf(c)<=0.0005);
  const unlocked=cost&&(allPaid||!!j.deliveryDate);
  let planned=j.deliveryDate||null,from=planned?'cost sheet':'';
  if(!planned&&j.bookedAt){const d=['fab','paint'].map(e=>prodState(j,e).due).filter(Boolean);if(d.length){planned=isoDay(new Date(Math.max(...d)));from='countdown'}}
  if(!planned&&j.plannedEnd){planned=j.plannedEnd;from=j.bookedAt?'planned':'sheet'}
  const done=j.deliveredAt||null,late=!done&&!!planned&&planned<today();
  return cache[j.job]={unlocked,allPaid,planned,from,done,late};
}
function installGate(j){
  const tagged=stagesOf(j.job).some(s=>s.gate),open=openReceipts(j);
  const missing=open.filter(x=>x.gate==='advance'||x.gate==='install'),untagged=open.filter(x=>x.id&&!x.gate);
  return {tagged,missing,untagged,ok:tagged&&!missing.length&&!untagged.length};
}
function stageName(j){
  if(j.closed)return 'Closed';
  if(j.installedAt)return 'Closure';
  if(j.deliveredAt)return 'Installation';
  const cs=costingState(j);if(!cs.done&&!cs.recost)return 'Costing';
  for(const e of ['fab','paint']){const p=prodState(j,e);if(p.state!=='done'&&p.state!=='na')return ELEMENTS[e]}
  return 'Delivery';
}
const needsMaterialOrder=j=>!j.closed&&!isOverhead(j)&&costingState(j).done&&!ix().hasPayOrReq.has(j.job);
const pendingRecsFor=stageId=>ix().pendRecByStage[stageId]||[];
const pendingRecsForJob=jobId=>ix().pendRecByJob[jobId]||[];
const installGateReason=g=>!g.tagged?'payment stages not tagged':g.untagged.length?'unpaid payment stage(s) not tagged':`${f(sum(g.missing,x=>x.amount))} ${CUR()} client receipt missing`;
function installOverrideActive(j){
  if(!j||j.closed||isOverhead(j))return null;
  const st=effectiveStatus(j);
  if(!(j.installOverride||j.installedAt||st==='In Installation'||st==='Installed / Handover'))return null;
  const g=installGate(j);if(g.ok)return null;
  return {reason:installGateReason(g),missingAmt:r3(sum(g.missing,x=>x.amount)),by:j.installOverrideByName||nm(j.installOverrideById,''),at:j.installOverrideAt||j.jobStatusAt||j.installedAt||''};
}
function scheduleState(j){
  const cache=ix().sched;if(cache[j.job])return cache[j.job];
  let out;
  const ov=installOverrideActive(j);
  if(j.closed)out={label:'Closed',cls:'ok',reasons:[]};
  else if(ov)out={label:'Override (No Receipt)',cls:'red',reasons:[`CRITICAL: Installation overridden without receipt (${ov.reason})`]};
  else if(j.installedAt)out={label:'Installed',cls:'ok',reasons:[]};
  else if(j.deliveredAt)out={label:'Delivered',cls:'ok',reasons:[]};
  else{
    const d=deliveryState(j),clock=jobClock(j),reasons=lateSteps(j).map(s=>`${s.name} late by ${dur(s.over)}`);
    if(!clock&&needsMaterialOrder(j))reasons.push('Job Not Scheduled / Material Not Ordered');
    for(const e of ['fab','paint'])if(prodState(j,e).state==='late')reasons.push(ELEMENTS[e]+' overdue');
    if(d.late)reasons.push(d.from==='sheet'?'Past sheet date '+dt(d.planned):'Delivery date passed');
    const lvl=jobDelayLevel(j.job,false);
    const pay=lvl===2?'Payment delay might affect delivery':jobDelayLevel(j.job,true)===1?'Payment late':'';
    out=reasons.length?{label:'Delayed',cls:'red',reasons:pay?[...reasons,pay]:reasons}:pay?{label:'At risk',cls:'amber',reasons:[pay]}:{label:'On schedule',cls:'ok',reasons:[]};
  }
  return cache[j.job]=out;
}

/* ---------- unified job log timeline ---------- */
function jobTimeline(j){
  const id=j.job,ev=[];
  const push=(at,kind,title,detail='',amount=null,by='')=>ev.push({at:at||'',kind,title,detail:String(detail||''),amount,by});
  if(j.bookedAt)push(j.bookedAt,'status','Provisional Sale Booked',`Sale ${f(j.sale)} ${CUR()} · ${categoryOf(j)} · ${channelLabel(j)}`,num(j.sale),nm(j.bookedById));
  // Advance & client receipts
  for(const r of ix().recsByJob[id]||[]){
    const tag=r.status==='pending'?'Pending approval':r.status==='rejected'?'Rejected':r.status==='voided'?'Undone / Voided':'Approved';
    const isAdv=/adv/i.test(r.stage||'');
    push(r.approvedAt||r.postedAt||r.date||r.at,'receipt',`${isAdv?'Advance ':''}Receipt (${tag}): ${r.stage||'Stage'}`,[r.cashbookName,r.receivedByName].filter(Boolean).join(' · '),num(r.amount),r.postedByName||nm(r.postedById));
  }
  for(const s of stagesOf(id)){
    const loggedSum=ix().appRecByStage[s._id]||0;
    if(num(s.receivedAmt)-loggedSum>0.0005){
      const isAdv=s.gate==='advance'||/adv/i.test(s.stage||'');
      push(s.receivedDate||s.at,'receipt',`${isAdv?'Advance ':''}Receipt: ${s.stage||'Stage'}`,[s.cashbookName,s.receivedByName].filter(Boolean).join(' · '),r3(num(s.receivedAmt)-loggedSum),byWho(s));
    }
  }
  // Costing, re-costing, extras & cost variances
  if(j.firstCostedAt||j.costingDoneAt)push(j.firstCostedAt||j.costingDoneAt,'costing','Cost Sheet Submitted',`Effective cost ${f(jobCalc(j).total)} ${CUR()} (VAT incl.)`,jobCalc(j).total,nm(j.costingById));
  for(const rev of j.costRevs||[]){
    push(rev.openedAt,'costing',`Re-costing Opened (Rev ${rev.no})`,rev.reason||'',num(rev.total),nm(rev.openedById));
    if(rev.closedAt)push(rev.closedAt,'costing',`Re-costing Submitted (Rev ${rev.no})`,`${f(rev.total)} → ${f(rev.newTotal)} ${CUR()}`,num(rev.newTotal),nm(rev.closedById));
  }
  for(const x of ix().extrasByJob[id]||[])push(x.at,'costing',`Extra Cost Logged: ${x.desc}`,`${EXTRA_KINDS[x.kind]||'Extra'}${x.note?' · '+x.note:''}`,S.costs[x.costId]?num(S.costs[x.costId].total):null,nm(x.byId,x.byName));
  for(const v of varsOf(id))push(v.at,'costing','Cost Variance Booked',`${v.reason||'Unpaid expense written off'}${v.lines?.length?` (${v.lines.length} line${v.lines.length===1?'':'s'})`:''}`,num(v.amount),nm(v.byId,v.byName));
  // Payment requests & supplier payments
  for(const r of ix().reqsByJob[id]||[]){
    const mine=r.lines.filter(l=>l.job===id);
    const amt=r3(sum(mine.filter(l=>!l.cancelled),l=>l.amount));
    push(r.at,'request',`Payment Request ${r.no}`,mine.map(l=>`${l.desc}${l.cancelled?' (cancelled)':''}`).join(', '),amt,byWho(r));
  }
  for(const p of ix().paysByJob[id]||[])push(p.date||p.at,'request',`Supplier Payment: ${p.desc||''}`,[p.supplier,p.requestId,p.cashbookName,p.paidByName].filter(Boolean).join(' · '),num(p.amount),byWho(p));
  // Status updates & milestones
  for(const e of j.statusLog||[])push(e.at,e.kind||'status',e.status?`Status → ${e.status}`:(e.title||'Note'),e.note||'',null,nm(e.byId,e.byName));
  if(j.materialOrderedAt)push(j.materialOrderedAt,'status','Material Ordered','',null,'');
  if(j.fabDoneAt)push(j.fabDoneAt,'status','Fabrication Completed','',null,'');
  if(j.paintDoneAt)push(j.paintDoneAt,'status','Painting / Coating Completed','',null,'');
  if(j.deliveredAt)push(j.deliveredAt,'status','Job Delivered','',null,'');
  if(j.installedAt)push(j.installedAt,'status','Job Installed','',null,'');
  if(j.closedAt)push(j.closedAt,'status','Job Closed','',null,nm(j.closedById));
  // Other: drawings, Tally actual COGS
  for(const d of j.drawings||[])push(d.at,'other',`Drawing Uploaded (${d.kind==='site'?'Site':'Technical'})`,d.name||'',null,nm(d.byId));
  if(j.tallyCogsAt)push(j.tallyCogsAt,'other','Actual Tally Exp Entered',`${f(j.tallyCogs)} ${CUR()}`,num(j.tallyCogs),nm(j.tallyCogsById));
  return ev.sort((a,b)=>String(b.at||'').localeCompare(String(a.at||'')));
}

/* ---------- rolling & predicted cash flow ---------- */
const openingCash=()=>{const v=S.cash.opening?.amount??S.settings.openingCash;return v===null||v===undefined?null:num(v)};
function cashForecast(includeOverdue,includeUnreq,horizonDays,filter){
  const ch=filter?.chan||'all',cat=filter?.cat||'all',filtered=ch!=='all'||cat!=='all';
  const matchJob=j=>isOverhead(j)?!filtered:((ch==='all'||channelOf(j)===ch)&&(cat==='all'||categoryOf(j)===cat));
  const T=today(),end=addDays(T,Number(horizonDays)||60),items=[],undated=[],overdue=[];
  for(const j of activeJobs()){
    if(isOverhead(j)||!matchJob(j))continue;
    for(const x of openReceipts(j)){
      const e=expectedDate(j,x);
      const it={date:e.date,job:j.job,kind:'Receipt',text:`${j.cust}: ${x.stage}`,in:r3(x.amount),out:0};
      if(!e.date)undated.push(it);
      else if(e.date<T){
        overdue.push({...it});
        if(includeOverdue)items.push({...it,date:T,text:it.text+` (overdue since ${dt(e.date)})`});
      }else items.push(it);
    }
  }
  for(const j of jobsSorted()){
    if(!matchJob(j))continue;
    for(const c of linesOf(j.job)){
      for(const x of ix().reqByCost[c._id]||[]){
        const s=lineState(x.r,x.l);if(s.pending<=0.0005)continue;
        let d=dayOf(new Date(ts(x.r.at)+DAY).toISOString());if(d<T)d=T;
        items.push({date:d,job:j.job,kind:'Request',text:`${x.r.no}: ${c.desc}${c.supplier?' ('+c.supplier+')':''}`,in:0,out:r3(s.pending)});
      }
      if(includeUnreq){
        const rest=requestable(c);
        if(rest>0.0005){
          let d=c.payBy||c.planned||j.deliveryDate||T;if(d<T)d=T;
          items.push({date:d,job:j.job,kind:'Payable',text:`${c.desc}${c.supplier?' ('+c.supplier+')':''}: unrequested`,in:0,out:r3(rest)});
        }
      }
    }
  }
  items.sort((a,b)=>a.date.localeCompare(b.date)||b.out-a.out||b.in-a.in);
  const rawOpen=openingCash(),open=filtered?0:(rawOpen||0);let bal=open,low=bal,lowDate=T;
  const rows=items.filter(i=>i.date<=end).map(i=>{bal=r3(bal+i.in-i.out);if(bal<low){low=bal;lowDate=i.date}return {...i,bal}});
  const later=items.filter(i=>i.date>end);

  // Prediction buckets: weekly for 30/60d, monthly for 90/180d
  const buckets=[],useMonthly=Number(horizonDays)>60;
  let bBal=open;
  if(useMonthly){
    const map=new Map();
    let cur=T;while(cur<=end){const k=cur.slice(0,7);if(!map.has(k))map.set(k,{label:`${MON.substr((Number(k.slice(5,7))-1)*3,3)} ${k.slice(0,4)}`,inAmt:0,outAmt:0,endBal:bBal});cur=addDays(cur,15)}
    for(const r of rows){const k=r.date.slice(0,7);if(!map.has(k))map.set(k,{label:k,inAmt:0,outAmt:0,endBal:bBal});const b=map.get(k);b.inAmt=r3(b.inAmt+r.in);b.outAmt=r3(b.outAmt+r.out);b.endBal=r.bal}
    let last=open;for(const b of map.values()){if(b.inAmt===0&&b.outAmt===0)b.endBal=last;else last=b.endBal;b.net=r3(b.inAmt-b.outAmt);buckets.push(b)}
  }else{
    const weeks=Math.ceil(Number(horizonDays)/7);
    for(let w=0;w<weeks;w++){
      const s=addDays(T,w*7),e=addDays(T,Math.min(Number(horizonDays),w*7+6));
      const slice=rows.filter(r=>r.date>=s&&r.date<=e);
      const inAmt=r3(sum(slice,x=>x.in)),outAmt=r3(sum(slice,x=>x.out));
      bBal=r3(bBal+inAmt-outAmt);
      buckets.push({label:`W${w+1}: ${dt(s)} – ${dt(e)}`,inAmt,outAmt,net:r3(inAmt-outAmt),endBal:bBal});
    }
  }
  return {rows,undated,overdue,later,end,open,rawOpen,filtered,totalIn:r3(sum(rows,r=>r.in)),totalOut:r3(sum(rows,r=>r.out)),close:bal,low,lowDate,buckets};
}

/* ---------- notices ---------- */
function alerts(){
  if(ix().alerts)return ix().alerts;
  const out=[],T=today(),now=ix().now;
  for(const j of activeJobs()){if(isOverhead(j))continue;
    const name=`Job ${j.job} · ${j.cust}`,href='#job-'+j.job,cs=costingState(j);
    const clock=jobClock(j);
    if(cs.level===3&&!j.deliveredAt)out.push({lvl:'red',kind:'Costing',text:`${name}: CRITICAL, waiting ${cs.recost?'re-costing':'costing'} for ${dur(cs.age)}`,href});
    else if(cs.level===2&&!j.deliveredAt)out.push({lvl:'amber',kind:'Costing',text:`${name}: reminder, ${cs.recost?'re-costing':'costing'} not done after ${dur(cs.age)}`,href});
    for(const s of lateSteps(j))if(s.k!=='cost')out.push({lvl:s.over>=s.hours*H?'red':'amber',kind:'Job delay',text:`${name}: ${s.name.toLowerCase()} late by ${dur(s.over)} (limit ${s.hours} h from ${s.from})`,href});
    if(!clock&&needsMaterialOrder(j))out.push({lvl:'red',kind:'Scheduling',text:`${name}: Job Not Scheduled / Material Not Ordered`,href});
    const ov=installOverrideActive(j);
    if(ov)out.push({lvl:'red',kind:'Install Override',text:`${name}: CRITICAL — Installation overridden without client receipt (${ov.reason})`,href});
    for(const e of ['fab','paint']){const p=prodState(j,e);if(p.state==='late'&&!j.deliveredAt)out.push({lvl:'amber',kind:ELEMENTS[e],text:`${name}: ${ELEMENTS[e].toLowerCase()} overdue by ${dur(p.left)}`,href})}
    const d=deliveryState(j);
    if(d.late&&d.from!=='sheet')out.push({lvl:'red',kind:'Delivery',text:`${name}: delivery date ${dt(d.planned)} has passed`,href});
    const od=openReceipts(j).filter(x=>x.due&&x.due<T);
    if(od.length)out.push({lvl:'amber',kind:'Client receipt',text:`${name}: client receipt ${f(sum(od,x=>x.amount))} overdue since ${dt(od.map(x=>x.due).sort()[0])}`,href});
  }
  for(const r of reqsSorted()){const s=reqSummary(r),late=s.ls.filter(x=>x.s.level&&x.s.pending>0.0005);if(!late.length)continue;
    const worst=Math.max(...late.map(x=>x.s.level));
    out.push({lvl:'red',kind:'Payment',text:`${r.no}: ${worst===2?'late funds might affect delivery':'late payment'}, ${seesCost()?f(sum(late,x=>x.s.pending))+' ':''}pending for ${dur(now-ts(r.at))} (job ${[...new Set(late.map(x=>x.l.job))].join(', ')})`,href:'#pr-'+r.no});
  }
  for(const x of list('extras')){const j=S.jobs[x.job];if(!j||j.closed)continue;
    const c=S.costs[x.costId];
    if(seesCost()&&c&&num(c.total)===0)out.push({lvl:'amber',kind:'Extra cost',text:`${x.job==='GEN'?'General Cost':`Job ${x.job} · ${j.cust}`}: price needed for extra "${x.desc}"`,href:'#job-'+x.job});
  }
  return ix().alerts=out.sort((a,b)=>(a.lvl===b.lvl?0:a.lvl==='red'?-1:1));
}

/* ---------- cashbook ledger master ---------- */
const cashbookList=()=>list('cashbooks').slice().sort((a,b)=>String(a.name||'').localeCompare(String(b.name||'')));
const cashbookOpts=sel=>cashbookList().map(c=>`<option value="${esc(c._id)}" ${c._id===sel?'selected':''}>${esc(c.name)}${c.holder?' ('+esc(c.holder)+')':''}</option>`).join('');
function cashbookLedger(cb){
  const match=x=>x.cashbookId===cb._id||(cb.name&&x.cashbookName===cb.name),rows=[];
  for(const s of list('stages')){const amt=num(s.receivedAmt);if(amt>0&&match(s)){const j=S.jobs[s.job];rows.push({date:s.receivedDate||dayOf(s.at)||'',ord:0,job:s.job,kind:'Client Receipt',desc:`${j?.cust?j.cust+' · ':''}${s.stage||'Receipt'}`,by:s.receivedByName||byWho(s)||'',inAmt:r3(amt),outAmt:0})}}
  for(const p of list('payments')){const amt=num(p.amount);if(amt>0&&match(p))rows.push({date:p.date||dayOf(p.at)||'',ord:1,job:p.job,kind:'Supplier Payment',desc:`${p.supplier?p.supplier+' · ':''}${p.desc||'Payment'}${p.requestId?' ('+p.requestId+')':''}`,by:p.paidByName||byWho(p)||'',inAmt:0,outAmt:r3(amt)})}
  rows.sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||a.ord-b.ord);
  const opening=r3(num(cb.opening));let bal=opening;
  const ledgerRows=rows.map(r=>{bal=r3(bal+r.inAmt-r.outAmt);return {...r,bal}});
  return {rows:ledgerRows,opening,totalIn:r3(sum(ledgerRows,r=>r.inAmt)),totalOut:r3(sum(ledgerRows,r=>r.outAmt)),balance:bal};
}
