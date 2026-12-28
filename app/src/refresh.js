/* ---------- Customer Cost Sheet ---------- */
// Reads the workbook (SheetJS, cellStyles + cellDates) into CRM records: one tab per job.
const SP=(()=>{
const SKIP=new Set(['Summary','Repair Job','Petty Cash','Completed Jobs','Pending Payments','Isssues','Issues','Refund']);
const LOC=['Baushar','Al Mauj','Wattayah','Jabal al sifah','Mawalleh','Ghoubrah','al Ansab','Barka','Qurum'];
const isNum=v=>typeof v==='number'&&isFinite(v);
const iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
function category(d,carry){const s=d.toLowerCase();
  if(s.includes('commession')||s.includes('commission'))return 'Commission';
  if(carry||/\d+\s*%/.test(s)||s.startsWith('after')||s.startsWith('advance'))return 'Outsourced fabrication';
  if(/transport|delivery|crane/.test(s))return 'Transport / crane';
  if(/food|petrol|fuel/.test(s))return 'Food and fuel';
  if(/powder|paint|colou?r/.test(s))return 'Powder coating / painting';
  if(/\bfabric\b/.test(s))return 'Fabric / shade cloth';
  if(s.includes('alumin'))return 'Aluminium';
  if(/ceiling|gypsum/.test(s))return 'Ceiling / gypsum';
  if(s.includes('glass'))return 'Glass';
  if(/polycarbonate|sandwh?ich|profile sheet|panel/.test(s))return 'Sheets and panels';
  if(/iron|\bms\b|box|angle|\d+x\d+/.test(s))return 'Iron / MS';
  if(/civil|foundation|tiles/.test(s))return 'Civil work';
  if(/wpc|deck/.test(s))return 'Decking';
  if(s.includes('light'))return 'Electrical';
  if(/door|cab|motor/.test(s))return 'Fittings and accessories';
  if(/install|labour|salary/.test(s))return 'Labour / installation';
  if(/fabricat|mashrabiya|pergola|gate|order/.test(s))return 'Outsourced fabrication';
  return 'Other'}
function parse(XLSX,wb,supplierList){
  const jobs={},stages={},costs={},paid={},warn=[];
  for(const name of wb.SheetNames){
    if(SKIP.has(name))continue;
    const ws=wb.Sheets[name];if(!ws||!ws['!ref'])continue;
    const cell=(r,c)=>ws[XLSX.utils.encode_cell({r:r-1,c:c-1})];
    const V=(r,c)=>{const x=cell(r,c);return x?x.v:undefined};
    const has=v=>v!==undefined&&v!==null&&v!=='';
    const N=(r,c)=>{const v=V(r,c);return isNum(v)?v:null};
    const D=(r,c)=>{const v=V(r,c);return v instanceof Date&&!isNaN(v)?iso(v):null};
    const fk=(r,c)=>{const x=cell(r,c),s=x&&x.s;if(!s||!s.patternType||s.patternType==='none')return '';const g=s.fgColor||{};
      if(g.theme===7)return 'orange';if(g.theme===undefined&&g.rgb&&/^(FF)?FFC000$/i.test(g.rgb))return 'orange';if(g.theme===8)return 'lightblue';return 'other'};
    const t=name.trim(),m=t.match(/\b(\d{4})\b/);const job=m?m[1]:t.split(/\s+/)[0];
    const nm=t.replace(/\b\d{4}\b/g,'').replace(/\s+/g,' ').trim();
    let loc=LOC.find(l=>nm.toLowerCase().includes(l.toLowerCase()))||'';
    let cust=loc?nm.replace(loc,'').replace(/\s+/g,' ').trim():nm;
    if(!m)cust=job;  // a tab without a job number goes by its first word
    const c2=String(V(2,3)??'').match(/OMR\s*([\d,]+\.?\d*)/);
    if(!c2){warn.push(`Tab "${name}" skipped: no "OMR <value>" in C2`);continue}
    const sale=Number(c2[1].replace(/,/g,''));
    const range=XLSX.utils.decode_range(ws['!ref']);const maxR=range.e.r+1;
    let carry=null;const mine=[];let pending=false;const As=[],Bs=[],Ps=[];
    for(let r=3;r<=maxR;r++){
      const C3=V(r,3),src=V(r,6);
      if(has(C3)){const a=D(r,1),b=D(r,2);if(a)As.push(a);if(b)Bs.push(b)}
      if(has(V(r,16)))Ps.push(String(V(r,16)).trim());
      if(!has(C3)||(!has(src)&&N(r,11)===null&&N(r,5)===null))continue;
      const desc=String(C3).trim();
      if(src==='Payment'){
        const amt=N(r,5)||0;if(!amt)continue;
        const got=(fk(r,3)||fk(r,5)||fk(r,15))==='orange';const due=D(r,1)||D(r,2);
        stages['S'+job+'-'+r]={job,stage:desc,amount:amt,due:due||null,receivedAmt:got?amt:0,receivedDate:got?(D(r,13)||due||null):null};
        continue}
      let K=N(r,11),I=N(r,9);const o=String(V(r,15)??'').trim(),ol=o.toLowerCase();
      if(K===null&&!ol.includes('costing pending'))continue;
      if(K===null)K=0;
      if(K===0&&!ol.includes('costing pending'))continue;
      if(ol.includes('costing pending'))pending=true;
      if(I===null)I=K;
      let sup=null;const mm=desc.match(/^advance\s+to\s+(.+?)\s*\d*\s*%?$/i);
      if(mm){sup=supplierList.find(s=>desc.toLowerCase().includes(s.toLowerCase()))||mm[1].trim();carry=sup}
      else if(carry&&src==='Outsource'&&(/%/.test(desc)||desc.toLowerCase().startsWith('after')))sup=carry;
      const k=fk(r,3)||fk(r,11)||fk(r,15);let st=null;
      if(k==='lightblue'||/requir|need payment|payment request/.test(ol))st='Ordered';
      else if(ol.includes('costing pending'))st=null;
      else if(o)st='Paid';
      const planned=D(r,1)||D(r,2),M=D(r,13);
      const id=job+'-'+String(r).padStart(2,'0');
      costs[id]={job,cat:category(desc,!!sup),desc,supplier:sup||'',ex:r3(I),vat:r3(K-I),total:r3(K),planned:planned||null,remark:o,requested:st==='Ordered'};
      if(st==='Paid')paid[id]=M||planned||null;
      mine.push({st,M});
    }
    const started=mine.some(x=>x.M)||mine.some(x=>x.st==='Paid');
    jobs[job]={job,cust,loc,sale,status:started?'In progress':'Not started',group:'running',progress:Ps.length?Ps[Ps.length-1]:'',plannedEnd:Bs.length?Bs.sort().slice(-1)[0]:null,costingPending:pending,tab:name};
  }
  // petty cash -> GEN
  if(wb.Sheets['Petty Cash']){const ws=wb.Sheets['Petty Cash'];const V=(r,c)=>{const x=ws[XLSX.utils.encode_cell({r:r-1,c:c-1})];return x?x.v:undefined};
    jobs.GEN={job:'GEN',cust:'General Cost',loc:'',sale:0,status:'In progress',group:'overhead',progress:'Petty cash and costs not tied to one job',plannedEnd:null,costingPending:false,tab:'Petty Cash'};
    const maxR=XLSX.utils.decode_range(ws['!ref']||'A1').e.r+1;
    for(let r=2;r<=maxR;r++){const d=V(r,3),a=V(r,4);if(d&&isNum(a)&&a){const o=String(V(r,5)??'');const dd=V(r,2) instanceof Date?iso(V(r,2)):null;const id='GEN-'+String(r).padStart(2,'0');
      const st=o.toLowerCase().includes('requir')?'Ordered':'Paid';
      costs[id]={job:'GEN',cat:'Labour / installation',desc:String(d),supplier:'',ex:a,vat:0,total:a,planned:dd,remark:o,requested:st==='Ordered'};if(st==='Paid')paid[id]=dd}}}
  // The Completed Jobs, Pending Payments, Issues and Refund tabs are not used.
  return {jobs,stages,costs,paid,warn};
}
function parseTally(XLSX,wb){const ws=wb.Sheets[wb.SheetNames[0]];const out={};if(!ws||!ws['!ref'])return out;
  const maxR=XLSX.utils.decode_range(ws['!ref']).e.r+1;const V=(r,c)=>{const x=ws[XLSX.utils.encode_cell({r:r-1,c:c-1})];return x?x.v:undefined};
  for(let r=10;r<=maxR;r++){const m=String(V(r,1)??'').match(/Inv\s*(\d{4})/);if(m){const b=isNum(V(r,2))?V(r,2):0,c=isNum(V(r,3))?V(r,3):0;out[m[1]]=r3(b-c)}}
  return out}
return {parse,parseTally};
})();

/* ---------- refresh from the Customer Cost Sheet ---------- */
let RF={plan:null,busy:false,msg:'',sheetName:'',tallyName:'',parsed:null,tally:null};
const norm=s=>String(s||'').toLowerCase().replace(/\s+/g,' ').trim();
const same=(a,b)=>{if((a===null||a===undefined||a==='')&&(b===null||b===undefined||b===''))return true;if(typeof a==='number'||typeof b==='number')return Math.abs(num(a)-num(b))<0.0005&&a!==null&&b!==null&&a!==''&&b!=='';return String(a)===String(b)};
const isImpStage=id=>/^S.+-\d+$/.test(id), isImpCost=id=>/^.+-\d+$/.test(id);
function buildPlan(p,tally){
  const ops=[],notes=[],at=new Date().toISOString(),W=who.value,mark={sheetBy:W,sheetAt:at};
  const add=(o)=>ops.push(o);
  const show=v=>v===null||v===undefined||v===''?'blank':typeof v==='number'?f(v):typeof v==='boolean'?(v?'yes':'no'):String(v);
  // closed jobs: ignore the sheet completely
  p={...p,jobs:{...p.jobs},stages:{...p.stages},costs:{...p.costs},paid:{...p.paid}};
  // The general costs record keeps the name and group it already has here.
  if(p.jobs.GEN&&S.jobs.GEN)p.jobs.GEN={...p.jobs.GEN,cust:S.jobs.GEN.cust,group:S.jobs.GEN.group,progress:S.jobs.GEN.progress??p.jobs.GEN.progress};
  for(const k in p.jobs)if(S.jobs[k]&&S.jobs[k].bookedAt){notes.push(`Job ${k} · ${S.jobs[k].cust} was booked in the CRM: sheet changes for it are ignored.`);delete p.jobs[k]}
  for(const k in p.jobs)if(S.jobs[k]&&S.jobs[k].closed){notes.push(`Job ${k} · ${S.jobs[k].cust} is closed in the app: sheet changes for it are ignored.`);delete p.jobs[k]}
  for(const col of ['stages','costs'])for(const id in p[col])if(!p.jobs[p[col][id].job]){delete p[col][id];delete p.paid[id]}
  const frozen=k=>!p.jobs[k];
  const submitted=k=>!!(S.jobs[k]&&(S.jobs[k].costingDoneAt||S.jobs[k].recostAt));
  for(const k in p.jobs)if(submitted(k))notes.push(`Job ${k} · ${S.jobs[k].cust}: cost sheet was submitted in the app, so its cost lines are not changed (payments marked in column O still come in).`);
  // jobs
  const JF=['cust','loc','sale','group','progress','plannedEnd','costingPending'];
  for(const k in p.jobs){const n={...p.jobs[k]};delete n.tab;const cur=S.jobs[k];
    if(tally)n.tally=tally[k]??null;
    if(!cur){add({kind:'set',path:'jobs/'+k,data:{...n,tally:tally?n.tally:null,byName:'Import',...mark},grp:'jobs',label:`New job ${k} · ${n.cust}`,detail:`Sale ${f(n.sale)}`});continue}
    const ch={},det=[];if(cur.crmOnly){ch.crmOnly=false;det.push('now in the sheet (was added in the app)')}const fields=[...JF,...(cur.statusManual?[]:['status']),...(tally?['tally']:[])];
    for(const fl of fields)if(!same(cur[fl],n[fl])&&!(fl==='loc'&&!n.loc)){ch[fl]=n[fl]??null;det.push(`${fl==='plannedEnd'?'planned end':fl}: ${show(cur[fl])} → ${show(n[fl])}`)}
    if(det.length)add({kind:'update',path:'jobs/'+k,data:{...ch,...mark},grp:'jobs',label:`Job ${k} · ${n.cust}`,detail:det.join('; ')});
    if(cur.statusManual&&cur.status!==n.status)notes.push(`Job ${k}: status "${cur.status}" was set in the app, kept (sheet says "${n.status}").`)}
  if(tally)for(const k in S.jobs)if(!p.jobs[k]&&!S.jobs[k].closed&&!same(S.jobs[k].tally,tally[k]??null))add({kind:'update',path:'jobs/'+k,data:{tally:tally[k]??null,...mark},grp:'jobs',label:`Job ${k} · ${S.jobs[k].cust}`,detail:`tally: ${show(S.jobs[k].tally)} → ${show(tally[k]??null)}`});
  for(const k in S.jobs)if(!p.jobs[k]&&!S.jobs[k].closed)notes.push(`Job ${k} · ${S.jobs[k].cust} is not in the sheet${S.jobs[k].crmOnly?' (added in the app, CRM only)':''}: kept as it is.`);
  // stages: match by id, else a stage of the same name added in the app
  const smap={},sused=new Set();
  for(const id in p.stages)if(S.stages[id]){smap[id]=id;sused.add(id)}
  for(const id in p.stages){if(smap[id])continue;const n=p.stages[id];const m=Object.values(S.stages).find(s=>!sused.has(s._id)&&!p.stages[s._id]&&s.job===n.job&&norm(s.stage)===norm(n.stage));smap[id]=m?m._id:id;sused.add(smap[id])}
  // stages
  for(const sid in p.stages){const n=p.stages[sid],id=smap[sid],cur=S.stages[id];let rec={receivedAmt:n.receivedAmt,receivedDate:n.receivedDate};
    if(!n.receivedAmt&&cur&&num(cur.receivedAmt)>0&&cur.byName!=='Import'){rec={receivedAmt:cur.receivedAmt,receivedDate:cur.receivedDate??null};notes.push(`Job ${n.job} "${n.stage}": marked received in the app by ${cur.byName}, but not orange in the sheet. Kept as received.`)}
    const nd={job:n.job,stage:n.stage,amount:n.amount,due:n.due,...rec};
    if(!cur){add({kind:'set',path:'stages/'+id,data:{...nd,byName:'Import',...mark},grp:'stages',label:`Job ${n.job} · ${n.stage}`,detail:`New stage ${f(n.amount)}${nd.receivedAmt?' (received)':''}`});continue}
    const ch={},det=[];for(const fl of ['stage','amount','due','receivedAmt','receivedDate'])if(!same(cur[fl],nd[fl])){ch[fl]=nd[fl]??null;det.push(`${fl==='receivedAmt'?'received':fl==='receivedDate'?'received on':fl}: ${show(cur[fl])} → ${show(nd[fl])}`)}
    if(det.length)add({kind:'update',path:'stages/'+id,data:{...ch,...mark},grp:'stages',label:`Job ${n.job} · ${n.stage}`,detail:det.join('; ')})}
  for(const id in S.stages)if(!sused.has(id)){const s=S.stages[id];if(isImpStage(id)&&!frozen(s.job)&&s.byName!=='Import'&&num(s.receivedAmt)>0){notes.push(`Job ${s.job} "${s.stage}" is no longer in the sheet but has a receipt recorded in the app: kept.`);continue}if(isImpStage(id)&&!frozen(s.job))add({kind:'delete',path:'stages/'+id,grp:'stages',label:`Job ${s.job} · ${s.stage}`,detail:'No longer in the sheet: removed'})}
  // costs: match sheet lines to existing docs (rows move when a line is inserted)
  const map={},used=new Set(),rowOf=id=>{const m=String(id).match(/-(\d+)$/);return m?+m[1]:0};
  const manualPays=cid=>list('payments').filter(x=>x.costId===cid&&x.byName!=='Import');
  const sheetIds=Object.keys(p.costs).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
  for(const id of sheetIds){const c=S.costs[id];if(c&&c.job===p.costs[id].job&&norm(c.desc)===norm(p.costs[id].desc)){map[id]=id;used.add(id)}}
  for(const id of sheetIds){if(map[id])continue;const n=p.costs[id];
    const cands=Object.values(S.costs).filter(c=>!used.has(c._id)&&c.job===n.job&&norm(c.desc)===norm(n.desc)).sort((a,b)=>Math.abs(rowOf(a._id)-rowOf(id))-Math.abs(rowOf(b._id)-rowOf(id)));
    if(cands.length){map[id]=cands[0]._id;used.add(cands[0]._id)}}
  for(const id of sheetIds){if(map[id])continue;let d=id,k=2;
    while(S.costs[d]&&(used.has(d)||manualPays(d).length)){d=id+'-'+k;k++}
    map[id]=d;used.add(d)}
  const keep=new Set(Object.values(map)),asked=new Set(list('requests').flatMap(r=>(r.lines||[]).filter(l=>!l.cancelled).map(l=>l.costId)));
  for(const id in p.costs){const n=p.costs[id],d=map[id],cur=S.costs[d];
    const edited=cur&&cur.byName!=='Import';
    const nd={job:n.job,desc:n.desc,ex:n.ex,vat:n.vat,total:n.total,planned:n.planned,remark:n.remark,requested:n.requested,
      cat:edited?cur.cat:n.cat,supplier:(cur&&cur.supplier&&(edited||!n.supplier))?cur.supplier:n.supplier};
    if(submitted(n.job)){if(!cur)continue}
    else if(cur&&sum(manualPays(d),x=>x.amount)>num(n.total)+0.0005){notes.push(`Job ${n.job} "${n.desc}": the sheet shows ${f(n.total)}, less than already paid in the app. Left unchanged.`);continue}
    else if(!cur)add({kind:'set',path:'costs/'+d,data:{...nd,byName:'Import',...mark},grp:'costs',label:`Job ${n.job} · ${n.desc}`,detail:`New cost line ${f(n.total)}${n.remark?' · '+n.remark:''}`});
    else{const ch={},det=[];for(const fl of ['job','desc','ex','vat','total','planned','remark','requested','cat','supplier'])if(!same(cur[fl],nd[fl])){ch[fl]=nd[fl]??null;det.push(`${fl==='ex'?'cost ex VAT':fl}: ${show(cur[fl])} → ${show(nd[fl])}`)}
      if(det.length)add({kind:cur.job!==n.job||norm(cur.desc)!==norm(n.desc)?'set':'update',path:'costs/'+d,data:cur.job!==n.job||norm(cur.desc)!==norm(n.desc)?{...nd,byName:'Import',...mark}:{...ch,...mark},grp:'costs',label:`Job ${n.job} · ${n.desc}`,detail:det.join('; ')})}
    // payment that comes from "paid" in column O
    const man=manualPays(d),imps=list('payments').filter(x=>x.costId===d&&x.byName==='Import');
    const sheetPaid=Object.prototype.hasOwnProperty.call(p.paid,id),paidAmt=submitted(n.job)?Math.min(n.total,num(cur.total)):n.total;
    if(sheetPaid&&!man.length){const pd={job:n.job,costId:d,supplier:nd.supplier,desc:n.desc,amount:paidAmt,date:p.paid[id],method:'',ref:'',note:'From job tab column O',byName:'Import',...mark};
      const imp=imps[0];
      if(!imp)add({kind:'set',path:'payments/P-'+d,data:pd,grp:'pays',label:`Job ${n.job} · ${n.desc}`,detail:`Paid ${f(paidAmt)} (column O says paid)`});
      else if(!same(imp.amount,pd.amount)||!same(imp.date,pd.date)||!same(imp.supplier,pd.supplier)||!same(imp.desc,pd.desc))add({kind:'update',path:'payments/'+imp._id,data:{amount:pd.amount,date:pd.date,supplier:pd.supplier,desc:pd.desc,...mark},grp:'pays',label:`Job ${n.job} · ${n.desc}`,detail:`Payment ${f(imp.amount)} on ${dt(imp.date)} → ${f(pd.amount)} on ${dt(pd.date)}`});
      for(const x of imps.slice(1))add({kind:'delete',path:'payments/'+x._id,grp:'pays',label:`Job ${n.job} · ${n.desc}`,detail:'Duplicate sheet payment removed'})}
    else for(const x of imps)add({kind:'delete',path:'payments/'+x._id,grp:'pays',label:`Job ${n.job} · ${n.desc}`,detail:man.length?`Paid ${f(x.amount)} from sheet removed: payment logged in the app instead`:`Paid ${f(x.amount)} removed: column O no longer says paid`})}
  for(const c of list('costs')){if(keep.has(c._id)||!isImpCost(c._id)||frozen(c.job)||submitted(c.job))continue;
    if(manualPays(c._id).length){notes.push(`Job ${c.job} "${c.desc}" is no longer in the sheet but has payments logged in the app: kept.`);continue}
    if(asked.has(c._id)){notes.push(`Job ${c.job} "${c.desc}" is no longer in the sheet but has a payment request in the app: kept.`);continue}
    add({kind:'delete',path:'costs/'+c._id,grp:'costs',label:`Job ${c.job} · ${c.desc}`,detail:`No longer in the sheet: removed (${f(c.total)})`});
    for(const x of list('payments').filter(x=>x.costId===c._id))add({kind:'delete',path:'payments/'+x._id,grp:'pays',label:`Job ${c.job} · ${c.desc}`,detail:`Sheet payment ${f(x.amount)} removed with its line`})}
  return {ops,notes:[...p.warn,...notes],at}
}
function simulate(ops){const S2={};for(const k of ['jobs','stages','costs','payments','suppliers'])S2[k]={...S[k]};
  for(const o of ops){const [col,id]=o.path.split('/');if(!S2[col])continue;if(o.kind==='delete')delete S2[col][id];else if(o.kind==='set')S2[col][id]={...o.data,_id:id};else S2[col][id]={...(S2[col][id]||{}),...o.data,_id:id}}
  const bak={jobs:S.jobs,stages:S.stages,costs:S.costs,payments:S.payments,suppliers:S.suppliers};Object.assign(S,S2);IX=null;
  const js=activeJobs(),T=totals(js);Object.assign(S,bak);IX=null;return T}
function refreshHtml(){
  const L=S.settings.lastRefresh;
  let h=`<h2>Refresh from the Customer Cost Sheet</h2><p class="lead">Pick the latest Customer Cost Sheet (.xlsx). The job tabs are the master: jobs, customer stages and cost lines are updated from them. Payments logged here, the supplier list, suppliers named on cost lines and opening cash are kept. Nothing is saved until you press Apply.</p>
  ${L?`<p class="note">Last refresh: ${dt(L.at)} ${new Date(L.at).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})} by ${esc(L.byName)} from "${esc(L.file)}"${L.tallyFile?` and "${esc(L.tallyFile)}"`:''}.</p>`:''}
  <form class="card" id="rfform"><div class="grid"><label>Customer Cost Sheet (.xlsx)<input type="file" name="sheet" accept=".xlsx,.xlsm" required></label><label>Tally receivable file (optional)<input type="file" name="tally" accept=".xlsx,.xls"></label></div><div class="act"><button ${RF.busy?'disabled':''}>Show changes</button></div></form>`;
  if(RF.msg)h+=`<p class="lead"><b>${esc(RF.msg)}</b></p>`;
  const P=RF.plan;if(!P)return h;
  const before=totals(activeJobs()),after=simulate(P.ops);
  const net=t=>t.receivable-t.payable;
  h+=`<h2>What changes: ${P.ops.length} update${P.ops.length===1?'':'s'}</h2>
  <div class="scroll"><table><thead><tr><th></th><th class="n">Now</th><th class="n">After refresh</th><th class="n">Change</th></tr></thead><tbody>
  ${[['To receive','receivable'],['To pay','payable'],['Paid so far','paid'],['Received so far','received']].map(([l,k])=>`<tr><td>${l}</td><td class="n">${f(before[k])}</td><td class="n">${f(after[k])}</td><td class="n">${fs(after[k]-before[k])}</td></tr>`).join('')}
  <tr class="tot"><td>To receive less to pay</td><td class="n">${f(net(before))}</td><td class="n">${f(net(after))}</td><td class="n">${fs(net(after)-net(before))}</td></tr></tbody></table></div>
  <p class="bar"><button type="button" data-act="rfapply" ${RF.busy||!P.ops.length?'disabled':''}>${P.ops.length?`Apply ${P.ops.length} update${P.ops.length===1?'':'s'}`:'Nothing to apply'}</button><button class="ghost" type="button" data-act="rfcancel" ${RF.busy?'disabled':''}>Cancel</button></p>`;
  if(P.notes.length)h+=`<h2>Kept as it is</h2><ul>${P.notes.map(n=>`<li>${esc(n)}</li>`).join('')}</ul>`;
  for(const [g,t] of [['jobs','Jobs'],['stages','Customer payment stages'],['costs','Cost lines'],['pays','Payments marked paid in column O']]){const o=P.ops.filter(x=>x.grp===g);if(!o.length)continue;
    h+=`<h2>${t} (${o.length})</h2><div class="scroll"><table><thead><tr><th>Change</th><th>Item</th><th>Detail</th></tr></thead><tbody>${o.map(x=>`<tr><td><span class="chip ${x.kind==='delete'?'pay':''}">${x.kind==='delete'?'Remove':x.kind==='set'&&/^New/.test(x.detail)?'New':'Update'}</span></td><td>${esc(x.label)}</td><td>${esc(x.detail)}</td></tr>`).join('')}</tbody></table></div>`}
  return h}
async function readBook(file){const buf=await file.arrayBuffer();return XLSX.read(buf,{type:'array',cellStyles:true,cellDates:true})}
async function makePlan(form){
  const fs1=form.sheet.files[0],fs2=form.tally.files[0];if(!fs1){toast('Pick the Customer Cost Sheet');return}
  RF.busy=true;RF.msg='Reading the sheet…';RF.plan=null;if(document.activeElement)document.activeElement.blur();render(true);
  try{await loadXlsx()}catch(e){RF.busy=false;RF.msg='Could not load the Excel reader. Try again.';render(true);return}
  try{const p=SP.parse(XLSX,await readBook(fs1),list('suppliers').map(s=>s.name).filter(Boolean));if(!Object.keys(p.jobs).length)throw new Error('no jobs');
    const t=fs2?SP.parseTally(XLSX,await readBook(fs2)):null;
    RF.sheetName=fs1.name;RF.tallyName=fs2?fs2.name:'';RF.parsed=p;RF.tally=t;
    RF.plan=buildPlan(p,t);RF.msg=`Read ${Object.keys(p.jobs).length} jobs, ${Object.keys(p.stages).length} customer stages and ${Object.keys(p.costs).length} cost lines from "${fs1.name}"${t?` and ${Object.keys(t).length} Tally balances`:''}.`}
  catch(e){RF.msg='Could not read that file. Pick the Customer Cost Sheet .xlsx with the job tabs.';RF.plan=null}
  RF.busy=false;render(true)}
async function applyPlan(){
  const P=RF.plan;if(!P||RF.busy)return;RF.busy=true;let done=0,bad=0;
  for(const o of P.ops){RF.msg=`Saving ${done+1} of ${P.ops.length}…`;render(true);
    try{const r=db.doc(o.path);if(o.kind==='delete')await r.delete();else if(o.kind==='update')await r.update(o.data);else await r.set(o.data);done++}
    catch(e){if(e&&e.code==='invalid_argument'){canWrite=false;RF.busy=false;RF.msg='You have view-only access: nothing more was saved.';render(true);return}bad++}}
  await put('meta/settings',{...S.settings,lastRefresh:{at:new Date().toISOString(),byName:who.value,file:RF.sheetName,tallyFile:RF.tallyName||null,updates:done}});
  IX=null;await logIt('Refreshed from cost sheet',`${done} updates from "${RF.sheetName}"${bad?`, ${bad} not saved`:''}`);
  RF.busy=false;RF.plan=null;RF.msg=bad?`Saved ${done} updates; ${bad} could not be saved. Press Show changes again to retry them.`:`Done: ${done} updates saved. Everyone sees the new figures now.`;render(true)}
