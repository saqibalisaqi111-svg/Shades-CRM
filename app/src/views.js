/* ---------- shared UI helpers ---------- */
const chip=(t,cls)=>`<span class="chip ${cls||''}">${t}</span>`;
const costChip=j=>{const c=costingState(j);return chip(c.label,c.done?(c.late?'amber':'ok'):c.level===3?'crit':c.level===2||c.recost?'amber':'')+(!c.done&&c.age?`<div class="by">${dur(c.age)} since ${c.recost?'reopened':'booking'}</div>`:'')};
const schedChip=j=>{const s=scheduleState(j);return chip(s.label,s.cls)+(s.reasons.length?`<div class="by">${s.reasons.map(esc).join('<br>')}</div>`:'')};
const chanChip=j=>{const ch=channelOf(j);return chip(channelLabel(j),ch==='commercial_admin'?'blue':ch==='sales_admin'?'gold':'')};
const catChip=j=>chip(categoryOf(j),categoryOf(j)==='Commercial Projects'?'blue':categoryOf(j)==='Events'?'gold':'');
const statusChip=st=>chip(esc(st||'—'),statusTone(st));
const drawingUrl=(job,id)=>window.crmFiles?window.crmFiles.url(job,id):'/api/file?job='+encodeURIComponent(job)+'&id='+encodeURIComponent(id);
const drawingsBtn=j=>(j.drawings||[]).length?`<button type="button" class="small ghost" data-act="viewDrawings" data-id="${esc(j.job)}">View Drawings (${j.drawings.length})</button>`:'';
const Q={summary:'',jobs:'',suppliers:'',commercial:'',events:'',crmlog:'',recJob:''};
const hit=(q,...v)=>!q.trim()||v.join(' ').toLowerCase().includes(q.trim().toLowerCase());
const searchBox=(name,ph)=>`<input type="search" data-q="${name}" value="${esc(Q[name])}" placeholder="${ph}" aria-label="${ph}">`;
const jobName=id=>id==='GEN'?'General':id;
const jobLink=id=>`<a href="#job-${esc(id)}"><b>${esc(jobName(id))}</b></a>`;
const opts=(obj,sel)=>Object.entries(obj).map(([k,v])=>`<option value="${k}" ${k===sel?'selected':''}>${esc(v)}</option>`).join('');
const optList=(arr,sel)=>arr.map(v=>`<option ${v===sel?'selected':''}>${esc(v)}</option>`).join('');
const empty=(n,t)=>`<tr><td colspan="${n}">${t}</td></tr>`;
const seg=(name,cur,items)=>`<div class="seg">${items.map(([k,l])=>`<button type="button" class="${cur===k?'on':''}" data-seg="${name}" data-k="${k}">${l}</button>`).join('')}</div>`;
const subtabs=(name,cur,items,cls='')=>`<div class="subtabs${cls?' '+cls:''}" role="tablist">${items.map(([k,l,n,warn])=>`<button type="button" role="tab" aria-selected="${cur===k}" class="${cur===k?'on':''}" data-seg="${name}" data-k="${k}">${l}${n!==undefined&&n!==null?`<span class="st-n${warn?' warn':''}">${n}</span>`:''}</button>`).join('')}</div>`;
const kpiGrid=items=>`<div class="kpis">${items.filter(Boolean).map(([lbl,big,sub,cls,go,subCls])=>`<div class="kpi${cls?' '+cls:''}"${go||''}><span>${lbl}</span><div class="big">${big}</div>${sub!==undefined?`<span${subCls?` class="${subCls}"`:''}>${sub}</span>`:''}</div>`).join('')}</div>`;

let PAGE_SIZE=50;const pages={};
const sortCmp=(x,y,dir)=>{if(x===null||y===null)return (x===null)-(y===null);const r=typeof x==='number'&&typeof y==='number'?x-y:COLL.compare(String(x),String(y));return dir==='asc'?r:-r};
function sortRows(rows,keys,sortIdx=0){
  const st=keys?sortState[sortKey(sortIdx)]:null;if(!st)return rows;
  const ks=rows.map(r=>{const v=keys(r)[st.col];return v===undefined||v===''?null:typeof v==='string'?v.toLowerCase():v});
  return rows.map((r,i)=>i).sort((a,b)=>sortCmp(ks[a],ks[b],st.dir)||a-b).map(i=>rows[i]);
}
function pageSlice(key,rows,keys,sortIdx=0){
  rows=sortRows(rows,keys,sortIdx);
  const sig=JSON.stringify([view,F,Q,sortState[sortKey(sortIdx)]||null]);let pg=pages[key];if(!pg||pg.sig!==sig)pg=pages[key]={p:0,sig};
  const total=rows.length,n=Math.max(1,Math.ceil(total/PAGE_SIZE)),p=pg.p=Math.min(Math.max(0,pg.p),n-1),start=p*PAGE_SIZE,end=Math.min(total,start+PAGE_SIZE);
  return {rows:rows.slice(start,end),pager:n>1?`<div class="pager"><span>Showing ${start+1}–${end} of ${total} · Page ${p+1} of ${n}</span><div class="btn-row"><button type="button" class="small ghost" data-act="page" data-key="${key}" data-p="0" ${p<=0?'disabled':''}>« First</button><button type="button" class="small ghost" data-act="page" data-key="${key}" data-p="${p-1}" ${p<=0?'disabled':''}>← Prev</button><button type="button" class="small ghost" data-act="page" data-key="${key}" data-p="${p+1}" ${p>=n-1?'disabled':''}>Next →</button><button type="button" class="small ghost" data-act="page" data-key="${key}" data-p="${n-1}" ${p>=n-1?'disabled':''}>Last »</button></div></div>`:''};
}
const pagedTbl=(key,cols,items,keys,row,foot='',emptyMsg='Nothing here.')=>{const pg=pageSlice(key,items,keys);
  return tbl(cols,(pg.rows.map(row).join('')||empty(cols.length,emptyMsg))+foot,`data-paged="${key}"`)+pg.pager};
const txt=h=>String(h??'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
const tbl=(cols,body,extra='')=>`<div class="scroll"><table${extra?' '+extra:''}><thead><tr>${cols.map(c=>Array.isArray(c)?`<th class="${c[1]}">${c[0]}</th>`:`<th>${c}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
const jobSub=j=>`<td><b>${esc(j.job)}</b></td><td>${esc(j.cust)}<div class="by">${esc(j.loc||'')}</div></td>`;
const scopeTd=j=>`<td>${esc(j.desc||j.progress||'')}${j.items?.length?`<div class="by">${esc(itemsSummaryText(j.items))}</div>`:''}</td>`;
const quickStatusSel=j=>{
  const st=effectiveStatus(j);
  if(!can('status')||j.closed)return statusChip(st);
  const gateOk=installGate(j).ok;
  return `<select class="quick-stat" data-tone="${statusTone(st)}" data-quick-status="${esc(j.job)}" aria-label="Status for job ${esc(j.job)}">${JOB_STATUSES.filter(s=>s!=='Completed'||s===st).map(s=>{
    const isInst=s==='In Installation'||s==='Installed / Handover';
    const lbl=!gateOk&&isInst&&can('stage')?`${s} (Override — no receipt)`:s;
    const dis=!gateOk&&isInst&&!can('stage')&&s!==st?' disabled':'';
    return `<option value="${esc(s)}" ${s===st?'selected':''}${dis}>${esc(lbl)}</option>`;
  }).join('')}</select>`;
};
const quickRemarkInput=j=>!can('status')||j.closed?esc(j.implRemarks||j.progress||''):`<input class="quick-remark" data-quick-remark="${esc(j.job)}" value="${esc(j.implRemarks||j.progress||'')}" placeholder="Type remark &amp; press Enter…" aria-label="Remark for job ${esc(j.job)}">`;

/* ---------- filters ---------- */
const F={
  from:'',to:'',period:'all',sum:'open',sup:'running',dash:'sales',dashStatus:'all',
  jobs:'open',req:'open',recTab:'open',
  cashTab:'forecast',cashStat:'all',horizon:'60',overdue:'no',includeUnreq:'yes',
  chan:'all',cat:'all',crmStat:'open',logKind:'all',
  commTab:'jobs',commChan:'all',commStat:'open',
  evTab:'jobs',evChan:'all',evStat:'open',
  adminTab:'team',matTab:'list',extraTab:'log',varTab:'pending',jobCostTab:'material',jobPayTab:'requests'
};
const inRange=d=>(!F.from||(d&&d>=F.from))&&(!F.to||(d&&d<=F.to));
const matchCC=(j,ch='chan',cat='cat')=>(F[ch]==='all'||channelOf(j)===F[ch])&&(F[cat]==='all'||categoryOf(j)===F[cat]);
const chanSelect=(key='chan')=>`<label>Channel <select data-filter="${key}" aria-label="Channel">${opts({all:'All Channels',...saleChannelMap()},F[key])}</select></label>`;
const catSelect=(key='cat')=>`<label>Category <select data-filter="${key}" aria-label="Category"><option value="all" ${F[key]==='all'?'selected':''}>All Categories</option>${optList(JOB_CATEGORIES,F[key])}</select></label>`;
const periodSelect=()=>`<label>Period <select data-filter="period" aria-label="Period">${opts({all:'All dates',month:'This month',30:'Last 30 days',custom:'Custom range'},F.period)}</select></label>${F.period==='custom'?`<label>From <input type="date" data-filter="from" value="${F.from}"></label><label>To <input type="date" data-filter="to" value="${F.to}"></label>`:''}`;

/* ---------- dashboard ---------- */
const DASH_STATUS_TABS=[
  ['all','All',()=>true],
  ['Awaiting Costing','Awaiting Costing',j=>effectiveStatus(j)==='Awaiting Costing'],
  ['Costed / Material Order','Material Order',j=>effectiveStatus(j)==='Costed / Material Order'],
  ['In Fabrication','In Fabrication',j=>effectiveStatus(j)==='In Fabrication'],
  ['In Painting / Coating','Painting',j=>effectiveStatus(j)==='In Painting / Coating'],
  ['Ready for Delivery','Ready',j=>effectiveStatus(j)==='Ready for Delivery'],
  ['Delivered','Delivered',j=>effectiveStatus(j)==='Delivered'],
  ['In Installation','Installation',j=>effectiveStatus(j)==='In Installation'],
  ['On Hold','On Hold',j=>effectiveStatus(j)==='On Hold'],
  ['__delayed','Delayed',j=>scheduleState(j).label==='Delayed'],
  ['__override','Install Override',j=>!!installOverrideActive(j)]
];
function vHome(){
  const tabs=[['sales','Sales & Status'],['delay','Job delays']];if(seesCost())tabs.push(['jobs','Jobs in process']);tabs.push(['late','Delayed receipts'],['deps','Receipt dependencies']);
  if(!tabs.some(t=>t[0]===F.dash))F.dash='sales';
  const act=activeJobs().filter(j=>!isOverhead(j)&&matchCC(j)),T=totals(act);
  const waiting=act.filter(j=>!costingState(j).done).length,delayed=act.filter(j=>scheduleState(j).label==='Delayed').length,overrides=act.filter(j=>!!installOverrideActive(j));
  const pend=sum(reqsSorted(),r=>reqSummary(r).pending),od=act.flatMap(openReceipts).filter(x=>x.due&&x.due<today());
  const kpis=[
    [`Open jobs${F.chan!=='all'||F.cat!=='all'?' (filtered)':''}`,act.length,`${waiting} waiting costing · ${delayed} delayed${overrides.length?` · ${overrides.length} install override`:''}`,'gold',go2('jobs'),overrides.length?'neg':''],
    [`To receive from clients (${CUR()})`,f(T.receivable),`${f(sum(od,x=>x.amount))} ${CUR()} overdue`,'',go2('home','deps'),od.length?'neg':''],
    seesCost()?[`To pay (all jobs, ${CUR()})`,f(totals(jobsSorted()).payable),`${f(pend)} ${CUR()} requested, not paid`,'pay',go2('requests'),'due']:null,
    seesCost()?[`GP, costed open jobs (${CUR()})`,f(T.gp),T.gpNet?(T.gp/T.gpNet*100).toFixed(1)+'% of Net Sales (ex VAT)':'','net',go2('summary')]:null
  ];
  const ovBanner=overrides.length?`<div class="alert red" style="margin:10px 0"><b>CRITICAL — Installation Override without Client Receipt (${overrides.length}):</b> ${overrides.map(j=>`${jobLink(j.job)} (${esc(j.cust)} — ${esc(installOverrideActive(j).reason)})`).join(' · ')}</div>`:'';
  return subtabs('dash',F.dash,tabs)+kpiGrid(kpis)+ovBanner+`<div class="toolbar"><div class="filter-group">${chanSelect()}${catSelect()}${periodSelect()}</div></div>`+({sales:dSales,delay:dDelay,jobs:dJobs,late:dLate,deps:dDeps})[F.dash]();
}
const dashJobs=()=>saleJobs().filter(j=>!j.closed&&inRange(startDate(j))&&matchCC(j)).sort((a,b)=>String(startDate(b)||'').localeCompare(String(startDate(a)||'')));
function dDelay(){
  const rows=dashJobs().map(j=>({j,s:scheduleState(j),late:lateSteps(j)})).filter(r=>r.s.label==='Delayed')
    .map(r=>({...r,over:Math.max(0,...r.late.map(x=>x.over))})).sort((a,b)=>b.over-a.over);
  const next=j=>(jobClock(j)||[]).find(x=>!x.done);
  return `<p class="note">Time limits: ${Object.keys(SLA_STEPS).map(k=>`${SLA_STEPS[k].name} ${slaHours(k)} h after ${SLA_STEPS[k].from}`).join(' · ')}.</p>`
  +pagedTbl('dDelay',['Job','Customer','Booked','Status (quick update)','Waiting for',['Longest delay','n'],'What is late'],rows,
    r=>[r.j.job,r.j.cust,r.j.bookedAt||null,effectiveStatus(r.j),next(r.j)?.name||null,r.over||null,r.s.reasons.join(' ')],
    r=>`<tr class="click late" data-job="${esc(r.j.job)}">${jobSub(r.j)}<td>${r.j.bookedAt?dtm(r.j.bookedAt):'—'}</td><td>${quickStatusSel(r.j)}</td><td>${esc(next(r.j)?.name||stageName(r.j))}</td><td class="n neg">${r.over?dur(r.over):'—'}</td><td>${r.s.reasons.map(x=>chip(esc(x),'red')).join(' ')}</td></tr>`,
    '','No delays. Every undelivered job is on time.');
}
function clockCard(j){
  const steps=jobClock(j);if(!steps)return '';
  const canOrder=can('stage')&&costingState(j).done;
  const text=s=>s.state==='done'?`Done ${dtm(s.done)}${s.late?`<div class="neg">${dur(s.over)} late</div>`:''}`:s.state==='wait'?`<span class="by">Starts after ${s.from}</span>`:s.state==='late'?`<span class="neg">Late by ${dur(s.over)}</span>`:`${dur(s.left)} left`;
  const btn=s=>s.k!=='order'?'':!s.done&&canOrder?'<button type="button" class="small" data-act="orderMat">Material ordered</button>':s.done&&j.materialOrderedAt&&isAdmin()?'<button type="button" class="small ghost" data-act="undoStage" data-k="materialOrderedAt">Undo</button>':'';
  return `<h2>Job schedule</h2><div class="steps">${steps.map(s=>`<div class="step ${s.state==='done'?'done':s.state==='late'?'late':s.state==='run'?'now':''}" data-sla="${s.k}"><b>${s.name}</b><span class="by">${s.hours} h from ${s.from}</span><div>${text(s)}</div>${btn(s)}</div>`).join('')}</div>`;
}
function dSales(){
  const base=dashJobs();
  const pills=`<div class="status-pills" role="tablist" aria-label="Filter jobs by status">${DASH_STATUS_TABS.map(([k,lbl,fn])=>{
    const n=base.filter(fn).length;
    return `<button type="button" class="status-pill${F.dashStatus===k?' on':''}${k==='__delayed'||k==='__override'||k==='On Hold'?' warn':''}" data-act="dashStat" data-k="${esc(k)}">${esc(lbl)} <span class="sp-n">${n}</span></button>`;
  }).join('')}</div>`;
  const activeTab=DASH_STATUS_TABS.find(t=>t[0]===F.dashStatus)||DASH_STATUS_TABS[0];
  const js=base.filter(activeTab[2]);
  const row=j=>{const c=jobCalc(j),ov=installOverrideActive(j);return `<tr class="click${ov?' late':''}" data-job="${esc(j.job)}">${jobSub(j)}<td>${catChip(j)} ${chanChip(j)}${j.items?.length?`<div class="by">${esc(itemsSummaryText(j.items))}</div>`:''}</td><td>${dt(startDate(j))}</td><td class="n">${f(c.sale)}</td><td class="n">${f(c.net)}</td><td>${costChip(j)}</td><td>${quickStatusSel(j)}${ov?`<div style="margin-top:3px">${chip('CRITICAL: No Receipt Override','crit')}</div>`:''}</td><td>${quickRemarkInput(j)}</td><td>${schedChip(j)}</td></tr>`};
  const keys=j=>{const c=jobCalc(j);return [j.job,j.cust,`${categoryOf(j)} ${channelLabel(j)}`,startDate(j)||null,c.sale,c.net,costingState(j).label,effectiveStatus(j),j.implRemarks||j.progress||null,scheduleState(j).label]};
  const tots=[['Total, costed jobs',js.filter(isCosted)],['Awaiting costing (not in total)',js.filter(j=>!isCosted(j))]].map(([l,g],i)=>!i||g.length?`<tr class="tot"><td colspan="4">${l} (${g.length}) · ${CUR()}</td><td class="n">${f(sum(g,j=>jobCalc(j).sale))}</td><td class="n">${f(sum(g,j=>jobCalc(j).net))}</td><td colspan="4"></td></tr>`:'').join('');
  return pills+`<p class="note">Update <b>Status</b> or <b>Remarks</b> directly here without opening the job form. Typing keywords like <i>on hold, painting, delivered, installed</i> in Remarks updates status automatically.</p>`+pagedTbl('dSales',['Job','Customer','Channel &amp; Category','Start date',[`Sale incl. VAT (${CUR()})`,'n'],[`Net Sales (${CUR()})`,'n'],'Cost status','Status (inline)','Remarks (inline)','Schedule'],js,keys,row,tots,'No jobs match these filters.');
}
function dJobs(){
  const js=dashJobs(),T=totals(js),paidIn=list('payments').filter(p=>inRange(p.date||dayOf(p.at)));
  const reqOf=j=>sum(linesOf(j.job),x=>openReq(x._id));
  const row=j=>{const c=jobCalc(j),s=scheduleState(j),rq=reqOf(j),ov=installOverrideActive(j);return `<tr class="click${ov?' late':''}" data-job="${esc(j.job)}"><td><b>${esc(j.job)}</b></td><td>${esc(j.cust)}<div class="by">${esc(categoryOf(j))} · ${esc(channelLabel(j))}</div></td><td>${quickStatusSel(j)}${ov?`<div style="margin-top:3px">${chip('CRITICAL: No Receipt Override','crit')}</div>`:''}</td><td class="n">${f(c.net)}</td><td class="n">${c.pending?'—':f(c.total)}${c.variance>0?`<div class="by">−${f(c.variance)} var</div>`:''}</td><td class="n">${f(c.paid)}</td><td class="n">${c.pending?'—':f(c.payable)}</td><td class="n">${rq?f(rq):''}</td><td>${s.reasons.map(r=>chip(esc(r),s.cls)).join(' ')}</td><td class="n">${c.gp===null?'—':fs(c.gp)}</td><td class="n">${c.gpPct===null?'':(c.gpPct*100).toFixed(1)+'%'}</td></tr>`};
  const keys=j=>{const c=jobCalc(j);return [j.job,j.cust,effectiveStatus(j),c.net,c.pending?null:c.total,c.paid,c.pending?null:c.payable,reqOf(j)||null,scheduleState(j).reasons.join(' ')||null,c.gp,c.gpPct]};
  const tot=`<tr class="tot"><td colspan="3">Total (${CUR()})</td><td class="n">${f(T.net)}</td><td class="n">${f(T.total)}</td><td class="n">${f(T.paid)}</td><td class="n">${f(T.payable)}</td><td></td><td></td><td class="n">${f(T.gp)}</td><td class="n">${T.gpNet?(T.gp/T.gpNet*100).toFixed(1)+'%':''}</td></tr>`;
  return (F.from||F.to?`<p class="note">Jobs started in this range are listed. All payments dated in this range: <b>${f(sum(paidIn,p=>p.amount))} ${CUR()}</b>.</p>`:'')+pagedTbl('dJobs',['Job','Customer','Status',[`Net Sales (${CUR()})`,'n'],[`Cost VAT incl. (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Payable (${CUR()})`,'n'],[`Requested (${CUR()})`,'n'],'Issues',[`GP (${CUR()})`,'n'],['GP %','n']],js,keys,row,tot,'No jobs in this date range.')+`<p class="note">Net Sales = Sale ÷ ${vatFactor().toFixed(2)} (${vatRatePct()}% VAT). GP = Net Sales − Cost (VAT inclusive). All amounts in ${CUR()}.</p>`;
}
const receiptRows=()=>activeJobs().filter(j=>matchCC(j)).flatMap(j=>openReceipts(j).map(x=>({j,x,e:expectedDate(j,x)})));
const blocks=r=>(r.x.gate==='advance'||r.x.gate==='install')&&!r.j.installedAt?chip('Installation','red'):r.j.installedAt?chip('Job closure','amber'):r.x.gate==='completion'?'Job closure':chip('Not tagged');
function dLate(){
  const T=today(),rows=receiptRows().filter(r=>r.e.date&&r.e.date<T&&inRange(r.e.date)).sort((a,b)=>a.e.date.localeCompare(b.e.date));
  const late=r=>Math.round((ts(T)-ts(r.e.date))/DAY);
  return pagedTbl('dLate',['Due',['Days late','n'],'Job','Customer','Stage',[`Outstanding (${CUR()})`,'n'],'Blocks'],rows,
    r=>[r.e.date,late(r),r.j.job,r.j.cust,r.x.stage,num(r.x.amount),txt(blocks(r))],
    r=>`<tr class="click" data-job="${esc(r.j.job)}"><td>${dt(r.e.date)}</td><td class="n neg">${late(r)}</td><td><b>${esc(r.j.job)}</b></td><td>${esc(r.j.cust)}</td><td>${esc(r.x.stage)}</td><td class="n">${f(r.x.amount)}</td><td>${blocks(r)}</td></tr>`,
    `<tr class="tot"><td colspan="5">Total delayed (${CUR()})</td><td class="n">${f(sum(rows,r=>r.x.amount))}</td><td></td></tr>`,'No delayed customer receipts.');
}
function dDeps(){
  const rows=receiptRows().filter(r=>!F.from&&!F.to||inRange(r.e.date)).sort((a,b)=>String(a.e.date||'9999').localeCompare(String(b.e.date||'9999')));
  return '<p class="note">Every open client receipt, what it depends on and what it holds up.</p>'+pagedTbl('dDeps',['Expected','Job','Customer','Stage','Depends on','Status',[`Amount (${CUR()})`,'n'],'Holds up'],rows,
    r=>[r.e.date||null,r.j.job,r.j.cust,r.x.stage,GATES[r.x.gate]||'Not tagged',effectiveStatus(r.j),num(r.x.amount),txt(blocks(r))],
    r=>`<tr class="click ${r.e.date&&r.e.date<today()?'late':''}" data-job="${esc(r.j.job)}"><td>${r.e.date?dt(r.e.date):'No date'}${r.e.from?`<div class="by">from ${r.e.from}</div>`:''}</td><td><b>${esc(r.j.job)}</b></td><td>${esc(r.j.cust)}</td><td>${esc(r.x.stage)}</td><td>${GATES[r.x.gate]||'Not tagged'}</td><td>${statusChip(effectiveStatus(r.j))}</td><td class="n">${f(r.x.amount)}</td><td>${blocks(r)}</td></tr>`,
    `<tr class="tot"><td colspan="6">Total (${CUR()})</td><td class="n">${f(sum(rows,r=>r.x.amount))}</td><td></td></tr>`,'No open receipts.');
}

/* ---------- job wise summary ---------- */
function summaryRows(){
  return jobsSorted().filter(j=>(F.sum==='all'||(F.sum==='closed'?j.closed:!j.closed))&&(!F.from&&!F.to||inRange(startDate(j)))&&(isOverhead(j)||matchCC(j)))
    .map(j=>{const c=jobCalc(j),oh=isOverhead(j),s=oh?null:scheduleState(j),inc=!oh&&isCosted(j);return {j,c,oh,s,inc,st:oh?'Overhead':effectiveStatus(j),draft:!oh&&!inc&&!c.pending,remarks:j.implRemarks||j.progress||''}})
    .filter(r=>hit(Q.summary,r.j.job,r.j.cust,r.st,r.remarks,categoryOf(r.j),channelLabel(r.j),r.s?r.s.label:''));
}
function summaryTotals(rows){
  const add=rs=>({n:rs.length,sale:r3(sum(rs,r=>r.c.sale)),net:r3(sum(rs,r=>r.c.net)),total:r3(sum(rs,r=>r.c.total)),variance:r3(sum(rs,r=>r.c.variance)),paid:r3(sum(rs,r=>r.c.paid)),payable:r3(sum(rs,r=>r.c.payable))});
  const inc=rows.filter(r=>r.inc),wait=rows.filter(r=>!r.inc&&!r.oh),over=rows.filter(r=>r.oh&&(r.c.total||r.c.paid||r.c.payable));
  const T=add(inc),W=add(wait),O=add(over);T.gp=r3(T.net-T.total);
  return {inc,wait,over,T,W,O};
}
const go2=(page,dash)=>{
  if(page==='summary'&&!seesCost())return '';
  if(page==='requests'&&!hasOpt('viewRequests')&&!can('request')&&!can('pay'))return '';
  if(page==='cash'&&(!hasOpt('viewCash')||!seesCost()))return '';
  return ` data-go="${page}"${dash?` data-dash="${dash}"`:''} tabindex="0" role="button"`;
};
function summaryTiles(){
  const A=totals(activeJobs()),R=totals(activeJobs().filter(j=>!isOverhead(j)&&isCosted(j))),owed=totals(jobsSorted()).payable,onClosed=owed-A.payable,net=A.receivable-owed;
  const od=sum(activeJobs().filter(j=>!isOverhead(j)).flatMap(openReceipts).filter(x=>x.due&&x.due<today()),x=>x.amount),pend=sum(reqsSorted(),r=>reqSummary(r).pending);
  return kpiGrid([
    [`To receive (all jobs, ${CUR()})`,f(A.receivable),`${f(od)} ${CUR()} overdue receipts`,'',go2('home','deps'),od?'neg':''],
    [`To pay (${CUR()})`,f(owed),`${f(pend)} ${CUR()} requested${onClosed>0.0005?` · ${f(onClosed)} on closed jobs`:''}`,'pay',go2('requests'),'due'],
    [`Net cash position (${CUR()})`,(net>=0?'+':'')+f(net),undefined,'net',go2('cash')],
    [`GP running jobs (costed, ${CUR()})`,f(R.gp),R.gpNet?(R.gp/R.gpNet*100).toFixed(1)+'% of Net Sales':'','gold',go2('home','jobs')]
  ]);
}
function sumTable(){
  const {inc,wait,over,T,W,O}=summaryTotals(summaryRows());
  const line=({j,c,s,inc,oh,st,draft,remarks})=>`<tr class="click" data-job="${esc(j.job)}"><td><b>${esc(j.job)}</b></td><td>${esc(j.cust)}${!oh?`<div class="by">${esc(categoryOf(j))} · ${esc(channelLabel(j))}</div>`:''}</td><td class="n">${f(c.sale)}</td><td class="n">${f(c.net)}</td><td class="n">${c.pending?chip('Costing pending','amber'):f(c.total)+(c.variance>0?`<div class="by">−${f(c.variance)} var</div>`:'')+(draft?'<div class="by">draft</div>':'')+(j.costRevs?.length?`<div class="by">Rev ${j.costRevs.length}</div>`:'')}</td><td class="n">${f(c.paid)}</td><td class="n">${f(c.payable)}</td><td>${s?chip(s.label,s.cls):''}</td><td>${oh?'Overhead':quickStatusSel(j)}</td><td style="min-width:160px">${esc(remarks)}</td><td class="n">${inc?fs(r3(c.net-c.total)):'—'}</td><td class="n">${inc&&c.net?((c.net-c.total)/c.net*100).toFixed(1)+'%':''}</td></tr>`;
  const tot=(l,t,gp,pct,stick)=>`<tr class="tot ${stick||''}"><td colspan="2">${l}</td><td class="n">${f(t.sale)}</td><td class="n">${f(t.net)}</td><td class="n">${f(t.total)}</td><td class="n">${f(t.paid)}</td><td class="n">${f(t.payable)}</td><td colspan="3"></td><td class="n">${gp}</td><td class="n">${pct}</td></tr>`;
  const keys=({j,c,s,inc,st,remarks})=>[j.job,j.cust,c.sale,c.net,c.pending?null:c.total,c.paid,c.payable,s?s.label:null,st,remarks||null,inc?r3(c.net-c.total):null,inc&&c.net?(c.net-c.total)/c.net:null];
  const groups=[inc,wait,over],all=groups.flatMap((g,k)=>sortRows(g,keys).map((r,i)=>({r,k,last:i===g.length-1}))),pg=pageSlice('summary',all,null);
  const head=['',`<tr class="section"><th colspan="12">Awaiting costing: not included in sales totals</th></tr>`,`<tr class="section"><th colspan="12">General overhead</th></tr>`];
  const foot=[()=>tot(`Total, costed jobs (${T.n}) · ${CUR()}`,T,f(T.gp),T.net?(T.gp/T.net*100).toFixed(1)+'%':'','stick'),()=>tot(`Awaiting costing (${W.n})`,W,'—',''),()=>''];
  let body=!inc.length&&(pg.rows.length?pg.rows[0]===all[0]:true)?empty(12,'No costed jobs for this filter.')+foot[0]():'',prev=-1;
  for(const x of pg.rows){if(x.k!==prev)body+=head[x.k];prev=x.k;body+=line(x.r);if(x.last)body+=foot[x.k]()}
  return tbl(['Job','Customer',[`Sale incl. VAT (${CUR()})`,'n'],[`Net Sales (${CUR()})`,'n'],[`Cost VAT incl. (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Payable (${CUR()})`,'n'],'Schedule','Status','Remarks',[`GP (${CUR()})`,'n'],'GP %'],body,'data-paged="summary"')+pg.pager
    +(O.total?`<p><b>GP after general overhead: ${f(r3(T.gp-O.total))} ${CUR()}</b> <span class="note">(job GP ${f(T.gp)} less overhead ${f(O.total)})</span></p>`:'');
}
function vSummary(){
  if(!seesCost())return '<p class="lead">Not available for your role.</p>';
  return `<p class="lead">Net Sales = Sales ÷ ${vatFactor().toFixed(2)} (${vatRatePct()}% VAT). Cost includes VAT (no segregation). GP = Net Sales − Cost. All amounts in ${CUR()}.</p>${summaryTiles()}
  <div class="toolbar">${seg('sum',F.sum,[['open','Open jobs'],['closed','Closed'],['all','All']])}<div class="filter-group">${chanSelect()}${catSelect()}${periodSelect()}${searchBox('summary','Search job, customer, status')}</div></div><div id="qbody">${sumTable()}</div>`;
}

/* ---------- sales & multi-line product configurator with narration ---------- */
const nextJobNo=()=>{const n=Object.keys(S.jobs).filter(k=>/^\d+$/.test(k)).map(Number);return n.length?String(Math.max(...n)+1):'1001'};
const saleStageRow=(name,gate,s)=>{s=s||{};return `<tr data-row data-id="${esc(s._id||'')}"><td><input name="st_name" value="${esc(s.stage??name??'')}" aria-label="Stage"></td><td><select name="st_gate" aria-label="Type"><option value="">Choose…</option>${opts(GATES,s.gate??gate)}</select></td><td><input name="st_pct" class="amt" inputmode="decimal" aria-label="Percent" placeholder="%"></td><td><input name="st_amount" class="amt" inputmode="decimal" aria-label="Amount" value="${esc(s.amount??'')}"></td><td><input type="date" name="st_due" aria-label="Expected date" value="${esc(s.due||'')}"></td></tr>`};

let saleItems=[],salePresetCat='',saleDescManual=false,saleAmtManual=false;
const supplierNames=()=>[...new Set(list('suppliers').map(s=>String(s.name||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
const catItem=it=>{const n=String(it.itemName||'').trim().toLowerCase();return n?(catalogProduct(it.product)?.items||[]).find(x=>String(x.name).toLowerCase()===n):null};
const makeDefaultItem=prod=>{const p=catalogProduct(prod)||catalog()[0],sm=saleCatMap(),fb=saleCats()[0]?.key||'inhouse';return {product:p.name,category:sm[p.cat]?p.cat:fb,itemName:'',variation:'',customSpec:'',narration:'',supplier:'',newSupplier:false,qty:1,rate:'',discount:'',amount:'',note:''}};
function unpackItem(it){
  const sm=saleCatMap();
  return {
    ...(it.lid?{lid:it.lid}:{}),
    product:it.product||catalog()[0].name,
    category:sm[it.category]?it.category:lineCat(it),
    itemName:it.itemName||'',variation:it.variation||'',customSpec:it.customSpec||'',
    narration:it.narration||'',supplier:it.supplier||'',newSupplier:false,
    qty:it.qty??1,rate:it.rate??'',discount:it.discount??'',amount:it.amount??'',note:it.note||''
  };
}
function packItem(it){
  const qty=dec(it.qty)??1,rate=dec(it.rate),disc=Math.max(0,dec(it.discount)||0),amt=dec(it.amount),amount=amt!==null?r3(amt):(rate!==null?Math.max(0,r3(qty*rate-disc)):0),sm=saleCatMap(),cat=sm[it.category]?it.category:(saleCats()[0]?.key||'inhouse'),sup=String(it.supplier||'').trim();
  return {...(it.lid?{lid:it.lid}:{}),product:it.product,category:cat,itemName:String(it.itemName||'').trim(),variation:it.variation||'',customSpec:String(it.customSpec||'').trim(),narration:String(it.narration||'').trim(),...(saleCatNeedsSup(cat)&&sup?{supplier:sup}:{}),qty,rate:rate??(qty?r3((amount+disc)/qty):0),discount:r3(disc),amount,note:String(it.note||'').trim()};
}
function renderSaleItemCard(it,idx){
  const p=catalogProduct(it.product),ci=catItem(it),sizes=ci?.sizes||[],needSup=saleCatNeedsSup(it.category),sm=saleCatMap();
  const prods=catalog().map(x=>x.name);if(it.product&&!prods.includes(it.product))prods.push(it.product);
  const names=supplierNames();if(it.supplier&&!it.newSupplier&&!names.includes(it.supplier))names.push(it.supplier);
  return `<div class="prod-item" data-item-idx="${idx}"><div class="prod-item-head"><div class="prod-item-title"><span>Line #${idx+1}</span>
    <select data-item-prod="${idx}" aria-label="Product">${prods.map(k=>`<option value="${esc(k)}" ${k===it.product?'selected':''}>${esc(k)}</option>`).join('')}</select></div>
    <button type="button" class="small danger" data-act="rmSaleItem" data-idx="${idx}">Remove line</button></div>
    <div class="grid">
    <label>Sale Category<select data-item-cat="${idx}" required><option value="">Choose sale category…</option>${opts(sm,it.category)}</select></label>
    <label>Item<input data-item-field="itemName" data-idx="${idx}" list="itl-${idx}" value="${esc(it.itemName||'')}" autocomplete="off" placeholder="Type item or pick"></label><datalist id="itl-${idx}">${(p?.items||[]).map(x=>`<option value="${esc(x.name)}">`).join('')}</datalist>
    ${needSup?`<label>Supplier<select data-item-sup="${idx}"><option value="">Choose supplier…</option>${optList(names.sort((a,b)=>a.localeCompare(b)),it.newSupplier?'':it.supplier)}<option value="__new" ${it.newSupplier?'selected':''}>+ New supplier…</option></select></label>${it.newSupplier?`<label>New supplier name<input data-item-field="supplier" data-idx="${idx}" value="${esc(it.supplier||'')}" placeholder="Supplier name"></label>`:''}`:''}
    </div>
    ${sizes.length?`<div class="vchips" role="group" aria-label="${esc(ci.name)} options">${sizes.map(v=>`<button type="button" class="vchip ${it.variation===v?'on':''}" data-act="pickVar" data-idx="${idx}" data-var="${esc(v)}">${esc(v)}</button>`).join('')}</div>`:''}
    <div class="grid">
    <label style="grid-column:1/-1">Line narration<input data-item-field="narration" data-idx="${idx}" value="${esc(it.narration||'')}" placeholder="Detailed narration for this sales line (size, color, fabric GSM, site location, terms…)"></label>
    <label>Qty<input data-item-field="qty" data-idx="${idx}" inputmode="decimal" value="${esc(it.qty??1)}"></label>
    <label>Unit rate incl. VAT (${CUR()})<input data-item-field="rate" data-idx="${idx}" inputmode="decimal" value="${esc(it.rate??'')}" placeholder="0"></label>
    <label>Discount (${CUR()})<input data-item-field="discount" data-idx="${idx}" inputmode="decimal" value="${esc(it.discount??'')}" placeholder="0"></label>
    <label>Amount incl. VAT (${CUR()})<input data-item-field="amount" data-idx="${idx}" inputmode="decimal" value="${esc(it.amount??'')}" placeholder="Auto"></label>
    <label>Note<input data-item-field="note" data-idx="${idx}" value="${esc(it.note||'')}" placeholder="Optional internal note"></label></div></div>`;
}
function saleItemsTotals(){
  let gross=0,disc=0,tot=0;
  for(const it of saleItems){
    const q=dec(it.qty)||0,r=dec(it.rate),d=Math.max(0,dec(it.discount)||0),a=dec(it.amount);
    const lineTot=a!==null?r3(a):Math.max(0,r3(q*(r||0)-d));
    const lineGross=r!==null?r3(q*r):r3(lineTot+d);
    gross=r3(gross+lineGross);disc=r3(disc+d);tot=r3(tot+lineTot);
  }
  return {gross,disc,tot};
}
const saleItemsScope=()=>saleItems.map(packItem).map(p=>[p.itemName||p.product,p.variation,p.narration||p.customSpec].filter(Boolean).join(' · ')+(p.qty&&p.qty!==1?' × '+p.qty:'')).filter(Boolean).join(', ');
function renderItemsSummaryHtml(){const t=saleItemsTotals(),net=r3(t.tot/vatFactor());return `<div><b>${saleItems.length} sales line${saleItems.length===1?'':'s'}</b>${t.disc>0?` · Subtotal: <b>${f(t.gross)} ${CUR()}</b> · Discount: <b class="neg">−${f(t.disc)} ${CUR()}</b>`:''} · Total incl. VAT: <b>${f(t.tot)} ${CUR()}</b> · Net Sales (ex ${vatRatePct()}% VAT): <b>${f(net)} ${CUR()}</b></div><button type="button" class="small ghost" data-act="syncFromItems">Sync scope &amp; sale total</button>`}
const saleVatHint=sale=>{const x=dec(sale)||0;if(x<=0)return '';const net=r3(x/vatFactor());return `Net Sales: ${f(net)} ${CUR()} (VAT ${f(r3(x-net))} ${CUR()} @ ${vatRatePct()}%)`};

const EMPTY_ITEMS='<p class="note" style="margin:4px 0 8px">No sales lines yet. Click <b>+ Add Sales Line</b> or pick a product button above to add lines with narration.</p>';
function saleForm(j){
  const st=j?stagesOf(j.job):[];
  saleItems=j&&Array.isArray(j.items)?j.items.map((x,i)=>unpackItem({...x,lid:saleLineKey(x,i)})):[];
  saleDescManual=!!(j&&j.desc);saleAmtManual=!!(j&&j.sale);
  const ch=j?channelOf(j):'standard',cat=j?categoryOf(j):(salePresetCat||'Commercial Projects');
  return `<form class="card" id="saleform" data-open ${j?`data-id="${esc(j.job)}"`:''}><div class="form-tabs" role="tablist">
    <button type="button" class="form-tab on" data-act="tab" data-tab="sf-info">Basic Info</button>
    <button type="button" class="form-tab" data-act="tab" data-tab="sf-products">Sales Lines (${saleItems.length})</button>
    <button type="button" class="form-tab" data-act="tab" data-tab="sf-stages">Payment Stages</button>
    <button type="button" class="form-tab" data-act="tab" data-tab="sf-attach">Attachments</button>
  </div>
  <div class="tab-pane on" id="sf-info">
    <div class="grid">
    <label>Sales / Job no. (unique)<input name="job" required value="${esc(j?j.job:nextJobNo())}" ${j?'readonly':''}><span class="dup-warn" id="job-dup-warn"></span></label>
    <label>Customer<input name="cust" required value="${esc(j?.cust||'')}"></label>
    <label>Phone<input name="phone" value="${esc(j?.phone||'')}"></label>
    <label>Location<input name="loc" value="${esc(j?.loc||'')}"></label>
    <label>Sale channel<select name="saleChannel">${opts(saleChannelMap(),ch)}</select></label>
    <label>Category<select name="jobCategory">${optList(JOB_CATEGORIES,cat)}</select></label>
    <label style="grid-column:span 2">Scope of work<input name="desc" required value="${esc(j?.desc||'')}" placeholder="Auto-filled from sales lines or type custom scope"></label>
    <label>Sale amount incl. VAT (${CUR()})<input name="sale" required inputmode="decimal" value="${esc(j?.sale??'')}"><span class="vat-hint" id="sale-vat-hint">${esc(saleVatHint(j?.sale))}</span></label>
    </div>
    <div class="act" style="margin-top:14px"><button>${j?'Save changes':'Book provisional sale'}</button>${j?'<button type="button" class="ghost" data-act="cancel">Cancel</button>':''}</div>
  </div>
  <div class="tab-pane" id="sf-products">
    <div class="prod-builder"><div class="prod-builder-top">
      <div><b>Sales booking lines</b> <span class="by">Add as many lines as needed, each with its own narration.</span></div>
      <button type="button" class="small gold" data-act="addSaleItem" data-prod="${esc(catalog()[0].name)}">+ Add Sales Line</button>
    </div>
    <div class="prod-quick">${catalog().map(p=>`<button type="button" class="small ghost" data-act="addSaleItem" data-prod="${esc(p.name)}">+ ${esc(p.name)}</button>`).join('')}</div>
    <div id="items-list">${saleItems.map((it,i)=>renderSaleItemCard(it,i)).join('')||EMPTY_ITEMS}</div>
    <div class="prod-summary" id="items-summary">${renderItemsSummaryHtml()}</div></div>
    <div class="act"><button>${j?'Save changes':'Book provisional sale'}</button>${j?'<button type="button" class="ghost" data-act="cancel">Cancel</button>':''}</div>
  </div>
  <div class="tab-pane" id="sf-stages">
    <p class="note">Installation starts only after every "Advance" and "Before installation" receipt is received.</p>
    ${tbl(['Stage','Type','%','Amount','Expected date'],j?st.map(s=>saleStageRow('','',s)).join(''):saleStageRow('Advance','advance',{due:today(),stage:'Advance',gate:'advance'})+saleStageRow('Before installation','install')+saleStageRow('On completion','completion'))
      .replace('<tbody>','<tbody id="stbody">')}
    <div class="act"><button type="button" class="small ghost" data-act="addStageRow">+ Add stage row</button><span class="note" id="stcheck"></span></div>
    <div class="act"><button>${j?'Save changes':'Book provisional sale'}</button>${j?'<button type="button" class="ghost" data-act="cancel">Cancel</button>':''}</div>
  </div>
  <div class="tab-pane" id="sf-attach">
    <div class="grid" style="margin-bottom:12px">
    <label>Technical / Shop drawing (PNG, JPG, PDF, DWG, DXF · max 5MB)<input type="file" name="draw_technical" multiple accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.dwg,.dxf"></label>
    <label>Site / Elevation drawing (PNG, JPG, PDF, DWG, DXF · max 5MB)<input type="file" name="draw_site" multiple accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.dwg,.dxf"></label>
    ${j&&(j.drawings||[]).length?`<div style="display:flex;align-items:flex-end">${drawingsBtn(j)}</div>`:''}</div>
    <div class="act"><button>${j?'Save changes':'Book provisional sale'}</button>${j?'<button type="button" class="ghost" data-act="cancel">Cancel</button>':''}</div>
  </div></form>`;
}
function vSales(){
  return `<p class="lead">Book provisional Shades Oman sales with duplicate-number protection, multi-line narration, and automatic VAT/Net Sales calculation.</p>
  ${can('sale')?saleForm():'<p class="note">Your role does not have permission to book a provisional sale.</p>'}`;
}

/* ---------- jobs list, closed reconciliation & cost variance ---------- */
function startInfo(j){
  if(j.startOn)return {d:j.startOn,from:'entered'};
  if(j.bookedAt)return {d:dayOf(j.bookedAt),from:'booking'};
  const d=startDate(j);return {d,from:stagesOf(j.job).some(s=>s.receivedDate)?'first client receipt':d?'first payment due':''};
}
function deliveryResult(j){
  const start=startInfo(j),std=num(setting('deliverDays')),due=j.deliveryDate||(start.d?addDays(start.d,std):null),basis=j.deliveryDate?'committed date':`${std} days`;
  const done=j.deliveredAt?dayOf(j.deliveredAt):null,days=done&&due?Math.round((ts(done)-ts(due))/DAY):null;
  const state=!done?'nodate':!due?'nostart':days>0?'late':'ontime';
  const label={nodate:'Delivery date not entered',nostart:'Start date not entered',late:`Delayed ${days} day${days===1?'':'s'}`,ontime:'On time'}[state];
  return {start,due,basis,done,days,state,label,cls:{nodate:'amber',nostart:'amber',late:'red',ontime:'ok'}[state]};
}
function closedRows(){
  return jobsSorted().filter(j=>j.closed&&!isOverhead(j)&&matchCC(j)).map(j=>{
    const c=jobCalc(j),tally=dec(j.tallyCogs),crm=c.budgetTotal>0?c.total:null,diff=tally!==null&&crm!==null?r3(tally-crm):null;
    return {j,c,crm,proj:crm===null?null:r3(c.net-crm),tally,diff,actual:tally===null?null:r3(c.net-tally),d:deliveryResult(j)};
  }).filter(r=>hit(Q.jobs,r.j.job,r.j.cust,r.j.loc,r.j.desc,r.d.label,categoryOf(r.j),channelLabel(r.j)));
}
function closedTotals(rows){
  const got=rows.filter(r=>r.tally!==null),both=rows.filter(r=>r.diff!==null);
  return {
    net:r3(sum(rows,r=>r.c.net)),
    crm:r3(sum(rows,r=>r.crm||0)),
    variance:r3(sum(rows,r=>r.c.variance)),
    payable:r3(sum(rows,r=>r.c.payable)),
    proj:r3(sum(rows,r=>r.proj||0)),
    tally:r3(sum(got,r=>r.tally)),
    diff:both.length?r3(sum(both,r=>r.diff)):null,
    actual:got.length?r3(sum(got,r=>r.actual)):null,
    entered:got.length,
    ontime:rows.filter(r=>r.d.state==='ontime').length,
    late:rows.filter(r=>r.d.state==='late').length,
    open:rows.filter(r=>r.d.state==='nodate'||r.d.state==='nostart').length
  };
}
const gpCell=v=>v===null?'—':`<span class="${v<0?'neg':'pos'}">${f(v)}</span>`;
function closedTable(){
  const rows=closedRows(),T=closedTotals(rows),sc=seesCost();
  const keys=({j,c,crm,diff,proj,tally,actual,d})=>[j.job,j.cust,d.start.d||null,...(sc?[c.net,crm,c.variance,tally,diff,proj,actual]:[]),d.label];
  return pagedTbl('closed',['Job','Customer','Start date',...(sc?[[`Net Sales (${CUR()})`,'n'],[`CRM Exp (${CUR()})`,'n'],[`Variance (${CUR()})`,'n'],[`Actual Exp Tally (${CUR()})`,'n'],[`Diff Tally−CRM`,'n'],[`Proj. GP (${CUR()})`,'n'],[`Actual GP (${CUR()})`,'n']]:[]),'Delivery &amp; Variance'],rows,keys,({j,c,crm,diff,proj,tally,actual,d})=>`<tr class="click" data-job="${esc(j.job)}"><td><b>${esc(j.job)}</b></td><td>${esc(j.cust)}<div class="by">${esc(categoryOf(j))} · ${esc(channelLabel(j))}</div></td><td>${dt(d.start.d)||'—'}<div class="by">${d.start.from}</div></td>
  ${sc?`<td class="n">${f(c.net)}</td><td class="n">${crm===null?'—':f(crm)}${c.variance>0?`<div class="by">budget ${f(c.budgetTotal)}</div>`:''}</td><td class="n">${c.variance>0?chip('−'+f(c.variance),'amber'):'—'}${c.payable>0.0005?`<div class="by neg">${f(c.payable)} unpaid</div>`:''}</td><td class="n">${can('tally')?`<input class="amt" data-tcogs="${esc(j.job)}" inputmode="decimal" value="${tally??''}" placeholder="Enter" aria-label="Actual Tally Exp, job ${esc(j.job)}">`:tally===null?'—':f(tally)}</td><td class="n" data-cdiff="${esc(j.job)}">${diff===null?'—':`<span class="${diff>0.0005?'neg':diff<-0.0005?'pos':''}">${diff>0?'+':''}${f(diff)}</span>`}</td><td class="n">${gpCell(proj)}</td><td class="n" data-agp="${esc(j.job)}">${gpCell(actual)}</td>`:''}
  <td>${chip(d.label,d.cls)}<div class="by">${[d.done?'Delivered '+dt(d.done):'',d.due?`due ${dt(d.due)} (${d.basis})`:''].filter(Boolean).join(' · ')}</div><div class="btn-row" style="margin-top:4px">${can('stage')?`<button type="button" class="small ghost" data-act="closedDates" data-id="${esc(j.job)}">Edit dates</button>`:''}${can('variance')&&c.payable>0.0005?`<button type="button" class="small gold" data-act="openVariance" data-id="${esc(j.job)}">Book Variance</button>`:''}</div></td></tr>`,
  rows.length?`<tr class="tot stick"><td>Total (${rows.length}) · ${CUR()}</td><td></td><td></td>${sc?`<td class="n">${f(T.net)}</td><td class="n">${f(T.crm)}</td><td class="n">${f(T.variance)}</td><td class="n"><span id="ct-tally">${f(T.tally)}</span><div class="by" id="ct-n">${T.entered} of ${rows.length} entered</div></td><td class="n" id="ct-diff">${T.diff===null?'—':(T.diff>0?'+':'')+f(T.diff)}</td><td class="n">${gpCell(T.proj)}</td><td class="n" id="ct-agp">${gpCell(T.actual)}</td>`:''}<td>${T.ontime} on time · ${T.late} delayed${T.open?` · ${T.open} date missing`:''}</td></tr>`:'','No closed jobs yet. A job appears here after “Close job” on its page.');
}
function refreshClosed(job){
  const rows=closedRows(),T=closedTotals(rows),r=rows.find(x=>x.j.job===job);
  const cell=$$('#main [data-agp]').find(x=>x.dataset.agp===job),dcell=$$('#main [data-cdiff]').find(x=>x.dataset.cdiff===job);
  if(cell&&r)cell.innerHTML=gpCell(r.actual);
  if(dcell&&r)dcell.innerHTML=r.diff===null?'—':`<span class="${r.diff>0.0005?'neg':r.diff<-0.0005?'pos':''}">${r.diff>0?'+':''}${f(r.diff)}</span>`;
  if($('#ct-tally'))$('#ct-tally').textContent=f(T.tally);
  if($('#ct-n'))$('#ct-n').textContent=`${T.entered} of ${rows.length} entered`;
  if($('#ct-diff'))$('#ct-diff').textContent=T.diff===null?'—':(T.diff>0?'+':'')+f(T.diff);
  if($('#ct-agp'))$('#ct-agp').innerHTML=gpCell(T.actual);
}
function closedDatesForm(j){
  const s=startInfo({...j,startOn:null}),booked=!!j.bookedAt,locked=!!j.deliveredAt&&!j.deliveredManual&&!isAdmin();
  return `<form class="card" id="cdform" data-open data-id="${esc(j.job)}"><h3 style="margin-top:0">Job ${esc(j.job)} · ${esc(j.cust)}</h3><div class="grid">
  <label>Start date${booked?' (from booking)':s.d?` (blank = ${dt(s.d)}, ${s.from})`:''}<input type="date" name="startOn" value="${esc(booked?dayOf(j.bookedAt):j.startOn||'')}" ${booked?'disabled':''}></label>
  <label>Committed delivery date (blank = start + ${num(setting('deliverDays'))} days)<input type="date" name="deliveryDate" value="${esc(j.deliveryDate||'')}"></label>
  <label>Delivered on${locked?' (marked in the app, Admin can change)':''}<input type="date" name="deliveredAt" value="${j.deliveredAt?dayOf(j.deliveredAt):''}" ${locked?'disabled':''}></label></div>
  <div class="act"><button>Save dates</button><button type="button" class="ghost" data-act="cancel">Cancel</button></div></form>`;
}
function varianceForm(jobId){
  const j=S.jobs[jobId];if(!j||!can('variance'))return '';
  const ls=linesOf(jobId).filter(c=>dueOf(c)>0.0005);
  if(!ls.length)return '<p class="note">No unpaid cost lines remaining on this job.</p>';
  return `<form class="card" id="cvform" data-open data-job="${esc(jobId)}"><h3 style="margin-top:0">Book Cost Variance — Job ${esc(j.job)} · ${esc(j.cust)}</h3>
  <p class="note">Select unpaid CRM expense lines to write off as <b>Cost Variance</b>. Lines with open payment requests must be paid or cancelled first.</p>
  ${tbl(['','Cost line','Narration','Supplier',[`Cost (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Prior Var`,'n'],[`Unpaid (${CUR()})`,'n'],[`Book Variance (${CUR()})`,'n']],
    ls.map(c=>{const oq=openReq(c._id),avail=requestable(c),blocked=avail<=0.0005;
      return `<tr><td><input type="checkbox" name="cv_chk_${esc(c._id)}" ${blocked?'disabled':'checked'}></td><td>${esc(c.desc)}</td><td class="by">${esc(c.narration||c.remark||'')}</td><td>${esc(c.supplier||'—')}</td><td class="n">${f(c.total)}</td><td class="n">${f(costPaid(c._id))}</td><td class="n">${f(costVariance(c))}</td><td class="n">${f(dueOf(c))}${oq>0.0005?`<div class="by neg">${f(oq)} in request</div>`:''}</td><td class="n"><input class="amt" name="cv_amt_${esc(c._id)}" inputmode="decimal" value="${blocked?'':avail}" ${blocked?'disabled':''}></td></tr>`;}).join(''),'data-nosort')}
  <div class="grid" style="margin-top:10px"><label style="grid-column:1/-1">Variance reason / narration<input name="reason" required placeholder="e.g. Discount negotiated / work not required / remaining supplier balance closed"></label></div>
  <div class="act"><button class="gold">Book Cost Variance</button><button type="button" class="ghost" data-act="cancel">Cancel</button></div></form>`;
}
function varianceTable(){
  if(!seesCost())return '<p class="lead">Not available for your role.</p>';
  const eligible=jobsSorted().filter(j=>!isOverhead(j)&&(j.closed||j.installedAt)&&jobCalc(j).payable>0.0005&&matchCC(j)&&hit(Q.jobs,j.job,j.cust,j.desc));
  const booked=list('variances').filter(v=>!S.jobs[v.job]||matchCC(S.jobs[v.job])).filter(v=>hit(Q.jobs,v.job,v.cust,v.reason)).sort((a,b)=>String(b.at||'').localeCompare(String(a.at||'')));
  if(F.varTab!=='pending'&&F.varTab!=='register')F.varTab='pending';
  const nav=subtabs('varTab',F.varTab,[['pending','Unpaid Closed Jobs',eligible.length,eligible.length>0],['register','Booked Variance Register',booked.length]],'sub');
  if(F.varTab==='register'){
    return nav+`<div class="section-head"><h2>Job-Wise Cost Variance Register (${booked.length})</h2>${can('export')?'<button type="button" class="small ghost" data-act="xlsVariances">Export Variance Report</button>':''}</div>`
    +tbl(['Date','Job','Customer',[`Budgeted CRM (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Variance Booked (${CUR()})`,'n'],[`Effective Exp (${CUR()})`,'n'],[`Tally Actual (${CUR()})`,'n'],'Reason / Narration','By',''],
      booked.map(v=>{const j=S.jobs[v.job],c=j?jobCalc(j):null;return `<tr class="click" data-job="${esc(v.job)}"><td>${dtm(v.at)}</td><td><b>${esc(v.job)}</b></td><td>${esc(v.cust||j?.cust||'')}</td><td class="n">${f(v.originalBudget)}</td><td class="n">${f(v.paidAmt)}</td><td class="n">${chip('−'+f(v.amount),'amber')}</td><td class="n">${c?f(c.total):'—'}</td><td class="n">${j&&dec(j.tallyCogs)!==null?f(j.tallyCogs):'—'}</td><td>${esc(v.reason||'')}</td><td class="by">${nm(v.byId,v.byName)}</td><td>${isAdmin()?`<button type="button" class="small danger" data-act="undoVariance" data-id="${esc(v._id)}">Reverse</button>`:''}</td></tr>`}).join('')||empty(11,'No cost variances booked yet.'),
      booked.length?`<tr class="tot"><td colspan="5">Total Cost Variance Booked (${CUR()})</td><td class="n">${f(sum(booked,v=>v.amount))}</td><td colspan="5"></td></tr>`:'');
  }
  return nav+`<div class="section-head"><h2>Completed / Closed Jobs with Outstanding Unpaid CRM Exp (${eligible.length})</h2>${can('export')?'<button type="button" class="small ghost" data-act="xlsVariances">Export Variance Report</button>':''}</div>
  <p class="note">After a job is completed or closed in CRM, any unpaid CRM expenses can be booked below as <b>Cost Variance</b> job-wise.</p>
  <div id="cvedit"></div>`
  +tbl(['Job','Customer','Status',[`CRM Budget (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Prior Var (${CUR()})`,'n'],[`Outstanding Unpaid (${CUR()})`,'n'],[`Actual Tally (${CUR()})`,'n'],''],
    eligible.map(j=>{const c=jobCalc(j);return `<tr class="click" data-job="${esc(j.job)}"><td><b>${esc(j.job)}</b></td><td>${esc(j.cust)}</td><td>${statusChip(effectiveStatus(j))}</td><td class="n">${f(c.budgetTotal)}</td><td class="n">${f(c.paid)}</td><td class="n">${f(c.variance)}</td><td class="n neg"><b>${f(c.payable)}</b></td><td class="n">${dec(j.tallyCogs)!==null?f(j.tallyCogs):'—'}</td><td>${can('variance')?`<button type="button" class="small gold" data-act="openVariance" data-id="${esc(j.job)}">Book Variance</button>`:''}</td></tr>`}).join('')||empty(9,'No completed or closed jobs have outstanding unpaid CRM expenses.'),
    eligible.length?`<tr class="tot"><td colspan="6">Total outstanding unpaid (${CUR()})</td><td class="n neg">${f(sum(eligible,j=>jobCalc(j).payable))}</td><td colspan="2"></td></tr>`:'');
}
function jobsTable(){
  if(F.jobs==='closed')return closedTable();
  if(F.jobs==='variance')return varianceTable();
  const all=jobsSorted(),js=F.jobs==='costing'?all.filter(j=>!j.closed&&!isOverhead(j)&&!costingState(j).done&&matchCC(j)).sort((a,b)=>String(a.bookedAt||'9').localeCompare(String(b.bookedAt||'9'))):all.filter(j=>!j.closed&&(isOverhead(j)||matchCC(j)));
  const rows=js.filter(j=>hit(Q.jobs,j.job,j.cust,j.loc,j.desc,j.progress,categoryOf(j),channelLabel(j),itemsSummaryText(j.items),effectiveStatus(j)));
  const keys=j=>{const oh=isOverhead(j),d=deliveryState(j);return [j.job,j.cust,oh?'Overhead':`${categoryOf(j)} ${channelLabel(j)}`,j.desc||j.progress||null,oh?'Overhead':costingState(j).label,oh?null:effectiveStatus(j),d.done||d.planned||null,oh?null:scheduleState(j).label]};
  return pagedTbl('jobs',['Job','Customer','Category &amp; Channel','Scope / Sales Lines','Cost status','Status','Delivery','Schedule'],rows,keys,
    j=>{const d=deliveryState(j);return `<tr class="click" data-job="${esc(j.job)}">${jobSub(j)}<td>${isOverhead(j)?chip('Overhead'):catChip(j)+' '+chanChip(j)}</td>${scopeTd(j)}<td>${isOverhead(j)?'Overhead':costChip(j)}</td><td>${isOverhead(j)?'':quickStatusSel(j)}</td><td>${d.done?'Delivered '+dt(d.done):d.planned?dt(d.planned)+`<div class="by">from ${d.from}</div>`:''}</td><td>${isOverhead(j)?'':schedChip(j)}</td></tr>`},'','No jobs here.');
}
function vJobs(){
  const tabs=[['open','Open'],['costing','Waiting costing'],['closed','Closed']];
  if(seesCost())tabs.push(['variance','Cost Variance']);
  if(!tabs.some(t=>t[0]===F.jobs))F.jobs='open';
  return `<p class="lead">Open a job for sales lines, cost sheet, narration, unified job log, receipts, reconciliation, and cost variances.</p>
  ${subtabs('jobs',F.jobs,tabs)}
  <div class="toolbar"><div class="filter-group">${chanSelect()}${catSelect()}${searchBox('jobs','Search job, customer, status')}</div></div>
  ${F.jobs==='closed'?`<p class="note">Net Sales = Sales ÷ ${vatFactor().toFixed(2)}. CRM Exp includes VAT (no segregation). Diff = Actual Tally Exp − CRM Exp. Book unpaid closed-job balances as Cost Variance.</p><div id="cdedit"></div><div id="cvedit"></div>`:''}<div id="qbody">${jobsTable()}</div>`;
}

/* ---------- Commercial Projects & Events hubs ---------- */
function categoryHubRows({cat,chanKey,statKey,qKey}){
  const allCat=saleJobs().filter(j=>categoryOf(j)===cat),chan=F[chanKey],stat=F[statKey];
  const filtered=allCat.filter(j=>(chan==='all'||channelOf(j)===chan)&&(stat==='all'||(stat==='closed'?j.closed:!j.closed))&&hit(Q[qKey],j.job,j.cust,j.loc,j.desc,channelLabel(j),itemsSummaryText(j.items),effectiveStatus(j)));
  return {allCat,filtered,stat,T:totals(filtered)};
}
function categoryHubBody({cat,tabKey,chanKey,statKey,qKey}){
  const {filtered,T}=categoryHubRows({cat,chanKey,statKey,qKey}),sc=seesCost();
  const tabs=[['jobs','Jobs',filtered.length]];if(sc)tabs.push(['costs','Cost lines'],['suppliers','Suppliers']);
  const curTab=tabs.some(t=>t[0]===F[tabKey])?F[tabKey]:'jobs';
  if(curTab==='jobs'){
    const rows=filtered.map(j=>{const c=jobCalc(j);return `<tr class="click" data-job="${esc(j.job)}">${jobSub(j)}<td>${chanChip(j)}</td>${scopeTd(j)}<td>${costChip(j)}</td><td>${quickStatusSel(j)}</td><td class="n">${f(c.net)}</td>${sc?`<td class="n">${c.pending?'—':f(c.total)}</td><td class="n">${c.gp===null?'—':fs(c.gp)}</td>`:''}<td>${schedChip(j)}</td></tr>`}).join('')||empty(sc?10:8,`No ${cat.toLowerCase()} match this filter.`);
    return tbl(['Job','Customer','Channel','Products / Scope','Cost status','Status',[`Net Sales (${CUR()})`,'n'],...(sc?[[`Cost VAT incl. (${CUR()})`,'n'],[`GP (${CUR()})`,'n']]:[]),'Schedule'],rows+(filtered.length?`<tr class="tot"><td colspan="6">Total (${filtered.length}) · ${CUR()}</td><td class="n">${f(T.net)}</td>${sc?`<td class="n">${f(T.total)}</td><td class="n">${fs(T.gp)}</td>`:''}<td></td></tr>`:''));
  }
  if(curTab==='costs'){
    const jobSet=new Set(filtered.map(j=>j.job)),clines=list('costs').filter(c=>jobSet.has(c.job)).sort((a,b)=>COLL.compare(String(a.job),String(b.job))||byIdSort(a,b));
    const rows=clines.map(c=>{const j=S.jobs[c.job],p=costPaid(c._id),due=dueOf(c);return `<tr class="click" data-job="${esc(c.job)}"><td><b>${esc(c.job)}</b></td><td>${esc(j?.cust||'')}</td><td>${j?chanChip(j):''}</td><td>${esc(c.desc)}${c.narration?`<div class="by">${esc(c.narration)}</div>`:''}<div class="by">${esc(c.cat)}</div></td><td>${ELEMENTS[elementOf(c)]}</td><td>${esc(c.supplier||'—')}</td><td class="n">${f(c.total)}</td><td class="n">${f(p)}</td><td class="n">${f(due)}</td><td>${due<=0.0005?chip(costVariance(c)>0?'Var closed':'Paid','ok'):p>0.0005?chip('Part paid','amber'):chip('Unpaid')}</td></tr>`}).join('')||empty(10,`No cost lines for ${cat.toLowerCase()}.`);
    return tbl(['Job','Customer','Channel','Cost line &amp; Narration','Element','Supplier',[`Cost (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Payable (${CUR()})`,'n'],'Status'],rows+(clines.length?`<tr class="tot"><td colspan="6">Total (${clines.length} lines) · ${CUR()}</td><td class="n">${f(sum(clines,c=>c.total))}</td><td class="n">${f(sum(clines,c=>costPaid(c._id)))}</td><td class="n">${f(sum(clines,dueOf))}</td><td></td></tr>`:''));
  }
  const jobSet=new Set(filtered.map(j=>j.job)),sm=new Map();
  for(const c of list('costs')){if(!jobSet.has(c.job))continue;const name=supKey(c);if(!name)continue;const k=name.toLowerCase();if(!sm.has(k))sm.set(k,{name,jobs:new Set(),booked:0,paid:0,payable:0});const r=sm.get(k);r.jobs.add(c.job);r.booked+=num(c.total);r.paid+=costPaid(c._id);r.payable+=dueOf(c)}
  const srows=[...sm.values()].sort((a,b)=>b.payable-a.payable||b.booked-a.booked);
  const rows=srows.map(r=>`<tr><td><b>${esc(r.name)}</b></td><td>${[...r.jobs].map(jobLink).join(' · ')}</td><td class="n">${f(r.booked)}</td><td class="n">${f(r.paid)}</td><td class="n">${f(r.payable)}</td></tr>`).join('')||empty(5,`No supplier lines for ${cat.toLowerCase()}.`);
  return tbl(['Supplier','Jobs',[`Booked (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Payable (${CUR()})`,'n']],rows+(srows.length?`<tr class="tot"><td colspan="2">Total (${srows.length} suppliers) · ${CUR()}</td><td class="n">${f(sum(srows,r=>r.booked))}</td><td class="n">${f(sum(srows,r=>r.paid))}</td><td class="n">${f(sum(srows,r=>r.payable))}</td></tr>`:''));
}
const COMM_CFG={cat:'Commercial Projects',tabKey:'commTab',chanKey:'commChan',statKey:'commStat',qKey:'commercial'};
const EV_CFG={cat:'Events',tabKey:'evTab',chanKey:'evChan',statKey:'evStat',qKey:'events'};
const commBody=()=>categoryHubBody(COMM_CFG);
const evBody=()=>categoryHubBody(EV_CFG);
function vCategoryHub(cfg){
  const {cat,tabKey,chanKey,statKey,qKey,lead}=cfg,sc=seesCost();
  const {allCat,filtered,stat,T}=categoryHubRows(cfg);
  const tabs=[['jobs','Jobs',filtered.length]];if(sc)tabs.push(['costs','Cost lines'],['suppliers','Suppliers']);
  const curTab=tabs.some(t=>t[0]===F[tabKey])?F[tabKey]:'jobs';
  const body=categoryHubBody(cfg);
  return `<p class="lead">${lead}</p>`+subtabs(tabKey,curTab,tabs)+kpiGrid([
    [`${esc(cat)} (${stat==='all'?'All':stat==='closed'?'Closed':'Open'})`,filtered.length,`${allCat.filter(j=>!j.closed).length} active total`,'gold'],
    [`Net Sales (${CUR()})`,f(T.net),`Incl. VAT ${f(T.sale)} · Recv ${f(T.receivable)}`],
    sc?[`Cost VAT incl. (${CUR()})`,f(T.total),`Paid ${f(T.paid)} · Payable ${f(T.payable)}`]:null,
    sc?[`GP (costed, ${CUR()})`,f(T.gp),T.gpNet?(T.gp/T.gpNet*100).toFixed(1)+'% of Net Sales':'','net']:null
  ])+`<div class="toolbar"><div class="filter-group">${seg(statKey,stat,[['open','Open'],['closed','Closed'],['all','All']])}</div><div class="filter-group">${chanSelect(chanKey)}${searchBox(qKey,`Search ${cat.toLowerCase()}, job, customer`)}</div></div><div id="qbody">${body}</div>`;
}
const vCommercial=()=>vCategoryHub({...COMM_CFG,lead:'Tailored view for Shades Oman Commercial Projects with cost lines, narrations, and supplier tracking.'});
const vEvents=()=>vCategoryHub({...EV_CFG,lead:'Tailored view for Shades Oman Events & Exhibitions — track structures, canopies, cost lines, and supplier ledgers.'});

/* ---------- one job ---------- */
let jobTab='',jobTabFor='';
function vJob(id){
  const j=S.jobs[id];if(!j)return '<h1>Job not found</h1><p><a href="#jobs">Back to jobs</a></p>';
  const c=jobCalc(j),cs=linesOf(id),cost=costingState(j),d=deliveryState(j),g=installGate(j),stage=stageName(j),open=openReceipts(j),sched=scheduleState(j);
  const sc=seesCost(),canCost=can('cost')&&!j.closed,canStage=can('stage')&&!j.closed,drs=j.drawings||[],canDraw=(can('sale')||can('cost')||can('stage'))&&!j.closed;
  const tally=dec(j.tallyCogs),diff=tally!==null&&c.budgetTotal>0?r3(tally-c.total):null,ov=installOverrideActive(j);
  let h=`<p><a href="#jobs">← Jobs</a></p><h1>${isOverhead(j)?'General Cost':`${esc(j.job)} · ${esc(j.cust)}`}</h1>
  <div class="bar">${catChip(j)} ${chanChip(j)} ${quickStatusSel(j)} ${ov?chip('CRITICAL: Install Override (No Receipt)','crit'):''} ${sched.reasons.length?chip(sched.label,sched.cls)+sched.reasons.map(r=>chip(esc(r),sched.cls)).join(''):chip(sched.label,sched.cls)} ${drawingsBtn(j)}
  ${can('sale')&&j.bookedAt&&!j.closed&&(!cost.done&&!cost.recost||isAdmin())?'<button type="button" class="small ghost" data-act="editSale">Edit sale</button>':''}
  ${isOwner&&isAdmin()&&!isOverhead(j)?'<button type="button" class="small danger" data-act="delSale">Delete sale</button>':''}</div>
  <p class="lead">${[j.loc,j.phone,j.desc,j.progress].filter(Boolean).map(esc).join(' · ')}</p>
  <p class="note">${j.bookedAt?`Provisional sale booked ${dtm(j.bookedAt)} by ${nm(j.bookedById)}`:'Manual / legacy job'}${j.costingDoneAt?` · Cost sheet submitted ${dtm(j.costingDoneAt)} by ${nm(j.costingById)}`:''}</p><div id="saleedit"></div>`;
  const P={status:'',recon:'',sales:'',drawings:'',cost:'',extra:'',receipts:'',pay:'',log:''};

  if(j.items&&j.items.length){
    const sIts=j.items.map(unpackItem),totDisc=r3(sum(sIts,x=>num(x.discount))),totAmt=r3(sum(sIts,x=>num(x.amount)));
    P.sales+=`<h2>Booked sales lines (${j.items.length})</h2>`+tbl(['Product','Category','Item &amp; Variation','Line Narration','Supplier',['Qty','n'],[`Rate (${CUR()})`,'n'],[`Discount (${CUR()})`,'n'],[`Amount (${CUR()})`,'n']],
      sIts.map(it=>`<tr><td><b>${esc(it.product)}</b></td><td>${it.category?chip(esc(saleCatLabel(it.category)),it.category==='inhouse'?'gold':saleCatNeedsSup(it.category)?'blue':''):chip('Not set','amber')}</td><td>${esc(it.itemName||'—')}${it.variation?` ${chip(esc(it.variation),'gold')}`:''}${it.customSpec?`<div class="by">${esc(it.customSpec)}</div>`:''}</td><td>${esc(it.narration||it.note||'—')}</td><td>${esc(saleCatNeedsSup(it.category)&&it.supplier||'—')}</td><td class="n">${f(it.qty)}</td><td class="n">${it.rate?f(it.rate):'—'}</td><td class="n">${num(it.discount)>0?`<span class="neg">−${f(it.discount)}</span>`:'—'}</td><td class="n">${it.amount?f(it.amount):'—'}</td></tr>`).join('')
      +(sIts.length?`<tr class="tot"><td colspan="7">Total (${sIts.length}) · ${CUR()}</td><td class="n">${totDisc>0?`<span class="neg">−${f(totDisc)}</span>`:'—'}</td><td class="n">${f(totAmt)}</td></tr>`:''),'data-nosort');
  }else{
    P.sales+='<p class="note">No itemized sales lines booked yet. Use <b>Edit sale</b> above to add itemized lines with narration.</p>';
  }

  P.drawings+=`<div class="section-head"><h2>Drawings (Technical &amp; Site)</h2>${drs.length?`<button type="button" class="small ghost" data-act="viewDrawings" data-id="${esc(j.job)}">Open Drawing Viewer (${drs.length})</button>`:''}</div>`;
  if(drs.length){
    P.drawings+=tbl(['Type','File name',['Size','n'],'Uploaded',''],drs.map(f0=>`<tr><td>${chip(f0.kind==='site'?'Site / Elevation':'Technical / Shop',f0.kind==='site'?'blue':'gold')}</td><td>${esc(f0.name)}</td><td class="n">${f0.size?Math.ceil(f0.size/1024)+' KB':''}</td><td>${dtm(f0.at)}</td><td><div class="btn-row"><button type="button" class="small ghost" data-act="viewDrawings" data-id="${esc(j.job)}">Preview</button><a href="${drawingUrl(j.job,f0.id)}" download="${esc(f0.name)}"><button type="button" class="small ghost">Download</button></a>${canDraw?`<button type="button" class="small danger" data-act="delDrawing" data-job="${esc(j.job)}" data-fid="${esc(f0.id)}">Remove</button>`:''}</div></td></tr>`).join(''));
  }else if(!canDraw)P.drawings+='<p class="note">No drawings attached to this job.</p>';
  if(canDraw)P.drawings+=`<form class="card" id="drawform" data-job="${esc(j.job)}"><div class="grid"><label>Upload Technical / Shop Drawing<input type="file" name="draw_technical" multiple accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.dwg,.dxf"></label><label>Upload Site / Elevation Drawing<input type="file" name="draw_site" multiple accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.dwg,.dxf"></label></div><div class="act"><button class="small">Upload drawings</button><span class="note">Max 5 MB per file (PNG, JPG, WEBP, GIF, PDF, DWG, DXF).</span></div></form>`;

  P.status+=clockCard(j);
  const step=(name,done,late,body,btn)=>`<div class="step ${done?'done':late?'late':stage===name?'now':''}"><b>${name}</b>${body}${btn||''}</div>`;
  const fb=prodState(j,'fab'),pt=prodState(j,'paint');
  const prodBtn=(e,p)=>canStage&&(cost.done||cost.recost)&&p.state!=='na'?(p.state==='done'?(!j.deliveredAt&&isAdmin()?`<button type="button" class="small ghost" data-act="undoStage" data-k="${e}DoneAt">Undo</button>`:''):`<button type="button" class="small" data-act="doneStage" data-k="${e}DoneAt">Mark complete</button>`):'';
  const undo=k=>isAdmin()&&!j.closed?`<button type="button" class="small ghost" data-act="undoStage" data-k="${k}">Undo</button>`:'';
  P.status+=`<div class="steps">
  ${step('Costing',cost.done,cost.level>=2,cost.done?cost.label:esc(cost.label)+(cost.age?` · ${dur(cost.age)}`:''))}
  ${step('Fabrication',fb.state==='done',fb.state==='late',prodText(fb),prodBtn('fab',fb))}
  ${step('Painting / Coating',pt.state==='done',pt.state==='late',prodText(pt),prodBtn('paint',pt))}
  ${step('Delivery',!!d.done,d.late&&d.from!=='sheet',d.done?'Delivered '+dt(d.done):`${d.unlocked?'Ready to deliver':'Waiting for fabrication/painting payments or a delivery date'}${d.planned?'<br>Planned '+dt(d.planned):''}`,d.done?(!j.installedAt?undo('deliveredAt'):''):canStage?`<button type="button" class="small" data-act="doneStage" data-k="deliveredAt" ${d.unlocked?'':'disabled'}>Mark delivered</button>`:'')}
  ${step('Installation',!!j.installedAt&&!ov,!!j.installedAt&&!!ov,j.installedAt?`Installed ${dt(j.installedAt)}${ov?` · CRITICAL override (${esc(ov.reason)})`:''}`:!g.tagged?'Sales has not tagged the payment stages':!g.missing.length&&g.untagged.length?'Sales to tag every unpaid stage':g.ok?'Client receipts in':`Waiting client receipt ${f(sum(g.missing,x=>x.amount))}`,j.installedAt?undo('installedAt'):canStage&&j.deliveredAt?(g.ok?`<button type="button" class="small" data-act="doneStage" data-k="installedAt">Mark installed</button>`:`<button type="button" class="small danger" data-act="doneStage" data-k="installedAt" data-override="1">Override &amp; mark installed</button>`):'')}
  ${step('Closure',!!j.closed,false,j.closed?`Closed ${dt(j.closedAt)}`:open.length?`${f(sum(open,x=>x.amount))} still to receive`:'All client receipts in',j.closed?(isAdmin()?'<button type="button" class="small ghost" data-act="reopen">Reopen</button>':''):(isAdmin()||can('receipt'))&&j.installedAt&&!open.length?'<button type="button" class="small" data-act="closeJob">Close job</button>':isAdmin()?'<button type="button" class="small ghost" data-act="closeJob">Force close</button>':'')}
  </div>`;

  // Close-job reconciliation (Requirement D & E)
  const hasRecon=sc&&!isOverhead(j)&&(j.closed||j.installedAt);
  if(hasRecon){
    P.recon+=`<div class="card" style="margin-top:12px"><div class="section-head" style="margin-top:0"><h3>Close Job Reconciliation — CRM Exp vs Actual Tally Exp</h3>${can('variance')&&c.payable>0.0005?`<button type="button" class="small gold" data-act="openVariance" data-id="${esc(j.job)}">Book Outstanding (${f(c.payable)} ${CUR()}) as Cost Variance</button>`:''}</div>
    <div class="grid"><div><div class="by">Net Sales (ex VAT)</div><b>${f(c.net)} ${CUR()}</b></div><div><div class="by">CRM Exp (VAT incl.)</div><b>${f(c.total)} ${CUR()}</b>${c.variance>0?`<div class="by">Budget ${f(c.budgetTotal)} − Var ${f(c.variance)}</div>`:''}</div><div><div class="by">Actual Exp (Tally)</div><b>${tally===null?'Not entered':f(tally)+' '+CUR()}</b></div><div><div class="by">Diff (Tally − CRM)</div><b class="${diff>0.0005?'neg':diff<-0.0005?'pos':''}">${diff===null?'—':(diff>0?'+':'')+f(diff)+' '+CUR()}</b></div><div><div class="by">Proj. GP (CRM)</div><b>${c.gp===null?'—':fs(c.gp)}</b></div><div><div class="by">Actual GP (Tally)</div><b>${tally===null?'—':fs(r3(c.net-tally))}</b></div></div>
    ${can('tally')?`<div class="bar" style="margin-top:10px"><label>Enter Actual Tally Exp (${CUR()}) <input class="amt" data-tcogs="${esc(j.job)}" inputmode="decimal" value="${tally??''}" placeholder="Enter"></label></div>`:''}<div id="cvedit"></div></div>`;
  }

  if(canStage)P.status+=`<form class="card" id="implform"><div class="grid"><label>Confirmed delivery date<input type="date" name="deliveryDate" value="${esc(j.deliveryDate||'')}"></label><label>Fabrication days after payment<input name="fabDays" inputmode="numeric" value="${esc(j.fabDays??'')}" placeholder="standard ${setting('fabDays')}"></label><label>Painting / Coating days after payment<input name="paintDays" inputmode="numeric" value="${esc(j.paintDays??'')}" placeholder="standard ${setting('paintDays')}"></label><label style="grid-column:1/-1">Remarks (shown on Dashboard &amp; updates status)<input name="implRemarks" value="${esc(j.implRemarks||'')}"></label></div><div class="act"><button class="small">Save</button><span class="note">A confirmed delivery date unlocks Delivery even if material payments are not complete.</span></div></form>`;
  else P.status+=`<p>${j.deliveryDate?`<b>Delivery date:</b> ${dt(j.deliveryDate)} · `:''}${j.implRemarks?`<b>Remarks:</b> ${esc(j.implRemarks)}`:''}</p>`;

  P.status=kpiGrid([
    [`Sale incl. VAT (${CUR()})`,f(c.sale),`VAT (${vatRatePct()}%): ${f(c.saleVat)}`],
    [`Net Sales ex VAT (${CUR()})`,f(c.net),`${f(c.received)} received · ${f(c.receivable)} to receive`],
    sc?[`Cost VAT incl. (${CUR()})`,c.pending?'Pending':f(c.total),`${cs.length} line${cs.length===1?'':'s'}${c.variance>0?` · −${f(c.variance)} var`:''}`]:null,
    sc?[`Paid (${CUR()})`,f(c.paid),`${f(c.payable)} ${CUR()} payable`]:null,
    sc?[`Gross Profit (${CUR()})`,c.gp===null?'—':f(c.gp),c.gpPct===null?'':(c.gpPct*100).toFixed(1)+'% · Net Sales − Cost','net']:null
  ])+P.status;

  const xs=cs.filter(x=>x.extra);
  if(sc){
    const matLs=cs.filter(x=>!x.extra&&typeOf(x)==='material'),thirdLs=cs.filter(x=>!x.extra&&typeOf(x)==='third'),revs=j.costRevs||[];
    const costTabs=[['material','Materials',matLs.length],['third','Third Party (Suppliers)',thirdLs.length]];
    if(revs.length)costTabs.push(['revs','Re-costing History',revs.length]);
    if(!costTabs.some(t=>t[0]===F.jobCostTab))F.jobCostTab='material';
    P.cost+=`<div class="section-head"><h2>Cost sheet (VAT inclusive — no VAT segregation)</h2>${canCost?`<div class="btn-row">${costLocked(j)?`${can('request')&&cs.some(x=>requestable(x)>0.0005)?`<button type="button" class="ghost small" data-act="reqForJob">Request payment</button>`:''}<button type="button" class="small" data-act="recost">Re-cost</button>`:`<button type="button" class="small" data-act="openCosting">Costing form</button><button type="button" class="ghost small" data-act="addLine" data-k="material">+ Material</button><button type="button" class="ghost small" data-act="addLine" data-k="third">+ Third party</button>${can('request')&&cs.some(x=>requestable(x)>0.0005)?`<button type="button" class="ghost small" data-act="reqForJob">Request payment</button>`:''}${!cost.done?`<button type="button" class="small" data-act="submitCost" ${cs.length?'':'disabled'}>${cost.recost?'Submit revised cost sheet':'Submit cost sheet'}</button>`:''}`}</div>`:''}</div>
    ${canCost?`${costLocked(j)?'<p class="note">The cost sheet is locked. Use Re-cost to add, change or delete lines.</p>':cost.recost?`<p class="note">Re-costing in progress: ${esc(revs.slice(-1)[0]?.reason||'')}. Gross profit returns when resubmitted.</p>`:''}`:''}
    <p><b>Effective job cost (VAT incl.): ${f(c.total)} ${CUR()}</b>${c.variance>0?` <span class="note">(budget ${f(c.budgetTotal)} − cost variance ${f(c.variance)})</span>`:''}</p>
    ${subtabs('jobCostTab',F.jobCostTab,costTabs,'sub')}`;
    if(F.jobCostTab==='material'){
      P.cost+=tbl(['Material &amp; Narration','Supplier','Element',['Qty × rate','n'],[`Cost incl. VAT (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Payable (${CUR()})`,'n'],'Payment status',''],
        (matLs.map(x=>costRow(x,canCost&&!costLocked(j))).join('')||empty(9,'No material lines.'))
        +(matLs.length?`<tr class="tot"><td colspan="4">Materials total (${CUR()})</td><td class="n">${f(sum(matLs,x=>x.total))}</td><td class="n">${f(sum(matLs,x=>costPaid(x._id)))}</td><td class="n">${f(sum(matLs,dueOf))}</td><td colspan="2"></td></tr>`:''));
    }else if(F.jobCostTab==='third'){
      P.cost+=tbl(['Job given &amp; Narration','Supplier','Element',['Qty × rate','n'],[`Cost incl. VAT (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Payable (${CUR()})`,'n'],'Payment status',''],
        (thirdLs.map(x=>costRow(x,canCost&&!costLocked(j))).join('')||empty(9,'No third-party lines.'))
        +(thirdLs.length?`<tr class="tot"><td colspan="4">Third party (suppliers) total (${CUR()})</td><td class="n">${f(sum(thirdLs,x=>x.total))}</td><td class="n">${f(sum(thirdLs,x=>costPaid(x._id)))}</td><td class="n">${f(sum(thirdLs,dueOf))}</td><td colspan="2"></td></tr>`:''));
    }else if(F.jobCostTab==='revs'){
      P.cost+=revTable(j,c);
    }
    P.extra+=`<div class="section-head"><h3>Extra Cost</h3>${can('extra')&&!j.closed&&!isOverhead(j)?`<button type="button" class="small ghost" data-act="goExtra" data-job="${esc(id)}">+ Extra cost</button>`:''}</div>`
      +tbl(['Extra &amp; Narration','Supplier','Element',['Qty × rate','n'],[`Cost incl. VAT (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Payable (${CUR()})`,'n'],'Payment status',''],
        (xs.map(x=>costRow(x,canCost)).join('')||empty(9,'No extra material, delivery or fixing charges added.'))
        +(xs.length?`<tr class="tot"><td colspan="4">Extra Cost total (${CUR()})</td><td class="n">${f(sum(xs,x=>x.total))}</td><td class="n">${f(sum(xs,x=>costPaid(x._id)))}</td><td class="n">${f(sum(xs,dueOf))}</td><td colspan="2"></td></tr>`:''));
  }

  const sts=stagesOf(id);
  P.receipts+=`<h2>Client payment stages</h2>`+tbl(['Stage','Type','Expected',[`Amount (${CUR()})`,'n'],[`Received (${CUR()})`,'n'],'Received on','Payment Ledger / Received by',''],
    sts.map(s=>{const out=r3(num(s.amount)-num(s.receivedAmt)),pends=pendingRecsFor(s._id);return `<tr class="${out>0.0005&&s.due&&s.due<today()&&open.some(x=>x.id===s._id)?'late':''}"><td>${esc(s.stage)}${pends.length?` <div>${chip('Pending approval: '+f(sum(pends,x=>x.amount)),'amber')}</div>`:''}</td><td>${can('sale')?`<select data-gate="${esc(s._id)}" aria-label="Type of ${esc(s.stage)}"><option value="">Not tagged</option>${opts(GATES,s.gate)}</select>`:GATES[s.gate]||'Not tagged'}</td><td>${dt(s.due)}</td><td class="n">${f(s.amount)}</td><td class="n">${f(s.receivedAmt)}</td><td>${dt(s.receivedDate)}</td><td>${esc([s.cashbookName,s.receivedByName].filter(Boolean).join(' · '))}</td><td>${canPostReceipt()&&out>0.0005&&!j.closed?`<button type="button" class="small" data-act="recv" data-id="${esc(s._id)}">${can('receipt')?'Record receipt':'Post receipt'}</button> `:''}${isAdmin()&&num(s.receivedAmt)>0?`<button type="button" class="small ghost" data-act="unrecv" data-id="${esc(s._id)}">Undo receipt</button>`:''}</td></tr><tr id="rf-${esc(s._id)}" hidden><td colspan="8"></td></tr>`}).join('')||empty(8,'No payment stages.'));

  P.pay+=kpiGrid([
    sc?[`Paid (${CUR()})`,f(c.paid),'to suppliers and direct']:null,
    sc?[`Payable (${CUR()})`,f(c.payable),c.variance>0?`after ${f(c.variance)} variance`:'still to pay']:null,
    isOverhead(j)?null:[`Receivable (${CUR()})`,f(c.receivable),`${f(c.received)} ${CUR()} received from client`]
  ]);
  if(sc){
    const rs=reqsSorted().filter(r=>r.lines.some(l=>l.job===id)),ps=(ix().paysByJob[id]||[]).slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
    if(F.jobPayTab!=='requests'&&F.jobPayTab!=='made')F.jobPayTab='requests';
    P.pay+=subtabs('jobPayTab',F.jobPayTab,[['requests','Payment Requests',rs.length],['made','Payments Made',ps.length]],'sub');
    if(F.jobPayTab==='requests'){
      P.pay+=`<h2>Payment requests</h2>`+tbl(['Request','Cost line','Requested at',[`Requested (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],'Paid at','Status'],
        rs.flatMap(r=>r.lines.filter(l=>l.job===id).map(l=>{const s=lineState(r,l);return `<tr class="${s.level?'late':''}"><td><a href="#pr-${esc(r.no)}">${esc(r.no)}</a></td><td>${esc(l.desc)}<div class="by">${esc(l.supplier||'')}</div></td><td>${dtm(r.at)}</td><td class="n">${f(l.amount)}</td><td class="n">${f(s.paid)}</td><td>${dtm(s.lastAt)}</td><td>${reqChip(s)}</td></tr>`})).join('')||empty(7,'No payment requests for this job.'));
    }else{
      P.pay+=`<h2>Payments made</h2>`+tbl(['Date','Cost line','Supplier','Request','Method / ref','Payment Ledger / Paid by',[`Amount (${CUR()})`,'n'],'Entered by',''],
        ps.map(p=>`<tr><td>${dt(p.date)}</td><td>${esc(p.desc)}</td><td>${esc(p.supplier)}</td><td>${esc(p.requestId||'')}</td><td>${esc([p.method,p.ref].filter(Boolean).join(' · '))}</td><td>${esc([p.cashbookName,p.paidByName].filter(Boolean).join(' · '))}</td><td class="n">${f(p.amount)}</td><td class="by">${byWho(p)}</td><td>${isAdmin()?`<button type="button" class="small danger" data-act="unpay" data-id="${esc(p._id)}">Unpay</button>`:''}</td></tr>`).join('')||empty(9,'No payments yet.'));
    }
  }

  // Unified Job Log (Requirement A4)
  const tl=jobTimeline(j),tlShown=tl.filter(e=>F.logKind==='all'||e.kind===F.logKind);
  const kindLbl={receipt:['Receipt','ok'],costing:['Costing','gold'],request:['Payment Req','purple'],status:['Status','blue'],other:['Other','']};
  P.log+=`<div class="section-head"><h2>Unified Job Log (${tl.length} events)</h2>${seg('logKind',F.logKind,[['all','All'],['receipt','Receipts'],['costing','Costing'],['request','Payments'],['status','Statuses'],['other','Other']])}</div>
  ${can('status')&&!j.closed?`<form class="card" id="lognoteform" data-job="${esc(j.job)}"><div class="grid"><label style="grid-column:1/-1">Add job log note / update<input name="note" required placeholder="Client call, site visit note, follow-up, variation discussion…"></label></div><div class="act"><button class="small">Add log entry</button></div></form>`:''}
  <div class="card">${tlShown.length?`<div class="timeline">${tlShown.map(e=>{const [kl,kc]=kindLbl[e.kind]||['Other',''];return `<div class="tl-item" data-kind="${esc(e.kind)}"><div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px"><div>${chip(kl,kc)} <b>${esc(e.title)}</b></div><span class="by">${dtm(e.at)}${e.by?' · '+e.by:''}</span></div>${e.detail?`<div style="margin-top:3px">${esc(e.detail)}</div>`:''}${e.amount!==null&&e.amount!==undefined&&sc?`<div class="by" style="margin-top:2px"><b>Amount:</b> ${f(e.amount)} ${CUR()}</div>`:''}</div>`}).join('')}</div>`:'<p class="note">No events match this filter yet.</p>'}</div>`;

  const tabs=(isOverhead(j)?[['extra','Extra Cost',xs.length],['cost','Cost',cs.filter(x=>!x.extra).length],['pay','Payments']]
    :[['status','Status'],...(hasRecon?[['recon','Reconciliation',c.payable>0.0005?'!':null,c.payable>0.0005]]:[]),['sales','Sales',j.items?.length||0],['drawings','Drawings',drs.length],['cost','Cost',cs.filter(x=>!x.extra).length],['receipts','Receipts',open.length||null,open.some(x=>x.due&&x.due<today())],['pay','Payments'],['extra','Extra Cost',xs.length],['log','Job Log',tl.length]])
    .filter(([k])=>sc||k!=='cost'&&k!=='extra');
  if(jobTabFor!==id){jobTabFor=id;jobTab=''}
  if(!tabs.some(([k])=>k===jobTab))jobTab=tabs[0]?.[0]||'';
  return h+`<div class="subtabs jobtabs" role="tablist">${tabs.map(([k,l,n,warn])=>`<button type="button" role="tab" aria-selected="${jobTab===k}" class="${jobTab===k?'on':''}" data-act="jobTab" data-k="${k}">${l}${n!==undefined&&n!==null?`<span class="st-n${warn?' warn':''}">${n}</span>`:''}</button>`).join('')}</div>`
    +(canCost?'<div id="lineform"></div>':'')
    +tabs.map(([k])=>`<section data-jp="${k}" ${jobTab===k?'':'hidden'}>${P[k]}</section>`).join('');
}
function revTable(j,c){
  const revs=j.costRevs||[];if(!revs.length)return '';
  return '<h3>Re-costing history</h3>'+tbl(['Revision','Reopened','By','Reason',[`Cost before (${CUR()})`,'n'],[`Cost after (${CUR()})`,'n'],[`Change (${CUR()})`,'n'],'Resubmitted','Previous lines'],
    revs.map(r=>{const open=!r.closedAt,before=num(r.total??r.ex),after=num(open?c.total:r.newTotal??r.newEx),ch=r3(after-before);return `<tr><td>Rev ${esc(r.no)}</td><td>${dtm(r.openedAt)}</td><td>${nm(r.openedById)}</td><td>${esc(r.reason)}</td><td class="n">${f(before)}</td><td class="n">${f(after)}${open?'<div class="by">draft</div>':''}</td><td class="n">${ch>0?'+':''}${f(ch)}</td><td>${open?chip('In progress','amber'):dtm(r.closedAt)}</td><td><details><summary>${r.lines.length} line${r.lines.length===1?'':'s'}</summary>${r.lines.map(l=>`<div>${esc(l.desc)}${l.supplier?' ('+esc(l.supplier)+')':''}: ${f(l.total??l.ex)}</div>`).join('')}</details></td></tr>`}).join(''));
}
const recostForm=()=>`<form class="card" id="rvform" data-open><label>Reason for re-costing<input name="reason" required placeholder="e.g. client changed shade span, supplier revised price"></label><p class="note">Current cost sheet is saved as a revision. Paid and requested amounts stay protected.</p><div class="act"><button>Open for re-costing</button><button type="button" class="ghost" data-act="cancel">Cancel</button></div></form>`;
const reqChip=s=>chip(s.status,s.status==='Paid'?'ok':s.status==='Pending'||s.status==='Part paid'?'amber':'')+(s.label?` ${chip(s.label,s.level===2&&s.pending>0?'crit':'red')}`:'');
function costRow(x,canCost){
  const p=costPaid(x._id),vr=costVariance(x),due=dueOf(x),oq=openReq(x._id),flag=costFlag(x._id);
  const status=num(x.total)<=0?chip('No cost'):due<=0.0005?chip(vr>0?'Closed (Var)':'Paid','ok'):oq>0.0005?chip('Requested '+f(oq),'amber'):p>0.0005?chip('Part paid','amber'):chip('Unpaid');
  const editable=canCost&&(due>0.0005||num(x.total)===0||isAdmin());
  return `<tr class="${flag?'late':''}"><td><b>${esc(x.desc)}</b>${x.narration?`<div style="font-size:12px;margin-top:2px">${esc(x.narration)}</div>`:''}<div class="by">${x.extra?`${EXTRA_KINDS[x.extraKind]||'Extra'} · added ${dtm(x.addedAt)}`:esc(x.cat)}${x.remark?' · '+esc(x.remark):''}</div>${x.extra&&num(x.total)===0?chip('Price needed','amber'):''}${vr>0?`<div>${chip('Variance booked: −'+f(vr),'amber')}</div>`:''}</td><td>${esc(x.supplier||'')}</td><td>${ELEMENTS[elementOf(x)]}</td><td class="n">${x.qty?`${f(x.qty)} ${esc(x.unit||'')} × ${f(x.rate)}`:''}</td><td class="n">${f(x.total)}</td><td class="n">${f(p)}</td><td class="n">${f(due)}</td><td>${status}${flag?'<div>'+chip(flag.label,'red')+'</div>':''}</td><td>${editable?`<button type="button" class="small ghost" data-act="editLine" data-id="${esc(x._id)}">Edit</button> `:''}${isAdmin()&&due>0.0005?`<button type="button" class="small ghost" data-act="directPay" data-id="${esc(x._id)}">Direct pay</button>`:''}</td></tr><tr id="pf-${esc(x._id)}" hidden><td colspan="9"></td></tr>`;
}
const costCatOpts=sel=>{const all=costCats(),list0=sel&&!all.includes(sel)?[sel,...all]:all;return optList(list0,sel)};
function lineForm(type,c){
  c=c||{};
  const mats=list('materials').sort((a,b)=>String(a.name).localeCompare(b.name)),supNames=list('suppliers').map(s=>s.name).filter(Boolean);
  if(c.supplier&&!supNames.includes(c.supplier))supNames.push(c.supplier);supNames.sort((a,b)=>a.localeCompare(b));
  const supSelect=req=>`<select name="supplier" ${req?'required':''}><option value="">${req?'Choose from Supplier List…':'No supplier'}</option>${optList(supNames,c.supplier)}<option value="__new">+ New supplier…</option></select>`;
  const advFields=`<label>Element (starts countdown when paid)<select name="element">${opts(ELEMENTS,c._id?elementOf(c):'fab')}</select></label><label>Pay by (optional)<input type="date" name="payBy" value="${esc(c.payBy||'')}"></label><label>Internal note<input name="remark" value="${esc(c.remark||'')}"></label>`;
  const supNew='<div data-newsup hidden class="grid" style="margin-top:10px"><label>New supplier name<input name="sup_name"></label><label>Trade<input name="sup_trade"></label><label>Phone<input name="sup_phone"></label><label>Payment terms<input name="sup_terms"></label></div>';
  const foot=`<div class="act"><button>${c._id?'Save line':'Add line'}</button><button type="button" class="ghost" data-act="cancel">Cancel</button>${c._id?`<button type="button" class="danger" data-act="delLine" data-id="${esc(c._id)}">Delete line</button>`:''}</div>`;
  const tabs=`<div class="form-tabs" role="tablist"><button type="button" class="form-tab on" data-act="tab" data-tab="lf-main">Line Details</button><button type="button" class="form-tab" data-act="tab" data-tab="lf-adv">Advanced</button></div>`;
  if(type==='material'){
    const matOpts=mats.map(m=>`<option value="${esc(m.name)}">`).join('');
    return `<form class="card" id="lf" data-open data-type="material" ${c._id?`data-id="${esc(c._id)}"`:''}><datalist id="matl">${matOpts}</datalist>${tabs}
    <div class="tab-pane on" id="lf-main"><div class="grid"><label>Material name<input name="desc" list="matl" required value="${esc(c.desc||'')}" autocomplete="off" placeholder="Type or pick from list"></label><label>Quantity<input name="qty" inputmode="decimal" required value="${esc(c.qty??(c._id?1:''))}"></label><label>Unit<input name="unit" value="${esc(c.unit||'')}" placeholder="m, sheet, pcs, kg"></label><label>Rate incl. VAT (${CUR()})<input name="rate" inputmode="decimal" required value="${esc(c.rate??'')}"></label><label>Cost Category<select name="cat">${costCatOpts(c.cat)}</select></label><label>Supplier${supSelect(false)}</label><label style="grid-column:1/-1">Line narration<input name="narration" value="${esc(c.narration||'')}" placeholder="Specification, invoice ref, color, thickness, delivery note…"></label></div><p class="note">Enter cost <b>inclusive of VAT</b> — no VAT segregation required.</p><p class="note" data-newmat hidden>New material — will be added to the material list.</p>${supNew}</div>
    <div class="tab-pane" id="lf-adv"><div class="grid">${advFields}</div></div>${foot}</form>`;
  }
  return `<form class="card" id="lf" data-open data-type="third" ${c._id?`data-id="${esc(c._id)}"`:''}>${tabs}
  <div class="tab-pane on" id="lf-main"><div class="grid"><label>Third-party supplier${supSelect(true)}</label><label>Work given to them<input name="desc" required value="${esc(c.desc||'')}" placeholder="e.g. Steel fabrication / crane rental"></label><label>Cost incl. VAT (${CUR()})<input name="ex" inputmode="decimal" required value="${esc(c.total??'')}"></label><label>Cost Category<select name="cat">${costCatOpts(c.cat||'Steel Fabrication (Outsourced)')}</select></label><label style="grid-column:1/-1">Line narration<input name="narration" value="${esc(c.narration||'')}" placeholder="Work scope, quote/invoice ref, agreed terms…"></label></div><p class="note">Enter cost <b>inclusive of VAT</b> — no VAT segregation required.</p>${supNew}</div>
  <div class="tab-pane" id="lf-adv"><div class="grid">${advFields}</div></div>${foot}</form>`;
}
const cbPeopleDatalist=()=>{const ps=[...new Set([myName,...Object.values(names),...cashbookList().map(c=>c.holder)].map(x=>String(x||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b));return `<datalist id="cb-people">${ps.map(p=>`<option value="${esc(p)}">`).join('')}</datalist>`};
const payLineForm=c=>`<form class="card" id="dpf" data-open data-id="${esc(c._id)}">${cbPeopleDatalist()}<div class="grid"><label>Amount (${CUR()})<input name="amount" inputmode="decimal" required value="${dueOf(c)}"></label><label>Date<input type="date" name="date" value="${today()}" required></label><label>Payment method<select name="method">${optList(METHODS)}</select></label><label>Payment Ledger<select name="cashbookId"><option value="">Choose payment ledger…</option>${cashbookOpts('')}</select></label><label>Paid by<input name="paidByName" list="cb-people" value="${esc(myName||'')}" placeholder="Person name" autocomplete="off"></label><label>Ref<input name="ref"></label><label>Why without a request?<input name="why" required></label></div><div class="act"><button>Record direct payment</button><button type="button" class="ghost" data-act="cancel">Cancel</button></div></form>`;
function recvForm(s){const o=openReceipts(S.jobs[s.job]).find(x=>x.id===s._id);return `<form class="card" id="rcf" data-open data-id="${esc(s._id)}">${cbPeopleDatalist()}<div class="grid"><label>Amount received (${CUR()})<input name="amount" inputmode="decimal" required value="${o?o.amount:r3(num(s.amount)-num(s.receivedAmt))}"></label><label>Received on<input type="date" name="date" value="${today()}" required></label><label>Payment Ledger<select name="cashbookId"><option value="">Choose payment ledger…</option>${cashbookOpts('')}</select></label><label>Received by<input name="receivedByName" list="cb-people" value="${esc(myName||'')}" placeholder="Person name" autocomplete="off"></label></div><div class="act"><button>${can('receipt')?'Save receipt':'Post for approval'}</button><button type="button" class="ghost" data-act="cancel">Cancel</button></div></form>`}

/* ---------- payment requests ---------- */
const reqSel={},paySel={},lineCb={},draft={};let reqJob='';
const paidFrom=key=>(ix().paysByReqLine[key]||[]).map(p=>`<div><b>${esc(p.cashbookName||'No payment ledger chosen')}</b><div class="by">${f(p.amount)} · ${dt(p.date)||dtm(p.at)}${p.paidByName?' · '+esc(p.paidByName):''}</div></div>`).join('');
const payDirect=key=>`<div class="pay-direct"><select data-linecb="${esc(key)}" aria-label="Payment Ledger for this line"><option value="">Payment Ledger…</option>${cashbookOpts(lineCb[key]||'')}</select><button type="button" class="small" data-act="payLine" data-key="${esc(key)}">Pay Direct</button></div>`;
function vRequests(){
  if(!hasOpt('viewRequests')&&!can('request')&&!can('pay'))return '<p class="lead">Not available for your role.</p>';
  const allReqs=reqsSorted().map(r=>({r,s:reqSummary(r)}));
  const pendN=allReqs.filter(x=>x.s.pending>0.0005).length,paidN=allReqs.filter(x=>x.s.status==='Paid'||x.s.status==='Settled').length;
  const show=allReqs.filter(x=>F.req==='all'||(F.req==='open'?x.s.pending>0.0005:x.s.status==='Paid'||x.s.status==='Settled'));
  return `<p class="lead">Implementation requests funds against cost lines. Accounts confirms each line. Red after 24 h; delivery warning after 48 h.</p>
  ${subtabs('req',F.req,[['open','Pending',pendN,pendN>0],['paid','Paid',paidN],['all','Log (all)',allReqs.length]])}`
  +tbl(['Request','Started','By','Jobs',[`Requested (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Pending (${CUR()})`,'n'],'Paid at','Time taken','Status'],
    show.map(({r,s})=>`<tr class="click ${s.level?'late':''}" data-pr="${esc(r.no)}"><td><b>${esc(r.no)}</b></td><td>${dtm(r.at)}</td><td>${byWho(r)}</td><td>${esc([...new Set(r.lines.map(l=>jobName(l.job)))].join(', '))}</td><td class="n">${f(s.asked)}</td><td class="n">${f(s.paid)}</td><td class="n">${f(s.pending)}</td><td>${dtm(s.lastAt)}</td><td>${s.pending>0.0005?dur(ix().now-ts(r.at))+' waiting':s.lastAt?dur(ts(s.lastAt)-ts(r.at)):''}</td><td>${chip(s.status,s.status==='Paid'?'ok':s.status==='Pending'||s.status==='Part paid'?'amber':'')}${s.level?' '+chip(s.level===2?(s.pending>0?'Late funds might affect delivery':'Paid late, over 48h'):(s.pending>0?'Late payment':'Paid late'),s.level===2&&s.pending>0?'crit':'red'):''}</td></tr>`).join('')||empty(10,'No requests here.'));
}
function vNewRequest(){
  if(!can('request'))return '<p class="lead">Your role does not have permission to raise a payment request.</p>';
  const js=jobsSorted().filter(j=>linesOf(j.job).some(c=>requestable(c)>0.0005));
  if(reqJob&&!js.some(j=>j.job===reqJob))reqJob='';
  for(const id in reqSel)if(!S.costs[id]||requestable(S.costs[id])<=0.0005)delete reqSel[id];
  const rows=js.filter(j=>!reqJob||j.job===reqJob).map(j=>{const ls=linesOf(j.job).filter(c=>requestable(c)>0.0005);
    return `<tr class="sub"><td></td><td colspan="6">${isOverhead(j)?`<a href="#job-GEN"><b>General Cost</b></a>`:`${jobLink(j.job)} · ${esc(j.cust)} <span class="by">(${esc(categoryOf(j))})</span>`}</td></tr>`+ls.map(c=>{const on=reqSel[c._id]!==undefined;return `<tr><td><input type="checkbox" data-req="${esc(c._id)}" ${on?'checked':''} aria-label="Select ${esc(c.desc)}"></td><td>${esc(c.desc)}${c.narration?`<div class="by">${esc(c.narration)}</div>`:''}<div class="by">${ELEMENTS[elementOf(c)]}</div></td><td>${esc(c.supplier||'')}</td><td class="n">${f(c.total)}</td><td class="n">${f(costPaid(c._id))}</td><td class="n">${f(requestable(c))}</td><td class="n"><input class="amt" data-reqamt="${esc(c._id)}" inputmode="decimal" value="${on?esc(reqSel[c._id]):''}" placeholder="${requestable(c)}" aria-label="Amount to request for ${esc(c.desc)}"></td></tr>`}).join('')}).join('');
  return `<p><a href="#requests">← Payment requests</a></p><p class="lead">Tick cost lines. Lower the amount for a part payment.</p>
  <div class="bar"><label>Job <select data-reqjob><option value="">All jobs</option>${js.map(j=>`<option value="${esc(j.job)}" ${j.job===reqJob?'selected':''}>${isOverhead(j)?'General Cost':`${esc(j.job)} · ${esc(j.cust)}`}</option>`).join('')}</select></label></div>`
  +tbl(['','Cost line &amp; Narration','Supplier',[`Total (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Can request (${CUR()})`,'n'],[`Request now (${CUR()})`,'n']],rows||empty(7,'Nothing left to request.'))
  +`<div class="bar"><input id="reqnote" value="${esc(draft.reqnote||'')}" placeholder="Note to Accounts (optional)" style="flex:1 1 260px"><b id="reqtotal">${reqTotalText()}</b><button type="button" data-act="sendRequest">Send request to Accounts</button></div>`;
}
const reqTotalText=()=>{const k=Object.keys(reqSel);return k.length?`${k.length} lines · ${f(sum(k,i=>dec(reqSel[i])||0))} ${CUR()}`:'Nothing selected'};
function reqEditForm(r){
  const addable=jobsSorted().flatMap(j=>linesOf(j.job).filter(c=>requestable(c)>0.0005&&!r.lines.some(l=>l.costId===c._id&&!l.cancelled)).map(c=>({j,c})));
  const rows=r.lines.map((l,i)=>{
    const c=S.costs[l.costId],st=lineState(r,l),maxAmt=r3(st.paid+(c&&!l.cancelled?st.pending+requestable(c):0));
    return `<tr><td>${jobLink(l.job)}</td><td>${esc(l.desc)}<div class="by">${esc(l.supplier||'')}</div></td><td class="n">${f(st.paid)}</td><td class="n">${l.cancelled?'Cancelled':f(maxAmt)}</td><td class="n">${l.cancelled?f(l.amount):`<input class="amt" name="amt_${i}" inputmode="decimal" required value="${l.amount}">`}</td><td>${st.paid<=0.0005?`<label style="display:inline-flex;align-items:center;gap:4px;margin:0"><input type="checkbox" name="rm_${i}"> Remove</label>`:'<span class="by">Paid</span>'}</td></tr>`;
  }).join('');
  return `<form class="card" id="reqform" data-open data-id="${esc(r.no)}"><div class="grid"><label style="grid-column:1/-1">Note to Accounts<input name="note" value="${esc(r.note||'')}" placeholder="Optional note"></label></div>
  ${tbl(['Job','Cost line','Paid','Max','Amount',''],rows)}
  ${addable.length?`<div class="grid" style="margin-top:8px"><label style="grid-column:span 2">Add cost line (optional)<select name="add_cost"><option value="">None</option>${addable.map(({j,c})=>`<option value="${esc(c._id)}">${esc(j.job)} · ${esc(c.desc)} (${f(requestable(c))} ${CUR()})</option>`).join('')}</select></label><label>Amount (${CUR()})<input name="add_amt" inputmode="decimal" placeholder="Full balance"></label></div>`:''}
  <div class="act"><button>Save changes</button><button type="button" class="ghost" data-act="cancel">Cancel</button></div></form>`;
}
function vRequest(no){
  if(!hasOpt('viewRequests')&&!can('request')&&!can('pay'))return '<p class="lead">Not available for your role.</p>';
  const r=S.requests[no];if(!r||!r.lines)return '<h1>Request not found</h1><p><a href="#requests">Back</a></p>';
  const s=reqSummary(r),payer=can('pay')&&s.pending>0.0005;
  return `<p><a href="#requests">← Payment requests</a></p><div class="section-head"><h1>${esc(r.no)}: ${s.pending>0.0005?f(s.pending)+' '+CUR()+' to pay':s.status}</h1><div class="btn-row">${isAdmin()?`<button type="button" class="ghost small" data-act="editReq">Edit</button>${s.paid<=0.0005?'<button type="button" class="danger small" data-act="delReq">Delete</button>':''}`:''}${can('export')?'<button type="button" class="ghost small" data-act="prPdf">Download printable PDF</button>':''}</div></div>
  <p class="lead">Requested ${dtm(r.at)} by ${byWho(r)}${r.note?` · ${esc(r.note)}`:''}</p>
  <div id="reqedit"></div>
  ${s.level&&s.pending>0.0005?`<div class="alert red">${s.level===2?'Late funds might affect delivery':'Late payment'}: pending ${dur(ix().now-ts(r.at))}</div>`:''}`
  +tbl(['','Job','Cost line / Supplier',[`Requested (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Pay now (${CUR()}) · Pay Direct`,'n'],'Status',''],
    s.ls.map(({l,s:x},i)=>{const c=S.costs[l.costId],key=r.no+'|'+l.costId,can1=payer&&x.pending>0.0005;return `<tr class="${x.level?'late':''}"><td>${can1?`<input type="checkbox" data-paychk="${esc(key)}" ${paySel[key]!==undefined?'checked':''} aria-label="Pay ${esc(l.desc)}">`:''}</td><td>${jobLink(l.job)}</td><td>${esc(l.desc)}<div class="by">${esc(l.supplier||'')}</div></td><td class="n">${f(l.amount)}${c?`<div class="by">of ${f(c.total)}</div>`:''}</td><td class="n">${f(x.paid)}<div class="paid-from">${paidFrom(key)}</div></td><td class="n">${can1?`<input class="amt" data-payamt="${esc(key)}" inputmode="decimal" value="${esc(paySel[key]??'')}" placeholder="${x.pending}" aria-label="Amount to pay for ${esc(l.desc)}">${payDirect(key)}`:''}</td><td>${reqChip(x)}${x.lastAt?`<div class="by">Paid ${dtm(x.lastAt)}</div>`:''}${isAdmin()?(ix().paysByReqLine[r.no+'|'+l.costId]||[]).map(p=>`<div><button type="button" class="small danger" data-act="unpay" data-id="${esc(p._id)}">Unpay ${f(p.amount)}</button></div>`).join(''):''}</td><td>${can('request')&&x.pending>0.0005?`<button type="button" class="small ghost" data-act="cancelLine" data-i="${i}">Cancel line</button>`:''}</td></tr>`}).join('')
    +`<tr class="tot"><td colspan="3">Total (${CUR()})</td><td class="n">${f(s.asked)}</td><td class="n">${f(s.paid)}</td><td colspan="3"></td></tr>`)
  +(payer?`${cbPeopleDatalist()}<div class="bar"><label>Date <input type="date" id="pdate" value="${esc(draft.pdate||today())}"></label><label>Payment method <select id="pmethod">${optList(METHODS,draft.pmethod)}</select></label><label>Payment Ledger <select id="pcashbook"><option value="">Choose payment ledger…</option>${cashbookOpts(draft.pcashbook||'')}</select></label><label>Paid by <input id="ppaidby" list="cb-people" value="${esc(draft.ppaidby!==undefined?draft.ppaidby:(myName||''))}" placeholder="Person name" autocomplete="off"></label><input id="pref" placeholder="Transfer ref" value="${esc(draft.pref||'')}"><button type="button" class="ghost" data-act="payAll">Select all</button><button type="button" data-act="confirmPay">Confirm payment done</button></div>`:'');
}

/* ---------- receipts ---------- */
let recPage=0;const REC_PAGE_SIZE=30;
const recJobMatch=jobId=>!Q.recJob.trim()||hit(Q.recJob,jobId,S.jobs[jobId]?.cust||'');
function recPager(total){
  const totalPages=Math.max(1,Math.ceil(total/REC_PAGE_SIZE)),p=Math.min(Math.max(0,recPage),totalPages-1),start=p*REC_PAGE_SIZE,end=Math.min(total,start+REC_PAGE_SIZE);
  recPage=p;
  return {start,end,html:total?`<div class="pager"><span>Showing ${start+1}–${end} of ${total} · Page ${p+1} of ${totalPages}</span><div class="btn-row"><button type="button" class="small ghost" data-act="recPage" data-p="${p-1}" ${p<=0?'disabled':''}>← Prev</button><button type="button" class="small ghost" data-act="recPage" data-p="${p+1}" ${p>=totalPages-1?'disabled':''}>Next →</button></div></div>`:''};
}
function receiptsTable(){
  const cur=CUR();
  if(F.recTab==='posted'){
    const rows=list('receipts').filter(r=>r.status==='pending'&&recJobMatch(r.job)&&inRange(dayOf(r.postedAt||r.date||r.at))).sort((a,b)=>String(b.postedAt||b.at||'').localeCompare(String(a.postedAt||a.at||'')));
    const pg=recPager(rows.length),pageRows=rows.slice(pg.start,pg.end);
    return tbl(['Posted at','Posted by','Job','Customer','Stage','Payment Ledger','Received by',[`Amount (${cur})`,'n'],''],
      (pageRows.map(r=>`<tr><td>${dtm(r.postedAt||r.at)||dt(r.date)}</td><td>${esc(r.postedByName||nm(r.postedById,''))} ${r.postedByRole?chip(ROLES[r.postedByRole]||esc(r.postedByRole),'blue'):''}</td><td>${jobLink(r.job)}</td><td>${esc(r.cust||S.jobs[r.job]?.cust||'')}</td><td>${esc(r.stage||'')}</td><td>${esc(r.cashbookName||'')}</td><td>${esc(r.receivedByName||'')}</td><td class="n">${f(r.amount)}</td><td>${can('receipt')?`<button type="button" class="small" data-act="approveRec" data-id="${esc(r._id)}">Approve</button> <button type="button" class="small danger" data-act="rejectRec" data-id="${esc(r._id)}">Reject</button>`:chip('Pending approval','amber')}</td></tr>`).join('')||empty(9,'No receipts pending approval.'))
      +(rows.length?`<tr class="tot"><td colspan="7">Total (${rows.length}) · ${cur}</td><td class="n">${f(sum(rows,r=>r.amount))}</td><td></td></tr>`:''))+pg.html;
  }
  if(F.recTab==='approved'){
    const appRecs=list('receipts').filter(r=>r.status==='approved'),appByStage={};
    for(const r of appRecs)appByStage[r.stageId]=(appByStage[r.stageId]||0)+num(r.amount);
    const rows=[
      ...appRecs.map(r=>({date:r.date||dayOf(r.approvedAt||r.postedAt||r.at)||'',at:r.approvedAt||r.postedAt||r.at||'',job:r.job,cust:r.cust||S.jobs[r.job]?.cust||'',stage:r.stage||S.stages[r.stageId]?.stage||'',cashbook:r.cashbookName||'',by:r.receivedByName||'',approvedBy:r.approvedByName||nm(r.approvedById,''),amt:num(r.amount)})),
      ...list('stages').filter(s=>num(s.receivedAmt)-(appByStage[s._id]||0)>0.0005).map(s=>({date:s.receivedDate||dayOf(s.at)||'',at:s.at||'',job:s.job,cust:S.jobs[s.job]?.cust||'',stage:s.stage||'',cashbook:s.cashbookName||'',by:s.receivedByName||'',approvedBy:byWho(s),amt:r3(num(s.receivedAmt)-(appByStage[s._id]||0))}))
    ].filter(x=>recJobMatch(x.job)&&inRange(x.date)).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||String(b.at||'').localeCompare(String(a.at||'')));
    const pg=recPager(rows.length),pageRows=rows.slice(pg.start,pg.end);
    return tbl(['Date','Job','Customer','Stage','Payment Ledger','Received by','Approved by',[`Amount (${cur})`,'n']],
      (pageRows.map(r=>`<tr><td>${dt(r.date)||'—'}</td><td>${jobLink(r.job)}</td><td>${esc(r.cust)}</td><td>${esc(r.stage)}</td><td>${esc(r.cashbook)}</td><td>${esc(r.by)}</td><td class="by">${esc(r.approvedBy||'')}</td><td class="n">${f(r.amt)}</td></tr>`).join('')||empty(8,'No approved receipts in this range.'))
      +(rows.length?`<tr class="tot"><td colspan="7">Total (${rows.length}) · ${cur}</td><td class="n">${f(sum(rows,r=>r.amt))}</td></tr>`:''))+pg.html;
  }
  const rows=receiptRows().filter(r=>recJobMatch(r.j.job)&&((!F.from&&!F.to)||inRange(r.e.date))).sort((a,b)=>String(a.e.date||'9999').localeCompare(String(b.e.date||'9999')));
  const pg=recPager(rows.length),pageRows=rows.slice(pg.start,pg.end);
  return tbl(['Expected','Job','Customer','Stage','Type',[`Outstanding (${cur})`,'n'],''],
    pageRows.map(r=>{const pends=r.x.id?pendingRecsFor(r.x.id):[];return `<tr class="${r.e.date&&r.e.date<today()?'late':''}"><td>${r.e.date?dt(r.e.date):'No date'}</td><td>${jobLink(r.j.job)}</td><td>${esc(r.j.cust)}</td><td>${esc(r.x.stage)}${pends.length?`<div>${chip('Pending approval: '+f(sum(pends,x=>x.amount)),'amber')}</div>`:''}</td><td>${GATES[r.x.gate]||'Not tagged'}</td><td class="n">${f(r.x.amount)}</td><td>${canPostReceipt()&&r.x.id?`<button type="button" class="small" data-act="recv" data-id="${esc(r.x.id)}">${can('receipt')?'Record receipt':'Post receipt'}</button>`:''}</td></tr>${r.x.id?`<tr id="rf-${esc(r.x.id)}" hidden><td colspan="7"></td></tr>`:''}`}).join('')||empty(7,'Nothing outstanding.'),'')
    +(rows.length?`<p class="note">Total open receipts matching filter: <b>${f(sum(rows,r=>r.x.amount))} ${cur}</b></p>`:'')+pg.html;
}
function vReceipts(){
  const rows=receiptRows(),pendCount=list('receipts').filter(r=>r.status==='pending').length;
  return `<p class="lead">Open client receipts: <b>${f(sum(rows,r=>r.x.amount))} ${CUR()}</b>. Authorized roles post receipts for approval.</p>
  <datalist id="rec-jobs-list">${saleJobs().map(j=>`<option value="${esc(j.job)}">${esc(j.job)} · ${esc(j.cust)}</option>`).join('')}</datalist>
  ${subtabs('recTab',F.recTab,[['open','Receipts',rows.length],['posted','Posted by Sales / Impl',pendCount,pendCount>0],['approved','Approved']])}
  <div class="toolbar"><div class="filter-group">${periodSelect()}<label>Job <input type="search" data-q="recJob" list="rec-jobs-list" value="${esc(Q.recJob)}" placeholder="All jobs (type Job #)" aria-label="Filter by Job"></label></div></div>
  <div id="qbody">${receiptsTable()}</div>`;
}

/* ---------- cash flow: rolling & predicted + CRM job cash flow + actual movements ---------- */
function cashJobRows(){
  return jobsSorted().reduce((acc,j)=>{
    if(F.cashStat==='open'&&j.closed)return acc;
    if(F.cashStat==='closed'&&!j.closed)return acc;
    if(!inRange(startDate(j)))return acc;
    const oh=isOverhead(j),c=jobCalc(j);
    if(oh){if(F.chan!=='all'||F.cat!=='all'||F.cashStat==='closed'||!(c.total>0||c.paid>0||c.payable>0))return acc}
    else if(!matchCC(j))return acc;
    acc.push({j,c,oh,netCash:r3(c.received-c.paid)});return acc;
  },[]);
}
function crmCashTotals(rows){
  const filtered=F.chan!=='all'||F.cat!=='all';
  const T={sale:r3(sum(rows,r=>r.c.sale)),net:r3(sum(rows,r=>r.c.net)),received:r3(sum(rows,r=>r.c.received)),receivable:r3(sum(rows,r=>r.c.receivable)),paid:r3(sum(rows,r=>r.c.paid)),payable:r3(sum(rows,r=>r.c.payable))};
  const saleCount=rows.filter(r=>!r.oh&&r.c.sale>0).length;
  const od=r3(sum(rows.filter(r=>!r.oh).flatMap(r=>openReceipts(r.j)).filter(x=>x.due&&x.due<today()),x=>x.amount));
  const pend=r3(sum(rows.flatMap(r=>linesOf(r.j.job)),c=>openReq(c._id)));
  const open=openingCash(),baseOpen=filtered?0:(open||0),actualCash=r3(baseOpen+T.received-T.paid),projectedCash=r3(actualCash+T.receivable-T.payable);
  return {T,saleCount,od,pend,open,baseOpen,filtered,actualCash,projectedCash};
}
function crmCashMovements(rows){
  const filtered=F.chan!=='all'||F.cat!=='all';
  const jobSet=new Set(rows.map(r=>r.j.job)),mv=[];
  for(const s of list('stages')){const amt=num(s.receivedAmt);if(amt<=0||!jobSet.has(s.job))continue;const d=s.receivedDate||dayOf(s.at)||'';if(!inRange(d))continue;
    const j=S.jobs[s.job];mv.push({date:d,ord:0,job:s.job,text:`${j?.cust?j.cust+' · ':''}${s.stage||'Client receipt'}${s.cashbookName?' · '+s.cashbookName:''}${s.receivedByName?' · by '+s.receivedByName:''}`,in:r3(amt),out:0})}
  for(const p of list('payments')){const amt=num(p.amount);if(amt<=0||!jobSet.has(p.job))continue;const d=p.date||dayOf(p.at)||'';if(!inRange(d))continue;
    mv.push({date:d,ord:1,job:p.job,text:`${p.supplier?p.supplier+' · ':''}${p.desc||'Payment'}${p.requestId?' ('+p.requestId+')':''}${p.cashbookName?' · '+p.cashbookName:''}${p.paidByName?' · by '+p.paidByName:''}`,in:0,out:r3(amt)})}
  mv.sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||a.ord-b.ord);
  const open=openingCash(),baseOpen=filtered?0:(open||0);let bal=baseOpen;
  return {rows:mv.map(r=>{bal=r3(bal+r.in-r.out);return {...r,bal}}),open,baseOpen,filtered,close:bal};
}
function vCash(){
  if(!hasOpt('viewCash')||!seesCost())return '<p class="lead">Not available for your role.</p>';
  const cur=CUR(),open=openingCash();
  const cashTabs=[['forecast','Daily Rolling Forecast'],['buckets','Forecast Summary (Buckets)'],['jobs','Job Cash Flow (CRM)'],['ledger','Actual Movements']];
  if(!cashTabs.some(t=>t[0]===F.cashTab))F.cashTab='forecast';
  if(F.cashTab==='forecast'||F.cashTab==='buckets'){
    const L=cashForecast(F.overdue==='yes',F.includeUnreq==='yes',Number(F.horizon)||60,{chan:F.chan,cat:F.cat});
    const maxBar=Math.max(1,...L.buckets.map(b=>Math.max(b.inAmt,b.outAmt)));
    const startRow=L.filtered?'Segment start (filtered · excl. company opening cash)':`Opening cash${open===null?' (not entered, shown as 0)':''}`;
    const inner=F.cashTab==='buckets'
      ?`<h2>Predicted Cash Flow Summary (${Number(F.horizon)>60?'Monthly':'Weekly'} Buckets)</h2>`
        +tbl(['Period',[`Predicted In (${cur})`,'n'],[`Predicted Out (${cur})`,'n'],'In vs Out',[`Net (${cur})`,'n'],[`Ending Balance (${cur})`,'n']],
          L.buckets.map(b=>`<tr><td><b>${esc(b.label)}</b></td><td class="n pos">${f(b.inAmt)}</td><td class="n neg">${f(b.outAmt)}</td><td><div class="bar-mini"><i class="in" style="width:${Math.round(b.inAmt/maxBar*100)}%"></i></div><div class="bar-mini"><i class="out" style="width:${Math.round(b.outAmt/maxBar*100)}%"></i></div></td><td class="n">${fs(b.net)}</td><td class="n"><b>${fs(b.endBal)}</b></td></tr>`).join(''),'data-nosort')
      :`<h2>Daily Rolling Forecast</h2>`
        +tbl(['Date','Type','Job','Item',[`In (${cur})`,'n'],[`Out (${cur})`,'n'],[`Running Balance (${cur})`,'n']],
          `<tr class="sub"><td>${dt(today())}</td><td></td><td></td><td>${startRow}</td><td></td><td></td><td class="n">${f(L.open)}</td></tr>`
          +(L.rows.map(r=>`<tr><td>${dt(r.date)}</td><td>${chip(r.kind,r.in?'ok':r.kind==='Request'?'purple':'amber')}</td><td>${jobLink(r.job)}</td><td>${esc(r.text)}</td><td class="n pos">${r.in?f(r.in):''}</td><td class="n neg">${r.out?f(r.out):''}</td><td class="n">${fs(r.bal)}</td></tr>`).join('')||empty(7,'No scheduled cash flows inside this horizon.')),'data-nosort');
    return `<p class="lead">Rolling &amp; predicted cash flow to <b>${dt(L.end)}</b> (${cur})${L.filtered?' — <b>filtered segment</b> (starting from 0; company opening cash &amp; general overhead excluded)':''}. Pending payment requests are placed 1 day after request; unrequested payables by due/delivery date. Overdue client receipts and undated items are tracked separately.</p>
    ${subtabs('cashTab',F.cashTab,cashTabs)}
    <div class="kpis">
      ${L.filtered?`<div class="kpi"><span>Segment start (${cur})</span><div class="big">${f(0)}</div><span>Filtered · excl. opening cash</span></div>`:`<div class="kpi"><span>Opening cash today (${cur})</span>${can('cash')?`<form id="cashform"><input name="amount" inputmode="decimal" value="${esc(open??'')}" placeholder="Type amount" style="width:100%"><button class="small" style="margin-top:6px">Save</button></form>`:`<div class="big">${f(open)}</div>`}</div>`}
      <div class="kpi"><span>+ Predicted inflows (${cur})</span><div class="big pos">${f(L.totalIn)}</div><span>Next ${F.horizon} days</span></div>
      <div class="kpi"><span>− Predicted outflows (${cur})</span><div class="big neg">${f(L.totalOut)}</div><span>Next ${F.horizon} days</span></div>
      <div class="kpi"><span>${L.filtered?'Lowest segment net':'Lowest predicted balance'} (${cur})</span><div class="big ${L.low<0?'neg':''}">${f(L.low)}</div><span>on ${dt(L.lowDate)}</span></div>
      <div class="kpi net"><span>${L.filtered?'Predicted segment net':'Closing predicted balance'} (${cur})</span><div class="big">${f(L.close)}</div><span>${dt(L.end)}</span></div>
    </div>
    <div class="toolbar">
      <div class="filter-group">${chanSelect()}${catSelect()}${seg('horizon',F.horizon,[['30','30d'],['60','60d'],['90','90d'],['180','180d']])}<label>Overdue receipts (${f(sum(L.overdue,x=>x.in))}) ${seg('overdue',F.overdue,[['no','Exclude'],['yes','Today']])}</label><label>Unrequested costs ${seg('includeUnreq',F.includeUnreq,[['yes','Include'],['no','Requests only']])}</label></div>
    </div>
    ${inner}
    <p class="note">Excluded from forecast: <b>${f(sum(L.undated,x=>x.in))} ${cur}</b> undated receipts${F.overdue==='no'?`, <b>${f(sum(L.overdue,x=>x.in))} ${cur}</b> overdue receipts`:''}, and items after ${dt(L.end)} (in ${f(sum(L.later,x=>x.in))}, out ${f(sum(L.later,x=>x.out))}).</p>`;
  }
  const rows=cashJobRows(),{T,saleCount,od,pend,filtered,actualCash,projectedCash}=crmCashTotals(rows);
  const body=F.cashTab==='ledger'
    ?(()=>{const M=crmCashMovements(rows),pg=pageSlice('cashLedger',M.rows);return tbl(['Date','Job','Item',[`In (${cur})`,'n'],[`Out (${cur})`,'n'],[`Balance (${cur})`,'n']],
      `<tr class="sub"><td></td><td></td><td>${pg.rows[0]===M.rows[0]?(M.filtered?'Segment start (filtered · excl. company opening cash)':`Opening cash${open===null?' (not entered, shown as 0)':''}`):'Brought forward'}</td><td></td><td></td><td class="n">${fs(pg.rows[0]===M.rows[0]?M.baseOpen:r3(pg.rows[0].bal-(pg.rows[0].in||0)+(pg.rows[0].out||0)))}</td></tr>`
      +(pg.rows.map(r=>`<tr><td>${dt(r.date)||'—'}</td><td>${jobLink(r.job)}</td><td>${esc(r.text)}</td><td class="n pos">${r.in?f(r.in):''}</td><td class="n neg">${r.out?f(r.out):''}</td><td class="n">${fs(r.bal)}</td></tr>`).join('')||empty(6,'No recorded client receipts or supplier payments match these filters.')),'data-nosort')+pg.pager})()
    :(()=>{const pg=pageSlice('cash',rows,({j,c,oh,netCash})=>[j.job,j.cust||'',oh?'Overhead':effectiveStatus(j),c.sale,c.received,c.receivable,c.paid,c.payable,netCash]);return tbl(['Job','Customer','Status',[`Sale incl. VAT (${cur})`,'n'],[`Received (${cur})`,'n'],[`Receivable (${cur})`,'n'],[`Paid (${cur})`,'n'],[`Payable (${cur})`,'n'],[`Net cash (${cur})`,'n']],
      (pg.rows.map(({j,c,oh,netCash})=>`<tr class="click" data-job="${esc(j.job)}"><td><b>${esc(j.job)}</b></td><td>${esc(j.cust)}${!oh?`<div class="by">${esc(categoryOf(j))} · ${esc(channelLabel(j))}</div>`:''}</td><td>${oh?'Overhead':statusChip(effectiveStatus(j))}</td><td class="n">${f(c.sale)}</td><td class="n pos">${f(c.received)}</td><td class="n">${f(c.receivable)}</td><td class="n neg">${f(c.paid)}</td><td class="n">${f(c.payable)}</td><td class="n">${fs(netCash)}</td></tr>`).join('')||empty(9,'No jobs match these filters.'))
      +(rows.length?`<tr class="tot stick"><td colspan="3">Total (${rows.length}) · ${cur}</td><td class="n">${f(T.sale)}</td><td class="n">${f(T.received)}</td><td class="n">${f(T.receivable)}</td><td class="n">${f(T.paid)}</td><td class="n">${f(T.payable)}</td><td class="n">${fs(r3(T.received-T.paid))}</td></tr>`:''),'data-paged="cash"')+pg.pager})();
  return `<p class="lead">Live CRM cash flow (${cur}) across recorded sales, receipts, payables, and cash movements${filtered?' — <b>filtered segment</b> (starting from 0; company opening cash &amp; general overhead excluded)':''}.</p>
  ${subtabs('cashTab',F.cashTab,cashTabs)}
  <div class="kpis">${filtered?`<div class="kpi"><span>Segment start (${cur})</span><div class="big">${f(0)}</div><span>Filtered · excl. opening cash</span></div>`:`<div class="kpi"><span>Opening cash (${cur})</span>${can('cash')?`<form id="cashform"><input name="amount" inputmode="decimal" value="${esc(open??'')}" placeholder="Type amount" style="width:100%"><button class="small" style="margin-top:6px">Save</button></form>`:`<div class="big">${f(open)}</div>`}</div>`}
  <div class="kpi"><span>Sales incl. VAT (${cur})</span><div class="big">${f(T.sale)}</div><span>${saleCount} job(s)</span></div>
  <div class="kpi"><span>Received (${cur})</span><div class="big pos">${f(T.received)}</div><span>Collected in CRM</span></div>
  <div class="kpi"><span>Receivable (${cur})</span><div class="big">${f(T.receivable)}</div><span${od>0?' class="neg"':''}>${od>0?`${f(od)} ${cur} overdue`:'Still to collect'}</span></div>
  <div class="kpi"><span>Paid (${cur})</span><div class="big neg">${f(T.paid)}</div><span>Payments made</span></div>
  <div class="kpi"><span>Payable (${cur})</span><div class="big neg">${f(T.payable)}</div><span>${f(pend)} ${cur} requested</span></div>
  <div class="kpi net"><span>${filtered?`Net segment cash (${cur})`:`Net CRM cash (${cur})`}</span><div class="big">${f(actualCash)}</div><span>Projected: ${f(projectedCash)} ${cur}</span></div></div>
  <div class="toolbar">${seg('cashStat',F.cashStat,[['all','All jobs'],['open','Open jobs'],['closed','Closed']])}<div class="filter-group">${chanSelect()}${catSelect()}${periodSelect()}</div></div>`+body;
}

/* ---------- notices ---------- */
function vNotices(){
  const a=alerts();
  return `<p class="lead">${a.length} live notice${a.length===1?'':'s'} worked out from the clocks. Everyone sees them.</p>`
  +pagedTbl('notices',['Level','Type','Notice'],a,null,x=>`<tr><td>${chip(x.lvl==='red'?'Critical':'Warning',x.lvl==='red'?'crit':'amber')}</td><td>${esc(x.kind)}</td><td><a href="${esc(x.href)}">${esc(x.text)}</a></td></tr>`,'','No notices. Everything is on time.');
}

/* ---------- materials & suppliers ---------- */
let mQ='',mCat='',matPlan=null,supOpen=null,cbOpen=null;
function matForm(m,inline){m=m||{};const isEdit=!!m._id,isInline=!!inline&&!isEdit;return `<form class="card" id="matform" ${isEdit?`data-id="${esc(m._id)}" data-open`:isInline?'data-inline="1" data-open':''}><div class="grid"><label>Material name<input name="name" required value="${esc(m.name||'')}"></label><label>Unit<input name="unit" value="${esc(m.unit||'')}" placeholder="m, sheet, pcs"></label><label>Rate incl. VAT (${CUR()})<input name="rate" inputmode="decimal" value="${esc(m.rate??'')}"></label><label>Cost Category<select name="cat">${costCatOpts(m.cat)}</select></label></div><div class="act"><button>${isEdit?'Save':'Add material'}</button>${isEdit||isInline?`<button type="button" class="ghost" data-act="cancel">Cancel</button>`:''}${isEdit?`<button type="button" class="danger" data-act="delMat" data-id="${esc(m._id)}">Delete</button>`:''}</div></form>`}
function vMaterials(){
  if(!hasOpt('viewMaterials')&&!can('master'))return '<p class="lead">Not available for your role.</p>';
  const q=mQ.toLowerCase(),mc=mCat,ms=list('materials').sort((a,b)=>String(a.name).localeCompare(b.name)),W=can('master'),canInlineMat=(isAdmin()||role()==='impl')&&W;
  const cats=costCats(),scats=saleCats(),tabs=[['list','Materials List',ms.length]];
  if(W)tabs.push(['add','+ Add Material']);
  tabs.push(['costcats','Cost Category',cats.length],['salecats','Sale Category',scats.length],['products','Products & Items',catalog().length]);
  if(W)tabs.push(['import','Import Excel / CSV',matPlan?matPlan.rows.length:null]);
  if(!tabs.some(t=>t[0]===F.matTab))F.matTab='list';
  let pane='';
  if(F.matTab==='add'&&W){
    pane=`<h2>Add Material</h2>${matForm()}`;
  }else if(F.matTab==='import'&&W){
    pane=`<h2>Import Excel / CSV</h2><div class="card"><b>Import your list</b><p class="note">Excel or CSV with columns: Name, Unit, Rate (incl. VAT), Cost Category.</p><input type="file" id="matfile" accept=".xlsx,.xls,.csv">${matPlan?`<p><b>${matPlan.rows.length} materials read</b> (${matPlan.added} new, ${matPlan.rows.length-matPlan.added} updates).</p><div class="bar"><button type="button" data-act="matApply">Import ${matPlan.rows.length}</button><button type="button" class="ghost" data-act="matCancel">Cancel</button></div>`:''}</div>`;
  }else if(F.matTab==='costcats'){
    const sc=seesCost(),matCount={},costCount={};
    for(const m of ms)if(m.cat)matCount[m.cat]=(matCount[m.cat]||0)+1;
    if(sc)for(const c of list('costs'))if(c.cat)costCount[c.cat]=(costCount[c.cat]||0)+1;
    const isCustom=Array.isArray(S.settings.costCategories)||Array.isArray(S.settings.materialCategories);
    pane=`<div class="section-head"><h2>Cost Categories (${cats.length})</h2>${W&&isCustom?'<button type="button" class="small ghost" data-act="resetCostCats">Reset defaults</button>':''}</div>`
      +(W?`<form class="card" id="costcataddform"><div class="grid"><label style="grid-column:span 2">New cost category name<input name="cat" required placeholder="e.g. Galvanized Pipes, Tension Cables, Glass Balustrades"></label></div><div class="act"><button>+ Add Cost Category</button><span class="note">Used across Materials, Costing lines, and Excel/CSV Import.</span></div></form>`:'')
      +tbl(['Cost Category','Materials',...(sc?['Cost Lines']:[]),''],cats.map(c=>`<tr><td><b>${esc(c)}</b></td><td>${matCount[c]||0}</td>${sc?`<td>${costCount[c]||0}</td>`:''}<td>${W?`<button type="button" class="small danger" data-act="delCostCat" data-cat="${esc(c)}">Delete</button>`:''}</td></tr>`).join('')||empty(sc?4:3,'No cost categories.'),'data-nosort');
  }else if(F.matTab==='salecats'){
    const usedLine={},usedProd={};
    for(const j of saleJobs())for(const it of (j.items||[])){const k=lineCat(it);usedLine[k]=(usedLine[k]||0)+1}
    for(const p of catalog())if(p.cat)usedProd[p.cat]=(usedProd[p.cat]||0)+1;
    pane=`<div class="section-head"><h2>Sale Categories (${scats.length})</h2>${W&&Array.isArray(S.settings.saleCategories)?'<button type="button" class="small ghost" data-act="resetSaleCats">Reset defaults</button>':''}</div>`
      +(W?`<form class="card" id="salecataddform"><div class="grid"><label style="grid-column:span 2">New sale category name<input name="label" required placeholder="e.g. AMC / Maintenance, Custom Design, Rental"></label></div><label class="check"><input type="checkbox" name="needSupplier"> Requires supplier on sales booking lines &amp; costing lines</label><div class="act"><button>+ Add Sale Category</button><span class="note">Used across Sales Booking Lines, Products &amp; Items, and Costing Form.</span></div></form>`:'')
      +tbl(['Sale Category','Key','Supplier Required','Used In',''],scats.map(c=>`<tr><td><b>${esc(c.label)}</b></td><td class="by">${esc(c.key)}</td><td>${c.needSupplier?chip('Supplier required','blue'):chip('In-house / No supplier','gold')}</td><td>${usedLine[c.key]||0} lines${usedProd[c.key]?` · ${usedProd[c.key]} products`:''}</td><td>${W?`<button type="button" class="small danger" data-act="delSaleCat" data-key="${esc(c.key)}">Delete</button>`:''}</td></tr>`).join('')||empty(5,'No sale categories.'),'data-nosort');
  }else if(F.matTab==='products'){
    pane=W
      ?`<h2>Shades Oman Products &amp; Items</h2>${catalogEditor()}`
      :`<h2>Shades Oman Products &amp; Items</h2>`+tbl(['Product','Default Sale Category','Items &amp; Variations'],catalog().map(p=>`<tr><td><b>${esc(p.name)}</b></td><td>${p.cat?chip(esc(saleCatLabel(p.cat)),p.cat==='inhouse'?'gold':'blue'):'<span class="by">Any category</span>'}</td><td>${p.items.length?p.items.map(x=>`<div><b>${esc(x.name)}</b>${x.sizes?.length?` <span class="by">(${esc(x.sizes.join(', '))})</span>`:''}</div>`).join(''):'<span class="by">No preset items</span>'}</td></tr>`).join('')||empty(3,'No products configured.'),'data-nosort');
  }else{
    pane=`${canInlineMat?'<div id="matedit"></div>':''}<div class="toolbar"><div class="filter-group"><label>Cost Category <select id="mcat" aria-label="Filter by cost category"><option value="">All Cost Categories (${cats.length})</option>${costCatOpts(mCat)}</select></label><input type="search" id="mq" placeholder="Search materials" value="${esc(mQ)}"></div>${canInlineMat?'<button type="button" class="small" data-act="newMat" style="margin-left:auto">+ Add Material</button>':''}</div>`
      +tbl(['Material','Cost Category','Unit',[`Rate incl. VAT (${CUR()})`,'n'],''],ms.map(m=>`<tr data-mrow="${esc((m.name+' '+(m.cat||'')).toLowerCase())}" data-mcat="${esc(m.cat||'')}"${(q&&!(m.name+' '+(m.cat||'')).toLowerCase().includes(q))||(mc&&(m.cat||'')!==mc)?' hidden':''}><td>${esc(m.name)}</td><td>${esc(m.cat||'')}</td><td>${esc(m.unit||'')}</td><td class="n">${f(m.rate)}</td><td>${canInlineMat?`<button type="button" class="small ghost" data-act="editMat" data-id="${esc(m._id)}">Edit</button>`:''}</td></tr>`).join('')||empty(5,'No materials yet.')).replace('<tbody>','<tbody id="mbody">');
  }
  return `<p class="lead">Shades Oman materials master (${ms.length} items) and product catalog reference.</p>${subtabs('matTab',F.matTab,tabs)}${pane}`;
}
function supForm(s){s=s||{};return `<form class="card" id="supform" data-open ${s._id?`data-id="${esc(s._id)}"`:''}><div class="grid"><label>Supplier name<input name="name" required value="${esc(s.name||'')}" ${s._id?'readonly':''}></label><label>Trade<input name="trade" value="${esc(s.trade||'')}"></label><label>Phone<input name="phone" value="${esc(s.phone||'')}"></label><label>Payment terms<input name="terms" value="${esc(s.terms||'')}"></label></div><div class="act"><button>${s._id?'Save':'Add supplier'}</button><button type="button" class="ghost" data-act="cancel">Cancel</button></div></form>`}
const NOSUP='(no supplier named)',supKey=c=>String(c.supplier||'').trim()||(typeOf(c)==='third'?NOSUP:''),jobStage=j=>isOverhead(j)?'Overhead':effectiveStatus(j);
function supplierData(){
  const m=new Map(),get=n=>{const k=n.toLowerCase();if(!m.has(k))m.set(k,{name:n,jobs:new Map(),booked:0,paid:0,payable:0});return m.get(k)};
  for(const s of list('suppliers'))if(s.name)get(s.name.trim()).rec=s;
  const owedOn=new Set(list('costs').filter(c=>dueOf(c)>0.0005).map(c=>c.job+'|'+supKey(c).toLowerCase()));
  for(const c of list('costs')){const k=supKey(c),j=S.jobs[c.job];if(!k||!j||(F.sup!=='all'&&j.closed&&!owedOn.has(c.job+'|'+k.toLowerCase())))continue;
    const r=get(k);let x=r.jobs.get(c.job);if(!x){x={j,lines:[],booked:0,paid:0,payable:0};r.jobs.set(c.job,x)}
    x.lines.push(c);for(const t of [x,r]){t.booked+=num(c.total);t.paid+=costPaid(c._id);t.payable+=dueOf(c)}}
  return [...m.values()].map(r=>({...r,jobs:[...r.jobs.values()].sort((a,b)=>COLL.compare(String(a.j.job),String(b.j.job)))})).filter(r=>hit(Q.suppliers,r.name,r.rec?.trade||'',...r.jobs.map(x=>`${x.j.job} ${x.j.cust} ${jobStage(x.j)}`))).sort((a,b)=>b.payable-a.payable||b.booked-a.booked||a.name.localeCompare(b.name));
}
function supLedger(lines){
  const e=[];
  for(const c of lines){
    const ps=ix().paysByCost[c._id]||[],first=ps.map(p=>p.date||dayOf(p.at)).filter(Boolean).sort()[0];
    let d=(c.at?dayOf(c.at):c.planned||c.payBy)||null;if(first&&(!d||first<d))d=first;
    const rq=openReq(c._id);
    e.push({date:d,ord:0,text:c.desc+(c.narration?' — '+c.narration:''),ref:rq>0.0005?`Requested ${f(rq)}, not paid`:'',booked:num(c.total),paid:0});
    if(costVariance(c)>0)e.push({date:dayOf(c.varianceAt)||today(),ord:1,text:'Cost Variance: '+c.desc,ref:'Written off',booked:0,paid:costVariance(c)});
    for(const p of ps)e.push({date:p.date||dayOf(p.at),ord:2,text:'Payment: '+c.desc,ref:[p.requestId,p.method,p.ref].filter(Boolean).join(' · '),cb:[p.cashbookName,p.paidByName].filter(Boolean).join(' · '),booked:0,paid:num(p.amount)});
  }
  e.sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||a.ord-b.ord);
  let bal=0;return e.map(x=>{bal=r3(bal+x.booked-x.paid);return {...x,bal}});
}
function supDetail(r){
  const jobs=r.jobs.map(x=>{const sc=isOverhead(x.j)?null:scheduleState(x.j);return `<div class="ledger"><div class="lh">${jobLink(x.j.job)}<span>${esc(x.j.cust)}</span>${chip(jobStage(x.j),'blue')}${sc?chip(sc.label,sc.cls):''}<em>Booked ${f(x.booked)} ${CUR()} · Paid ${f(x.paid)} ${CUR()} · Balance <b>${f(x.payable)} ${CUR()}</b></em></div>
    <table><thead><tr><th>Date</th><th>Particulars</th><th>Request / ref</th><th>Payment Ledger / Paid by</th><th class="n">Cost booked (${CUR()})</th><th class="n">Paid / Var (${CUR()})</th><th class="n">Balance (${CUR()})</th></tr></thead><tbody>${supLedger(x.lines).map(e=>`<tr><td>${dt(e.date)||'—'}</td><td>${esc(e.text)}</td><td>${esc(e.ref)}</td><td>${esc(e.cb||'')}</td><td class="n">${e.booked?f(e.booked):''}</td><td class="n">${e.paid?f(e.paid):''}</td><td class="n">${f(e.bal)}</td></tr>`).join('')}</tbody></table></div>`}).join('');
  const info=r.rec?[r.rec.phone,r.rec.terms].filter(Boolean).join(' · '):'';
  return `<div class="bar" style="margin-top:0">${info?`<span class="by">${esc(info)}</span>`:''}${can('master')&&r.rec?`<button type="button" class="small ghost" data-act="editSup" data-id="${esc(r.rec._id)}">Edit supplier</button>`:''}${can('export')&&r.jobs.length?`<button type="button" class="small ghost" data-act="xlsSup" data-name="${esc(r.name)}">Export this ledger</button>`:''}</div>${jobs||'<p class="note">No cost lines for this supplier yet.</p>'}`;
}
function supTable(){
  const sc=seesCost(),rows=supplierData(),n=sc?6:3;
  const body=(rows.map(r=>{const open=sc&&supOpen===r.name;return `<tr class="click" data-sup="${esc(r.name)}" aria-expanded="${open}"><td>${open?'▾':'▸'} <b>${esc(r.name)}</b></td><td>${esc(r.rec?.trade||'')}</td><td>${r.jobs.map(x=>chip(`${esc(x.j.job)} · ${jobStage(x.j)}`,'blue')).join(' ')||'<span class="by">No job</span>'}</td>${sc?`<td class="n">${f(r.booked)}</td><td class="n">${f(r.paid)}</td><td class="n">${f(r.payable)}</td>`:''}</tr>${open?`<tr class="detail"><td colspan="${n}"><div class="dwrap">${supDetail(r)}</div></td></tr>`:''}`}).join('')||empty(n,'No suppliers match.'))
    +(sc&&rows.length?`<tr class="tot stick"><td colspan="3">Total (${CUR()})</td><td class="n">${f(sum(rows,r=>r.booked))}</td><td class="n">${f(sum(rows,r=>r.paid))}</td><td class="n">${f(sum(rows,r=>r.payable))}</td></tr>`:'');
  return tbl(['Supplier','Trade','Jobs and status',...(sc?[[`Booked (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Payable (${CUR()})`,'n']]:[])],body);
}
function vSuppliers(){
  if(!hasOpt('viewSuppliers')&&!can('master'))return '<p class="lead">Not available for your role.</p>';
  return `<p class="lead">Each supplier, the jobs they are on, job status, and payable balance.</p>
  <div class="toolbar">${seg('sup',F.sup,[['running','Running jobs'],['all','All jobs']])}${searchBox('suppliers','Search supplier, job, status')}</div><div id="supedit"></div><div id="qbody">${supTable()}</div>`;
}

/* ---------- cashbook ledger master ---------- */
const canCb=()=>can('cash');
function cbForm(cb){
  cb=cb||{};
  return `<form class="card" id="cbform" data-open ${cb._id?`data-id="${esc(cb._id)}"`:''}>${cbPeopleDatalist()}<div class="grid">
    <label>Payment ledger name<input name="name" required value="${esc(cb.name||'')}" placeholder="e.g. Main Petty Cash, Bank Muscat"></label>
    <label>Type<select name="type">${optList(CB_TYPES,cb.type||'Cash')}</select></label>
    <label>Holder / Custodian<input name="holder" list="cb-people" value="${esc(cb.holder||'')}" placeholder="Person name" autocomplete="off"></label>
    <label>Opening balance (${CUR()})<input name="opening" inputmode="decimal" value="${esc(cb.opening??0)}"></label>
    <label style="grid-column:1/-1">Notes<input name="notes" value="${esc(cb.notes||'')}"></label>
  </div><div class="act"><button>${cb._id?'Save payment ledger':'Add payment ledger'}</button><button type="button" class="ghost" data-act="cancel">Cancel</button>${cb._id&&isAdmin()?`<button type="button" class="danger" data-act="delCb" data-id="${esc(cb._id)}">Delete</button>`:''}</div></form>`;
}
function cbDetail(cb,L){
  const body=L.rows.map(r=>`<tr><td>${dt(r.date)||'—'}</td><td>${jobLink(r.job)}</td><td>${chip(r.kind,r.inAmt?'ok':'blue')}</td><td>${esc(r.desc)}</td><td>${esc(r.by)}</td><td class="n">${r.inAmt?f(r.inAmt):''}</td><td class="n">${r.outAmt?f(r.outAmt):''}</td><td class="n">${fs(r.bal)}</td></tr>`).join('')||empty(8,'No receipts or payments recorded in this payment ledger yet.');
  return `<div class="ledger"><div class="lh"><b>${esc(cb.name)}</b>${chip(esc(cb.type||'Cash'),'blue')}${cb.holder?`<span class="by">Holder: ${esc(cb.holder)}</span>`:''}<em>Opening ${f(L.opening)} ${CUR()} · In ${f(L.totalIn)} ${CUR()} · Out ${f(L.totalOut)} ${CUR()} · Balance <b>${f(L.balance)} ${CUR()}</b></em></div>
    <table><thead><tr><th>Date</th><th>Job</th><th>Type</th><th>Particulars</th><th>Received / Paid By</th><th class="n">In (${CUR()})</th><th class="n">Out (${CUR()})</th><th class="n">Balance (${CUR()})</th></tr></thead><tbody>${body}</tbody></table></div>${cb.notes?`<p class="note">${esc(cb.notes)}</p>`:''}`;
}
function cbTable(){
  const cbs=cashbookList().map(cb=>({cb,L:cashbookLedger(cb)})),W=canCb();
  const body=(cbs.map(({cb,L})=>{const open=cbOpen===cb._id;return `<tr class="click" data-cb="${esc(cb._id)}" aria-expanded="${open}"><td>${open?'▾':'▸'} <b>${esc(cb.name)}</b>${cb.notes?`<div class="by">${esc(cb.notes)}</div>`:''}</td><td>${chip(esc(cb.type||'Cash'),'blue')}</td><td>${esc(cb.holder||'—')}</td><td class="n">${f(L.opening)}</td><td class="n pos">${f(L.totalIn)}</td><td class="n neg">${f(L.totalOut)}</td><td class="n"><b>${fs(L.balance)}</b></td><td>${W?`<button type="button" class="small ghost" data-act="editCb" data-id="${esc(cb._id)}">Edit</button>`:''}</td></tr>${open?`<tr class="detail"><td colspan="8"><div class="dwrap">${cbDetail(cb,L)}</div></td></tr>`:''}`}).join('')||empty(8,'No payment ledgers yet.'))
    +(cbs.length?`<tr class="tot stick"><td colspan="3">Total (${cbs.length}) · ${CUR()}</td><td class="n">${f(sum(cbs,x=>x.L.opening))}</td><td class="n">${f(sum(cbs,x=>x.L.totalIn))}</td><td class="n">${f(sum(cbs,x=>x.L.totalOut))}</td><td class="n">${fs(sum(cbs,x=>x.L.balance))}</td><td></td></tr>`:'');
  return tbl(['Payment Ledger','Type','Holder',[`Opening (${CUR()})`,'n'],[`Total In (${CUR()})`,'n'],[`Total Out (${CUR()})`,'n'],[`Balance (${CUR()})`,'n'],''],body);
}
function vCashbooks(){
  if(!canCb())return '<p class="lead">Not available for your role.</p>';
  return `<p class="lead">Payment ledgers for cashboxes, bank accounts, and petty cash.</p><div id="cbedit"></div>${cbTable()}`;
}

/* ---------- costing form (multi-line with narration, VAT incl.) ---------- */
let costCards=[];
const saleLineKey=(it,i)=>it.lid||'i'+i;
const COST_CAT={inhouse:'Iron / Mild Steel (MS)',thirdparty:'3rd Party Goods (Finished)',showroom:'3rd Party Goods (Finished)',svc_in:'Installation',svc_out:'Steel Fabrication (Outsourced)'};
function cardFromLine(c){
  const s=c.spec||{};
  return {key:c.saleLine,costId:c._id,sub:!!c.subLine,product:s.product||'',category:c.itemCat||'',itemName:c.subLine?c.desc:s.itemName??c.desc,variation:s.variation||'',customSpec:s.customSpec||'',narration:c.narration||'',
    matCat:c.cat||'',unit:c.unit||'',supplier:c.supplier||'',newSupplier:false,qty:c.qty??1,rate:c.rate??'',amount:c.total??'',note:c.remark||''};
}
function buildCostCards(j){
  const saved=linesOf(j.job).filter(c=>c.saleLine&&!c.extra),cards=[],used=new Set();
  const take=(key,sold)=>{
    const mine=saved.filter(c=>c.saleLine===key),main=mine.find(c=>!c.subLine);
    mine.forEach(c=>used.add(c._id));
    if(main)cards.push({...cardFromLine(main),sold});
    else if(sold)cards.push({key,costId:null,sub:false,product:sold.product,category:sold.category,itemName:sold.itemName,variation:sold.variation,customSpec:sold.customSpec,narration:sold.narration||'',supplier:sold.supplier,newSupplier:false,qty:sold.qty,rate:'',amount:'',note:'',sold});
    for(const c of mine.filter(c=>c.subLine))cards.push(cardFromLine(c));
  };
  (j.items||[]).forEach((raw,i)=>take(saleLineKey(raw,i),unpackItem(raw)));
  for(const c of saved)if(!used.has(c._id))take(c.saleLine,null);
  return cards;
}
const blankMaterial=key=>({key,costId:null,sub:true,product:'',category:'',itemName:'',variation:'',customSpec:'',narration:'',matCat:costCats()[0]||'Other',unit:'',supplier:'',newSupplier:false,qty:1,rate:'',amount:'',note:''});
const cardTotal=c=>{const a=dec(c.amount);if(a!==null)return r3(a);const r=dec(c.rate);return r===null?null:r3((dec(c.qty)??1)*r)};
function costCardHtml(c,i,no){
  const needSup=c.sub||saleCatNeedsSup(c.category),names=supplierNames(),sm=saleCatMap();
  if(c.supplier&&!c.newSupplier&&!names.includes(c.supplier))names.push(c.supplier);
  const input=(f1,label,extra='')=>`<label>${label}<input data-cc="${i}" data-ccf="${f1}" value="${esc(c[f1]??'')}" ${extra}></label>`;
  const sup=needSup?`<label>Supplier<select data-ccsup="${i}"><option value="">${c.sub?'No supplier':'Choose supplier…'}</option>${optList(names.sort((a,b)=>a.localeCompare(b)),c.newSupplier?'':c.supplier)}<option value="__new" ${c.newSupplier?'selected':''}>+ New supplier…</option></select></label>${c.newSupplier?input('supplier','New supplier name','placeholder="Supplier name"'):''}`:'';
  const money=input('qty','Qty','inputmode="decimal"')+(c.sub?input('unit','Unit','placeholder="m, sheet, pcs"'):'')+input('rate',`Rate incl. VAT (${CUR()})`,'inputmode="decimal" placeholder="0"')+input('amount',`Cost incl. VAT (${CUR()})`,'inputmode="decimal" placeholder="Auto"');
  const sold=c.sold&&num(c.sold.amount)?` <span class="by">Sold for ${f(c.sold.amount)} ${CUR()}</span>`:'';
  const head=`<div class="prod-item-head"><div class="prod-item-title"><span>${c.sub?'Material':`Line #${no}`}</span>${!c.sub&&c.product?chip(esc(c.product),c.category==='inhouse'?'gold':'blue'):''}${c.costId?chip('Saved','ok'):''}${sold}</div>
    <div class="btn-row">${c.sub?'':`<button type="button" class="small ghost" data-act="ccAddMat" data-i="${i}">+ Material under this</button>`}${c.costId?'':`<button type="button" class="small danger" data-act="ccRemove" data-i="${i}">Remove</button>`}</div></div>`;
  if(c.sub)return `<div class="prod-item sub-item">${head}<div class="grid">${input('itemName','Material name','list="matl" autocomplete="off" placeholder="Type or pick from list"')}<label>Cost Category<select data-ccmatcat="${i}">${costCatOpts(c.matCat)}</select></label>${sup}${money}<label style="grid-column:1/-1">Narration<input data-cc="${i}" data-ccf="narration" value="${esc(c.narration||'')}" placeholder="Detail, spec, invoice ref…"></label></div></div>`;
  return `<div class="prod-item">${head}<div class="grid"><label>Sale Category<select data-cccat="${i}"><option value="">Choose sale category…</option>${opts(sm,c.category)}</select></label>${input('itemName','Item','placeholder="Item"')}${sup}</div>
    ${c.variation?`<div class="vchips">${chip(esc(c.variation),'gold')}</div>`:''}
    <div class="grid"><label style="grid-column:1/-1">Line narration<input data-cc="${i}" data-ccf="narration" value="${esc(c.narration||'')}" placeholder="Cost narration (spec, supplier quote, scope details…)"></label>${money}${input('note','Internal note','placeholder="Optional"')}</div></div>`;
}
function costCardsHtml(){let no=0;return costCards.map((c,i)=>costCardHtml(c,i,c.sub?0:++no)).join('')||'<p class="note">No lines yet. Add a product above.</p>'}
function costTotalsHtml(){
  const j=S.jobs[arg],other=sum(linesOf(arg).filter(l=>!costCards.some(c=>c.costId===l._id)),l=>l.total),form=sum(costCards,c=>cardTotal(c)??num(c.costId&&S.costs[c.costId]?.total)),total=r3(other+form);
  const net=j?r3(num(j.sale)/vatFactor()):0;
  return `<div><b>Cost total (VAT incl.): ${f(total)} ${CUR()}</b>${other?` <span class="by">(incl. ${f(other)} other lines)</span>`:''}${j&&!isOverhead(j)?` · Sale ${f(j.sale)} · Net Sales ${f(net)} · GP <b>${fs(r3(net-total))}</b>`:''}</div>`;
}
function costingForm(j){
  costCards=buildCostCards(j);
  const mats=list('materials').map(m=>`<option value="${esc(m.name)}">`).join('');
  return `<form class="card" id="costform" data-open><h3 style="margin-top:0">Costing form (Costs VAT inclusive — no segregation)</h3><datalist id="matl">${mats}</datalist>
  <p class="note">Mirror of the sales lines. Add narration and VAT-inclusive costs directly; GP is calculated as Net Sales (ex ${vatRatePct()}% VAT) − Cost.</p>
  <div class="prod-add">${catalog().map(p=>`<button type="button" class="small ghost" data-act="ccAddItem" data-prod="${esc(p.name)}">+ ${esc(p.name)}</button>`).join(' ')}</div>
  <div id="cost-cards">${costCardsHtml()}</div><div class="items-summary" id="cost-totals">${costTotalsHtml()}</div>
  <div class="act"><button>Save costing</button><button type="button" class="ghost" data-act="cancel">Cancel</button></div></form>`;
}
function refreshCostCards(){const F1=$('#costform');if(!F1)return;F1.dataset.dirty='1';$('#cost-cards').innerHTML=costCardsHtml();$('#cost-totals').innerHTML=costTotalsHtml()}

/* ---------- extra cost ---------- */
let extraJob='',extraNote='',extraCostFor='';
const askPayButton=()=>can('request')?'<button type="button" class="gold" data-act="saveAndAsk">Save &amp; send payment request</button>':'';
const supplierFields=attr=>`<label ${attr}>Supplier (if applicable)<select name="supplier"><option value="">No supplier</option>${optList(supplierNames())}<option value="__new">+ New supplier…</option></select></label><label data-newsup hidden>New supplier name<input name="sup_name"></label>`;
const extrasSorted=()=>list('extras').slice().sort((a,b)=>String(b.at||'').localeCompare(String(a.at||'')));
function extraForm(){
  const js=activeJobs().filter(j=>!isOverhead(j)),mats=list('materials').map(m=>`<option value="${esc(m.name)}">`).join('');
  return `<form class="card" id="exform"><datalist id="exmatl">${mats}</datalist><div class="grid">
  <label>Job<select name="job" required><option value="">Choose job…</option><option value="GEN" ${extraJob==='GEN'?'selected':''}>General Cost (not for one job)</option>${js.map(j=>`<option value="${esc(j.job)}" ${j.job===extraJob?'selected':''}>${esc(j.job)} · ${esc(j.cust)}</option>`).join('')}</select></label>
  <label>Type<select name="kind">${opts(EXTRA_KINDS,'material')}</select></label>
  <label style="grid-column:span 2">What is needed<input name="desc" list="exmatl" autocomplete="off" value="${esc(extraNote)}" placeholder="e.g. Extra steel beam, crane rental, site fixing"></label>
  <label>Qty<input name="qty" inputmode="decimal" value="1"></label>
  <label>Unit<input name="unit" placeholder="m, pcs, trip"></label>
  <label>Narration / Note<input name="note" placeholder="Optional narration"></label></div>
  <label class="check"><input type="checkbox" name="addCost" checked> Add to cost (job's Extra Cost, VAT inclusive)</label>
  <div class="grid" data-costonly><label>Total cost incl. VAT (${CUR()})<input name="amount" inputmode="decimal" placeholder="Leave blank if not known"></label>${supplierFields('')}</div>
  <div class="act"><button>Save</button>${askPayButton()}<span class="note">Kept in the Job Log and Extra Cost register.</span></div></form>`;
}
function extraCostForm(){
  const x=S.extras[extraCostFor];if(!x||x.costId||!can('extra'))return '';
  return `<form class="card" id="xcform" data-id="${esc(extraCostFor)}"><h3 style="margin-top:0">Add to cost: ${esc(x.desc)} × ${f(x.qty)} ${esc(x.unit||'')} · ${x.job==='GEN'?'General':'Job '+esc(x.job)}</h3>
  <div class="grid"><label>Total cost incl. VAT (${CUR()})<input name="amount" inputmode="decimal" placeholder="Leave blank if not known"></label>${supplierFields('')}</div>
  <div class="act"><button>Add to cost</button>${askPayButton()}<button type="button" class="ghost" data-act="xcCancel">Cancel</button></div></form>`;
}
function vExtra(){
  const sc=seesCost(),xs=extrasSorted(),canEx=can('extra');
  const tabs=[['log','Extra Cost Log',xs.length]];
  if(canEx)tabs.push(['add','+ Add Extra Cost']);
  if(!tabs.some(t=>t[0]===F.extraTab))F.extraTab='log';
  const pane=F.extraTab==='add'&&canEx
    ?`<h2>Add Extra Cost</h2>${extraForm()}`
    :`<h2 id="exlog">Extra cost log (${xs.length})</h2>${extraCostForm()}`
      +pagedTbl('extras',['Date &amp; time','Job','Description',['Qty','n'],sc?[`Cost incl. VAT (${CUR()})`,'n']:'Cost','Entered by','Narration'],xs,null,
        x=>{const c=S.costs[x.costId],j=S.jobs[x.job];
          const cost=!x.costId?(canEx&&(x.job==='GEN'||j&&!j.closed)?`<button type="button" class="small" data-act="xcOpen" data-id="${esc(x._id)}">Add to cost</button>`:chip('Not in cost'))
            :!sc?chip('Added','ok'):!c?chip('Removed'):num(c.total)===0?chip('Price needed','amber'):f(c.total)+(c.supplier?`<div class="by">${esc(c.supplier)}</div>`:'');
          return `<tr data-extra="${esc(x._id)}"><td>${dtm(x.at)}</td><td>${x.job==='GEN'?'General':jobLink(x.job)}<div class="by">${esc(j?.cust||'')}</div></td><td>${esc(x.desc)}<div class="by">${EXTRA_KINDS[x.kind]||'Extra'}</div></td><td class="n">${f(x.qty)} ${esc(x.unit||'')}</td><td class="n">${cost}</td><td>${nm(x.byId,x.byName)}</td><td>${esc(x.note||'')}</td></tr>`},
        '','Nothing added yet.');
  return `<p class="lead">Additional materials, crane/delivery, or site charges added after the initial costing. Always logged in the job's Job Log.</p>${subtabs('extraTab',F.extraTab,tabs)}${pane}`;
}

/* ---------- global Job Log ---------- */
function crmRows(){
  return saleJobs().filter(j=>(F.crmStat==='all'||(F.crmStat==='closed'?j.closed:!j.closed))&&(!F.from&&!F.to||inRange(startDate(j)))&&matchCC(j))
    .filter(j=>hit(Q.crmlog,j.job,j.cust,j.loc,j.desc,categoryOf(j),channelLabel(j),effectiveStatus(j),j.implRemarks||'',scheduleState(j).label))
    .sort((a,b)=>String(startDate(b)||'').localeCompare(String(startDate(a)||'')));
}
const crmAdvSummary=j=>{const sts=stagesOf(j.job).filter(s=>s.gate==='advance'||/adv/i.test(s.stage||''));if(!sts.length)return '—';const got=sum(sts,s=>s.receivedAmt);return got>0?`Paid ${f(got)}`:`Pending ${f(sum(sts,s=>s.amount))}`};
const crmReqSummary=j=>{const rs=reqsSorted().filter(r=>r.lines.some(l=>l.job===j.job));if(!rs.length)return '—';const pend=sum(rs,r=>sum(r.lines.filter(l=>l.job===j.job),l=>lineState(r,l).pending));return `${rs.length} req${pend>0.0005?` · ${f(pend)} open`:' · paid'}`};
const crmKeys=j=>{const d=deliveryState(j);return [`${j.job} · ${j.cust||''}`,startDate(j)||null,crmAdvSummary(j),j.costingDoneAt?dayOf(j.costingDoneAt):null,crmReqSummary(j),effectiveStatus(j),j.implRemarks||null,d.done||d.planned||null,scheduleState(j).label]};
function crmTable(){
  const pg=pageSlice('crm',crmRows(),crmKeys);
  const rows=pg.rows.map(j=>{
    const d=deliveryState(j),cs=costingState(j),tl=jobTimeline(j);
    return `<tr class="click" data-job="${esc(j.job)}"><td><b>${esc(j.job)}</b> · ${esc(j.cust)}<div class="by">${esc(categoryOf(j))} · ${esc(channelLabel(j))}</div></td><td>${dt(startDate(j))||'—'}</td><td>${esc(crmAdvSummary(j))}</td><td>${j.costingDoneAt?dt(j.costingDoneAt):chip(cs.label,cs.level>=2?'red':'amber')}</td><td>${esc(crmReqSummary(j))}</td><td>${quickStatusSel(j)}</td><td>${quickRemarkInput(j)}</td><td>${d.done?'Delivered '+dt(d.done):d.planned?dt(d.planned):'—'}</td><td style="min-width:190px">${schedChip(j)}<details style="margin-top:4px"><summary class="by">${tl.length} log event${tl.length===1?'':'s'}</summary>${tl.slice(0,8).map(e=>`<div class="by"><b>${esc(e.title)}</b> (${dtm(e.at)})</div>`).join('')}</details></td></tr>`;
  }).join('')||empty(9,'No jobs match these filters.');
  return tbl(['Job # &amp; Customer','Job Date','Adv Receipt','Costed Date','Payment Req','Status (inline)','Remarks (inline)','Delivery','Schedule &amp; Events'],rows,'data-paged="crm"')+pg.pager;
}
function vCrmLog(){
  return `<p class="lead">Master Job Log across advance receipts, costing, payment requests, statuses, remarks, and deliveries.</p>
  <div class="toolbar">${seg('crmStat',F.crmStat,[['open','Open'],['closed','Closed'],['all','All']])}<div class="filter-group">${chanSelect()}${catSelect()}${periodSelect()}${searchBox('crmlog','Search job, customer, status, remarks')}</div></div><div id="qbody">${crmTable()}</div>`;
}

/* ---------- Drawing Viewer Modal ---------- */
function renderDrawingModal(jobId){
  const j=S.jobs[jobId];if(!j)return '';
  const drs=j.drawings||[];
  const card=f0=>{
    const u=drawingUrl(jobId,f0.id),isImg=/\.(png|jpe?g|webp|gif)$/i.test(f0.name),isPdf=/\.pdf$/i.test(f0.name);
    return `<div class="draw-card"><div class="draw-card-head"><div>${chip(f0.kind==='site'?'Site / Elevation':'Technical / Shop',f0.kind==='site'?'blue':'gold')} <b>${esc(f0.name)}</b></div><a href="${u}" download="${esc(f0.name)}"><button type="button" class="small ghost">Download</button></a></div>
    <div class="draw-preview">${isImg?`<img src="${u}" alt="${esc(f0.name)}">`:isPdf?`<iframe src="${u}" title="${esc(f0.name)}"></iframe>`:`<div style="text-align:center;padding:18px"><div class="by" style="margin-bottom:8px">CAD / Binary file (${f0.size?Math.ceil(f0.size/1024)+' KB':'—'})</div><a href="${u}" download="${esc(f0.name)}"><button type="button" class="small">Download ${esc(f0.name)}</button></a></div>`}</div></div>`;
  };
  return `<div class="modal-back" id="draw-modal-back" role="dialog" aria-modal="true" aria-label="Drawings for Job ${esc(j.job)}"><div class="modal-card"><div class="modal-head"><div><b>Job ${esc(j.job)} · ${esc(j.cust)}</b> <span class="by">Drawings (${drs.length})</span></div><button type="button" class="small ghost" data-act="closeModal">Close</button></div><div class="modal-body">${drs.length?`<div class="draw-grid">${drs.map(card).join('')}</div>`:'<p class="note">No drawings uploaded for this job yet.</p>'}</div></div></div>`;
}

/* ---------- admin ---------- */
let catDraft=null,catBase='';
function catalogEditor(){
  if(!catDraft||JSON.stringify(catDraft)===catBase){catBase=JSON.stringify(catalog());catDraft=JSON.parse(catBase)}
  const sel=(v,attrs,blank)=>`<select ${attrs}>${blank}${opts(saleCatMap(),v)}</select>`;
  const at=(pi,ii,fl)=>`data-cat-p="${pi}"${ii===null?'':` data-cat-i="${ii}"`} data-cat-f="${fl}"`;
  return `<form class="card" id="catform"><p class="note">Products pre-select a Sale Category on sales lines. Separate sizes / variations with commas.</p>
  ${catDraft.map((p,pi)=>`<div class="cat-prod"><div class="grid"><label>Product<input ${at(pi,null,'name')} required value="${esc(p.name)}"></label><label>Sale Category${sel(p.cat,at(pi,null,'cat'),'<option value="">Any</option>')}</label>
    <div class="act" style="align-self:end"><button type="button" class="small danger" data-act="catDelP" data-p="${pi}">Delete product</button></div></div>
    ${tbl(['Item','Sale Category','Sizes / variations',''],p.items.map((x,ii)=>`<tr><td><input ${at(pi,ii,'name')} value="${esc(x.name)}" aria-label="Item"></td><td>${sel(x.cat||'',at(pi,ii,'cat'),'<option value="">Same as product</option>')}</td><td><input ${at(pi,ii,'sizes')} value="${esc((x.sizes||[]).join(', '))}" aria-label="Sizes" placeholder="optional"></td><td><button type="button" class="small ghost" data-act="catDelI" data-p="${pi}" data-i="${ii}">Remove</button></td></tr>`).join('')||empty(4,'No items yet.'),'data-nosort')}
    <div class="act"><button type="button" class="small ghost" data-act="catAddI" data-p="${pi}">+ Add item</button></div></div>`).join('')}
  <div class="act"><button type="button" class="small ghost" data-act="catAddP">+ Add product</button><button>Save products &amp; items</button><button type="button" class="ghost" data-act="catReset">Discard changes</button></div></form>`;
}
function vAdmin(){
  if(!isAdmin())return '<p class="lead">Admin only.</p>';
  const ids=[...new Set([...Object.keys(S.members),...Object.keys(S.roles)])],log=list('log').sort((a,b)=>String(b.at).localeCompare(String(a.at))).slice(0,60),chs=saleChannels();
  const tabs=[['team','Team & Roles',ids.length],['roleopts','Role Options',3],['channels','Sales Channels',chs.length],['settings','Settings'],['log','Activity Log',log.length]];
  if(canWrite)tabs.push(['backup','Backup & Restore']);
  if(!tabs.some(t=>t[0]===F.adminTab))F.adminTab='team';
  const roleKeys=['sales','impl','accounts'];
  const roleOptsHtml=()=>{
    const body=ROLE_OPT_GROUPS.map(([grp,items])=>`<tr class="section"><th colspan="5">${esc(grp)}</th></tr>`+items.map(([opt,lbl])=>`<tr><td>${esc(lbl)}</td>${roleKeys.map(rk=>`<td style="text-align:center"><input type="checkbox" name="ro_${rk}_${opt}" ${hasOpt(opt,rk)?'checked':''} aria-label="${esc(lbl)} for ${esc(ROLES[rk])}"></td>`).join('')}<td style="text-align:center">${chip('Always','ok')}</td></tr>`).join('')).join('');
    return `<div class="section-head"><h2>User Role Options</h2><button type="button" class="small ghost" data-act="resetRoleOpts">Reset Defaults</button></div>
      <p class="note">Select which pages and actions each role can access. Admin always has full access. Use <b>View as</b> in the sidebar footer to preview any role.</p>
      <form class="card" id="roleoptsform">${tbl(['Option / Permission',['Sales','n'],['Implementation','n'],['Accounts','n'],['Admin','n']],body,'data-nosort').replace(/th class="n"/g,'th style="text-align:center"')}
      <div class="act"><button>Save Role Options</button><button type="button" class="ghost" data-act="resetRoleOpts">Reset to Defaults</button></div></form>`;
  };
  const channelsHtml=()=>{
    const jobCount={};
    for(const j of saleJobs()){const k=channelOf(j);jobCount[k]=(jobCount[k]||0)+1}
    return `<div class="section-head"><h2>Sales Channels (${chs.length})</h2>${Array.isArray(S.settings.saleChannels)?'<button type="button" class="small ghost" data-act="resetChannels">Reset defaults</button>':''}</div>
      <form class="card" id="chanaddform"><div class="grid"><label style="grid-column:span 2">New sales channel name<input name="label" required placeholder="e.g. Direct Walk-In, Government Tenders, Online Inquiry"></label></div><div class="act"><button>+ Add Sales Channel</button><span class="note">Used across Sales Booking, Dashboard, Jobs, Commercial Projects, Events, and Cash Flow filters.</span></div></form>`
      +tbl(['Sales Channel','Key','Jobs',''],chs.map(c=>`<tr><td><b>${esc(c.label)}</b></td><td class="by">${esc(c.key)}</td><td>${jobCount[c.key]||0}</td><td><button type="button" class="small danger" data-act="delChannel" data-key="${esc(c.key)}">Delete</button></td></tr>`).join('')||empty(4,'No sales channels.'),'data-nosort');
  };
  const panes={
    team:()=>'<h2>Team and roles</h2><p class="note">Open Users in the sidebar footer to create sign-ins and assign roles.</p>'
      +tbl(['Person','First opened','Role'],ids.map(id=>`<tr><td>${id===myId?esc(myName||'You')+' (you)':nm(id)}</td><td>${dtm(S.members[id]?.firstAt)}</td><td>${id===myId&&isOwner?'Admin (owner)':`<select data-role="${esc(id)}" aria-label="Role"><option value="">No access</option>${opts(ROLES,S.roles[id]?.role)}</select>`}</td></tr>`).join('')||empty(3,'Nobody has opened the app yet.')),
    roleopts:roleOptsHtml,
    channels:channelsHtml,
    settings:()=>`<h2>Settings</h2>
      <form class="card" id="setform"><b>Job time limits (hours)</b><div class="grid" style="margin:8px 0 14px">${Object.entries(SLA_STEPS).map(([k,s])=>`<label>${s.name}, after ${s.from}<input name="${s.key}" inputmode="decimal" required value="${slaHours(k)}"></label>`).join('')}</div><div class="grid"><label>Standard fabrication days<input name="fabDays" inputmode="numeric" required value="${setting('fabDays')}"></label><label>Standard painting / coating days<input name="paintDays" inputmode="numeric" required value="${setting('paintDays')}"></label><label>Standard delivery days from start<input name="deliverDays" inputmode="numeric" required value="${setting('deliverDays')}"></label><label>Countdown starts at<select name="countStart">${opts({first:'First payment on the element',all:'All lines of the element paid'},setting('countStart'))}</select></label><label>Sales VAT % (GP uses Net Sales = Sales ÷ (1 + VAT%))<input name="vatRate" inputmode="decimal" required value="${vatRatePct()}"></label><label>Currency<input name="currency" value="${esc(CUR())}"></label></div><p class="note">Role permissions &amp; cost visibility are configured in the <b>Role Options</b> tab.</p><div class="act"><button>Save settings</button></div></form>`,
    log:()=>`<h2>Activity log</h2>`+tbl(['When','Who','Action','Detail'],log.map(l=>`<tr><td>${dtm(l.at)}</td><td>${byWho(l)}</td><td>${esc(l.action)}</td><td>${esc(l.detail)}</td></tr>`).join('')||empty(4,'Nothing logged yet.')),
    backup:()=>canWrite?backupHtml():''
  };
  return `<p class="lead">Manage team access, system settings, activity log, and backups.</p>${subtabs('adminTab',F.adminTab,tabs)}<div class="admin-pane">${panes[F.adminTab]()}</div>`;
}
