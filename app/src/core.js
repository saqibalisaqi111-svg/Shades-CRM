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
// A record with a wrong type in a list or name field (an old import, a hand edit) must not blank a screen.
const records=v=>Array.isArray(v)?v.filter(x=>x&&typeof x==='object'&&!Array.isArray(x)):[];
function tidy(coll,d){
  if(coll==='jobs'){for(const k of ['items','drawings','costRevs'])if(d[k]!==undefined&&d[k]!==null)d[k]=records(d[k]);
    if(d.costRevs)d.costRevs=d.costRevs.map(r=>({...r,lines:records(r.lines)}))}
  else if(coll==='requests')d.lines=records(d.lines);
  else if(coll==='suppliers')d.name=String(d.name??'');
  return d;
}

const CATS=['Aluminium','Iron / MS','Glass','Sheets and panels','Powder coating / painting','Fabric / shade cloth','Ceiling / gypsum','Civil work','Decking','Electrical','Fittings and accessories','Outsourced fabrication','Labour / installation','Transport / crane','Food and fuel','Commission','Other'];
const ELEMENTS={fab:'Fabrication',paint:'Painting',other:'Other'};
const GATES={advance:'Advance',install:'Before installation',completion:'On completion'};
const ROLES={sales:'Sales',impl:'Implementation',accounts:'Accounts',admin:'Admin'};
const DRAWING_EXTS=['.png','.jpg','.jpeg','.webp','.gif','.pdf','.dwg','.dxf'];
const DRAWING_KINDS={fabrication:'Fabrication',site:'Site / layout'};
const drawKind=d=>DRAWING_KINDS[d?.kind]?d.kind:'fabrication';
const METHODS=['Bank transfer','Cash','Cheque','Petty cash'];
const CHANNELS={standard:'Standard Sales',commercial_admin:'Commercial Sales Admin',sales_admin:'Sales By Admin'};
const JOB_CATEGORIES=['Commercial Projects','Events','Residential','3rd Party Goods','General'];
/* Products are an Admin-managed list (Settings → productCatalog). A product pre-selects a category; each sale line
   keeps its own category: 3rd Party and Services Outsource lines take a supplier. */
const ITEM_CATS={fab:'In-house fabrication',thirdparty:'3rd Party',svc_in:'Services In-house',svc_out:'Services Outsource'};
const SUPPLIER_CATS=['thirdparty','svc_out'];
const DEFAULT_CATALOG=[
  {name:'Pergola',cat:'fab',items:[{name:'Aluminium pergola'},{name:'Iron / MS pergola'}]},
  {name:'Shade',cat:'fab',items:[{name:'Fabric shade'},{name:'Polycarbonate shade'}]},
  {name:'Roof',cat:'fab',items:[{name:'Sandwich panel roof'},{name:'Glass roof'}]},
  {name:'Gates, doors & handrails',cat:'fab',items:[{name:'Gate'},{name:'Door'},{name:'Handrail'},{name:'Mashrabiya'}]},
  {name:'Decking',cat:'fab',items:[{name:'WPC decking'}]},
  {name:'3rd Party',cat:'thirdparty',items:[]},
  {name:'Services',cat:'',items:[{name:'Civil work'},{name:'Electrical work'},{name:'Installation'}]}
];
const catalog=()=>Array.isArray(S.settings.productCatalog)&&S.settings.productCatalog.length?S.settings.productCatalog:DEFAULT_CATALOG;
const catalogProduct=name=>catalog().find(p=>p.name===name);
const lineCat=it=>ITEM_CATS[it?.category]?it.category:'fab';
const DEFAULTS={slaCostHours:48,slaOrderHours:48,slaRequestHours:12,fabDays:10,paintDays:3,deliverDays:25,vatPct:5,countStart:'first',salesSeesCost:false,brand:'Shades CRM',currency:'OMR'};
const COLS=['jobs','stages','costs','payments','suppliers','materials','requests','receipts','log','cashbooks','extras'];
// Extra material, delivery or fixing charges added to a job later. Each is a cost line (our cost only) plus a time-stamped log entry without money.
const EXTRA_KINDS={material:'Extra Material',delivery:'Delivery',fixing:'Fixing Charges',other:'Other Extra'};
const EXTRA_CAT={material:'Other',delivery:'Transport / crane',fixing:'Labour / installation',other:'Other'};

const S={jobs:{},stages:{},costs:{},payments:{},suppliers:{},materials:{},requests:{},receipts:{},log:{},roles:{},members:{},cashbooks:{},extras:{},settings:{},cash:{}};
let db=null,userCap=null,canWrite=true,myId=null,myName='',isOwner=false,viewAs='';
const who={get value(){return myName||'User'}};
const list=k=>ix().lists[k]||(ix().lists[k]=Object.values(S[k]));
function setting(k){
  if(S.settings[k]!==undefined&&S.settings[k]!==null&&S.settings[k]!=='')return S.settings[k];
  return DEFAULTS[k];
}
// Client prices include VAT; cost lines carry the amount before VAT, the VAT and the total.
const vatRate=()=>num(setting('vatPct'))/100;
const exVat=v=>num(v)/(1+vatRate());
// VAT on a cost: what was typed, or the standard rate when left blank. null when it is not a valid amount.
const vatOn=(ex,typed)=>String(typed??'').trim()===''?r3(ex*vatRate()):(v=>v!==null&&v>=0?r3(v):null)(dec(typed));
const shownVat=c=>c._id&&Math.abs(num(c.vat)-r3(num(c.ex)*vatRate()))>0.0005?num(c.vat):'';
const CUR=()=>String(setting('currency')||'OMR').replace(/[<>&"']/g,'');

/* ---------- permissions & names ---------- */
function baseRole(){if(isOwner)return 'admin';const r=myId&&S.roles[myId];return r&&ROLES[r.role]?r.role:null}
function role(){const b=baseRole();return b==='admin'&&viewAs?viewAs:b}
const PERMS={sales:['sale','extra'],impl:['cost','request','stage','master','export','extra'],accounts:['pay','receipt','export','cash','tally','book']};
function can(a){const r=role();if(!r)return false;if(a!=='export'&&!canWrite)return false;return r==='admin'||PERMS[r].includes(a)}
const isAdmin=()=>role()==='admin';
// Has Accounts entered this payment, sale or cost line in the accounting system? A later change of amount re-opens it.
const accState=(r,amount)=>!r?.accAt?'no':Math.abs(num(r.accAmt)-num(amount))>0.0005?'changed':'booked';
const seesCost=()=>{const r=role();return r==='admin'||r==='impl'||r==='accounts'||(r==='sales'&&setting('salesSeesCost'))};
const canPostReceipt=()=>can('receipt')||(canWrite&&(role()==='sales'||role()==='impl'));
const names={},wantNames=new Set();
function nm(id,fallback){if(id){if(names[id])return esc(names[id]);wantNames.add(id)}return esc(fallback==='Import'?'From sheet':fallback||(id?'User':''))}
const byWho=r=>nm(r&&r.byId,r&&r.byName);

/* ---------- single-pass render cache (IX) ---------- */
let IX=null;
function ts(s){if(!s)return NaN;const m=ix().ts;let v=m.get(s);if(v===undefined){v=Date.parse(s);m.set(s,v)}return v}
function ix(){
  if(IX)return IX;
  const costsByJob={},stagesByJob={},paysByCost={},paysByJob={},reqByCost={},paysByReqLine={},paidByCost={},paidByJob={};
  const reqMinAtByJob={},hasPayOrReq=new Set(),tsMap=new Map();
  const dNow=new Date(),now=dNow.getTime(),todayStr=isoDay(dNow);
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
  const reqs=Object.values(S.requests).filter(r=>r.lines).sort((a,b)=>a.at===b.at?0:a.at<b.at?1:-1);
  for(const r of reqs)for(const l of r.lines){
    (reqByCost[l.costId]=reqByCost[l.costId]||[]).push({r,l});
    if(!l.cancelled){
      hasPayOrReq.add(l.job);
      if(r.at&&(!reqMinAtByJob[l.job]||r.at<reqMinAtByJob[l.job]))reqMinAtByJob[l.job]=r.at;
    }
  }
  return IX={
    now,today:todayStr,ts:tsMap,dt:new Map(),lists:{},
    costsByJob,stagesByJob,paysByCost,paysByJob,reqByCost,paysByReqLine,paidByCost,paidByJob,
    reqsSorted:reqs,reqMinAtByJob,hasPayOrReq,
    lineState:new Map(),openReq:{},costFlag:{},
    costState:{},clock:{},openRec:{},jobCalc:{},sched:{},deliv:{},prod:{},alerts:null,
    jobsSorted:null,activeJobs:null,saleJobs:null
  };
}
const linesOf=j=>ix().costsByJob[j]||[];
const stagesOf=j=>ix().stagesByJob[j]||[];
const sum=(a,fn)=>a.reduce((t,x)=>t+num(fn(x)),0);
const costPaid=id=>r3(ix().paidByCost[id]||0);
const dueOf=c=>Math.max(0,r3(num(c.total)-costPaid(c._id)));
function elementOf(c){
  if(ELEMENTS[c.element])return c.element;
  if(c.cat==='Powder coating / painting')return 'paint';
  return ['Transport / crane','Food and fuel','Commission'].includes(c.cat)?'other':'fab';
}
const typeOf=c=>c.type||(c.cat==='Outsourced fabrication'||(c.supplier&&!c.materialId)?'third':'material');
const channelOf=j=>CHANNELS[j?.saleChannel]?j.saleChannel:'standard';
const channelLabel=j=>CHANNELS[channelOf(j)];
const categoryOf=j=>JOB_CATEGORIES.includes(j?.jobCategory)?j.jobCategory:'General';
function itemsSummaryText(items){
  return (items||[]).map(it=>{
    if(!it||!it.product)return '';
    const bits=[it.itemName||it.product,it.variation,it.customSpec].filter(Boolean);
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
  const status=l.cancelled?'Cancelled':paid>=num(l.amount)-0.0005?'Paid':!c?'Line removed':pending>0.0005?(paid>0.0005?'Part paid':'Pending'):dueOf(c)<=0.0005?'Settled outside request':'Duplicate request';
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

/* ---------- money ---------- */
function jobCalc(j){
  const cache=ix().jobCalc;if(cache[j.job])return cache[j.job];
  const sale=num(j.sale),net=exVat(sale),received=sum(stagesOf(j.job),s=>s.receivedAmt);
  const hasT=j.tally!==null&&j.tally!==undefined&&j.tally!=='',receivable=hasT?num(j.tally):Math.max(0,sale-received);
  const paid=ix().paidByJob[j.job]||0,cs=linesOf(j.job);
  let payable=0,total=0,ex=0;
  for(const c of cs){ex+=num(c.ex);total+=num(c.total);payable+=dueOf(c)}
  const done=costingState(j).done,pending=!done&&total===0;
  const gp=(!done||ex<=0||j.job==='GEN')?null:r3(net-ex);
  return cache[j.job]={sale,net,received,receivable,paid,payable,ex,total,gp,gpPct:gp===null||!net?null:gp/net,pending,hasT};
}
function jobsSorted(){const x=ix();return x.jobsSorted||(x.jobsSorted=Object.values(S.jobs).sort((a,b)=>COLL.compare(String(a.job),String(b.job))))}
function activeJobs(){const x=ix();return x.activeJobs||(x.activeJobs=jobsSorted().filter(j=>!j.closed))}
const isOverhead=j=>j.job==='GEN';
function saleJobs(){const x=ix();return x.saleJobs||(x.saleJobs=jobsSorted().filter(j=>!isOverhead(j)))}
function totals(js){const t={sale:0,net:0,received:0,receivable:0,paid:0,payable:0,gp:0,gpNet:0,ex:0,total:0};for(const j of js){const c=jobCalc(j);for(const k of ['sale','net','received','receivable','paid','payable','ex','total'])t[k]+=c[k];if(c.gp!==null){t.gp+=c.gp;t.gpNet+=c.net}}return t}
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

/* ---------- job stages ---------- */
/* The job clock: each step has a time limit counted from the step before it. It runs only until delivery.
   A later event proves the earlier ones happened, so a job is never marked late for a step it has passed. */
const SLA_STEPS={cost:{name:'Costing',from:'sale',key:'slaCostHours'},order:{name:'Order material',from:'costing',key:'slaOrderHours'},request:{name:'Payment request',from:'material order',key:'slaRequestHours'}};
const slaHours=k=>num(setting(SLA_STEPS[k].key));
function materialDates(j){
  const done=j.fabDoneAt||null;
  let paid=null;for(const p of ix().paysByJob[j.job]||[]){const d=p.at||p.date;if(d&&(!paid||d<paid))paid=d}
  const requested=jobMaterialReqAt(j)||paid||done;
  return {ordered:j.materialOrderedAt||requested,requested};
}
// null for jobs with no clock: not booked in the CRM, overhead, delivered or closed.
function jobClock(j){
  const cache=ix().clock;if(cache[j.job]!==undefined)return cache[j.job];
  if(!j.bookedAt||isOverhead(j)||j.closed||j.deliveredAt||j.installedAt)return cache[j.job]=null;
  const m=materialDates(j),costed=j.firstCostedAt||j.costingDoneAt||null,now=ix().now;
  const step=(k,from,done)=>{
    const limit=slaHours(k)*H,due=from?ts(from)+limit:null,late=!!due&&(done?ts(done):now)>due;
    return {k,...SLA_STEPS[k],hours:slaHours(k),start:from,done,due,state:done?'done':!from?'wait':late?'late':'run',late,over:late?(done?ts(done):now)-due:0,left:due&&!done?due-now:0};
  };
  const steps=[step('cost',j.recostAt||j.bookedAt,j.recostAt?null:costed||(costingState(j).done?j.bookedAt:null)),
    step('order',costed,m.ordered),step('request',m.ordered,m.requested)];
  return cache[j.job]=steps;
}
const lateSteps=j=>(jobClock(j)||[]).filter(s=>s.state==='late');
function costingState(j){
  const cache=ix().costState;if(cache[j.job])return cache[j.job];
  const now=ix().now,has=linesOf(j.job).some(c=>!c.extra),lim=slaHours('cost')*H,lvl=age=>age>=1.5*lim?3:age>=lim?2:1;
  let out;
  if(j.recostAt){const age=now-ts(j.recostAt),level=lvl(age);out={done:false,recost:true,level,age,label:level===3?'CRITICAL: waiting re-costing':level===2?'Re-costing overdue':'Re-costing'}}
  else if(j.costingDoneAt){const late=j.bookedAt&&ts(j.firstCostedAt||j.costingDoneAt)-ts(j.bookedAt)>lim;out={done:true,late,label:late?'Costed late':'Costed'}}
  else if(!j.bookedAt){const done=has&&!j.costingPending;out={done,label:done?'Costed':'Costing pending',level:0}}
  else{const age=now-ts(j.bookedAt),level=lvl(age);out={done:false,level,age,label:level===3?'CRITICAL: waiting costing':level===2?'Costing overdue':'Waiting for costing'}}
  return cache[j.job]=out;
}
const isCosted=j=>costingState(j).done&&jobCalc(j).ex>0;
const costLocked=j=>j.job!=='GEN'&&costingState(j).done;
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
const jobMaterialReqAt=j=>j.materialRequestedAt||ix().reqMinAtByJob[j.job]||null;
const pendingRecsFor=stageId=>list('receipts').filter(r=>r.stageId===stageId&&r.status==='pending');
function fabDaysInfo(j){
  const target=num(j.fabDays??setting('fabDays'));
  const pays=ix().paysByJob[j.job]||[];
  let firstPay=null;for(const p of pays){const d=p.at||p.date;if(d&&(!firstPay||d<firstPay))firstPay=d}
  const start=firstPay||null,end=j.fabDoneAt||j.deliveredAt||null;
  if(!start)return {start:null,end,elapsed:0,target,label:`0 / ${target}d`};
  const elapsed=Math.max(0,Math.floor(((end?ts(end):ix().now)-ts(start))/DAY));
  return {start,end,elapsed,target,over:elapsed>target&&!end,label:`${elapsed} / ${target}d${end?' (done)':''}`};
}
function scheduleState(j){
  const cache=ix().sched;if(cache[j.job])return cache[j.job];
  let out;
  if(j.closed)out={label:'Closed',cls:'ok',reasons:[]};
  else if(j.installedAt)out={label:'Installed',cls:'ok',reasons:[]};
  else if(j.deliveredAt)out={label:'Delivered',cls:'ok',reasons:[]};
  else{
    const d=deliveryState(j),clock=jobClock(j),reasons=lateSteps(j).map(s=>`${s.name} late by ${dur(s.over)}`);
    // Jobs carried over without a booking time have no clock: keep the plain checks for them.
    if(!clock&&needsMaterialOrder(j))reasons.push('Job Not Scheduled / Material Not Ordered');
    for(const e of ['fab','paint'])if(prodState(j,e).state==='late')reasons.push(ELEMENTS[e]+' overdue');
    if(d.late)reasons.push(d.from==='sheet'?'Past sheet date '+dt(d.planned):'Delivery date passed');
    const lvl=jobDelayLevel(j.job,false);
    const pay=lvl===2?'Payment delay might affect delivery':jobDelayLevel(j.job,true)===1?'Payment late':'';
    out=reasons.length?{label:'Delayed',cls:'red',reasons:pay?[...reasons,pay]:reasons}:pay?{label:'At risk',cls:'amber',reasons:[pay]}:{label:'On schedule',cls:'ok',reasons:[]};
  }
  return cache[j.job]=out;
}

/* ---------- notices (computed live from the clocks) ---------- */
function alerts(){
  if(ix().alerts)return ix().alerts;
  const out=[],T=today(),now=ix().now;
  for(const j of activeJobs()){if(isOverhead(j))continue;
    const name=`Job ${j.job} · ${j.cust}`,href='#job-'+j.job,cs=costingState(j);
    const clock=jobClock(j);
    if(cs.level===3&&!j.deliveredAt)out.push({lvl:'red',kind:'Costing',text:`${name}: CRITICAL, waiting ${cs.recost?'re-costing':'costing'} for ${dur(cs.age)}`,href});
    else if(cs.level===2&&!j.deliveredAt)out.push({lvl:'amber',kind:'Costing',text:`${name}: reminder, ${cs.recost?'re-costing':'costing'} not done after ${dur(cs.age)}`,href});
    // A step is a warning when late, critical once it has taken twice its limit.
    for(const s of lateSteps(j))if(s.k!=='cost')out.push({lvl:s.over>=s.hours*H?'red':'amber',kind:'Job delay',text:`${name}: ${s.name.toLowerCase()} late by ${dur(s.over)} (limit ${s.hours} h from ${s.from})`,href});
    if(!clock&&needsMaterialOrder(j))out.push({lvl:'red',kind:'Scheduling',text:`${name}: Job Not Scheduled / Material Not Ordered`,href});
    for(const e of ['fab','paint']){const p=prodState(j,e);if(p.state==='late'&&!j.deliveredAt)out.push({lvl:'amber',kind:ELEMENTS[e],text:`${name}: ${ELEMENTS[e].toLowerCase()} overdue by ${dur(p.left)}`,href})}
    const d=deliveryState(j);
    if(d.late&&d.from!=='sheet')out.push({lvl:'red',kind:'Delivery',text:`${name}: delivery date ${dt(d.planned)} has passed`,href});
    const od=openReceipts(j).filter(x=>x.due&&x.due<T);
    if(od.length)out.push({lvl:'amber',kind:'Client receipt',text:`${name}: client receipt ${f(sum(od,x=>x.amount))} overdue since ${dt(od.map(x=>x.due).sort()[0])}`,href});
  }
  // Extra material: everyone is told for 7 days; whoever sees costs is reminded until a price is entered.
  for(const x of list('extras')){const j=S.jobs[x.job];if(!j||j.closed)continue;
    const name=x.job==='GEN'?'General Cost':`Job ${x.job} · ${j.cust}`,what=`${x.desc}${num(x.qty)!==1?' × '+f(x.qty):''}`,c=S.costs[x.costId];
    if(now-ts(x.at)<7*DAY)out.push({lvl:'amber',kind:'Extra material',text:`${name}: ${(EXTRA_KINDS[x.kind]||'Extra').toLowerCase()} added, ${what}, ${dtm(x.at)}${x.byName?' by '+x.byName:''}`,href:seesCost()?'#job-'+x.job:'#extra'});
    if(seesCost()&&c&&num(c.total)===0)out.push({lvl:'amber',kind:'Extra material',text:`${name}: price needed for extra "${what}"`,href:'#job-'+x.job});
  }
  for(const r of reqsSorted()){const s=reqSummary(r),late=s.ls.filter(x=>x.s.level&&x.s.pending>0.0005);if(!late.length)continue;
    const worst=Math.max(...late.map(x=>x.s.level));
    out.push({lvl:'red',kind:'Payment',text:`${r.no}: ${worst===2?'late funds might affect delivery':'late payment'}, ${seesCost()?f(sum(late,x=>x.s.pending))+' ':''}pending for ${dur(now-ts(r.at))} (job ${[...new Set(late.map(x=>x.l.job))].join(', ')})`,href:'#pr-'+r.no});
  }
  return ix().alerts=out.sort((a,b)=>(a.lvl===b.lvl?0:a.lvl==='red'?-1:1));
}

/* ---------- cashbook ledger master ---------- */
const CB_TYPES=['Cash','Bank','Petty Cash','Other'];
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
