/* ---------- shared UI helpers ---------- */
const chip=(t,cls)=>`<span class="chip ${cls||''}">${t}</span>`;
const costChip=j=>{const c=costingState(j);return chip(c.label,c.done?(c.late?'amber':'ok'):c.level===3?'crit':c.level===2||c.recost?'amber':'')+(!c.done&&c.age?`<div class="by">${dur(c.age)} since ${c.recost?'reopened':'booking'}</div>`:'')};
const schedChip=j=>{const s=scheduleState(j);return chip(s.label,s.cls)+(s.reasons.length?`<div class="by">${s.reasons.map(esc).join('<br>')}</div>`:'')};
const chanChip=j=>{const ch=channelOf(j);return chip(CHANNELS[ch],ch==='commercial_admin'?'blue':ch==='sales_admin'?'gold':'')};
const catChip=j=>chip(categoryOf(j),categoryOf(j)==='Commercial Projects'?'blue':categoryOf(j)==='Events'?'gold':'');
const drawingUrl=(job,id)=>window.crmFiles?window.crmFiles.url(job,id):'/api/file?job='+encodeURIComponent(job)+'&id='+encodeURIComponent(id);
const drawingsBtn=j=>(j.drawings||[]).length?`<button type="button" class="small ghost" data-act="viewDrawings" data-id="${esc(j.job)}">View Drawings (${j.drawings.length})</button>`:'';
const Q={summary:'',jobs:'',suppliers:'',commercial:'',events:'',crmlog:'',recJob:'',booking:''};
const hit=(q,...v)=>!q.trim()||v.join(' ').toLowerCase().includes(q.trim().toLowerCase());
const searchBox=(name,ph)=>`<input type="search" data-q="${name}" value="${esc(Q[name])}" placeholder="${ph}" aria-label="${ph}">`;
const jobName=id=>id==='GEN'?'General':id;
const jobLink=id=>`<a href="#job-${esc(id)}"><b>${esc(jobName(id))}</b></a>`;
const opts=(obj,sel)=>Object.entries(obj).map(([k,v])=>`<option value="${k}" ${k===sel?'selected':''}>${esc(v)}</option>`).join('');
const optList=(arr,sel)=>arr.map(v=>`<option ${v===sel?'selected':''}>${esc(v)}</option>`).join('');
const empty=(n,t)=>`<tr><td colspan="${n}">${t}</td></tr>`;
const seg=(name,cur,items)=>`<div class="seg">${items.map(([k,l])=>`<button type="button" class="${cur===k?'on':''}" data-seg="${name}" data-k="${k}">${l}</button>`).join('')}</div>`;
const kpiGrid=items=>`<div class="kpis">${items.filter(Boolean).map(([lbl,big,sub,cls,go,subCls])=>`<div class="kpi${cls?' '+cls:''}"${go||''}><span>${lbl}</span><div class="big">${big}</div>${sub!==undefined?`<span${subCls?` class="${subCls}"`:''}>${sub}</span>`:''}</div>`).join('')}</div>`;
/* Long tables show one page at a time: layout of hundreds of rows, not building them, is what makes big pages slow.
   Paged tables sort the data (header clicks feed the same sortState) before slicing, so a sort covers every row. */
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
// One paged table: items → sort keys per column (null = unsortable) → rendered page, footer rows (totals over all items) after it.
const pagedTbl=(key,cols,items,keys,row,foot='',emptyMsg='Nothing here.')=>{const pg=pageSlice(key,items,keys);
  return tbl(cols,(pg.rows.map(row).join('')||empty(cols.length,emptyMsg))+foot,`data-paged="${key}"`)+pg.pager};
const txt=h=>String(h??'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
const tbl=(cols,body,extra='')=>`<div class="scroll"><table${extra?' '+extra:''}><thead><tr>${cols.map(c=>Array.isArray(c)?`<th class="${c[1]}">${c[0]}</th>`:`<th>${c}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
const accBadge=(r,amount,what='')=>{const s=accState(r,amount);return s==='booked'?chip(`✓ ${what}Booked in accounts`,'ok'):s==='changed'?chip(`${what}Changed after booking`,'red'):chip(`${what}Not booked in accounts`)};
const accLine=(r,amount)=>`<div class="acc">${accBadge(r,amount)}${accState(r,amount)==='booked'?`<div class="by">${dtm(r.accAt)} · ${nm(r.accById)}</div>`:''}</div>`;
const accMark=(r,amount)=>accState(r,amount)==='booked'?'<div class="acc-mark">✓ Booked</div>':'';
const jobSub=j=>`<td><b>${esc(j.job)}</b></td><td>${esc(j.cust)}<div class="by">${esc(j.loc||'')}</div></td>`;
const scopeTd=j=>`<td>${esc(j.desc||j.progress||'')}${j.items?.length?`<div class="by">${esc(itemsSummaryText(j.items))}</div>`:''}</td>`;

/* ---------- filters ---------- */
const F={
  bookTab:'payments',bookStat:'todo',
  from:'',to:'',period:'all',sum:'open',sup:'running',dash:'sales',jobs:'open',req:'open',recTab:'open',cashTab:'jobs',cashStat:'all',
  chan:'all',cat:'all',crmStat:'open',
  commTab:'jobs',commChan:'all',commStat:'open',
  evTab:'jobs',evChan:'all',evStat:'open'
};
const inRange=d=>(!F.from||(d&&d>=F.from))&&(!F.to||(d&&d<=F.to));
const matchCC=(j,ch='chan',cat='cat')=>(F[ch]==='all'||channelOf(j)===F[ch])&&(F[cat]==='all'||categoryOf(j)===F[cat]);
const chanSelect=(key='chan')=>`<label>Channel <select data-filter="${key}" aria-label="Channel">${opts({all:'All Channels',...CHANNELS},F[key])}</select></label>`;
const catSelect=(key='cat')=>`<label>Category <select data-filter="${key}" aria-label="Category"><option value="all" ${F[key]==='all'?'selected':''}>All Categories</option>${optList(JOB_CATEGORIES,F[key])}</select></label>`;
const periodSelect=()=>`<label>Period <select data-filter="period" aria-label="Period">${opts({all:'All dates',month:'This month',30:'Last 30 days',custom:'Custom range'},F.period)}</select></label>${F.period==='custom'?`<label>From <input type="date" data-filter="from" value="${F.from}"></label><label>To <input type="date" data-filter="to" value="${F.to}"></label>`:''}`;

/* ---------- dashboard ---------- */
function vHome(){
  const tabs=[['sales','Sales'],['delay','Job delays']];if(seesCost())tabs.push(['jobs','Jobs in process']);tabs.push(['late','Delayed receipts'],['deps','Receipt dependencies']);
  if(!tabs.some(t=>t[0]===F.dash))F.dash='sales';
  const act=activeJobs().filter(j=>!isOverhead(j)&&matchCC(j)),T=totals(act);
  const waiting=act.filter(j=>!costingState(j).done).length,delayed=act.filter(j=>scheduleState(j).label==='Delayed').length;
  const pend=sum(reqsSorted(),r=>reqSummary(r).pending),od=act.flatMap(openReceipts).filter(x=>x.due&&x.due<today());
  const kpis=[
    [`Open jobs${F.chan!=='all'||F.cat!=='all'?' (filtered)':''}`,act.length,`${waiting} waiting costing · ${delayed} delayed`,'gold',go2('jobs')],
    [`To receive from clients (${CUR()})`,f(T.receivable),`${f(sum(od,x=>x.amount))} ${CUR()} overdue`,'',go2('home','deps'),od.length?'neg':''],
    seesCost()?[`To pay (all jobs, ${CUR()})`,f(totals(jobsSorted()).payable),`${f(pend)} ${CUR()} requested, not paid`,'pay',go2('requests'),'due']:null,
    seesCost()?[`Gross profit, costed open jobs (${CUR()})`,f(T.gp),T.gpNet?(T.gp/T.gpNet*100).toFixed(1)+'% of sale ex VAT':'','net',go2('summary')]:null
  ];
  return kpiGrid(kpis)+`<div class="toolbar">${seg('dash',F.dash,tabs)}<div class="filter-group">${chanSelect()}${catSelect()}${periodSelect()}</div></div>`+({sales:dSales,delay:dDelay,jobs:dJobs,late:dLate,deps:dDeps})[F.dash]();
}
const dashJobs=()=>saleJobs().filter(j=>!j.closed&&inRange(startDate(j))&&matchCC(j)).sort((a,b)=>String(startDate(b)||'').localeCompare(String(startDate(a)||'')));
// Every job not yet delivered that is behind, worst first.
function dDelay(){
  const rows=dashJobs().map(j=>({j,s:scheduleState(j),late:lateSteps(j)})).filter(r=>r.s.label==='Delayed')
    .map(r=>({...r,over:Math.max(0,...r.late.map(x=>x.over))})).sort((a,b)=>b.over-a.over);
  const next=j=>(jobClock(j)||[]).find(x=>!x.done);
  return `<p class="note">Time limits: ${Object.keys(SLA_STEPS).map(k=>`${SLA_STEPS[k].name} ${slaHours(k)} h after ${SLA_STEPS[k].from}`).join(' · ')}. Delivered jobs are not listed.</p>`
  +pagedTbl('dDelay',['Job','Customer','Booked','Waiting for',['Longest delay','n'],'What is late'],rows,
    r=>[r.j.job,r.j.cust,r.j.bookedAt||null,next(r.j)?.name||null,r.over||null,r.s.reasons.join(' ')],
    r=>`<tr class="click late" data-job="${esc(r.j.job)}">${jobSub(r.j)}<td>${r.j.bookedAt?dtm(r.j.bookedAt):'—'}</td><td>${esc(next(r.j)?.name||stageName(r.j))}</td><td class="n neg">${r.over?dur(r.over):'—'}</td><td>${r.s.reasons.map(x=>chip(esc(x),'red')).join(' ')}</td></tr>`,
    '','No delays. Every undelivered job is on time.');
}
// The timed steps on a job's page, with the button that records the material order.
function clockCard(j){
  const steps=jobClock(j);if(!steps)return '';
  const canOrder=can('stage')&&costingState(j).done;
  const text=s=>s.state==='done'?`Done ${dtm(s.done)}${s.late?`<div class="neg">${dur(s.over)} late</div>`:''}`:s.state==='wait'?`<span class="by">Starts after ${s.from}</span>`:s.state==='late'?`<span class="neg">Late by ${dur(s.over)}</span>`:`${dur(s.left)} left`;
  const btn=s=>s.k!=='order'?'':!s.done&&canOrder?'<button type="button" class="small" data-act="orderMat">Material ordered</button>':s.done&&j.materialOrderedAt&&isAdmin()?'<button type="button" class="small ghost" data-act="undoStage" data-k="materialOrderedAt">Undo</button>':'';
  return `<h2>Job schedule</h2><div class="steps">${steps.map(s=>`<div class="step ${s.state==='done'?'done':s.state==='late'?'late':s.state==='run'?'now':''}" data-sla="${s.k}"><b>${s.name}</b><span class="by">${s.hours} h from ${s.from}</span><div>${text(s)}</div>${btn(s)}</div>`).join('')}</div>`;
}
function dSales(){
  const js=dashJobs();
  const row=j=>{const c=jobCalc(j),fb=prodState(j,'fab'),pt=prodState(j,'paint');return `<tr class="click" data-job="${esc(j.job)}">${jobSub(j)}<td>${catChip(j)} ${chanChip(j)}${j.items?.length?`<div class="by">${esc(itemsSummaryText(j.items))}</div>`:''}</td><td>${dt(startDate(j))}</td><td class="n">${f(c.sale)}</td><td>${costChip(j)}</td><td><b>${stageName(j)}</b><div class="by">Fabrication: ${prodText(fb)}<br>Painting: ${prodText(pt)}</div></td><td>${esc(j.implRemarks||j.progress||'')}</td><td>${schedChip(j)}</td></tr>`};
  const keys=j=>{const c=jobCalc(j);return [j.job,j.cust,`${categoryOf(j)} ${channelLabel(j)}`,startDate(j)||null,c.sale,costingState(j).label,stageName(j),j.implRemarks||j.progress||null,scheduleState(j).label]};
  const tots=[['Total, costed jobs',js.filter(isCosted)],['Awaiting costing (not in total)',js.filter(j=>!isCosted(j))]].map(([l,g],i)=>!i||g.length?`<tr class="tot"><td colspan="4">${l} (${g.length}) · ${CUR()}</td><td class="n">${f(sum(g,j=>j.sale))}</td><td colspan="4"></td></tr>`:'').join('');
  return pagedTbl('dSales',['Job','Customer','Channel &amp; Category','Start date',[`Sale incl VAT (${CUR()})`,'n'],'Cost status','Implementation','Remarks','Schedule'],js,keys,row,tots,'No jobs match these filters.');
}
function dJobs(){
  const js=dashJobs(),T=totals(js),paidIn=list('payments').filter(p=>inRange(p.date||dayOf(p.at)));
  const reqOf=j=>sum(linesOf(j.job),x=>openReq(x._id));
  const row=j=>{const c=jobCalc(j),s=scheduleState(j),rq=reqOf(j);return `<tr class="click" data-job="${esc(j.job)}"><td><b>${esc(j.job)}</b></td><td>${esc(j.cust)}<div class="by">${esc(categoryOf(j))} · ${esc(channelLabel(j))}</div></td><td>${stageName(j)}</td><td class="n">${c.pending?'—':f(c.ex)}</td><td class="n">${f(c.paid)}</td><td class="n">${c.pending?'—':f(c.payable)}</td><td class="n">${rq?f(rq):''}</td><td>${s.reasons.map(r=>chip(esc(r),s.cls)).join(' ')}</td><td class="n">${c.gp===null?'—':fs(c.gp)}</td><td class="n">${c.gpPct===null?'':(c.gpPct*100).toFixed(0)+'%'}</td></tr>`};
  const keys=j=>{const c=jobCalc(j);return [j.job,j.cust,stageName(j),c.pending?null:c.ex,c.paid,c.pending?null:c.payable,reqOf(j)||null,scheduleState(j).reasons.join(' ')||null,c.gp,c.gpPct]};
  const tot=`<tr class="tot"><td colspan="3">Total (${CUR()})</td><td class="n">${f(T.ex)}</td><td class="n">${f(T.paid)}</td><td class="n">${f(T.payable)}</td><td></td><td></td><td class="n">${f(T.gp)}</td><td class="n">${T.gpNet?(T.gp/T.gpNet*100).toFixed(0)+'%':''}</td></tr>`;
  return (F.from||F.to?`<p class="note">Jobs started in this range are listed. All payments dated in this range, across every job: <b>${f(sum(paidIn,p=>p.amount))} ${CUR()}</b>.</p>`:'')+pagedTbl('dJobs',['Job','Customer','Stage',[`COGS (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Payable (${CUR()})`,'n'],[`Requested, unpaid (${CUR()})`,'n'],'Issues',[`GP (${CUR()})`,'n'],['GP %','n']],js,keys,row,tot,'No jobs in this date range.')+`<p class="note">COGS = cost ex VAT. GP = sale ex VAT − COGS. Paid and Payable include VAT. All amounts in ${CUR()}.</p>`;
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
  return '<p class="note">Every client receipt still open, what it depends on and what it holds up. A receipt with no date shows "No date".</p>'+pagedTbl('dDeps',['Expected','Job','Customer','Stage','Depends on','Job stage now',[`Amount (${CUR()})`,'n'],'Holds up'],rows,
    r=>[r.e.date||null,r.j.job,r.j.cust,r.x.stage,GATES[r.x.gate]||'Not tagged',stageName(r.j),num(r.x.amount),txt(blocks(r))],
    r=>`<tr class="click ${r.e.date&&r.e.date<today()?'late':''}" data-job="${esc(r.j.job)}"><td>${r.e.date?dt(r.e.date):'No date'}${r.e.from?`<div class="by">from ${r.e.from}</div>`:''}</td><td><b>${esc(r.j.job)}</b></td><td>${esc(r.j.cust)}</td><td>${esc(r.x.stage)}</td><td>${GATES[r.x.gate]||'Not tagged'}</td><td>${stageName(r.j)}</td><td class="n">${f(r.x.amount)}</td><td>${blocks(r)}</td></tr>`,
    `<tr class="tot"><td colspan="6">Total (${CUR()})</td><td class="n">${f(sum(rows,r=>r.x.amount))}</td><td></td></tr>`,'No open receipts.');
}

/* ---------- job wise summary ---------- */
function summaryRows(){
  return jobsSorted().filter(j=>(F.sum==='all'||(F.sum==='closed'?j.closed:!j.closed))&&(!F.from&&!F.to||inRange(startDate(j)))&&(isOverhead(j)||matchCC(j)))
    .map(j=>{const c=jobCalc(j),oh=isOverhead(j),s=oh?null:scheduleState(j),inc=!oh&&isCosted(j);return {j,c,oh,s,inc,stage:oh?'Overhead':stageName(j),draft:!oh&&!inc&&!c.pending,remarks:j.implRemarks||j.progress||''}})
    .filter(r=>hit(Q.summary,r.j.job,r.j.cust,r.stage,r.remarks,categoryOf(r.j),channelLabel(r.j),r.s?r.s.label:''));
}
function summaryTotals(rows){
  const add=rs=>({n:rs.length,sale:sum(rs,r=>r.c.sale),net:sum(rs,r=>r.c.net),cogs:sum(rs,r=>r.c.ex),total:sum(rs,r=>r.c.total),paid:sum(rs,r=>r.c.paid),payable:sum(rs,r=>r.c.payable)});
  const inc=rows.filter(r=>r.inc),wait=rows.filter(r=>!r.inc&&!r.oh),over=rows.filter(r=>r.oh&&(r.c.total||r.c.ex||r.c.paid||r.c.payable));
  const T=add(inc),W=add(wait),O=add(over);T.gp=r3(T.net-T.cogs);
  return {inc,wait,over,T,W,O};
}
const go2=(page,dash)=>role()==='sales'&&page!=='jobs'&&page!=='home'?'':` data-go="${page}"${dash?` data-dash="${dash}"`:''} tabindex="0" role="button"`;
function summaryTiles(){
  const A=totals(activeJobs()),R=totals(activeJobs().filter(j=>!isOverhead(j)&&isCosted(j))),owed=totals(jobsSorted()).payable,onClosed=owed-A.payable,net=A.receivable-owed;
  const od=sum(activeJobs().filter(j=>!isOverhead(j)).flatMap(openReceipts).filter(x=>x.due&&x.due<today()),x=>x.amount),pend=sum(reqsSorted(),r=>reqSummary(r).pending);
  return kpiGrid([
    [`To receive (all jobs, ${CUR()})`,f(A.receivable),`${f(od)} ${CUR()} overdue receipts`,'',go2('home','deps'),od?'neg':''],
    [`To pay (${CUR()})`,f(owed),`${f(pend)} ${CUR()} in payment requests, not paid${onClosed>0.0005?` · ${f(onClosed)} on closed jobs`:''}`,'pay',go2('requests'),'due'],
    [`Net cash position (${CUR()})`,(net>=0?'+':'')+f(net),undefined,'net',go2('cash')],
    [`GP running jobs (costed, ${CUR()})`,f(R.gp),R.gpNet?(R.gp/R.gpNet*100).toFixed(1)+'% of sale ex VAT':'','gold',go2('home','jobs')]
  ]);
}
function sumTable(){
  const {inc,wait,over,T,W,O}=summaryTotals(summaryRows());
  const line=({j,c,s,inc,oh,stage,draft,remarks})=>`<tr class="click" data-job="${esc(j.job)}"><td><b>${esc(j.job)}</b></td><td>${esc(j.cust)}${!oh?`<div class="by">${esc(categoryOf(j))} · ${esc(channelLabel(j))}</div>`:''}</td><td class="n">${f(c.sale)}${accMark(j,j.sale)}</td><td class="n">${f(c.net)}</td><td class="n">${c.pending?chip('Costing pending','amber'):f(c.ex)+(draft?'<div class="by">draft</div>':'')+(j.costRevs?.length?`<div class="by">Rev ${j.costRevs.length}</div>`:'')}</td><td class="n">${f(c.paid)}</td><td class="n">${f(c.payable)}</td><td>${s?chip(s.label,s.cls):''}</td><td>${stage}</td><td style="min-width:170px">${esc(remarks)}</td><td class="n">${inc?fs(r3(c.net-c.ex)):'—'}</td><td class="n">${inc&&c.net?((c.net-c.ex)/c.net*100).toFixed(1)+'%':''}</td></tr>`;
  const tot=(l,t,gp,pct,stick)=>`<tr class="tot ${stick||''}"><td colspan="2">${l}</td><td class="n">${f(t.sale)}</td><td class="n">${f(t.net)}</td><td class="n">${f(t.cogs)}</td><td class="n">${f(t.paid)}</td><td class="n">${f(t.payable)}</td><td colspan="3"></td><td class="n">${gp}</td><td class="n">${pct}</td></tr>`;
  // Each section sorts on its own, then all share one pager; a section's heading repeats at the top of a page, its total follows its last row.
  const keys=({j,c,s,inc,stage,remarks})=>[j.job,j.cust,c.sale,c.net,c.pending?null:c.ex,c.paid,c.payable,s?s.label:null,stage,remarks||null,inc?r3(c.net-c.ex):null,inc&&c.net?(c.net-c.ex)/c.net:null];
  const groups=[inc,wait,over],all=groups.flatMap((g,k)=>sortRows(g,keys).map((r,i)=>({r,k,last:i===g.length-1}))),pg=pageSlice('summary',all,null);
  const head=['',`<tr class="section"><th colspan="12">Awaiting costing: not included in the sales total</th></tr>`,`<tr class="section"><th colspan="12">General overhead</th></tr>`];
  const foot=[()=>tot(`Total, costed jobs (${T.n}) · ${CUR()}`,T,f(T.gp),T.net?(T.gp/T.net*100).toFixed(1)+'%':'','stick'),()=>tot(`Awaiting costing (${W.n})`,W,'—',''),()=>''];
  let body=!inc.length&&(pg.rows.length?pg.rows[0]===all[0]:true)?empty(12,'No costed jobs for this filter.')+foot[0]():'',prev=-1;
  for(const x of pg.rows){if(x.k!==prev)body+=head[x.k];prev=x.k;body+=line(x.r);if(x.last)body+=foot[x.k]()}
  return tbl(['Job','Customer',[`Sales (${CUR()})`,'n'],[`Net sales (${CUR()})`,'n'],[`COGS (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Payable (${CUR()})`,'n'],'Status','Stage','Remarks',[`GP (${CUR()})`,'n'],'GP %'],body,'data-paged="summary"')+pg.pager
    +(O.cogs?`<p><b>GP after general overhead: ${f(r3(T.gp-O.cogs))} ${CUR()}</b> <span class="note">(job GP ${f(T.gp)} less overhead ${f(O.cogs)})</span></p>`:'');
}
function vSummary(){
  if(!seesCost())return '<p class="lead">Not available for your role.</p>';
  return `<p class="lead">Totals include costed jobs only. Net sales = Sales without ${f(setting('vatPct'))}% VAT. COGS = job cost ex VAT. GP = Net sales − COGS. Paid and Payable include VAT. All amounts in ${CUR()}.</p>${summaryTiles()}
  <div class="toolbar">${seg('sum',F.sum,[['open','Open jobs'],['closed','Closed'],['all','All']])}<div class="filter-group">${chanSelect()}${catSelect()}${periodSelect()}${searchBox('summary','Search job, customer, stage')}</div></div><div id="qbody">${sumTable()}</div>`;
}

/* ---------- sales & interactive product configurator ---------- */
const nextJobNo=()=>{const n=Object.keys(S.jobs).filter(k=>/^\d+$/.test(k)).map(Number);return n.length?String(Math.max(...n)+1):'1001'};
const saleStageRow=(name,gate,s)=>{s=s||{};return `<tr data-row data-id="${esc(s._id||'')}"><td><input name="st_name" value="${esc(s.stage??name??'')}" aria-label="Stage"></td><td><select name="st_gate" aria-label="Type"><option value="">Choose…</option>${opts(GATES,s.gate??gate)}</select></td><td><input name="st_pct" class="amt" inputmode="decimal" aria-label="Percent" placeholder="%"></td><td><input name="st_amount" class="amt" inputmode="decimal" aria-label="Amount" value="${esc(s.amount??'')}"></td><td><input type="date" name="st_due" aria-label="Expected date" value="${esc(s.due||'')}"></td></tr>`};

let saleItems=[],salePresetCat='',salePresetChan='',saleDescManual=false,saleAmtManual=false;
const supplierNames=()=>[...new Set(list('suppliers').map(s=>String(s.name||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
const catItem=it=>{const n=String(it.itemName||'').trim().toLowerCase();return n?(catalogProduct(it.product)?.items||[]).find(x=>String(x.name).toLowerCase()===n):null};
const makeDefaultItem=prod=>{const p=catalogProduct(prod)||catalog()[0];return {product:p.name,category:ITEM_CATS[p.cat]?p.cat:'',itemName:'',variation:'',customSpec:'',supplier:'',newSupplier:false,qty:1,rate:'',amount:'',note:''}};
function unpackItem(it){
  const base={...(it.lid?{lid:it.lid}:{}),qty:it.qty??1,rate:it.rate??'',amount:it.amount??'',note:it.note||'',supplier:it.supplier||'',newSupplier:false,variation:it.variation||'',customSpec:it.customSpec||''};
  return {...base,product:it.product||'',category:ITEM_CATS[it.category]?it.category:'',itemName:it.itemName||''};
}
function packItem(it){
  const qty=dec(it.qty)??1,rate=dec(it.rate),amt=dec(it.amount),amount=amt!==null?r3(amt):(rate!==null?r3(qty*rate):0),cat=ITEM_CATS[it.category]?it.category:'',sup=String(it.supplier||'').trim();
  return {...(it.lid?{lid:it.lid}:{}),product:it.product,category:cat,itemName:String(it.itemName||'').trim(),variation:it.variation||'',customSpec:String(it.customSpec||'').trim(),...(SUPPLIER_CATS.includes(cat)&&sup?{supplier:sup}:{}),qty,rate:rate??(qty?r3(amount/qty):0),amount,note:String(it.note||'').trim()};
}
function renderSaleItemCard(it,idx){
  const p=catalogProduct(it.product),ci=catItem(it),sizes=ci?.sizes||[],needSup=SUPPLIER_CATS.includes(it.category);
  const prods=catalog().map(x=>x.name);if(it.product&&!prods.includes(it.product))prods.push(it.product);
  const names=supplierNames();if(it.supplier&&!it.newSupplier&&!names.includes(it.supplier))names.push(it.supplier);
  return `<div class="prod-item" data-item-idx="${idx}"><div class="prod-item-head"><div class="prod-item-title"><span>Item #${idx+1}</span>
    <select data-item-prod="${idx}" aria-label="Product">${prods.map(k=>`<option value="${esc(k)}" ${k===it.product?'selected':''}>${esc(k)}</option>`).join('')}</select></div>
    <button type="button" class="small danger" data-act="rmSaleItem" data-idx="${idx}">Remove</button></div>
    <div class="grid">
    <label>Category<select data-item-cat="${idx}" required><option value="">Choose category…</option>${opts(ITEM_CATS,it.category)}</select></label>
    <label>Item<input data-item-field="itemName" data-idx="${idx}" list="itl-${idx}" value="${esc(it.itemName||'')}" autocomplete="off" placeholder="Type the item or pick from the list"></label><datalist id="itl-${idx}">${(p?.items||[]).map(x=>`<option value="${esc(x.name)}">`).join('')}</datalist>
    ${needSup?`<label>Supplier<select data-item-sup="${idx}"><option value="">Choose supplier…</option>${optList(names.sort((a,b)=>a.localeCompare(b)),it.newSupplier?'':it.supplier)}<option value="__new" ${it.newSupplier?'selected':''}>+ New supplier…</option></select></label>${it.newSupplier?`<label>New supplier name<input data-item-field="supplier" data-idx="${idx}" value="${esc(it.supplier||'')}" placeholder="Supplier name"></label>`:''}`:''}
    </div>
    ${sizes.length?`<div class="vchips" role="group" aria-label="${esc(ci.name)} options">${sizes.map(v=>`<button type="button" class="vchip ${it.variation===v?'on':''}" data-act="pickVar" data-idx="${idx}" data-var="${esc(v)}">${esc(v)}</button>`).join('')}</div>`:''}
    <div class="grid">
    <label style="grid-column:span 2">Details / specification<input data-item-field="customSpec" data-idx="${idx}" value="${esc(it.customSpec||'')}" placeholder="Dimensions, colour, material, model, narration…"></label>
    <label>Qty<input data-item-field="qty" data-idx="${idx}" inputmode="decimal" value="${esc(it.qty??1)}"></label>
    <label>Unit rate (${CUR()})<input data-item-field="rate" data-idx="${idx}" inputmode="decimal" value="${esc(it.rate??'')}" placeholder="0"></label>
    <label>Amount (${CUR()})<input data-item-field="amount" data-idx="${idx}" inputmode="decimal" value="${esc(it.amount??'')}" placeholder="Auto"></label>
    <label>Note<input data-item-field="note" data-idx="${idx}" value="${esc(it.note||'')}" placeholder="Optional item note"></label></div></div>`;
}
function saleItemsTotals(){const tot=r3(sum(saleItems,it=>{const a=dec(it.amount);return a!==null?a:r3((dec(it.qty)||0)*(dec(it.rate)||0))}));return {tot}}
const saleItemsScope=()=>saleItems.map(packItem).map(p=>[p.itemName||p.product,p.variation,p.customSpec].filter(Boolean).join(' · ')+(p.qty&&p.qty!==1?' × '+p.qty:'')).filter(Boolean).join(', ');
function renderItemsSummaryHtml(){const t=saleItemsTotals();return `<div><b>${saleItems.length} product item${saleItems.length===1?'':'s'}</b> · Total: <b>${f(t.tot)} ${CUR()}</b></div><button type="button" class="small ghost" data-act="syncFromItems">Sync scope &amp; sale total</button>`}

const drawInputs=(hint='')=>Object.entries(DRAWING_KINDS).map(([k,l])=>`<label>${l} drawing${hint}<input type="file" name="draw_${k}" multiple accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.dwg,.dxf"></label>`).join('');
const EMPTY_ITEMS='<p class="note" style="margin:4px 0 8px">No items yet (optional). Click a product above, then choose the category and type the item.</p>';
function saleForm(j){
  const st=j?stagesOf(j.job):[];
  saleItems=j&&Array.isArray(j.items)?j.items.map((x,i)=>unpackItem({...x,lid:saleLineKey(x,i)})):[];
  saleDescManual=!!(j&&j.desc);saleAmtManual=!!(j&&j.sale);
  const ch=j?channelOf(j):(salePresetChan||'standard'),cat=j?categoryOf(j):(salePresetCat||'Residential');
  return `<form class="card" id="saleform" data-open ${j?`data-id="${esc(j.job)}"`:''}><div class="form-tabs" role="tablist">
    <button type="button" class="form-tab on" data-act="tab" data-tab="sf-info">Basic Info</button>
    <button type="button" class="form-tab" data-act="tab" data-tab="sf-products">Products</button>
    <button type="button" class="form-tab" data-act="tab" data-tab="sf-stages">Payment Stages</button>
    <button type="button" class="form-tab" data-act="tab" data-tab="sf-attach">Attachments</button>
  </div>
  <div class="tab-pane on" id="sf-info">
    <div class="grid">
    <label>Job / provisional invoice no.<input name="job" required value="${esc(j?j.job:nextJobNo())}" ${j?'readonly':''}></label>
    <label>Customer<input name="cust" required value="${esc(j?.cust||'')}"></label>
    <label>Phone<input name="phone" value="${esc(j?.phone||'')}"></label>
    <label>Location<input name="loc" value="${esc(j?.loc||'')}"></label>
    <label>Sale channel<select name="saleChannel">${opts(CHANNELS,ch)}</select></label>
    <label>Category<select name="jobCategory">${optList(JOB_CATEGORIES,cat)}</select></label>
    <label style="grid-column:span 2">Scope of work<input name="desc" required value="${esc(j?.desc||'')}" placeholder="Auto-filled from products or type custom scope"></label>
    <label>Sale amount incl ${f(setting('vatPct'))}% VAT (${CUR()})<input name="sale" required inputmode="decimal" value="${esc(j?.sale??'')}"></label>
    <label>Ex VAT (${CUR()})<input id="exvat" readonly tabindex="-1" value="${j?f(exVat(j.sale)):''}"></label>
    </div>
    <div class="act" style="margin-top:14px"><button>${j?'Save changes':'Book provisional sale'}</button>${j?'<button type="button" class="ghost" data-act="cancel">Cancel</button>':''}</div>
  </div>
  <div class="tab-pane" id="sf-products">
    <div class="prod-builder"><div class="prod-builder-top">
      <div><b>Products &amp; items</b> <span class="by">Every line needs a category. 3rd Party and Services Outsource lines take a supplier.</span></div>
      <div class="prod-quick">${catalog().map(p=>`<button type="button" class="small ghost" data-act="addSaleItem" data-prod="${esc(p.name)}">+ ${esc(p.name)}</button>`).join('')}</div>
    </div>
    <div id="items-list">${saleItems.map((it,i)=>renderSaleItemCard(it,i)).join('')||EMPTY_ITEMS}</div>
    <div class="prod-summary" id="items-summary">${renderItemsSummaryHtml()}</div></div>
  </div>
  <div class="tab-pane" id="sf-stages">
    <p class="note">Installation starts only after every "Advance" and "Before installation" receipt is in.</p>
    ${tbl(['Stage','Type','%','Amount','Expected date'],j?st.map(s=>saleStageRow('','',s)).join(''):saleStageRow('Advance','advance',{due:today(),stage:'Advance',gate:'advance'})+saleStageRow('Before installation','install')+saleStageRow('On completion','completion'))
      .replace('<tbody>','<tbody id="stbody">')}
    <div class="act"><button type="button" class="small ghost" data-act="addStageRow">+ Add stage row</button><span class="note" id="stcheck"></span></div>
    <div class="act"><button>${j?'Save changes':'Book provisional sale'}</button>${j?'<button type="button" class="ghost" data-act="cancel">Cancel</button>':''}</div>
  </div>
  <div class="tab-pane" id="sf-attach">
    <div class="grid" style="margin-bottom:12px">
    ${drawInputs(' (PNG, JPG, PDF, DWG, DXF · max 5MB)')}
    ${j&&(j.drawings||[]).length?`<div style="display:flex;align-items:flex-end">${drawingsBtn(j)}</div>`:''}</div>
    <div class="act"><button>${j?'Save changes':'Book provisional sale'}</button>${j?'<button type="button" class="ghost" data-act="cancel">Cancel</button>':''}</div>
  </div></form>`;
}
function vSales(){
  return `<p class="lead">Book provisional sales with products, channel and category. Amounts to the client include VAT. Booking starts the ${slaHours('cost')} h / ${slaHours('cost')*1.5} h costing clock.</p>
  ${can('sale')?saleForm():'<p class="note">Only Sales and Admin can book a provisional sale.</p>'}`;
}

/* ---------- jobs list & closed jobs ---------- */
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
    const c=jobCalc(j),tally=dec(j.tallyCogs),crm=c.ex>0?c.ex:null;
    return {j,c,crm,proj:crm===null?null:r3(c.net-crm),tally,actual:tally===null?null:r3(c.net-tally),d:deliveryResult(j)};
  }).filter(r=>hit(Q.jobs,r.j.job,r.j.cust,r.j.loc,r.j.desc,r.d.label,categoryOf(r.j),channelLabel(r.j)));
}
function closedTotals(rows){
  const got=rows.filter(r=>r.tally!==null);
  return {crm:sum(rows,r=>r.crm||0),proj:sum(rows,r=>r.proj||0),tally:sum(got,r=>r.tally),actual:got.length?sum(got,r=>r.actual):null,entered:got.length,
    ontime:rows.filter(r=>r.d.state==='ontime').length,late:rows.filter(r=>r.d.state==='late').length,open:rows.filter(r=>r.d.state==='nodate'||r.d.state==='nostart').length};
}
const gpCell=v=>v===null?'—':`<span class="${v<0?'neg':'pos'}">${f(v)}</span>`;
function closedTable(){
  const rows=closedRows(),T=closedTotals(rows),sc=seesCost();
  const keys=({j,crm,proj,tally,actual,d})=>[j.job,j.cust,d.start.d||null,...(sc?[crm,proj,tally,actual]:[]),d.label];
  return pagedTbl('closed',['Job','Customer','Start date',...(sc?[[`CRM cost (${CUR()})`,'n'],[`Proj. GP (${CUR()})`,'n'],[`Tally COGS (${CUR()})`,'n'],[`Actual GP (${CUR()})`,'n']]:[]),'Delivery'],rows,keys,({j,crm,proj,tally,actual,d})=>`<tr class="click" data-job="${esc(j.job)}"><td><b>${esc(j.job)}</b></td><td>${esc(j.cust)}<div class="by">${esc(categoryOf(j))} · ${esc(channelLabel(j))}</div></td><td>${dt(d.start.d)||'—'}<div class="by">${d.start.from}</div></td>
  ${sc?`<td class="n">${crm===null?'—':f(crm)}</td><td class="n">${gpCell(proj)}</td><td class="n">${can('tally')?`<input class="amt" data-tcogs="${esc(j.job)}" inputmode="decimal" value="${tally??''}" placeholder="Enter" aria-label="Tally COGS, job ${esc(j.job)}">`:tally===null?'—':f(tally)}</td><td class="n" data-agp="${esc(j.job)}">${gpCell(actual)}</td>`:''}
  <td>${chip(d.label,d.cls)}<div class="by">${[d.done?'Delivered '+dt(d.done):'',d.due?`due ${dt(d.due)} (${d.basis})`:''].filter(Boolean).join(' · ')}</div>${can('stage')?`<button type="button" class="small ghost" data-act="closedDates" data-id="${esc(j.job)}">Edit dates</button>`:''}</td></tr>`,
  rows.length?`<tr class="tot stick"><td>Total (${rows.length}) · ${CUR()}</td><td></td><td></td>${sc?`<td class="n">${f(T.crm)}</td><td class="n">${gpCell(T.proj)}</td><td class="n"><span id="ct-tally">${f(T.tally)}</span><div class="by" id="ct-n">${T.entered} of ${rows.length} entered</div></td><td class="n" id="ct-agp">${gpCell(T.actual)}</td>`:''}<td>${T.ontime} on time · ${T.late} delayed${T.open?` · ${T.open} date missing`:''}</td></tr>`:'','No closed jobs yet. A job appears here after “Close job” or “Force close” on its page.');
}
function refreshClosed(job){
  const rows=closedRows(),T=closedTotals(rows),r=rows.find(x=>x.j.job===job);
  const cell=$$('#main [data-agp]').find(x=>x.dataset.agp===job);if(!cell||!r)return;
  cell.innerHTML=gpCell(r.actual);$('#ct-tally').textContent=f(T.tally);$('#ct-n').textContent=`${T.entered} of ${rows.length} entered`;$('#ct-agp').innerHTML=gpCell(T.actual);
}
function closedDatesForm(j){
  const s=startInfo({...j,startOn:null}),booked=!!j.bookedAt,locked=!!j.deliveredAt&&!j.deliveredManual&&!isAdmin();
  return `<form class="card" id="cdform" data-open data-id="${esc(j.job)}"><h3 style="margin-top:0">Job ${esc(j.job)} · ${esc(j.cust)}</h3><div class="grid">
  <label>Start date${booked?' (from booking)':s.d?` (blank = ${dt(s.d)}, ${s.from})`:''}<input type="date" name="startOn" value="${esc(booked?dayOf(j.bookedAt):j.startOn||'')}" ${booked?'disabled':''}></label>
  <label>Committed delivery date (blank = start + ${num(setting('deliverDays'))} days)<input type="date" name="deliveryDate" value="${esc(j.deliveryDate||'')}"></label>
  <label>Delivered on${locked?' (marked in the app, Admin can change)':''}<input type="date" name="deliveredAt" value="${j.deliveredAt?dayOf(j.deliveredAt):''}" ${locked?'disabled':''}></label></div>
  <div class="act"><button>Save dates</button><button type="button" class="ghost" data-act="cancel">Cancel</button></div></form>`;
}
function jobsTable(){
  if(F.jobs==='closed')return closedTable();
  const all=jobsSorted(),js=F.jobs==='costing'?all.filter(j=>!j.closed&&!isOverhead(j)&&!costingState(j).done&&matchCC(j)).sort((a,b)=>String(a.bookedAt||'9').localeCompare(String(b.bookedAt||'9'))):all.filter(j=>!j.closed&&(isOverhead(j)||matchCC(j)));
  const rows=js.filter(j=>hit(Q.jobs,j.job,j.cust,j.loc,j.desc,j.progress,categoryOf(j),channelLabel(j),itemsSummaryText(j.items),isOverhead(j)?'Overhead':stageName(j)));
  const keys=j=>{const oh=isOverhead(j),d=deliveryState(j);return [j.job,j.cust,oh?'Overhead':`${categoryOf(j)} ${channelLabel(j)}`,j.desc||j.progress||null,oh?'Overhead':costingState(j).label,oh?null:stageName(j),d.done||d.planned||null,oh?null:scheduleState(j).label]};
  return pagedTbl('jobs',['Job','Customer','Category &amp; Channel','Scope / Products','Cost status','Stage','Delivery','Schedule'],rows,keys,
    j=>{const d=deliveryState(j);return `<tr class="click" data-job="${esc(j.job)}">${jobSub(j)}<td>${isOverhead(j)?chip('Overhead'):catChip(j)+' '+chanChip(j)}</td>${scopeTd(j)}<td>${isOverhead(j)?'Overhead':costChip(j)}</td><td>${isOverhead(j)?'':stageName(j)}</td><td>${d.done?'Delivered '+dt(d.done):d.planned?dt(d.planned)+`<div class="by">from ${d.from}</div>`:''}</td><td>${isOverhead(j)?'':schedChip(j)}</td></tr>`},'','No jobs here.');
}
function vJobs(){
  return `<p class="lead">Open a job for its cost sheet, fabrication and painting stages, receipts and payments.</p>
  <div class="toolbar">${seg('jobs',F.jobs,[['open','Open'],['costing','Waiting costing'],['closed','Closed']])}<div class="filter-group">${chanSelect()}${catSelect()}${searchBox('jobs','Search job, customer, product, stage')}</div></div>
  ${F.jobs==='closed'?`${seesCost()?`<p class="note">All figures in ${CUR()}, ex VAT. Net sales = sale without ${f(setting('vatPct'))}% VAT. Proj. GP = net sales − CRM cost. Actual GP = net sales − Tally COGS; its total covers only the jobs with Tally COGS entered.</p>`:''}<p class="note">Delivery is checked against the committed delivery date, or start date + ${num(setting('deliverDays'))} calendar days where none is set.</p><div id="cdedit"></div>`:''}<div id="qbody">${jobsTable()}</div>`;
}

/* ---------- Commercial Projects & Events hubs ---------- */
function vCategoryHub({cat,tabKey,chanKey,statKey,qKey,lead}){
  const allCat=saleJobs().filter(j=>categoryOf(j)===cat),chan=F[chanKey],stat=F[statKey],sc=seesCost();
  const filtered=allCat.filter(j=>(chan==='all'||channelOf(j)===chan)&&(stat==='all'||(stat==='closed'?j.closed:!j.closed))&&hit(Q[qKey],j.job,j.cust,j.loc,j.desc,channelLabel(j),itemsSummaryText(j.items),stageName(j)));
  const T=totals(filtered),tabs=[['jobs','Jobs ('+filtered.length+')']];if(sc)tabs.push(['costs','Cost lines'],['suppliers','Suppliers']);
  const curTab=tabs.some(t=>t[0]===F[tabKey])?F[tabKey]:'jobs';
  let body='';
  if(curTab==='jobs'){
    const rows=filtered.map(j=>{const c=jobCalc(j);return `<tr class="click" data-job="${esc(j.job)}">${jobSub(j)}<td>${chanChip(j)}</td>${scopeTd(j)}<td>${costChip(j)}</td><td>${stageName(j)}</td><td class="n">${f(c.sale)}</td>${sc?`<td class="n">${c.pending?'—':f(c.ex)}</td><td class="n">${c.gp===null?'—':fs(c.gp)}</td>`:''}<td>${schedChip(j)}</td></tr>`}).join('')||empty(sc?10:8,`No ${cat.toLowerCase()} match this filter.`);
    body=tbl(['Job','Customer','Channel','Products / Scope','Cost status','Stage',[`Sale incl VAT (${CUR()})`,'n'],...(sc?[[`COGS ex VAT (${CUR()})`,'n'],[`GP (${CUR()})`,'n']]:[]),'Schedule'],rows+(filtered.length?`<tr class="tot"><td colspan="6">Total (${filtered.length}) · ${CUR()}</td><td class="n">${f(T.sale)}</td>${sc?`<td class="n">${f(T.ex)}</td><td class="n">${fs(T.gp)}</td>`:''}<td></td></tr>`:''));
  }else if(curTab==='costs'){
    const jobSet=new Set(filtered.map(j=>j.job)),clines=list('costs').filter(c=>jobSet.has(c.job)).sort((a,b)=>COLL.compare(String(a.job),String(b.job))||byIdSort(a,b));
    const rows=clines.map(c=>{const j=S.jobs[c.job],p=costPaid(c._id),due=dueOf(c);return `<tr class="click" data-job="${esc(c.job)}"><td><b>${esc(c.job)}</b></td><td>${esc(j?.cust||'')}</td><td>${j?chanChip(j):''}</td><td>${esc(c.desc)}<div class="by">${esc(c.cat)}</div></td><td>${ELEMENTS[elementOf(c)]}</td><td>${esc(c.supplier||'—')}</td><td class="n">${f(c.total)}</td><td class="n">${f(p)}</td><td class="n">${f(due)}</td><td>${due<=0.0005?chip('Paid','ok'):p>0.0005?chip('Part paid','amber'):chip('Unpaid')}</td></tr>`}).join('')||empty(10,`No cost lines for ${cat.toLowerCase()}.`);
    body=tbl(['Job','Customer','Channel','Cost line','Element','Supplier',[`Cost incl VAT (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Payable (${CUR()})`,'n'],'Status'],rows+(clines.length?`<tr class="tot"><td colspan="6">Total (${clines.length} lines) · ${CUR()}</td><td class="n">${f(sum(clines,c=>c.total))}</td><td class="n">${f(sum(clines,c=>costPaid(c._id)))}</td><td class="n">${f(sum(clines,dueOf))}</td><td></td></tr>`:''));
  }else{
    const jobSet=new Set(filtered.map(j=>j.job)),sm=new Map();
    for(const c of list('costs')){if(!jobSet.has(c.job))continue;const name=supKey(c);if(!name)continue;const k=name.toLowerCase();if(!sm.has(k))sm.set(k,{name,jobs:new Set(),booked:0,paid:0,payable:0});const r=sm.get(k);r.jobs.add(c.job);r.booked+=num(c.total);r.paid+=costPaid(c._id);r.payable+=dueOf(c)}
    const srows=[...sm.values()].sort((a,b)=>b.payable-a.payable||b.booked-a.booked);
    const rows=srows.map(r=>`<tr><td><b>${esc(r.name)}</b></td><td>${[...r.jobs].map(jobLink).join(' · ')}</td><td class="n">${f(r.booked)}</td><td class="n">${f(r.paid)}</td><td class="n">${f(r.payable)}</td></tr>`).join('')||empty(5,`No supplier lines for ${cat.toLowerCase()}.`);
    body=tbl(['Supplier','Jobs',[`Booked (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Payable (${CUR()})`,'n']],rows+(srows.length?`<tr class="tot"><td colspan="2">Total (${srows.length} suppliers) · ${CUR()}</td><td class="n">${f(sum(srows,r=>r.booked))}</td><td class="n">${f(sum(srows,r=>r.paid))}</td><td class="n">${f(sum(srows,r=>r.payable))}</td></tr>`:''));
  }
  return `<p class="lead">${lead}</p>`+kpiGrid([
    [`${esc(cat)} (${stat==='all'?'All':stat==='closed'?'Closed':'Open'})`,filtered.length,`${allCat.filter(j=>!j.closed).length} active total`,'gold'],
    [`Sales value (${CUR()})`,f(T.sale),`To receive ${f(T.receivable)}`],
    sc?[`Cost (${CUR()})`,f(T.total),`Paid ${f(T.paid)} · Payable ${f(T.payable)}`]:null,
    sc?[`Gross profit (costed, ${CUR()})`,f(T.gp),T.gpNet?(T.gp/T.gpNet*100).toFixed(1)+'% of sale ex VAT':'','net']:null
  ])+`<div class="toolbar"><div class="filter-group">${seg(tabKey,curTab,tabs)}${seg(statKey,stat,[['open','Open'],['closed','Closed'],['all','All']])}</div><div class="filter-group">${chanSelect(chanKey)}${searchBox(qKey,`Search ${cat.toLowerCase()}, job, customer`)}</div></div><div id="qbody">${body}</div>`;
}
const vCommercial=()=>vCategoryHub({cat:'Commercial Projects',tabKey:'commTab',chanKey:'commChan',statKey:'commStat',qKey:'commercial',lead:'Tailored view for Commercial Projects with channel filtering (Commercial Sales Admin vs Sales By Admin), cost lines, and supplier tracking.'});
const vEvents=()=>vCategoryHub({cat:'Events',tabKey:'evTab',chanKey:'evChan',statKey:'evStat',qKey:'events',lead:'Tailored view for Events & Exhibitions — track setup, fabrication, painting, cost lines, and supplier ledgers.'});

/* ---------- one job ---------- */
let jobTab='',jobTabFor='';
function vJob(id){
  const j=S.jobs[id];if(!j)return '<h1>Job not found</h1><p><a href="#jobs">Back to jobs</a></p>';
  const c=jobCalc(j),cs=linesOf(id),cost=costingState(j),d=deliveryState(j),g=installGate(j),stage=stageName(j),open=openReceipts(j),sched=scheduleState(j);
  const sc=seesCost(),canCost=can('cost')&&!j.closed,canStage=can('stage')&&!j.closed,drs=j.drawings||[],canDraw=(can('sale')||can('cost'))&&!j.closed;
  let h=`<p><a href="#jobs">← Jobs</a></p><h1>${isOverhead(j)?'General Cost':`${esc(j.job)} · ${esc(j.cust)}`}</h1>
  <div class="bar">${catChip(j)} ${chanChip(j)} ${!isOverhead(j)&&num(j.sale)?accBadge(j,j.sale,'Sale: '):''} ${sched.reasons.length?chip(sched.label,sched.cls)+sched.reasons.map(r=>chip(esc(r),sched.cls)).join(''):chip(sched.label,sched.cls)} ${drawingsBtn(j)}
  ${can('sale')&&j.bookedAt&&!j.closed&&(!cost.done&&!cost.recost||isAdmin())?'<button type="button" class="small ghost" data-act="editSale">Edit sale</button>':''}</div>
  <p class="lead">${[j.loc,j.phone,j.desc,j.progress].filter(Boolean).map(esc).join(' · ')}</p>
  <p class="note">${j.bookedAt?`Provisional sale booked ${dtm(j.bookedAt)} by ${nm(j.bookedById)}`:'Carried over / manual job: no booking countdown unless booked in CRM'}${j.costingDoneAt?` · Cost sheet submitted ${dtm(j.costingDoneAt)} by ${nm(j.costingById)}`:''}</p><div id="saleedit"></div>`;
  const P={status:'',sales:'',cost:'',extra:'',receipts:'',pay:'',log:''};

  if(j.items&&j.items.length){
    P.sales+=`<h2>Booked products (${j.items.length})</h2>`+tbl(['Product','Category','Item','Details','Supplier',['Qty','n'],[`Rate (${CUR()})`,'n'],[`Amount (${CUR()})`,'n'],'Note'],
      j.items.map(unpackItem).map(it=>`<tr><td><b>${esc(it.product)}</b></td><td>${it.category?chip(ITEM_CATS[it.category],it.category==='fab'?'gold':SUPPLIER_CATS.includes(it.category)?'blue':''):chip('Not set','amber')}</td><td>${esc(it.itemName||'—')}${it.variation?` ${chip(esc(it.variation),'gold')}`:''}</td><td>${esc(it.customSpec||'—')}</td><td>${esc(SUPPLIER_CATS.includes(it.category)&&it.supplier||'—')}</td><td class="n">${f(it.qty)}</td><td class="n">${it.rate?f(it.rate):'—'}</td><td class="n">${it.amount?f(it.amount):'—'}</td><td>${esc(it.note||'')}</td></tr>`).join(''),'data-nosort');
  }

  P.sales+=`<div class="section-head"><h2>Drawings</h2>${drs.length?`<button type="button" class="small ghost" data-act="viewDrawings" data-id="${esc(j.job)}">Open Drawing Viewer (${drs.length})</button>`:''}</div>`;
  if(drs.length){
    P.sales+=tbl(['Type','File name',['Size','n'],'Uploaded',''],drs.map(f0=>`<tr><td>${chip(DRAWING_KINDS[drawKind(f0)],drawKind(f0)==='site'?'blue':'gold')}</td><td>${esc(f0.name)}</td><td class="n">${f0.size?Math.ceil(f0.size/1024)+' KB':''}</td><td>${dtm(f0.at)}</td><td><div class="btn-row"><button type="button" class="small ghost" data-act="viewDrawings" data-id="${esc(j.job)}">Preview</button><a href="${drawingUrl(j.job,f0.id)}" download="${esc(f0.name)}"><button type="button" class="small ghost">Download</button></a>${canDraw?`<button type="button" class="small danger" data-act="delDrawing" data-job="${esc(j.job)}" data-fid="${esc(f0.id)}">Remove</button>`:''}</div></td></tr>`).join(''));
  }else if(!canDraw)P.sales+='<p class="note">No drawings attached to this job.</p>';
  if(canDraw)P.sales+=`<form class="card" id="drawform" data-job="${esc(j.job)}"><div class="grid">${drawInputs()}</div><div class="act"><button class="small">Upload drawings</button><span class="note">Max 5 MB per file (PNG, JPG, WEBP, GIF, PDF, DWG, DXF).</span></div></form>`;

  P.status+=clockCard(j);
  const step=(name,done,late,body,btn)=>`<div class="step ${done?'done':late?'late':stage===name?'now':''}"><b>${name}</b>${body}${btn||''}</div>`;
  const fp=prodState(j,'fab'),pp=prodState(j,'paint');
  const prodBtn=(e,p)=>canStage&&(cost.done||cost.recost)&&p.state!=='na'?(p.state==='done'?(!j.deliveredAt&&isAdmin()?`<button type="button" class="small ghost" data-act="undoStage" data-k="${e}DoneAt">Undo</button>`:''):`<button type="button" class="small" data-act="doneStage" data-k="${e}DoneAt">Mark complete</button>`):'';
  const undo=k=>isAdmin()&&!j.closed?`<button type="button" class="small ghost" data-act="undoStage" data-k="${k}">Undo</button>`:'';
  P.status+=`<div class="steps">
  ${step('Costing',cost.done,cost.level>=2,cost.done?cost.label:esc(cost.label)+(cost.age?` · ${dur(cost.age)}`:''))}
  ${step('Fabrication',fp.state==='done',fp.state==='late',prodText(fp),prodBtn('fab',fp))}
  ${step('Painting',pp.state==='done',pp.state==='late',prodText(pp),prodBtn('paint',pp))}
  ${step('Delivery',!!d.done,d.late&&d.from!=='sheet',d.done?'Delivered '+dt(d.done):`${d.unlocked?'Ready to deliver':'Waiting for fabrication/painting payments or a delivery date'}${d.planned?'<br>Planned '+dt(d.planned):''}`,d.done?(!j.installedAt?undo('deliveredAt'):''):canStage?`<button type="button" class="small" data-act="doneStage" data-k="deliveredAt" ${d.unlocked?'':'disabled'}>Mark delivered</button>`:'')}
  ${step('Installation',!!j.installedAt,false,j.installedAt?'Installed '+dt(j.installedAt):!g.tagged?'Sales has not tagged the payment stages':!g.missing.length&&g.untagged.length?'Sales to tag every unpaid stage':g.ok?'Client receipts in':`Waiting client receipt ${f(sum(g.missing,x=>x.amount))}`,j.installedAt?undo('installedAt'):canStage&&j.deliveredAt?`<button type="button" class="small" data-act="doneStage" data-k="installedAt" ${g.ok?'':'disabled'}>Mark installed</button>`:'')}
  ${step('Closure',!!j.closed,false,j.closed?`Closed ${dt(j.closedAt)}`:open.length?`${f(sum(open,x=>x.amount))} still to receive`:'All client receipts in',j.closed?(isAdmin()?'<button type="button" class="small ghost" data-act="reopen">Reopen</button>':''):(isAdmin()||can('receipt'))&&j.installedAt&&!open.length?'<button type="button" class="small" data-act="closeJob">Close job</button>':isAdmin()?'<button type="button" class="small ghost" data-act="closeJob">Force close</button>':'')}
  </div>`;

  if(canStage)P.status+=`<form class="card" id="implform"><div class="grid"><label>Confirmed delivery date<input type="date" name="deliveryDate" value="${esc(j.deliveryDate||'')}"></label><label>Fabrication days after payment<input name="fabDays" inputmode="numeric" value="${esc(j.fabDays??'')}" placeholder="standard ${setting('fabDays')}"></label><label>Painting days after payment<input name="paintDays" inputmode="numeric" value="${esc(j.paintDays??'')}" placeholder="standard ${setting('paintDays')}"></label><label style="grid-column:1/-1">Remarks by implementation (shown to Sales)<input name="implRemarks" value="${esc(j.implRemarks||'')}"></label></div><div class="act"><button class="small">Save</button><span class="note">A confirmed delivery date unlocks Delivery even if material payments are not complete.</span></div></form>`;
  else P.status+=`<p>${j.deliveryDate?`<b>Delivery date:</b> ${dt(j.deliveryDate)} · `:''}${j.implRemarks?`<b>Implementation:</b> ${esc(j.implRemarks)}`:''}</p>`;

  P.status=kpiGrid([
    [`Sale incl VAT (${CUR()})`,f(c.sale),`Ex VAT ${f(c.net)}`],
    [`Received (${CUR()})`,f(c.received),`${f(c.receivable)} ${CUR()} to receive`],
    sc?[`Job cost incl VAT (${CUR()})`,c.pending?'Pending':f(c.total),`Ex VAT ${f(c.ex)} · ${cs.length} cost line${cs.length===1?'':'s'}`]:null,
    sc?[`Paid (${CUR()})`,f(c.paid),`${f(c.payable)} ${CUR()} payable`]:null,
    sc?[`Gross profit (${CUR()})`,c.gp===null?'—':f(c.gp),c.gpPct===null?'':(c.gpPct*100).toFixed(1)+'% · ex VAT','net']:null
  ])+P.status;

  if(sc){
    P.cost+=`<div class="section-head"><h2>Cost sheet</h2>${canCost?`<div class="btn-row">${costLocked(j)?`${can('request')&&cs.some(x=>requestable(x)>0.0005)?`<button type="button" class="ghost small" data-act="reqForJob">Request payment</button>`:''}<button type="button" class="small" data-act="recost">Re-cost</button>`:`<button type="button" class="small" data-act="openCosting">Costing form</button><button type="button" class="ghost small" data-act="addLine" data-k="material">+ Material</button><button type="button" class="ghost small" data-act="addLine" data-k="third">+ Third party</button>${can('request')&&cs.some(x=>requestable(x)>0.0005)?`<button type="button" class="ghost small" data-act="reqForJob">Request payment</button>`:''}${!cost.done?`<button type="button" class="small" data-act="submitCost" ${cs.length?'':'disabled'}>${cost.recost?'Submit revised cost sheet':'Submit cost sheet'}</button>`:''}`}</div>`:''}</div>
    ${canCost?`${costLocked(j)?'<p class="note">The cost sheet is locked. Use Re-cost to add, change or delete lines.</p>':cost.recost?`<p class="note">Re-costing in progress: ${esc((j.costRevs||[]).slice(-1)[0]?.reason||'')}. Gross profit returns when the revised sheet is submitted.</p>`:''}`:''}`;
    for(const [type,title] of [['material','Materials'],['third','Third party (suppliers)']]){
      const ls=cs.filter(x=>!x.extra&&typeOf(x)===type);
      P.cost+=`<h3>${title}</h3>`+tbl([type==='material'?'Material':'Job given','Supplier','Element',['Qty × rate','n'],[`Ex VAT (${CUR()})`,'n'],[`Incl VAT (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Payable (${CUR()})`,'n'],'Payment status',''],
        (ls.map(x=>costRow(x,canCost&&!costLocked(j))).join('')||empty(10,type==='material'?'No material lines.':'No third-party lines.'))
        +(ls.length?`<tr class="tot"><td colspan="4">${title} total (${CUR()})</td><td class="n">${f(sum(ls,x=>x.ex))}</td><td class="n">${f(sum(ls,x=>x.total))}</td><td class="n">${f(sum(ls,x=>costPaid(x._id)))}</td><td class="n">${f(sum(ls,dueOf))}</td><td colspan="2"></td></tr>`:''));
    }
    const xs=cs.filter(x=>x.extra);
    P.extra+=`<div class="section-head"><h3>Extra Cost</h3>${can('extra')&&!j.closed&&!isOverhead(j)?`<button type="button" class="small ghost" data-act="goExtra" data-job="${esc(id)}">+ Extra material</button>`:''}</div>`
      +tbl(['Extra','Supplier','Element',['Qty × rate','n'],[`Ex VAT (${CUR()})`,'n'],[`Incl VAT (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Payable (${CUR()})`,'n'],'Payment status',''],
        (xs.map(x=>costRow(x,canCost)).join('')||empty(10,'No extra material, delivery or fixing charges added.'))
        +(xs.length?`<tr class="tot"><td colspan="4">Extra Cost total (${CUR()})</td><td class="n">${f(sum(xs,x=>x.ex))}</td><td class="n">${f(sum(xs,x=>x.total))}</td><td class="n">${f(sum(xs,x=>costPaid(x._id)))}</td><td class="n">${f(sum(xs,dueOf))}</td><td colspan="2"></td></tr>`:''));
    P.cost+=`<p><b>Job cost: ${f(c.ex)} ${CUR()} ex VAT · ${f(c.total)} ${CUR()} incl VAT</b></p>`+revTable(j,c);
  }

  const sts=stagesOf(id);
  P.receipts+=`<h2>Client payment stages</h2>`+tbl(['Stage','Type','Expected',[`Amount (${CUR()})`,'n'],[`Received (${CUR()})`,'n'],'Received on','Cashbook / Received by',''],
    sts.map(s=>{const out=r3(num(s.amount)-num(s.receivedAmt)),pends=pendingRecsFor(s._id);return `<tr class="${out>0.0005&&s.due&&s.due<today()&&open.some(x=>x.id===s._id)?'late':''}"><td>${esc(s.stage)}${pends.length?` <div>${chip('Pending approval: '+f(sum(pends,x=>x.amount)),'amber')}</div>`:''}</td><td>${can('sale')?`<select data-gate="${esc(s._id)}" aria-label="Type of ${esc(s.stage)}"><option value="">Not tagged</option>${opts(GATES,s.gate)}</select>`:GATES[s.gate]||'Not tagged'}</td><td>${dt(s.due)}</td><td class="n">${f(s.amount)}</td><td class="n">${f(s.receivedAmt)}</td><td>${dt(s.receivedDate)}</td><td>${esc([s.cashbookName,s.receivedByName].filter(Boolean).join(' · '))}</td><td>${canPostReceipt()&&out>0.0005&&!j.closed?`<button type="button" class="small" data-act="recv" data-id="${esc(s._id)}">${can('receipt')?'Record receipt':'Post receipt'}</button> `:''}${isAdmin()&&num(s.receivedAmt)>0?`<button type="button" class="small ghost" data-act="unrecv" data-id="${esc(s._id)}">Undo receipt</button>`:''}</td></tr><tr id="rf-${esc(s._id)}" hidden><td colspan="8"></td></tr>`}).join('')||empty(8,'No payment stages.'));

  P.pay+=kpiGrid([
    sc?[`Paid (${CUR()})`,f(c.paid),'to suppliers and direct']:null,
    sc?[`Payable (${CUR()})`,f(c.payable),'still to pay']:null,
    isOverhead(j)?null:[`Receivable (${CUR()})`,f(c.receivable),`${f(c.received)} ${CUR()} received from client`]
  ]);
  if(sc){
    const rs=reqsSorted().filter(r=>r.lines.some(l=>l.job===id)),ps=(ix().paysByJob[id]||[]).slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
    P.pay+=`<h2>Payment requests</h2>`+tbl(['Request','Cost line','Requested at',[`Requested (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],'Paid at','Status'],
      rs.flatMap(r=>r.lines.filter(l=>l.job===id).map(l=>{const s=lineState(r,l);return `<tr class="${s.level?'late':''}"><td><a href="#pr-${esc(r.no)}">${esc(r.no)}</a></td><td>${esc(l.desc)}<div class="by">${esc(l.supplier||'')}</div></td><td>${dtm(r.at)}</td><td class="n">${f(l.amount)}</td><td class="n">${f(s.paid)}</td><td>${dtm(s.lastAt)}</td><td>${reqChip(s)}</td></tr>`})).join('')||empty(7,'No payment requests for this job.'));
    P.pay+=`<h2>Payments made</h2>`+tbl(['Date','Cost line','Supplier','Request','Method / ref','Cashbook / Paid by',[`Amount (${CUR()})`,'n'],'Entered by',''],
      ps.map(p=>`<tr><td>${dt(p.date)}</td><td>${esc(p.desc)}</td><td>${esc(p.supplier)}</td><td>${esc(p.requestId||'')}</td><td>${esc([p.method,p.ref].filter(Boolean).join(' · '))}</td><td>${esc([p.cashbookName,p.paidByName].filter(Boolean).join(' · '))}</td><td class="n">${f(p.amount)}${accLine(p,p.amount)}</td><td class="by">${byWho(p)}</td><td>${isAdmin()?`<button type="button" class="small danger" data-act="unpay" data-id="${esc(p._id)}">Unpay</button>`:''}</td></tr>`).join('')||empty(9,'No payments yet.'));
  }

  const fb=fabDaysInfo(j),jobRe=new RegExp('\\b[Jj]ob '+id.replace(/[^A-Za-z0-9]/g,'\\$&')+'(?![\\w-])'),acts=list('log').filter(l=>jobRe.test(l.detail||'')).sort((a,b)=>String(b.at).localeCompare(String(a.at))).slice(0,50);
  P.log+=`<h2>Job timeline</h2><div class="card"><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr));display:grid;gap:10px">
    <div><div class="by">Job Date</div><b>${dt(startDate(j))||'—'}</b></div><div><div class="by">Costed Date</div><b>${j.costingDoneAt?dt(j.costingDoneAt):cost.label}</b></div>
    <div><div class="by">Material</div><b>${chip(...matState(j))}</b></div>
    <div><div class="by">Fabrication Days</div><b class="${fb.over?'neg':''}">${esc(fb.label)}</b></div>
    <div><div class="by">Planned Delivery</div><b>${d.planned?dt(d.planned):'—'}</b></div><div><div class="by">Actual Delivery</div><b>${d.done?dt(d.done):'—'}</b></div></div></div>`;
  if(sc)P.log+=`<h2>Activity on this job</h2>`+tbl(['When','Who','Action','Detail'],acts.map(l=>`<tr><td>${dtm(l.at)}</td><td>${byWho(l)}</td><td>${esc(l.action)}</td><td>${esc(l.detail)}</td></tr>`).join('')||empty(4,'Nothing logged yet.'));

  // One tab at a time. Every panel is in the page, so switching never loses something half typed.
  const tabs=(isOverhead(j)?[['extra','Extra Cost'],['cost','Cost'],['pay','Payments']]
    :[['status','Status'],['sales','Sales'],['cost','Cost'],['receipts','Receipts'],['pay','Payments'],['extra','Extra Cost'],['log','Job Log']])
    .filter(([k])=>sc||k!=='cost'&&k!=='extra');
  if(jobTabFor!==id){jobTabFor=id;jobTab=''}
  if(!tabs.some(([k])=>k===jobTab))jobTab=tabs[0]?.[0]||'';
  return h+`<div class="seg jobtabs">${tabs.map(([k,l])=>`<button type="button" class="${jobTab===k?'on':''}" data-act="jobTab" data-k="${k}">${l}</button>`).join('')}</div>`
    +(canCost?'<div id="lineform"></div>':'')
    +tabs.map(([k])=>`<section data-jp="${k}" ${jobTab===k?'':'hidden'}>${P[k]}</section>`).join('');
}
function revTable(j,c){
  const revs=j.costRevs||[];if(!revs.length)return '';
  return '<h3>Re-costing history</h3>'+tbl(['Revision','Reopened','By','Reason',[`Cost before, ex VAT (${CUR()})`,'n'],[`Cost after, ex VAT (${CUR()})`,'n'],[`Change (${CUR()})`,'n'],'Resubmitted','Previous lines'],
    revs.map(r=>{const open=!r.closedAt,before=num(r.ex??r.total),after=num(open?c.ex:r.newEx??r.newTotal),ch=r3(after-before);return `<tr><td>Rev ${esc(r.no)}</td><td>${dtm(r.openedAt)}</td><td>${nm(r.openedById)}</td><td>${esc(r.reason)}</td><td class="n">${f(before)}</td><td class="n">${f(after)}${open?'<div class="by">draft</div>':''}</td><td class="n">${ch>0?'+':''}${f(ch)}</td><td>${open?chip('In progress','amber'):dtm(r.closedAt)}</td><td><details><summary>${r.lines.length} line${r.lines.length===1?'':'s'}</summary>${r.lines.map(l=>`<div>${esc(l.desc)}${l.supplier?' ('+esc(l.supplier)+')':''}: ${f(l.ex??l.total)}</div>`).join('')}</details></td></tr>`}).join(''));
}
const recostForm=()=>`<form class="card" id="rvform" data-open><label>Reason for re-costing<input name="reason" required placeholder="e.g. client changed the size, supplier revised price"></label><p class="note">The current cost sheet is saved as a revision. Paid and requested amounts stay protected.</p><div class="act"><button>Open for re-costing</button><button type="button" class="ghost" data-act="cancel">Cancel</button></div></form>`;
const reqChip=s=>chip(s.status,s.status==='Paid'?'ok':s.status==='Pending'||s.status==='Part paid'?'amber':'')+(s.label?` ${chip(s.label,s.level===2&&s.pending>0?'crit':'red')}`:'');
function costRow(x,canCost){
  const p=costPaid(x._id),due=dueOf(x),oq=openReq(x._id),flag=costFlag(x._id);
  const status=num(x.total)<=0?chip('No cost'):due<=0.0005?chip('Paid','ok'):oq>0.0005?chip('Requested '+f(oq),'amber'):p>0.0005?chip('Part paid','amber'):chip('Unpaid');
  const editable=canCost&&(due>0.0005||num(x.total)===0||isAdmin());
  return `<tr class="${flag?'late':''}"><td>${esc(x.desc)}<div class="by">${x.extra?`${EXTRA_KINDS[x.extraKind]||'Extra'} · added ${dtm(x.addedAt)}`:esc(x.cat)}${x.remark?' · '+esc(x.remark):''}</div>${x.extra&&num(x.total)===0?chip('Price needed','amber'):''}</td><td>${esc(x.supplier||'')}</td><td>${ELEMENTS[elementOf(x)]}</td><td class="n">${x.qty?`${f(x.qty)} ${esc(x.unit||'')} × ${f(x.rate)}`:''}</td><td class="n">${f(x.ex)}</td><td class="n">${f(x.total)}</td><td class="n">${f(p)}</td><td class="n">${f(due)}</td><td>${status}${flag?'<div>'+chip(flag.label,'red')+'</div>':''}${num(x.total)>0?accLine(x,x.total):''}</td><td>${editable?`<button type="button" class="small ghost" data-act="editLine" data-id="${esc(x._id)}">Edit</button> `:''}${isAdmin()&&due>0.0005?`<button type="button" class="small ghost" data-act="directPay" data-id="${esc(x._id)}" title="Admin only: record a payment made without a request">Direct pay</button>`:''}</td></tr><tr id="pf-${esc(x._id)}" hidden><td colspan="10"></td></tr>`;
}
function lineForm(type,c){
  c=c||{};
  const mats=list('materials').sort((a,b)=>String(a.name).localeCompare(b.name)),supNames=list('suppliers').map(s=>s.name).filter(Boolean);
  if(c.supplier&&!supNames.includes(c.supplier))supNames.push(c.supplier);supNames.sort((a,b)=>a.localeCompare(b));
  const supSelect=req=>`<select name="supplier" ${req?'required':''}><option value="">${req?'Choose from Supplier List…':'No supplier'}</option>${optList(supNames,c.supplier)}<option value="__new">+ New supplier…</option></select>`;
  const advFields=`<label>Element (starts countdown when paid)<select name="element">${opts(ELEMENTS,c._id?elementOf(c):'fab')}</select></label><label>Pay by (optional)<input type="date" name="payBy" value="${esc(c.payBy||'')}"></label><label>Note<input name="remark" value="${esc(c.remark||'')}"></label>`;
  const supNew='<div data-newsup hidden class="grid" style="margin-top:10px"><label>New supplier name<input name="sup_name"></label><label>Trade<input name="sup_trade"></label><label>Phone<input name="sup_phone"></label><label>Payment terms<input name="sup_terms"></label></div>';
  const vatField=`<label>VAT (${CUR()})<input name="vat" inputmode="decimal" value="${esc(shownVat(c))}" placeholder="blank = ${f(setting('vatPct'))}%, 0 for none"></label>`;
  const foot=`<div class="act"><button>${c._id?'Save line':'Add line'}</button><button type="button" class="ghost" data-act="cancel">Cancel</button>${c._id?`<button type="button" class="danger" data-act="delLine" data-id="${esc(c._id)}">Delete line</button>`:''}</div>`;
  const tabs=`<div class="form-tabs" role="tablist"><button type="button" class="form-tab on" data-act="tab" data-tab="lf-main">Line Details</button><button type="button" class="form-tab" data-act="tab" data-tab="lf-adv">Advanced</button></div>`;
  if(type==='material'){
    const matOpts=mats.map(m=>`<option value="${esc(m.name)}">`).join('');
    return `<form class="card" id="lf" data-open data-type="material" ${c._id?`data-id="${esc(c._id)}"`:''}><datalist id="matl">${matOpts}</datalist>${tabs}
    <div class="tab-pane on" id="lf-main"><div class="grid"><label>Material name<input name="desc" list="matl" required value="${esc(c.desc||'')}" autocomplete="off" placeholder="Type or pick from list"></label><label>Quantity<input name="qty" inputmode="decimal" required value="${esc(c.qty??(c._id?1:''))}"></label><label>Unit<input name="unit" value="${esc(c.unit||'')}" placeholder="pcs, m, kg"></label><label>Rate ex VAT (${CUR()})<input name="rate" inputmode="decimal" required value="${esc(c._id?shownRate(c):'')}"></label>${vatField}<label>Category<select name="cat">${optList(CATS,c.cat)}</select></label><label>Supplier${supSelect(false)}</label></div><p class="note" data-newmat hidden>New material — will be added to the material list with this unit, rate and category.</p>${supNew}</div>
    <div class="tab-pane" id="lf-adv"><div class="grid">${advFields}</div></div>${foot}</form>`;
  }
  return `<form class="card" id="lf" data-open data-type="third" ${c._id?`data-id="${esc(c._id)}"`:''}>${tabs}
  <div class="tab-pane on" id="lf-main"><div class="grid"><label>Third-party supplier${supSelect(true)}</label><label>Work given to them<input name="desc" required value="${esc(c.desc||'')}" placeholder="e.g. Pergola fabrication, powder coating"></label><label>Amount ex VAT (${CUR()})<input name="ex" inputmode="decimal" required value="${esc(c.ex??'')}"></label>${vatField}<label>Category<select name="cat">${optList(CATS,c.cat||'Outsourced fabrication')}</select></label></div>${supNew}</div>
  <div class="tab-pane" id="lf-adv"><div class="grid">${advFields}</div></div>${foot}</form>`;
}
const cbPeopleDatalist=()=>{const ps=[...new Set([myName,...Object.values(names),...cashbookList().map(c=>c.holder)].map(x=>String(x||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b));return `<datalist id="cb-people">${ps.map(p=>`<option value="${esc(p)}">`).join('')}</datalist>`};
const payLineForm=c=>`<form class="card" id="dpf" data-open data-id="${esc(c._id)}">${cbPeopleDatalist()}<div class="grid"><label>Amount (${CUR()})<input name="amount" inputmode="decimal" required value="${dueOf(c)}"></label><label>Date<input type="date" name="date" value="${today()}" required></label><label>Payment method<select name="method">${optList(METHODS)}</select></label><label>Cashbook Ledger<select name="cashbookId"><option value="">Choose cashbook…</option>${cashbookOpts('')}</select></label><label>Paid by<input name="paidByName" list="cb-people" value="${esc(myName||'')}" placeholder="Person name" autocomplete="off"></label><label>Ref<input name="ref"></label><label>Why without a request?<input name="why" required></label></div><div class="act"><button>Record direct payment</button><button type="button" class="ghost" data-act="cancel">Cancel</button></div></form>`;
function recvForm(s){const o=openReceipts(S.jobs[s.job]).find(x=>x.id===s._id);return `<form class="card" id="rcf" data-open data-id="${esc(s._id)}">${cbPeopleDatalist()}<div class="grid"><label>Amount received (${CUR()})<input name="amount" inputmode="decimal" required value="${o?o.amount:r3(num(s.amount)-num(s.receivedAmt))}"></label><label>Received on<input type="date" name="date" value="${today()}" required></label><label>Cashbook Ledger<select name="cashbookId"><option value="">Choose cashbook…</option>${cashbookOpts('')}</select></label><label>Received by<input name="receivedByName" list="cb-people" value="${esc(myName||'')}" placeholder="Person name" autocomplete="off"></label></div><div class="act"><button>${can('receipt')?'Save receipt':'Post for approval'}</button><button type="button" class="ghost" data-act="cancel">Cancel</button></div></form>`}

/* ---------- payment requests ---------- */
const reqSel={},paySel={},lineCb={},draft={};let reqJob='';
// The Cash Book(s) a request line was paid from, with amount, person and date.
const paidFrom=key=>(ix().paysByReqLine[key]||[]).map(p=>`<div><b>${esc(p.cashbookName||'No cash book chosen')}</b><div class="by">${f(p.amount)} · ${dt(p.date)||dtm(p.at)}${p.paidByName?' · '+esc(p.paidByName):''}</div>${accLine(p,p.amount)}</div>`).join('');
const reqBooked=r=>{const ps=r.lines.flatMap(l=>ix().paysByReqLine[r.no+'|'+l.costId]||[]),n=ps.filter(p=>accState(p,p.amount)==='booked').length;return ps.length?`<div class="acc">${n===ps.length?chip('✓ Booked in accounts','ok'):chip(`Booked ${n} of ${ps.length} payments`,'amber')}</div>`:''};
const payDirect=key=>`<div class="pay-direct"><select data-linecb="${esc(key)}" aria-label="Cash Book for this line"><option value="">Cash Book…</option>${cashbookOpts(lineCb[key]||'')}</select><button type="button" class="small" data-act="payLine" data-key="${esc(key)}">Pay Direct</button></div>`;
function vRequests(){
  if(!seesCost())return '<p class="lead">Not available for your role.</p>';
  const show=reqsSorted().map(r=>({r,s:reqSummary(r)})).filter(x=>F.req==='all'||(F.req==='open'?x.s.pending>0.0005:x.s.status==='Paid'||x.s.status==='Settled'));
  return `<p class="lead">Implementation asks for money against cost lines, in full or part. Accounts confirms each line. The clock runs from the request: red after 24 hours, delivery warning after 48.</p>
  <div class="toolbar">${seg('req',F.req,[['open','Pending'],['paid','Paid'],['all','Log (all)']])}</div>`
  +tbl(['Request','Started','By','Jobs',[`Requested (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Pending (${CUR()})`,'n'],'Paid at','Time taken','Status'],
    show.map(({r,s})=>`<tr class="click ${s.level?'late':''}" data-pr="${esc(r.no)}"><td><b>${esc(r.no)}</b></td><td>${dtm(r.at)}</td><td>${byWho(r)}</td><td>${esc([...new Set(r.lines.map(l=>jobName(l.job)))].join(', '))}</td><td class="n">${f(s.asked)}</td><td class="n">${f(s.paid)}</td><td class="n">${f(s.pending)}</td><td>${dtm(s.lastAt)}</td><td>${s.pending>0.0005?dur(ix().now-ts(r.at))+' waiting':s.lastAt?dur(ts(s.lastAt)-ts(r.at)):''}</td><td>${chip(s.status,s.status==='Paid'?'ok':s.status==='Pending'||s.status==='Part paid'?'amber':'')}${s.level?' '+chip(s.level===2?(s.pending>0?'Late funds might affect delivery':'Paid late, over 48h'):(s.pending>0?'Late payment':'Paid late'),s.level===2&&s.pending>0?'crit':'red'):''}${reqBooked(r)}</td></tr>`).join('')||empty(10,'No requests here.'));
}
function vNewRequest(){
  if(!can('request'))return '<p class="lead">Only Implementation and Admin can raise a payment request.</p>';
  const js=jobsSorted().filter(j=>linesOf(j.job).some(c=>requestable(c)>0.0005));
  if(reqJob&&!js.some(j=>j.job===reqJob))reqJob='';
  for(const id in reqSel)if(!S.costs[id]||requestable(S.costs[id])<=0.0005)delete reqSel[id];
  const rows=js.filter(j=>!reqJob||j.job===reqJob).map(j=>{const ls=linesOf(j.job).filter(c=>requestable(c)>0.0005);
    return `<tr class="sub"><td></td><td colspan="6">${isOverhead(j)?`<a href="#job-GEN"><b>General Cost</b></a>`:`${jobLink(j.job)} · ${esc(j.cust)} <span class="by">(${esc(categoryOf(j))})</span>`}</td></tr>`+ls.map(c=>{const on=reqSel[c._id]!==undefined;return `<tr><td><input type="checkbox" data-req="${esc(c._id)}" ${on?'checked':''} aria-label="Select ${esc(c.desc)}"></td><td>${esc(c.desc)}<div class="by">${ELEMENTS[elementOf(c)]}</div></td><td>${esc(c.supplier||'')}</td><td class="n">${f(c.total)}</td><td class="n">${f(costPaid(c._id))}</td><td class="n">${f(requestable(c))}</td><td class="n"><input class="amt" data-reqamt="${esc(c._id)}" inputmode="decimal" value="${on?esc(reqSel[c._id]):''}" placeholder="${requestable(c)}" aria-label="Amount to request for ${esc(c.desc)}"></td></tr>`}).join('')}).join('');
  return `<p><a href="#requests">← Payment requests</a></p><p class="lead">Tick cost lines. The amount fills with the full balance: lower it for a part payment.</p>
  <div class="bar"><label>Job <select data-reqjob><option value="">All jobs</option>${js.map(j=>`<option value="${esc(j.job)}" ${j.job===reqJob?'selected':''}>${isOverhead(j)?'General Cost':`${esc(j.job)} · ${esc(j.cust)}`}</option>`).join('')}</select></label></div>`
  +(()=>{const open=list('costs').filter(c=>c.extra&&num(c.total)===0&&S.jobs[c.job]&&!S.jobs[c.job].closed);return open.length?`<div class="alert amber">No price yet, so these cannot be requested: ${open.map(c=>`${esc(c.desc)} (${jobLink(c.job)})`).join(', ')}. Open the job and press Edit on the line to add the price.</div>`:''})()
  +tbl(['','Cost line','Supplier',[`Total (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Can request (${CUR()})`,'n'],[`Request now (${CUR()})`,'n']],rows||empty(7,'Nothing left to request.'))
  +`<div class="bar"><input id="reqnote" value="${esc(draft.reqnote||'')}" placeholder="Note to Accounts (optional)" style="flex:1 1 260px"><b id="reqtotal">${reqTotalText()}</b><button type="button" data-act="sendRequest">Send request to Accounts</button></div>`;
}
const reqTotalText=()=>{const k=Object.keys(reqSel);return k.length?`${k.length} lines · ${f(sum(k,i=>dec(reqSel[i])||0))} ${CUR()}`:'Nothing selected'};
function vRequest(no){
  if(!seesCost())return '<p class="lead">Not available for your role.</p>';
  const r=S.requests[no];if(!r||!r.lines)return '<h1>Request not found</h1><p><a href="#requests">Back</a></p>';
  const s=reqSummary(r),payer=can('pay')&&s.pending>0.0005;
  return `<p><a href="#requests">← Payment requests</a></p><div class="section-head"><h1>${esc(r.no)}: ${s.pending>0.0005?f(s.pending)+' '+CUR()+' to pay':s.status}</h1>${can('export')?'<button type="button" class="ghost small" data-act="prPdf">Download printable PDF</button>':''}</div>
  <p class="lead">Requested ${dtm(r.at)} by ${byWho(r)}${r.note?` · ${esc(r.note)}`:''}</p>
  ${s.level&&s.pending>0.0005?`<div class="alert red">${s.level===2?'Late funds might affect delivery':'Late payment'}: pending ${dur(ix().now-ts(r.at))}</div>`:''}`
  +tbl(['','Job','Cost line / Supplier',[`Requested (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Pay now (${CUR()}) · Pay Direct`,'n'],'Status',''],
    s.ls.map(({l,s:x},i)=>{const c=S.costs[l.costId],key=r.no+'|'+l.costId,can1=payer&&x.pending>0.0005;return `<tr class="${x.level?'late':''}"><td>${can1?`<input type="checkbox" data-paychk="${esc(key)}" ${paySel[key]!==undefined?'checked':''} aria-label="Pay ${esc(l.desc)}">`:''}</td><td>${jobLink(l.job)}</td><td>${esc(l.desc)}<div class="by">${esc(l.supplier||'')}</div></td><td class="n">${f(l.amount)}${c?`<div class="by">of ${f(c.total)}</div>`:''}</td><td class="n">${f(x.paid)}<div class="paid-from">${paidFrom(key)}</div></td><td class="n">${can1?`<input class="amt" data-payamt="${esc(key)}" inputmode="decimal" value="${esc(paySel[key]??'')}" placeholder="${x.pending}" aria-label="Amount to pay for ${esc(l.desc)}">${payDirect(key)}`:''}</td><td>${reqChip(x)}${x.lastAt?`<div class="by">Paid ${dtm(x.lastAt)}</div>`:''}${isAdmin()?(ix().paysByReqLine[r.no+'|'+l.costId]||[]).map(p=>`<div><button type="button" class="small danger" data-act="unpay" data-id="${esc(p._id)}">Unpay ${f(p.amount)}</button></div>`).join(''):''}</td><td>${can('request')&&x.pending>0.0005?`<button type="button" class="small ghost" data-act="cancelLine" data-i="${i}">Cancel line</button>`:''}</td></tr>`}).join('')
    +`<tr class="tot"><td colspan="3">Total (${CUR()})</td><td class="n">${f(s.asked)}</td><td class="n">${f(s.paid)}</td><td colspan="3"></td></tr>`)
  +(payer?`${cbPeopleDatalist()}<div class="bar"><label>Date <input type="date" id="pdate" value="${esc(draft.pdate||today())}"></label><label>Payment method <select id="pmethod">${optList(METHODS,draft.pmethod)}</select></label><label>Cashbook <select id="pcashbook"><option value="">Choose cashbook…</option>${cashbookOpts(draft.pcashbook||'')}</select></label><label>Paid by <input id="ppaidby" list="cb-people" value="${esc(draft.ppaidby!==undefined?draft.ppaidby:(myName||''))}" placeholder="Person name" autocomplete="off"></label><input id="pref" placeholder="Transfer ref" value="${esc(draft.pref||'')}"><button type="button" class="ghost" data-act="payAll">Select all</button><button type="button" data-act="confirmPay">Confirm payment done</button></div>`:'');
}

/* ---------- accounts booking ---------- */
const BOOK_KINDS={
  payments:{coll:'payments',label:'Payments',one:'Payment',btn:'Mark booked',rows:()=>list('payments'),amount:p=>num(p.amount),when:p=>p.date||p.at,
    cols:['Paid on / Request','Job','Cost line / Supplier','Cash Book / Paid by'],
    cells:p=>[`${dt(p.date)||dtm(p.at)}<div class="by">${esc(p.requestId||'Direct')}</div>`,jobLink(p.job),`${esc(p.desc||'')}<div class="by">${esc(p.supplier||'')}</div>`,`${esc(p.cashbookName||'—')}<div class="by">${esc([p.paidByName,p.method,p.ref].filter(Boolean).join(' · '))}</div>`],
    keys:p=>[p.date||p.at,p.job,p.desc,p.cashbookName||null],text:p=>[p.job,S.jobs[p.job]?.cust,p.desc,p.supplier,p.requestId,p.cashbookName,p.ref]},
  sales:{coll:'jobs',label:'Sales',one:'Sale',btn:'Mark booked',rows:()=>saleJobs().filter(j=>num(j.sale)>0),amount:j=>num(j.sale),when:j=>startDate(j),
    cols:['Sale date','Job','Customer','Scope'],
    cells:j=>[dt(startDate(j))||'—',jobLink(j.job),esc(j.cust||''),esc(j.desc||j.progress||'')],
    keys:j=>[startDate(j)||null,j.job,j.cust,j.desc||null],text:j=>[j.job,j.cust,j.loc,j.desc]},
  costs:{coll:'costs',label:'Cost lines',one:'Cost line',btn:'Mark booked',rows:()=>list('costs').filter(c=>num(c.total)>0),amount:c=>num(c.total),when:c=>c.addedAt||c.at,
    cols:['Entered','Job','Cost line / Supplier','Customer'],
    cells:c=>[dt(c.addedAt||c.at)||'—',jobLink(c.job),`${esc(c.desc||'')}<div class="by">${esc([c.supplier,c.extra?'Extra Cost':c.cat].filter(Boolean).join(' · '))}</div>`,esc(S.jobs[c.job]?.cust||'')],
    keys:c=>[c.addedAt||c.at||null,c.job,c.desc,S.jobs[c.job]?.cust||null],text:c=>[c.job,S.jobs[c.job]?.cust,c.desc,c.supplier,c.cat]}
};
const bookId=r=>r._id||r.job;
function bookTable(){
  const kind=F.bookTab,K=BOOK_KINDS[kind];
  const rows=K.rows().filter(r=>{const done=accState(r,K.amount(r))==='booked';return (F.bookStat==='all'||(F.bookStat==='booked')===done)&&hit(Q.booking,...K.text(r))})
    .sort((a,b)=>String(K.when(b)||'').localeCompare(String(K.when(a)||'')));
  const btn=r=>{if(!can('book'))return '';const done=accState(r,K.amount(r))==='booked';return `<button type="button" class="small${done?' ghost':''}" data-act="bookIt" data-kind="${kind}" data-id="${esc(bookId(r))}"${done?' data-undo="1"':''}>${done?'Undo':K.btn}</button>`};
  return pagedTbl('booking',[...K.cols,[`Amount (${CUR()})`,'n'],'Accounts'],rows,
    r=>[...K.keys(r),K.amount(r),accState(r,K.amount(r))],
    r=>`<tr data-book="${esc(bookId(r))}">${K.cells(r).map(x=>`<td>${x}</td>`).join('')}<td class="n">${f(K.amount(r))}</td><td class="book-cell">${accState(r,K.amount(r))==='no'?'':accLine(r,K.amount(r))}${btn(r)}</td></tr>`,
    rows.length?`<tr class="tot"><td colspan="${K.cols.length}">Total (${rows.length}) · ${CUR()}</td><td class="n">${f(sum(rows,K.amount))}</td><td></td></tr>`:'',
    F.bookStat==='todo'?'Everything here is booked.':'Nothing here.');
}
function vBooking(){
  if(role()!=='accounts'&&!isAdmin())return '<p class="lead">Accounts and Admin only.</p>';
  const left=k=>BOOK_KINDS[k].rows().filter(r=>accState(r,BOOK_KINDS[k].amount(r))!=='booked').length;
  return `<p class="lead">Check the physical slip or invoice, enter it in your accounting system, then mark it Booked here. Everyone can see the status.</p>
  <div class="toolbar">${seg('bookTab',F.bookTab,Object.entries(BOOK_KINDS).map(([k,K])=>[k,`${K.label} (${left(k)})`]))}${seg('bookStat',F.bookStat,[['todo','To book'],['booked','Booked'],['all','All']])}<div class="filter-group">${searchBox('booking','Search job, customer, supplier')}</div></div><div id="qbody">${bookTable()}</div>`;
}

/* ---------- receipts & cash flow ---------- */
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
    return tbl(['Posted at','Posted by','Job','Customer','Stage','Cashbook','Received by',[`Amount (${cur})`,'n'],''],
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
    return tbl(['Date','Job','Customer','Stage','Cashbook','Received by','Approved by',[`Amount (${cur})`,'n']],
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
  return `<p class="lead">Open client receipts: <b>${f(sum(rows,r=>r.x.amount))} ${CUR()}</b>. Sales &amp; Implementation post receipts here for Accounts / Admin approval.</p>
  <datalist id="rec-jobs-list">${saleJobs().map(j=>`<option value="${esc(j.job)}">${esc(j.job)} · ${esc(j.cust)}</option>`).join('')}</datalist>
  <div class="toolbar">${seg('recTab',F.recTab,[['open','Receipts'],['posted','Posted by Sales / Implementation'+(pendCount?` (${pendCount})`:'')],['approved','Approved']])}<div class="filter-group">${periodSelect()}<label>Job <input type="search" data-q="recJob" list="rec-jobs-list" value="${esc(Q.recJob)}" placeholder="All jobs (type Job #)" aria-label="Filter by Job"></label></div></div>
  <div id="qbody">${receiptsTable()}</div>`;
}
const openingCash=()=>{const v=S.cash.opening?.amount??S.settings.openingCash;return v===null||v===undefined?null:num(v)};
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
  const T={sale:r3(sum(rows,r=>r.c.sale)),net:r3(sum(rows,r=>r.c.net)),received:r3(sum(rows,r=>r.c.received)),receivable:r3(sum(rows,r=>r.c.receivable)),paid:r3(sum(rows,r=>r.c.paid)),payable:r3(sum(rows,r=>r.c.payable))};
  const saleCount=rows.filter(r=>!r.oh&&r.c.sale>0).length;
  const od=r3(sum(rows.filter(r=>!r.oh).flatMap(r=>openReceipts(r.j)).filter(x=>x.due&&x.due<today()),x=>x.amount));
  const pend=r3(sum(rows.flatMap(r=>linesOf(r.j.job)),c=>openReq(c._id)));
  const open=openingCash(),actualCash=r3((open||0)+T.received-T.paid),projectedCash=r3(actualCash+T.receivable-T.payable);
  return {T,saleCount,od,pend,open,actualCash,projectedCash};
}
function crmCashMovements(rows){
  const jobSet=new Set(rows.map(r=>r.j.job)),mv=[];
  for(const s of list('stages')){const amt=num(s.receivedAmt);if(amt<=0||!jobSet.has(s.job))continue;const d=s.receivedDate||dayOf(s.at)||'';if(!inRange(d))continue;
    const j=S.jobs[s.job];mv.push({date:d,ord:0,job:s.job,text:`${j?.cust?j.cust+' · ':''}${s.stage||'Client receipt'}${s.cashbookName?' · '+s.cashbookName:''}${s.receivedByName?' · by '+s.receivedByName:''}`,in:r3(amt),out:0})}
  for(const p of list('payments')){const amt=num(p.amount);if(amt<=0||!jobSet.has(p.job))continue;const d=p.date||dayOf(p.at)||'';if(!inRange(d))continue;
    mv.push({date:d,ord:1,job:p.job,text:`${p.supplier?p.supplier+' · ':''}${p.desc||'Payment'}${p.requestId?' ('+p.requestId+')':''}${p.cashbookName?' · '+p.cashbookName:''}${p.paidByName?' · by '+p.paidByName:''}`,in:0,out:r3(amt)})}
  mv.sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||a.ord-b.ord);
  const open=openingCash();let bal=open||0;
  return {rows:mv.map(r=>{bal=r3(bal+r.in-r.out);return {...r,bal}}),open,close:bal};
}
function vCash(){
  if(!seesCost())return '<p class="lead">Not available for your role.</p>';
  const rows=cashJobRows(),{T,saleCount,od,pend,open,actualCash,projectedCash}=crmCashTotals(rows),cur=CUR();
  const body=F.cashTab==='ledger'
    ?(()=>{const M=crmCashMovements(rows),pg=pageSlice('cashLedger',M.rows);return tbl(['Date','Job','Item',[`In (${cur})`,'n'],[`Out (${cur})`,'n'],[`Balance (${cur})`,'n']],
      `<tr class="sub"><td></td><td></td><td>${pg.rows[0]===M.rows[0]?`Opening cash${open===null?' (not entered, shown as 0)':''}`:'Brought forward'}</td><td></td><td></td><td class="n">${fs(pg.rows[0]===M.rows[0]?open||0:r3(pg.rows[0].bal-(pg.rows[0].in||0)+(pg.rows[0].out||0)))}</td></tr>`
      +(pg.rows.map(r=>`<tr><td>${dt(r.date)||'—'}</td><td>${jobLink(r.job)}</td><td>${esc(r.text)}</td><td class="n pos">${r.in?f(r.in):''}</td><td class="n neg">${r.out?f(r.out):''}</td><td class="n">${fs(r.bal)}</td></tr>`).join('')||empty(6,'No recorded client receipts or supplier payments match these filters.')),'data-nosort')+pg.pager})()
    :(()=>{const pg=pageSlice('cash',rows,({j,c,oh,netCash})=>[j.job,j.cust||'',oh?'Overhead':stageName(j),c.sale,c.received,c.receivable,c.paid,c.payable,netCash]);return tbl(['Job','Customer','Stage',[`Sales (${cur})`,'n'],[`Received (${cur})`,'n'],[`Receivable (${cur})`,'n'],[`Paid (${cur})`,'n'],[`Payable (${cur})`,'n'],[`Net cash (${cur})`,'n']],
      (pg.rows.map(({j,c,oh,netCash})=>`<tr class="click" data-job="${esc(j.job)}"><td><b>${esc(j.job)}</b></td><td>${esc(j.cust)}${!oh?`<div class="by">${esc(categoryOf(j))} · ${esc(channelLabel(j))}</div>`:''}</td><td>${oh?'Overhead':stageName(j)}</td><td class="n">${f(c.sale)}</td><td class="n pos">${f(c.received)}</td><td class="n">${f(c.receivable)}</td><td class="n neg">${f(c.paid)}</td><td class="n">${f(c.payable)}</td><td class="n">${fs(netCash)}</td></tr>`).join('')||empty(9,'No jobs match these filters.'))
      +(rows.length?`<tr class="tot stick"><td colspan="3">Total (${rows.length}) · ${cur}</td><td class="n">${f(T.sale)}</td><td class="n">${f(T.received)}</td><td class="n">${f(T.receivable)}</td><td class="n">${f(T.paid)}</td><td class="n">${f(T.payable)}</td><td class="n">${fs(r3(T.received-T.paid))}</td></tr>`:''),'data-paged="cash"')+pg.pager})();
  return `<p class="lead">Live CRM cash flow (${cur}): Sales, client receipts (received &amp; receivable), supplier payments (paid &amp; payable), and actual cash position directly from CRM records.</p>
  <div class="kpis"><div class="kpi"><span>Opening cash (${cur})</span>${can('cash')?`<form id="cashform"><input name="amount" inputmode="decimal" value="${esc(open??'')}" placeholder="Type amount" style="width:100%"><button class="small" style="margin-top:6px">Save</button></form>`:`<div class="big">${f(open)}</div>`}</div>
  <div class="kpi"><span>Sales (${cur})</span><div class="big">${f(T.sale)}</div><span>${saleCount} job(s)</span></div>
  <div class="kpi"><span>Received from clients (${cur})</span><div class="big pos">${f(T.received)}</div><span>Collected in CRM</span></div>
  <div class="kpi"><span>Receivable (${cur})</span><div class="big">${f(T.receivable)}</div><span${od>0?' class="neg"':''}>${od>0?`${f(od)} ${cur} overdue`:'Still to collect from clients'}</span></div>
  <div class="kpi"><span>Paid (${cur})</span><div class="big neg">${f(T.paid)}</div><span>Payments made in CRM</span></div>
  <div class="kpi"><span>Payable (${cur})</span><div class="big neg">${f(T.payable)}</div><span>${f(pend)} ${cur} requested, not paid</span></div>
  <div class="kpi net"><span>Net CRM cash (${cur})</span><div class="big">${f(actualCash)}</div><span>Projected after receivable − payable: ${f(projectedCash)} ${cur}</span></div></div>
  <div class="toolbar">${seg('cashTab',F.cashTab,[['jobs','Job cash flow'],['ledger','Cash movements']])}${seg('cashStat',F.cashStat,[['all','All jobs'],['open','Open jobs'],['closed','Closed']])}<div class="filter-group">${chanSelect()}${catSelect()}${periodSelect()}</div></div>`+body;
}

/* ---------- notices ---------- */
function vNotices(){
  const a=alerts();
  return `<p class="lead">${a.length} live notice${a.length===1?'':'s'} worked out from the clocks. Everyone sees them.</p>`
  +pagedTbl('notices',['Level','Type','Notice'],a,null,x=>`<tr><td>${chip(x.lvl==='red'?'Critical':'Warning',x.lvl==='red'?'crit':'amber')}</td><td>${esc(x.kind)}</td><td><a href="${esc(x.href)}">${esc(x.text)}</a></td></tr>`,'','No notices. Everything is on time.');
}

/* ---------- materials & suppliers ---------- */
let mQ='',matPlan=null,supOpen=null,cbOpen=null;
function matForm(m){m=m||{};return `<form class="card" id="matform" ${m._id?`data-id="${esc(m._id)}" data-open`:''}><div class="grid"><label>Material name<input name="name" required value="${esc(m.name||'')}"></label><label>Unit<input name="unit" value="${esc(m.unit||'')}" placeholder="pcs, m, kg"></label><label>Rate ex VAT (${CUR()})<input name="rate" inputmode="decimal" value="${esc(m.rate??'')}"></label><label>Category<select name="cat">${optList(CATS,m.cat)}</select></label></div><div class="act"><button>${m._id?'Save':'Add material'}</button>${m._id?`<button type="button" class="ghost" data-act="cancel">Cancel</button><button type="button" class="danger" data-act="delMat" data-id="${esc(m._id)}">Delete</button>`:''}</div></form>`}
function vMaterials(){
  const q=mQ.toLowerCase(),ms=list('materials').filter(m=>!q||(m.name+' '+m.cat).toLowerCase().includes(q)).sort((a,b)=>String(a.name).localeCompare(b.name)),W=can('master');
  return `<p class="lead">Material price list (${list('materials').length} items, rates ex VAT) and the products Sales can choose.</p>
  <div class="card"><b>Products &amp; items</b>${isAdmin()?' <a href="#admin" class="by">Edit in Admin</a>':''}<div class="bar" style="margin-bottom:2px">${catalog().map(p=>chip(`<b>${esc(p.name)}</b> (${esc(ITEM_CATS[p.cat]||'any category')})${p.items.length?': '+esc(p.items.map(x=>x.name).join(' / ')):''}`,p.cat==='fab'?'gold':'')).join(' ')}</div></div>
  ${W?`${matForm()}<div class="card"><b>Import your list</b><p class="note">Excel or CSV with a header row. Columns read: Name (or Material / Description), Unit, Rate (or Price, ex VAT), Category. A name already in the list is updated.</p><input type="file" id="matfile" accept=".xlsx,.xls,.csv">${matPlan?`<p><b>${matPlan.rows.length} materials read</b> (${matPlan.added} new, ${matPlan.rows.length-matPlan.added} updates). First: ${matPlan.rows.slice(0,3).map(r=>esc(`${r.name} · ${r.unit} · ${f(r.rate)}`)).join('; ')}</p><div class="bar"><button type="button" data-act="matApply">Import ${matPlan.rows.length}</button><button type="button" class="ghost" data-act="matCancel">Cancel</button></div>`:''}</div><div id="matedit"></div>`:''}
  <div class="bar"><input id="mq" placeholder="Search materials" value="${esc(mQ)}"></div>`
  +tbl(['Material','Category','Unit',[`Rate ex VAT (${CUR()})`,'n'],''],ms.map(m=>`<tr data-mrow="${esc((m.name+' '+m.cat).toLowerCase())}"><td>${esc(m.name)}</td><td>${esc(m.cat||'')}</td><td>${esc(m.unit||'')}</td><td class="n">${f(m.rate)}</td><td>${W?`<button type="button" class="small ghost" data-act="editMat" data-id="${esc(m._id)}">Edit</button>`:''}</td></tr>`).join('')||empty(5,'No materials yet. Add one above or import your Excel list.')).replace('<tbody>','<tbody id="mbody">');
}
function supForm(s){s=s||{};return `<form class="card" id="supform" data-open ${s._id?`data-id="${esc(s._id)}"`:''}><div class="grid"><label>Supplier name<input name="name" required value="${esc(s.name||'')}" ${s._id?'readonly':''}></label><label>Trade<input name="trade" value="${esc(s.trade||'')}"></label><label>Phone<input name="phone" value="${esc(s.phone||'')}"></label><label>Payment terms<input name="terms" value="${esc(s.terms||'')}"></label></div><div class="act"><button>${s._id?'Save':'Add supplier'}</button><button type="button" class="ghost" data-act="cancel">Cancel</button></div></form>`}
const NOSUP='(no supplier named)',supKey=c=>String(c.supplier||'').trim()||(typeOf(c)==='third'?NOSUP:''),jobStage=j=>isOverhead(j)?'Overhead':stageName(j);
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
    e.push({date:d,ord:0,text:c.desc,ref:rq>0.0005?`Requested ${f(rq)}, not paid`:'',booked:num(c.total),paid:0});
    for(const p of ps)e.push({date:p.date||dayOf(p.at),ord:1,text:'Payment: '+c.desc,ref:[p.requestId,p.method,p.ref].filter(Boolean).join(' · '),cb:[p.cashbookName,p.paidByName].filter(Boolean).join(' · '),booked:0,paid:num(p.amount)});
  }
  e.sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||a.ord-b.ord);
  let bal=0;return e.map(x=>{bal=r3(bal+x.booked-x.paid);return {...x,bal}});
}
function supDetail(r){
  const jobs=r.jobs.map(x=>{const sc=isOverhead(x.j)?null:scheduleState(x.j);return `<div class="ledger"><div class="lh">${jobLink(x.j.job)}<span>${esc(x.j.cust)}</span>${chip(jobStage(x.j),'blue')}${sc?chip(sc.label,sc.cls):''}<em>Booked ${f(x.booked)} ${CUR()} · Paid ${f(x.paid)} ${CUR()} · Balance <b>${f(x.payable)} ${CUR()}</b></em></div>
    <table><thead><tr><th>Date</th><th>Particulars</th><th>Request / ref</th><th>Cashbook / Paid by</th><th class="n">Cost booked (${CUR()})</th><th class="n">Paid (${CUR()})</th><th class="n">Balance (${CUR()})</th></tr></thead><tbody>${supLedger(x.lines).map(e=>`<tr><td>${dt(e.date)||'—'}</td><td>${esc(e.text)}</td><td>${esc(e.ref)}</td><td>${esc(e.cb||'')}</td><td class="n">${e.booked?f(e.booked):''}</td><td class="n">${e.paid?f(e.paid):''}</td><td class="n">${f(e.bal)}</td></tr>`).join('')}</tbody></table></div>`}).join('');
  const info=r.rec?[r.rec.phone,r.rec.terms].filter(Boolean).join(' · '):'';
  return `<div class="bar" style="margin-top:0">${info?`<span class="by">${esc(info)}</span>`:''}${can('master')&&r.rec?`<button type="button" class="small ghost" data-act="editSup" data-id="${esc(r.rec._id)}">Edit supplier</button>`:''}${can('export')&&r.jobs.length?`<button type="button" class="small ghost" data-act="xlsSup" data-name="${esc(r.name)}">Export this ledger</button>`:''}</div>${jobs||'<p class="note">No cost lines for this supplier yet.</p>'}`;
}
function supTable(){
  const sc=seesCost(),rows=supplierData(),n=sc?6:3;
  const body=(rows.map(r=>{const open=sc&&supOpen===r.name;return `<tr class="click" data-sup="${esc(r.name)}" aria-expanded="${open}"><td>${open?'▾':'▸'} <b>${esc(r.name)}</b></td><td>${esc(r.rec?.trade||'')}</td><td>${r.jobs.map(x=>chip(`${esc(x.j.job)} · ${jobStage(x.j)}`,'blue')).join(' ')||'<span class="by">No job</span>'}</td>${sc?`<td class="n">${f(r.booked)}</td><td class="n">${f(r.paid)}</td><td class="n">${f(r.payable)}</td>`:''}</tr>${open?`<tr class="detail"><td colspan="${n}"><div class="dwrap">${supDetail(r)}</div></td></tr>`:''}`}).join('')||empty(n,'No suppliers match.'))
    +(sc&&rows.length?`<tr class="tot stick"><td colspan="3">Total (${CUR()})</td><td class="n">${f(sum(rows,r=>r.booked))}</td><td class="n">${f(sum(rows,r=>r.paid))}</td><td class="n">${f(sum(rows,r=>r.payable))}</td></tr>`:'');
  return tbl(['Supplier','Trade','Jobs and stage',...(sc?[[`Booked (${CUR()})`,'n'],[`Paid (${CUR()})`,'n'],[`Payable (${CUR()})`,'n']]:[])],body);
}
function vSuppliers(){
  const sc=seesCost();
  return `<p class="lead">Each supplier, the jobs they are on, the job stage and what is owed. Select a supplier to open the ledger for each job.</p>
  <div class="toolbar">${seg('sup',F.sup,[['running','Running jobs'],['all','All jobs']])}${searchBox('suppliers','Search supplier, job, stage')}</div><div id="supedit"></div><div id="qbody">${supTable()}</div>${sc?`<p class="note">Material and other costs with no supplier named are not listed here. Third-party work with no supplier named is grouped under “${NOSUP}”.</p>`:''}`;
}

/* ---------- cashbook ledger master ---------- */
const canCb=()=>role()==='accounts'||isAdmin();
function cbForm(cb){
  cb=cb||{};
  return `<form class="card" id="cbform" data-open ${cb._id?`data-id="${esc(cb._id)}"`:''}>${cbPeopleDatalist()}<div class="grid">
    <label>Cashbook name<input name="name" required value="${esc(cb.name||'')}" placeholder="e.g. Main petty cash, Bank account"></label>
    <label>Type<select name="type">${optList(CB_TYPES,cb.type||'Cash')}</select></label>
    <label>Holder / Custodian (default Received/Paid by)<input name="holder" list="cb-people" value="${esc(cb.holder||'')}" placeholder="Person name" autocomplete="off"></label>
    <label>Opening balance (${CUR()})<input name="opening" inputmode="decimal" value="${esc(cb.opening??0)}"></label>
    <label style="grid-column:1/-1">Notes<input name="notes" value="${esc(cb.notes||'')}"></label>
  </div><div class="act"><button>${cb._id?'Save cashbook':'Add cashbook ledger'}</button><button type="button" class="ghost" data-act="cancel">Cancel</button>${cb._id&&isAdmin()?`<button type="button" class="danger" data-act="delCb" data-id="${esc(cb._id)}">Delete</button>`:''}</div></form>`;
}
function cbDetail(cb,L){
  const body=L.rows.map(r=>`<tr><td>${dt(r.date)||'—'}</td><td>${jobLink(r.job)}</td><td>${chip(r.kind,r.inAmt?'ok':'blue')}</td><td>${esc(r.desc)}</td><td>${esc(r.by)}</td><td class="n">${r.inAmt?f(r.inAmt):''}</td><td class="n">${r.outAmt?f(r.outAmt):''}</td><td class="n">${fs(r.bal)}</td></tr>`).join('')||empty(8,'No receipts or payments recorded in this cashbook yet.');
  return `<div class="ledger"><div class="lh"><b>${esc(cb.name)}</b>${chip(esc(cb.type||'Cash'),'blue')}${cb.holder?`<span class="by">Holder: ${esc(cb.holder)}</span>`:''}<em>Opening ${f(L.opening)} ${CUR()} · In ${f(L.totalIn)} ${CUR()} · Out ${f(L.totalOut)} ${CUR()} · Balance <b>${f(L.balance)} ${CUR()}</b></em></div>
    <table><thead><tr><th>Date</th><th>Job</th><th>Type</th><th>Particulars</th><th>Received / Paid By</th><th class="n">In (${CUR()})</th><th class="n">Out (${CUR()})</th><th class="n">Balance (${CUR()})</th></tr></thead><tbody>${body}</tbody></table></div>${cb.notes?`<p class="note">${esc(cb.notes)}</p>`:''}`;
}
function cbTable(){
  const cbs=cashbookList().map(cb=>({cb,L:cashbookLedger(cb)})),W=canCb();
  const body=(cbs.map(({cb,L})=>{const open=cbOpen===cb._id;return `<tr class="click" data-cb="${esc(cb._id)}" aria-expanded="${open}"><td>${open?'▾':'▸'} <b>${esc(cb.name)}</b>${cb.notes?`<div class="by">${esc(cb.notes)}</div>`:''}</td><td>${chip(esc(cb.type||'Cash'),'blue')}</td><td>${esc(cb.holder||'—')}</td><td class="n">${f(L.opening)}</td><td class="n pos">${f(L.totalIn)}</td><td class="n neg">${f(L.totalOut)}</td><td class="n"><b>${fs(L.balance)}</b></td><td>${W?`<button type="button" class="small ghost" data-act="editCb" data-id="${esc(cb._id)}">Edit</button>`:''}</td></tr>${open?`<tr class="detail"><td colspan="8"><div class="dwrap">${cbDetail(cb,L)}</div></td></tr>`:''}`}).join('')||empty(8,'No cashbook ledgers yet. Click + New Cashbook Ledger to create one.'))
    +(cbs.length?`<tr class="tot stick"><td colspan="3">Total (${cbs.length}) · ${CUR()}</td><td class="n">${f(sum(cbs,x=>x.L.opening))}</td><td class="n">${f(sum(cbs,x=>x.L.totalIn))}</td><td class="n">${f(sum(cbs,x=>x.L.totalOut))}</td><td class="n">${fs(sum(cbs,x=>x.L.balance))}</td><td></td></tr>`:'');
  return tbl(['Cashbook Ledger','Type','Holder',[`Opening (${CUR()})`,'n'],[`Total In (${CUR()})`,'n'],[`Total Out (${CUR()})`,'n'],[`Balance (${CUR()})`,'n'],''],body);
}
function vCashbooks(){
  if(!canCb())return '<p class="lead">Not available for your role.</p>';
  return `<p class="lead">Cashboxes, bank accounts, and petty cash ledgers. Click a ledger to inspect inflows, outflows, and who received or paid.</p><div id="cbedit"></div>${cbTable()}`;
}

/* ---------- admin: products & items opening list ---------- */
let catDraft=null,catBase='';
function catalogEditor(){
  // An unedited draft follows the saved list (which may arrive after the first draw, or change on another device).
  if(!catDraft||JSON.stringify(catDraft)===catBase){catBase=JSON.stringify(catalog());catDraft=JSON.parse(catBase)}
  const sel=(v,attrs,blank)=>`<select ${attrs}>${blank}${opts(ITEM_CATS,v)}</select>`;
  const at=(pi,ii,fl)=>`data-cat-p="${pi}"${ii===null?'':` data-cat-i="${ii}"`} data-cat-f="${fl}"`;
  return `<form class="card" id="catform"><p class="note">The category of a product is pre-selected on each sale line; the line can still change it. 3rd Party and Services Outsource lines take a supplier. Items are suggestions: Sales can always type any item. Separate sizes / options with commas.</p>
  ${catDraft.map((p,pi)=>`<div class="cat-prod"><div class="grid"><label>Product<input ${at(pi,null,'name')} required value="${esc(p.name)}"></label><label>Category${sel(p.cat,at(pi,null,'cat'),'<option value="">Any: choose on each line</option>')}</label>
    <div class="act" style="align-self:end"><button type="button" class="small danger" data-act="catDelP" data-p="${pi}">Delete product</button></div></div>
    ${tbl(['Item','Category','Sizes / options',''],p.items.map((x,ii)=>`<tr><td><input ${at(pi,ii,'name')} value="${esc(x.name)}" aria-label="Item"></td><td>${sel(x.cat||'',at(pi,ii,'cat'),'<option value="">Same as product</option>')}</td><td><input ${at(pi,ii,'sizes')} value="${esc((x.sizes||[]).join(', '))}" aria-label="Sizes" placeholder="optional"></td><td><button type="button" class="small ghost" data-act="catDelI" data-p="${pi}" data-i="${ii}">Remove</button></td></tr>`).join('')||empty(4,'No items yet: Sales types the item.'),'data-nosort')}
    <div class="act"><button type="button" class="small ghost" data-act="catAddI" data-p="${pi}">+ Add item</button></div></div>`).join('')}
  <div class="act"><button type="button" class="small ghost" data-act="catAddP">+ Add product</button><button>Save products &amp; items</button><button type="button" class="ghost" data-act="catReset">Discard changes</button></div></form>`;
}

/* ---------- admin ---------- */
function vAdmin(){
  if(!isAdmin())return '<p class="lead">Admin only.</p>';
  const ids=[...new Set([...Object.keys(S.members),...Object.keys(S.roles)])],log=list('log').sort((a,b)=>String(b.at).localeCompare(String(a.at))).slice(0,60);
  return '<h2>Team and roles</h2><p class="note">To add a person: open Users (in the sidebar footer), create their sign-in and choose a role.</p>'
  +tbl(['Person','First opened','Role'],ids.map(id=>`<tr><td>${id===myId?esc(myName||'You')+' (you)':nm(id)}</td><td>${dtm(S.members[id]?.firstAt)}</td><td>${id===myId&&isOwner?'Admin (owner)':`<select data-role="${esc(id)}" aria-label="Role"><option value="">No access</option>${opts(ROLES,S.roles[id]?.role)}</select>`}</td></tr>`).join('')||empty(3,'Nobody has opened the app yet.'))
  +`<h2>Products &amp; items</h2>${catalogEditor()}`
  +`<h2>Settings</h2>${S.settings.fabDays===undefined?'<div class="alert amber">Standard days are placeholders until you save your own figures.</div>':''}
  <form class="card" id="setform"><b>Job time limits (hours)</b><div class="grid" style="margin:8px 0 14px">${Object.entries(SLA_STEPS).map(([k,s])=>`<label>${s.name}, after ${s.from}<input name="${s.key}" inputmode="decimal" required value="${slaHours(k)}"></label>`).join('')}</div><div class="grid"><label>Standard fabrication days<input name="fabDays" inputmode="numeric" required value="${setting('fabDays')}"></label><label>Standard painting days<input name="paintDays" inputmode="numeric" required value="${setting('paintDays')}"></label><label>Standard delivery days from start<input name="deliverDays" inputmode="numeric" required value="${setting('deliverDays')}"></label><label>Countdown starts at<select name="countStart">${opts({first:'First payment on the element',all:'All lines of the element paid'},setting('countStart'))}</select></label><label>Sales can see cost and GP<select name="salesSeesCost">${opts({'':'No',1:'Yes'},setting('salesSeesCost')?'1':'')}</select></label><label>Currency<input name="currency" value="${esc(CUR())}"></label><label>VAT %<input name="vatPct" inputmode="decimal" required value="${esc(setting('vatPct'))}"></label></div><div class="act"><button>Save settings</button></div></form>
  ${canWrite?refreshHtml():''}<h2>Activity log</h2>`+tbl(['When','Who','Action','Detail'],log.map(l=>`<tr><td>${dtm(l.at)}</td><td>${byWho(l)}</td><td>${esc(l.action)}</td><td>${esc(l.detail)}</td></tr>`).join('')||empty(4,'Nothing logged yet.'))+(canWrite?backupHtml():'');
}

/* ---------- drawing viewer & CRM Log ---------- */
function renderDrawingModal(jobId){
  const j=S.jobs[jobId];if(!j)return '';
  const drs=j.drawings||[];
  const card=f0=>{
    const u=drawingUrl(jobId,f0.id),isImg=/\.(png|jpe?g|webp|gif)$/i.test(f0.name),isPdf=/\.pdf$/i.test(f0.name);
    return `<div class="draw-card"><div class="draw-card-head"><div>${chip(DRAWING_KINDS[drawKind(f0)],drawKind(f0)==='site'?'blue':'gold')} <b>${esc(f0.name)}</b></div><a href="${u}" download="${esc(f0.name)}"><button type="button" class="small ghost">Download</button></a></div>
    <div class="draw-preview">${isImg?`<img src="${u}" alt="${esc(f0.name)}">`:isPdf?`<iframe src="${u}" title="${esc(f0.name)}"></iframe>`:`<div style="text-align:center;padding:18px"><div class="by" style="margin-bottom:8px">CAD / Binary file (${f0.size?Math.ceil(f0.size/1024)+' KB':'—'})</div><a href="${u}" download="${esc(f0.name)}"><button type="button" class="small">Download ${esc(f0.name)}</button></a></div>`}</div></div>`;
  };
  return `<div class="modal-back" id="draw-modal-back" role="dialog" aria-modal="true" aria-label="Drawings for Job ${esc(j.job)}"><div class="modal-card"><div class="modal-head"><div><b>Job ${esc(j.job)} · ${esc(j.cust)}</b> <span class="by">Drawings (${drs.length})</span></div><button type="button" class="small ghost" data-act="closeModal">Close</button></div><div class="modal-body">${drs.length?`<div class="draw-grid">${drs.map(card).join('')}</div>`:'<p class="note">No drawings uploaded for this job yet.</p>'}</div></div></div>`;
}
function crmRows(){
  return saleJobs().filter(j=>(F.crmStat==='all'||(F.crmStat==='closed'?j.closed:!j.closed))&&(!F.from&&!F.to||inRange(startDate(j)))&&matchCC(j))
    .filter(j=>hit(Q.crmlog,j.job,j.cust,j.loc,j.desc,categoryOf(j),channelLabel(j),scheduleState(j).label))
    .sort((a,b)=>String(startDate(b)||'').localeCompare(String(startDate(a)||'')));
}
// Where the job's material stands, for the timeline.
function matState(j){
  const reqAt=jobMaterialReqAt(j);
  return j.fabDoneAt||j.deliveredAt?['In','ok']:(ix().paysByJob[j.job]||[]).length?['Paid','ok']:reqAt?['Payment requested '+dt(reqAt),'amber']:j.materialOrderedAt?['Ordered '+dt(j.materialOrderedAt),'amber']:['Not ordered',costingState(j).done?'red':''];
}
const crmKeys=j=>{const d=deliveryState(j),fb=fabDaysInfo(j);return [`${j.job} · ${j.cust||''}`,startDate(j)||null,j.costingDoneAt?dayOf(j.costingDoneAt):null,d.planned||null,d.done||null,matState(j)[0],fb.start?fb.elapsed:null,scheduleState(j).label,stageName(j)]};
function crmTable(){
  const pg=pageSlice('crm',crmRows(),crmKeys);
  const rows=pg.rows.map(j=>{
    const d=deliveryState(j),cs=costingState(j),fb=fabDaysInfo(j);
    const matCell=chip(...matState(j));
    return `<tr class="click" data-job="${esc(j.job)}"><td><b>${esc(j.job)}</b> · ${esc(j.cust)}<div class="by">${esc(categoryOf(j))} · ${esc(channelLabel(j))}</div></td><td>${dt(startDate(j))||'—'}</td><td>${j.costingDoneAt?dt(j.costingDoneAt):chip(cs.label,cs.level>=2?'red':'amber')}</td><td>${d.planned?dt(d.planned)+`<div class="by">${d.from}</div>`:'—'}</td><td>${d.done?dt(d.done):'—'}</td><td>${matCell}</td><td><span class="${fb.over?'neg':''}"><b>${esc(fb.label)}</b></span>${fb.start?`<div class="by">from ${dt(fb.start)}</div>`:''}</td><td>${schedChip(j)}</td><td style="min-width:200px"><b>${stageName(j)}</b>${j.implRemarks||j.progress?`<div class="by">${esc(j.implRemarks||j.progress)}</div>`:''}</td></tr>`;
  }).join('')||empty(9,'No jobs match these filters.');
  return tbl(['Job # &amp; Name','Job Date','Costed Date','Delivery Date','Actual Delivery','Material','Fabrication Days','Schedule Status','Stage &amp; remarks'],rows,'data-paged="crm"')+pg.pager;
}
function vCrmLog(){
  return `<p class="lead">End-to-end job timeline tracking job date, costing, material, fabrication days, delivery, schedule status and stage.</p>
  <div class="toolbar">${seg('crmStat',F.crmStat,[['open','Open'],['closed','Closed'],['all','All']])}<div class="filter-group">${chanSelect()}${catSelect()}${periodSelect()}${searchBox('crmlog','Search job, customer, status')}</div></div><div id="qbody">${crmTable()}</div>`;
}
/* ---------- costing form: a mirror of the sale form ----------
   One card per sale line (same product, category, item, details, supplier, qty); type the cost on it, and add
   material lines under it. Every priced card is saved as an ordinary cost line, so requests, payments and GP
   work as before. A cost line remembers its card in saleLine / spec. */
let costCards=[];
const saleLineKey=(it,i)=>it.lid||'i'+i;
const COST_CAT={fab:'Other',thirdparty:'Outsourced fabrication',svc_in:'Labour / installation',svc_out:'Outsourced fabrication'};
// A line whose saved amount is not qty × rate (from the cost sheet) shows the rate that gives its amount. All before VAT.
const shownRate=c=>{const q=num(c.qty)||1;return Math.abs(q*num(c.rate)-num(c.ex))<0.0005?c.rate:+(num(c.ex)/q).toFixed(6)};
function cardFromLine(c){
  const s=c.spec||{};
  return {key:c.saleLine,costId:c._id,sub:!!c.subLine,product:s.product||'',category:c.itemCat||'',itemName:c.subLine?c.desc:s.itemName??c.desc,variation:s.variation||'',customSpec:s.customSpec||'',
    matCat:c.cat||'',unit:c.unit||'',supplier:c.supplier||'',newSupplier:false,qty:c.qty??1,rate:shownRate(c),amount:c.ex??'',vat:shownVat(c),note:c.remark||''};
}
function buildCostCards(j){
  const saved=linesOf(j.job).filter(c=>c.saleLine&&!c.extra),cards=[],used=new Set();
  const take=(key,sold)=>{
    const mine=saved.filter(c=>c.saleLine===key),main=mine.find(c=>!c.subLine);
    mine.forEach(c=>used.add(c._id));
    if(main)cards.push({...cardFromLine(main),sold});
    else if(sold)cards.push({key,costId:null,sub:false,product:sold.product,category:sold.category,itemName:sold.itemName,variation:sold.variation,customSpec:sold.customSpec,supplier:sold.supplier,newSupplier:false,qty:sold.qty,rate:'',amount:'',vat:'',note:'',sold});
    for(const c of mine.filter(c=>c.subLine))cards.push(cardFromLine(c));
  };
  (j.items||[]).forEach((raw,i)=>take(saleLineKey(raw,i),unpackItem(raw)));
  for(const c of saved)if(!used.has(c._id))take(c.saleLine,null);
  return cards;
}
const blankMaterial=key=>({key,costId:null,sub:true,product:'',category:'',itemName:'',variation:'',customSpec:'',matCat:CATS[0],unit:'',supplier:'',newSupplier:false,qty:1,rate:'',amount:'',vat:'',note:''});
// Cost before VAT on a card, or null when nothing is typed.
const cardEx=c=>{const a=dec(c.amount);if(a!==null)return r3(a);const r=dec(c.rate);return r===null?null:r3((dec(c.qty)??1)*r)};
function costCardHtml(c,i,no){
  const needSup=c.sub||SUPPLIER_CATS.includes(c.category),names=supplierNames();
  if(c.supplier&&!c.newSupplier&&!names.includes(c.supplier))names.push(c.supplier);
  const input=(f1,label,extra='')=>`<label>${label}<input data-cc="${i}" data-ccf="${f1}" value="${esc(c[f1]??'')}" ${extra}></label>`;
  const sup=needSup?`<label>Supplier<select data-ccsup="${i}"><option value="">${c.sub?'No supplier':'Choose supplier…'}</option>${optList(names.sort((a,b)=>a.localeCompare(b)),c.newSupplier?'':c.supplier)}<option value="__new" ${c.newSupplier?'selected':''}>+ New supplier…</option></select></label>${c.newSupplier?input('supplier','New supplier name','placeholder="Supplier name"'):''}`:'';
  const money=input('qty','Qty','inputmode="decimal"')+(c.sub?input('unit','Unit','placeholder="pcs, m, kg"'):'')+input('rate',`Cost rate ex VAT (${CUR()})`,'inputmode="decimal" placeholder="0"')+input('amount',`Cost amount ex VAT (${CUR()})`,'inputmode="decimal" placeholder="Auto"')+input('vat',`VAT (${CUR()})`,`inputmode="decimal" placeholder="blank = ${f(setting('vatPct'))}%"`)+input('note','Note','placeholder="Optional note"');
  const sold=c.sold&&num(c.sold.amount)?` <span class="by">Sold for ${f(c.sold.amount)} ${CUR()}</span>`:'';
  const head=`<div class="prod-item-head"><div class="prod-item-title"><span>${c.sub?'Material':`Item #${no}`}</span>${!c.sub&&c.product?chip(esc(c.product),c.category==='fab'?'gold':'blue'):''}${c.costId?chip('Saved','ok'):''}${sold}</div>
    <div class="btn-row">${c.sub?'':`<button type="button" class="small ghost" data-act="ccAddMat" data-i="${i}">+ Material under this</button>`}${c.costId?'':`<button type="button" class="small danger" data-act="ccRemove" data-i="${i}">Remove</button>`}</div></div>`;
  if(c.sub)return `<div class="prod-item sub-item">${head}<div class="grid">${input('itemName','Material name','list="matl" autocomplete="off" placeholder="Type or pick from list"')}<label>Material category<select data-ccmatcat="${i}">${optList(CATS,c.matCat)}</select></label>${sup}${money}</div></div>`;
  return `<div class="prod-item">${head}<div class="grid"><label>Category<select data-cccat="${i}"><option value="">Choose category…</option>${opts(ITEM_CATS,c.category)}</select></label>${input('itemName','Item','placeholder="Item"')}${sup}</div>
    ${c.variation?`<div class="vchips">${chip(esc(c.variation),'gold')}</div>`:''}
    <div class="grid"><label style="grid-column:span 2">Details / specification<input data-cc="${i}" data-ccf="customSpec" value="${esc(c.customSpec||'')}"></label>${money}</div></div>`;
}
function costCardsHtml(){
  let no=0;
  return costCards.map((c,i)=>costCardHtml(c,i,c.sub?0:++no)).join('')||'<p class="note">No lines yet. Add a product above.</p>';
}
function costTotalsHtml(){
  const j=S.jobs[arg],other=sum(linesOf(arg).filter(l=>!costCards.some(c=>c.costId===l._id)),l=>l.ex),form=sum(costCards,c=>cardEx(c)??num(c.costId&&S.costs[c.costId]?.ex)),total=r3(other+form);
  return `<div><b>Cost ex VAT: ${f(total)} ${CUR()}</b>${other?` <span class="by">(including ${f(other)} from other cost lines)</span>`:''}${j&&!isOverhead(j)?` · Sale ex VAT ${f(exVat(j.sale))} · GP <b>${fs(r3(exVat(j.sale)-total))}</b>`:''}</div>`;
}
function costingForm(j){
  costCards=buildCostCards(j);
  const mats=list('materials').map(m=>`<option value="${esc(m.name)}">`).join('');
  return `<form class="card" id="costform" data-open><h3 style="margin-top:0">Costing form</h3><datalist id="matl">${mats}</datalist>
  <p class="note">The same lines as the sale. Type what each one costs us before VAT, or add its materials under it. Lines left without a cost are skipped.</p>
  <div class="prod-add">${catalog().map(p=>`<button type="button" class="small ghost" data-act="ccAddItem" data-prod="${esc(p.name)}">+ ${esc(p.name)}</button>`).join(' ')}</div>
  <div id="cost-cards">${costCardsHtml()}</div><div class="items-summary" id="cost-totals">${costTotalsHtml()}</div>
  <div class="act"><button>Save costing</button><button type="button" class="ghost" data-act="cancel">Cancel</button></div></form>`;
}
function refreshCostCards(){
  const F1=$('#costform');if(!F1)return;
  F1.dataset.dirty='1';$('#cost-cards').innerHTML=costCardsHtml();$('#cost-totals').innerHTML=costTotalsHtml();
}
async function saveCosting(F1){
  if(!can('cost'))return;const job=S.jobs[arg];if(!job||job.closed)return;
  if(costLocked(job))return toast('Cost sheet is locked. Use Re-cost first.');
  const todo=[];
  for(const c of costCards){
    const old=c.costId?S.costs[c.costId]:null,ex=cardEx(c),name=String(c.itemName||'').trim(),label=name||c.product||'Material';
    if(ex===null){if(old)return toast(`Type the cost for "${label}"`);continue}
    const qty=dec(c.qty)??1,sup=String(c.supplier||'').trim();
    if(qty<=0||ex<0)return toast(`"${label}": quantity and cost must be positive numbers`);
    const vat=vatOn(ex,c.vat);if(vat===null)return toast(`"${label}": VAT must be 0 or more, or left blank`);
    const total=r3(ex+vat);
    if(!c.sub&&!ITEM_CATS[c.category])return toast(`Choose a category for "${label}"`);
    if(c.sub&&!name)return toast('Type the material name');
    if(c.newSupplier&&!sup)return toast(`Type the new supplier name for "${label}"`);
    const needSup=SUPPLIER_CATS.includes(c.category);
    if(!c.sub&&needSup&&!sup)return toast(`Choose the supplier for "${label}"`);
    if(old){const floor=r3(costPaid(c.costId)+openReq(c.costId));if(total<floor-0.0005)return toast(`"${label}" cannot go below ${f(floor)}: already paid or requested`)}
    const typed=dec(c.rate),rate=typed!==null&&Math.abs(r3(qty*typed)-ex)<0.0005?typed:+(ex/qty).toFixed(6);
    const desc=c.sub?name:[name||c.product,c.variation,String(c.customSpec||'').trim()].filter(Boolean).join(' · ');
    todo.push({c,old,line:{job:arg,saleLine:c.key,subLine:c.sub,itemCat:c.sub?'':c.category,spec:c.sub?null:{product:c.product,itemName:name,variation:c.variation||'',customSpec:String(c.customSpec||'').trim()},
      type:!c.sub&&needSup?'third':'material',desc,cat:c.sub?c.matCat:old?.cat||COST_CAT[c.category],element:old?.element||((c.sub?costCards.find(x=>!x.sub&&x.key===c.key)?.category:c.category)==='fab'?'fab':'other'),
      supplier:c.sub||needSup?sup:'',materialId:old?.materialId||null,qty,unit:c.sub?String(c.unit||'').trim():'',rate,ex,vat,total,payBy:old?.payBy||null,remark:String(c.note||'').trim()}});
  }
  const changed=todo.filter(({old,line})=>!old||['desc','supplier','qty','unit','ex','total','remark','cat','itemCat'].some(k=>String(old[k]??'')!==String(line[k]??'')));
  if(!changed.length)return toast(todo.length?'Nothing changed':'Type a cost on at least one line');
  const btn=F1.querySelector('button:not([type=button])');btn.disabled=true;
  const known=new Map(supplierNames().map(n=>[n.toLowerCase(),n]));
  if(job.job!=='GEN'&&!job.bookedAt&&!job.costingDoneAt&&!job.recostAt&&!job.costingPending&&!linesOf(arg).length)await put('jobs/'+arg,{costingPending:true},true);
  for(const {c,old,line} of changed){
    if(line.supplier){const k=line.supplier.toLowerCase();
      if(known.has(k))line.supplier=known.get(k);else if(await put('suppliers/'+uid('sup-'),{name:line.supplier,trade:'',phone:'',terms:'',...stamp()}))known.set(k,line.supplier);else{btn.disabled=false;return}}
    if(c.sub){const m=list('materials').find(m=>m.name.toLowerCase()===line.desc.toLowerCase());
      if(m)line.materialId=m._id;else{line.materialId=uid('M-');if(!await put('materials/'+line.materialId,{name:line.desc,unit:line.unit,rate:line.rate,cat:line.cat,...stamp()})){btn.disabled=false;return}IX=null}}
    const id=c.costId||uid(arg+'-n');
    if(!await put('costs/'+id,{...strip(old),...line,...stamp()})){btn.disabled=false;return}
    c.costId=id;
    if(old&&num(old.total)!==line.total)await logIt('Cost line changed',`Job ${arg} · ${line.desc}: ${f(old.total)} → ${f(line.total)}`);
  }
  toast(`${changed.length} cost line${changed.length===1?'':'s'} saved`);F1.remove();done();
}

/* ---------- extra material ---------- */
let extraJob='',extraNote='',extraCostFor='';
// An extra's cost: typed before VAT like every other cost line.
const extraCostFields=()=>`<label>Cost ex VAT (${CUR()})<input name="amount" inputmode="decimal" placeholder="Leave blank if not known"></label><label>VAT (${CUR()})<input name="vat" inputmode="decimal" placeholder="blank = ${f(setting('vatPct'))}%, 0 for none"></label>`;
const askPayButton=()=>can('request')?'<button type="button" class="gold" data-act="saveAndAsk">Save &amp; send payment request</button>':'';
const supplierFields=attr=>`<label ${attr}>Supplier (if applicable)<select name="supplier"><option value="">No supplier</option>${optList(supplierNames())}<option value="__new">+ New supplier…</option></select></label><label data-newsup hidden>New supplier name<input name="sup_name"></label>`;
const extrasSorted=()=>list('extras').slice().sort((a,b)=>String(b.at||'').localeCompare(String(a.at||'')));
function extraForm(){
  const js=activeJobs().filter(j=>!isOverhead(j)),mats=list('materials').map(m=>`<option value="${esc(m.name)}">`).join('');
  return `<form class="card" id="exform"><datalist id="exmatl">${mats}</datalist><div class="grid">
  <label>Job<select name="job" required><option value="">Choose job…</option><option value="GEN" ${extraJob==='GEN'?'selected':''}>General Cost (not for one job)</option>${js.map(j=>`<option value="${esc(j.job)}" ${j.job===extraJob?'selected':''}>${esc(j.job)} · ${esc(j.cust)}</option>`).join('')}</select></label>
  <label>Type<select name="kind">${opts(EXTRA_KINDS,'material')}</select></label>
  <label style="grid-column:span 2">What is needed<input name="desc" list="exmatl" autocomplete="off" value="${esc(extraNote)}" placeholder="e.g. aluminium box, delivery to site, fixing charges"></label>
  <label>Qty<input name="qty" inputmode="decimal" value="1"></label>
  <label>Unit<input name="unit" placeholder="pcs, m, trip"></label>
  <label>Note<input name="note" placeholder="Optional"></label></div>
  <label class="check"><input type="checkbox" name="addCost" checked> Add to cost (job's Extra Cost)</label>
  <div class="grid" data-costonly>${extraCostFields()}${supplierFields('')}</div>
  <div class="act"><button>Save</button>${askPayButton()}<span class="note">Always kept in the log and sent as a notice. No supplier means a direct payment. The customer is not charged.</span></div></form>`;
}
function extraCostForm(){
  const x=S.extras[extraCostFor];if(!x||x.costId||!can('extra'))return '';
  return `<form class="card" id="xcform" data-id="${esc(extraCostFor)}"><h3 style="margin-top:0">Add to cost: ${esc(x.desc)} × ${f(x.qty)} ${esc(x.unit||'')} · ${x.job==='GEN'?'General':'Job '+esc(x.job)}</h3>
  <div class="grid">${extraCostFields()}${supplierFields('')}</div>
  <div class="act"><button>Add to cost</button>${askPayButton()}<button type="button" class="ghost" data-act="xcCancel">Cancel</button></div></form>`;
}
function vExtra(){
  const sc=seesCost(),xs=extrasSorted();
  return `<p class="lead">Material, delivery or fixing charges needed after the sale. Each one is kept here with the date and time; add it to the job's cost now or later.</p>
  ${can('extra')?extraForm():''}
  <h2 id="exlog">Extra material log (${xs.length})</h2>${extraCostForm()}`
  +pagedTbl('extras',['Date &amp; time','Job','Description',['Qty','n'],sc?[`Cost incl VAT (${CUR()})`,'n']:'Cost','Entered by','Note'],xs,null,
    x=>{const c=S.costs[x.costId],j=S.jobs[x.job];
      const cost=!x.costId?(can('extra')&&(x.job==='GEN'||j&&!j.closed)?`<button type="button" class="small" data-act="xcOpen" data-id="${esc(x._id)}">Add to cost</button>`:chip('Not in cost'))
        :!sc?chip('Added','ok'):!c?chip('Removed'):num(c.total)===0?chip('Price needed','amber'):f(c.total)+(c.supplier?`<div class="by">${esc(c.supplier)}</div>`:'');
      return `<tr data-extra="${esc(x._id)}"><td>${dtm(x.at)}</td><td>${x.job==='GEN'?'General':jobLink(x.job)}<div class="by">${esc(j?.cust||'')}</div></td><td>${esc(x.desc)}<div class="by">${EXTRA_KINDS[x.kind]||'Extra'}</div></td><td class="n">${f(x.qty)} ${esc(x.unit||'')}</td><td class="n">${cost}</td><td>${nm(x.byId,x.byName)}</td><td>${esc(x.note||'')}</td></tr>`},
    '','Nothing added yet.');
}
