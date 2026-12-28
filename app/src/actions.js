/* ---------- writes ---------- */
const toast=t=>{const e=$('#toast');e.textContent=t;e.classList.add('show');clearTimeout(e._t);e._t=setTimeout(()=>e.classList.remove('show'),3200)};
const stamp=()=>({byId:myId||null,byName:myName||'',at:new Date().toISOString()});
function writeFail(e){
  if(e&&e.code==='invalid_argument')toast('Not saved: '+(e.message||'your access does not allow this'));
  else if(e&&e.code==='conflict')toast(e.message);
  else if(e&&e.code==='quota_exceeded')toast('Storage is full. Tell Admin.');
  else toast('Could not save. Try again.');
}
async function put(path,data,merge){
  if(!db){toast('Not connected: nothing saved');return false}
  try{const r=db.doc(path);if(merge)await r.update(data);else await r.set(data);IX=null;return true}catch(e){writeFail(e);return false}
}
async function del(path){if(!db)return false;try{await db.doc(path).delete();IX=null;return true}catch(e){writeFail(e);return false}}
async function putAll(writes){
  if(!db){toast('Not connected: nothing saved');return false}
  try{await db.batch(writes);IX=null;return true}catch(e){writeFail(e);return false}
}
const logIt=(action,detail)=>put('log/'+uid('L-'),{action,detail,...stamp()});
const strip=o=>{const c={...(o||{})};delete c._id;return c};
const fd=form=>Object.fromEntries(new FormData(form).entries());
const done=()=>{render(true)};
function armed(btn,msg){if(btn.dataset.sure==='1')return true;const o=btn.textContent;btn.dataset.sure='1';btn.textContent=msg||'Tap again to confirm';setTimeout(()=>{if(btn.isConnected){btn.dataset.sure='';btn.textContent=o}},3500);return false}

async function appendStatusLog(jobId,entry,fields={}){
  let cur=S.jobs[jobId];
  try{const s=await db.doc('jobs/'+jobId).get();if(s.exists)cur=s.data()}catch(e){}
  const nextLog=[...(Array.isArray(cur?.statusLog)?cur.statusLog:[]),entry];
  if(!await put('jobs/'+jobId,{...fields,statusLog:nextLog},true))return false;
  if(S.jobs[jobId])S.jobs[jobId]={...S.jobs[jobId],...fields,statusLog:nextLog};
  IX=null;return true;
}

async function setJobStatus(jobId,newStatus,note=''){
  const j=S.jobs[jobId];if(!j||!can('status')||j.closed)return false;
  if(!JOB_STATUSES.includes(newStatus)){toast('Choose a valid status');return false}
  if(newStatus==='Completed'){toast('Use Close Job (after installation & client receipts) to mark a job Completed');return false}
  const at=new Date().toISOString(),g=installGate(j),wantsInst=newStatus==='In Installation'||newStatus==='Installed / Handover';
  let fields={jobStatus:newStatus,jobStatusAt:at},entry={kind:'status',status:newStatus,note,at,byId:myId||null,byName:myName||''};
  if(wantsInst&&!g.ok){
    if(!can('stage')){toast('Installation requires client receipts (only Implementation or Admin can override)');return false}
    const reason=installGateReason(g);
    if(!window.confirm(`Client receipt gate not met (${reason}).\n\nOverride Installation without client receipt? This will raise a CRITICAL notice and flag Job ${jobId} on the Dashboard.`))return false;
    fields={...fields,installOverride:true,installOverrideAt:at,installOverrideById:myId||null,installOverrideByName:myName||'',installOverrideReason:reason,...(newStatus==='Installed / Handover'&&!j.installedAt?{installedAt:at}:{})};
    entry={kind:'status',status:newStatus,title:'Installation Override (No Receipt)',note:note?`${reason} · ${note}`:reason,at,byId:myId||null,byName:myName||''};
    const ok=await appendStatusLog(jobId,entry,fields);if(!ok)return false;
    await logIt('Installation override (no receipt)',`Job ${jobId} → ${newStatus} (${reason})`);
    toast('Installation overridden without receipt — CRITICAL notice raised');done();return true;
  }
  if(!wantsInst&&j.installOverride&&!j.installedAt)fields.installOverride=false;
  const ok=await appendStatusLog(jobId,entry,fields);
  if(!ok)return false;
  await logIt('Status updated',`Job ${jobId}: ${newStatus}${note?' · '+note:''}`);
  toast(`Job ${jobId} → ${newStatus}`);done();return true;
}

async function setJobRemark(jobId,remark){
  const j=S.jobs[jobId];if(!j||!can('status')||j.closed)return false;
  const clean=String(remark||'').trim(),prev=String(j.implRemarks||j.progress||'').trim();
  if(clean===prev)return true;
  const at=new Date().toISOString(),inf=inferStatusFromRemarks(clean);
  const fields={implRemarks:clean};
  const blockedInst=(inf==='In Installation'||inf==='Installed / Handover')&&!installGate(j).ok;
  if(inf&&inf!==effectiveStatus(j)&&!blockedInst){fields.jobStatus=inf;fields.jobStatusAt=at}
  const entry={kind:'status',status:fields.jobStatus||'',title:'Remark updated',note:clean,at,byId:myId||null,byName:myName||''};
  if(!await appendStatusLog(jobId,entry,fields))return false;
  await logIt('Remark updated',`Job ${jobId}: ${clean}${fields.jobStatus?' (status → '+fields.jobStatus+')':''}`);
  toast(blockedInst?'Remark saved (use Status dropdown to override installation without receipt)':fields.jobStatus?`Remark saved · Status → ${fields.jobStatus}`:'Remark saved');done();return true;
}

/* ---------- product configurator sync ---------- */
function syncSaleFromItems(force){
  const F1=$('#saleform');if(!F1)return;
  const sumEl=$('#items-summary');if(sumEl)sumEl.innerHTML=renderItemsSummaryHtml();
  const tabBtn=F1.querySelector('.form-tab[data-tab="sf-products"]');
  if(tabBtn)tabBtn.textContent=`Sales Lines (${saleItems.length})`;
  const scope=saleItemsScope(),t=saleItemsTotals();
  if((force||!saleDescManual)&&scope)F1.elements.desc.value=scope;
  if((force||!saleAmtManual)&&t.tot>0){F1.elements.sale.value=t.tot;updateSaleMath(F1)}
}
function updateSaleMath(F1){
  const sale=dec(F1.elements.sale.value)||0;
  const vh=F1.querySelector('#sale-vat-hint');if(vh)vh.textContent=saleVatHint(sale);
  for(const tr of F1.querySelectorAll('[data-row]')){const p=tr.querySelector('[name=st_pct]'),a=tr.querySelector('[name=st_amount]');if(p.value)a.value=r3(sale*(dec(p.value)||0)/100)}
  const tot=sum([...F1.querySelectorAll('[name=st_amount]')],a=>dec(a.value)||0);
  const sc=F1.querySelector('#stcheck');if(sc)sc.textContent=sale?(Math.abs(tot-sale)<0.0015?'Stages match the sale amount.':`Stages total ${f(tot)}, difference ${f(sale-tot)}.`):'';
}
function updateDupCheck(F1){
  if(!F1||F1.dataset.id)return;
  const val=safeId(F1.elements.job.value||''),warn=F1.querySelector('#job-dup-warn');
  if(!warn)return;
  warn.textContent=val&&jobNoExists(val)?`Sales / Job # "${val}" already exists. Duplicates are blocked.`:'';
}
function refreshItemsDom(F1){
  const box=$('#items-list');if(!box)return;
  box.innerHTML=saleItems.map((it,i)=>renderSaleItemCard(it,i)).join('')||EMPTY_ITEMS;
  syncSaleFromItems(false);
}

/* ---------- drawings upload ---------- */
function readFileBase64(file){
  return new Promise((ok,no)=>{const fr=new FileReader();fr.onload=()=>{const s=String(fr.result||'');ok(s.includes(',')?s.split(',')[1]:s)};fr.onerror=()=>no(new Error('read'));fr.readAsDataURL(file)});
}
function collectDrawings(formEl){
  const files=[];
  for(const [kind,sel] of [['technical','[name=draw_technical]'],['site','[name=draw_site]']]){
    const inp=formEl.querySelector(sel);if(!inp?.files?.length)continue;
    for(const file of inp.files){
      const ext=(file.name.match(/\.[^.]+$/)||[''])[0].toLowerCase();
      if(!DRAWING_EXTS.includes(ext)){toast(`Unsupported file type: ${file.name}`);return null}
      if(file.size>5*1024*1024){toast(`File exceeds 5 MB limit: ${file.name}`);return null}
      files.push({kind,file});
    }
  }
  return files;
}
async function uploadDrawings(jobId,formEl){
  const files=collectDrawings(formEl);if(!files)return null;if(!files.length)return [];
  if(!window.crmFiles?.upload){toast('File upload service is not ready');return null}
  const uploaded=[];
  for(const {kind,file} of files){
    try{const res=await window.crmFiles.upload({job:jobId,kind,filename:file.name,mime:file.type||'application/octet-stream',dataBase64:await readFileBase64(file)});if(res?.file)uploaded.push(res.file)}
    catch(e){toast(`Upload failed for ${file.name}: ${e.message||'error'}`);return null}
  }
  return uploaded;
}

/* ---------- provisional sale (with strict duplicate protection + multi-line narration) ---------- */
async function saveSale(F1){
  if(!can('sale'))return;
  const g=new FormData(F1),v=k=>String(g.get(k)||'').trim(),editing=F1.dataset.id,id=editing||safeId(v('job')),sale=dec(v('sale'));
  const packedItems=saleItems.map(it=>packItem({...it,lid:it.lid||uid('L')}));let desc=v('desc')||(packedItems.length?saleItemsScope():'');
  if(!id)return toast('Type the sales / job number');
  if(!editing&&jobNoExists(id)){
    ACT.tab(F1.querySelector('.form-tab[data-tab="sf-info"]'));
    updateDupCheck(F1);
    return toast(`Duplicate blocked: Sales / Job # ${id} already exists.`);
  }
  if(!desc)return toast('Type the scope of work or add a sales line');
  if(!sale||sale<=0)return toast('Type the sale amount');
  const rows=[...F1.querySelectorAll('[data-row]')].map(tr=>{const q=n=>tr.querySelector(`[name=${n}]`).value.trim();return {id:tr.dataset.id,stage:q('st_name'),gate:q('st_gate'),amount:dec(q('st_amount'))||0,due:q('st_due')||null}}).filter(x=>x.amount);
  if(!rows.length)return toast('Add at least one payment stage with an amount');
  if(rows.some(x=>x.amount<0))return toast('A payment stage cannot be negative');
  if(rows.some(x=>!x.gate))return toast('Choose a type for every payment stage');
  const tot=r3(sum(rows,x=>x.amount));
  if(Math.abs(tot-sale)>0.0015)return toast(`Stages add up to ${f(tot)} but the sale is ${f(sale)}`);
  if(editing)for(const old of stagesOf(id)){const got=num(old.receivedAmt);if(got&&!rows.some(x=>x.id===old._id&&x.amount>=got-0.0005))return toast(`"${old.stage}" already received ${f(got)}: keep at least that amount`)}
  const noCat=saleItems.findIndex(it=>!saleCatMap()[it.category]);
  if(noCat>=0){ACT.tab(F1.querySelector('.form-tab[data-tab="sf-products"]'));return toast(`Choose a sale category for line #${noCat+1}`)}
  const noSup=saleItems.findIndex(it=>it.newSupplier&&!String(it.supplier||'').trim());
  if(noSup>=0){ACT.tab(F1.querySelector('.form-tab[data-tab="sf-products"]'));return toast(`Type the new supplier name for line #${noSup+1}`)}
  for(let i=0;i<saleItems.length;i++){
    const it=saleItems[i],dRaw=String(it.discount??'').trim(),d=dec(dRaw);
    if(dRaw!==''&&(d===null||d<0)){ACT.tab(F1.querySelector('.form-tab[data-tab="sf-products"]'));return toast(`Discount on line #${i+1} cannot be negative`)}
    const r=dec(it.rate),q=dec(it.qty)??1;
    if(r!==null&&d>r3(q*r)+0.0005){ACT.tab(F1.querySelector('.form-tab[data-tab="sf-products"]'));return toast(`Discount on line #${i+1} cannot exceed line subtotal`)}
  }
  if(!collectDrawings(F1))return;
  const known=new Map(supplierNames().map(n=>[n.toLowerCase(),n]));
  for(const it of packedItems)if(it.supplier){const k=it.supplier.toLowerCase();
    if(known.has(k))it.supplier=known.get(k);else if(await put('suppliers/'+uid('sup-'),{name:it.supplier,trade:'',phone:'',terms:'',...stamp()}))known.set(k,it.supplier);else return}
  const chMap=saleChannelMap(),chDef=saleChannels()[0]?.key||'standard';
  const s=stamp(),base={cust:v('cust'),phone:v('phone'),loc:v('loc'),desc,sale,saleChannel:chMap[v('saleChannel')]?v('saleChannel'):chDef,jobCategory:JOB_CATEGORIES.includes(v('jobCategory'))?v('jobCategory'):'General',items:packedItems};
  if(!editing){
    const ref=db.doc('jobs/'+id);
    try{const lease=await ref.acquire({holder:myId||uid('h'),ttlMs:5000}),cur=await ref.get();
      if(!lease.acquired||cur.exists)return toast(`Duplicate blocked: Sales / Job # ${id} already exists.`)}
    catch(e){return writeFail(e)}
    const jobDoc={job:id,...base,drawings:[],group:'running',status:'In progress',statusManual:true,jobStatus:'Awaiting Costing',jobStatusAt:s.at,statusLog:[{kind:'status',status:'Awaiting Costing',note:'Provisional sale booked',at:s.at,byId:myId||null,byName:myName||''}],progress:'',tally:null,costingPending:true,crmOnly:true,bookedAt:s.at,bookedById:myId||null,...s};
    const stageOps=rows.map((x,i)=>({op:'set',path:'stages/'+uid('S'+id+'-n'+i),data:{job:id,stage:x.stage||GATES[x.gate],gate:x.gate,amount:x.amount,due:x.due,receivedAmt:0,receivedDate:null,...s}}));
    if(!await putAll([{op:'set',path:'jobs/'+id,expect:null,data:jobDoc},...stageOps]))return;
  }else{
    const cur=S.jobs[id],upd={...base,...s};if(num(cur.sale)!==sale&&cur.tally!==null&&cur.tally!==undefined)upd.tally=null;
    if(!await put('jobs/'+id,upd,true))return;
    const keep=new Set();
    for(let i=0;i<rows.length;i++){const x=rows[i],sid=x.id||uid('S'+id+'-n'+i),old=S.stages[sid];keep.add(sid);
      await put('stages/'+sid,{job:id,stage:x.stage||GATES[x.gate],gate:x.gate,amount:x.amount,due:x.due,receivedAmt:old?num(old.receivedAmt):0,receivedDate:old?.receivedDate??null,...s})}
    for(const old of stagesOf(id))if(!keep.has(old._id)&&!num(old.receivedAmt))await del('stages/'+old._id);
  }
  const uploaded=await uploadDrawings(id,F1);
  if(uploaded?.length){const prev=Array.isArray(S.jobs[id]?.drawings)?S.jobs[id].drawings:[];await put('jobs/'+id,{drawings:[...prev,...uploaded]},true)}
  if(editing){await logIt('Sale edited',`Job ${id}: sale ${f(sale)} (${base.jobCategory})`);toast('Sale updated')}
  else{await logIt('Provisional sale booked',`Job ${id} · ${base.cust} · ${base.jobCategory} · ${f(sale)} (${packedItems.length} lines)`);toast(`Job ${id} booked. Costing clock started.`)}
  salePresetCat='';saleItems=[];F1.remove();location.hash='job-'+id;done();
}

/* ---------- cost lines (VAT inclusive, with narration) ---------- */
async function ensureSupplier(name,F1){
  if(!name||list('suppliers').some(s=>s.name.toLowerCase()===name.toLowerCase()))return;
  const v=fd(F1);await put('suppliers/'+uid('sup-'),{name,trade:v.sup_trade||'',phone:v.sup_phone||'',terms:v.sup_terms||'',...stamp()});
}
async function saveLine(F1){
  if(!can('cost'))return;const job=S.jobs[arg];if(costLocked(job)&&!S.costs[F1.dataset.id]?.extra)return toast('Cost sheet is locked. Use Re-cost first.');
  const v=fd(F1),type=F1.dataset.type,id=F1.dataset.id||uid(arg+'-n'),old=F1.dataset.id?S.costs[F1.dataset.id]:null,desc=v.desc.trim();
  let supplier=(v.supplier||'').trim(),ex,qty=null,rate=null;
  if(supplier==='__new'){supplier=(v.sup_name||'').trim();if(!supplier)return toast('Type the new supplier name');
    const same=list('suppliers').find(s=>s.name.toLowerCase()===supplier.toLowerCase());if(same)supplier=same.name}
  if(type==='material'){qty=dec(v.qty);rate=dec(v.rate);if(!qty||qty<0||rate===null||rate<0)return toast('Type quantity and rate as positive numbers');ex=r3(qty*rate)}
  else{ex=dec(v.ex);if(ex===null||ex<0)return toast('Type the amount as a positive number')}
  const vat=0,total=ex;
  if(old){const floor=r3(costPaid(id)+costVariance(old)+openReq(id));if(total<floor-0.0005)return toast(`Cannot go below ${f(floor)}: already paid, requested, or booked as variance`)}
  const btn=F1.querySelector('button');btn.disabled=true;
  let materialId=old?.materialId||null;
  if(type==='material'&&!old?.extra){const m=list('materials').find(m=>m.name.toLowerCase()===desc.toLowerCase());
    if(m)materialId=m._id;else{materialId=uid('M-');await put('materials/'+materialId,{name:desc,unit:v.unit.trim(),rate,cat:v.cat,...stamp()})}}
  await ensureSupplier(supplier,F1);
  if(job.job!=='GEN'&&!job.bookedAt&&!job.costingDoneAt&&!job.recostAt&&!job.costingPending&&!linesOf(arg).length)await put('jobs/'+arg,{costingPending:true},true);
  const ok=await put('costs/'+id,{...strip(old),job:arg,type,desc,cat:v.cat,element:v.element,supplier,materialId,qty,unit:type==='material'?v.unit.trim():'',rate,ex,vat,total,payBy:v.payBy||null,narration:(v.narration||'').trim(),remark:v.remark||'',...stamp()});
  if(!ok){btn.disabled=false;return}
  if(old&&num(old.total)!==total)await logIt('Cost line changed',`Job ${arg} · ${desc}: ${f(old.total)} → ${f(total)}`);
  toast('Cost line saved');F1.remove();done();
}

async function saveCosting(F1){
  if(!can('cost'))return;const job=S.jobs[arg];if(!job||job.closed)return;
  if(costLocked(job))return toast('Cost sheet is locked. Use Re-cost first.');
  const todo=[];
  for(const c of costCards){
    const old=c.costId?S.costs[c.costId]:null,total=cardTotal(c),name=String(c.itemName||'').trim(),label=name||c.product||'Material';
    if(total===null){if(old)return toast(`Type the cost for "${label}"`);continue}
    const qty=dec(c.qty)??1,sup=String(c.supplier||'').trim();
    if(qty<=0||total<0)return toast(`"${label}": quantity and cost must be positive numbers`);
    if(!c.sub&&!saleCatMap()[c.category])return toast(`Choose a sale category for "${label}"`);
    if(c.sub&&!name)return toast('Type the material name');
    if(c.newSupplier&&!sup)return toast(`Type the new supplier name for "${label}"`);
    const needSup=saleCatNeedsSup(c.category);
    if(!c.sub&&needSup&&!sup)return toast(`Choose the supplier for "${label}"`);
    if(old){const floor=r3(costPaid(c.costId)+costVariance(old)+openReq(c.costId));if(total<floor-0.0005)return toast(`"${label}" cannot go below ${f(floor)}: already paid, requested, or booked as variance`)}
    const typed=dec(c.rate),rate=typed!==null&&Math.abs(r3(qty*typed)-total)<0.0005?typed:+(total/qty).toFixed(6);
    const desc=c.sub?name:[name||c.product,c.variation,String(c.customSpec||'').trim()].filter(Boolean).join(' · ');
    todo.push({c,old,line:{job:arg,saleLine:c.key,subLine:c.sub,itemCat:c.sub?'':c.category,spec:c.sub?null:{product:c.product,itemName:name,variation:c.variation||'',customSpec:String(c.customSpec||'').trim()},
      type:!c.sub&&needSup?'third':'material',desc,cat:c.sub?c.matCat:old?.cat||COST_CAT[c.category]||costCats()[0]||'Other',element:old?.element||(c.sub?(costCards.find(x=>!x.sub&&x.key===c.key)?.category==='inhouse'?'fab':'other'):c.category==='inhouse'?'fab':'other'),
      supplier:c.sub||needSup?sup:'',materialId:old?.materialId||null,qty,unit:c.sub?String(c.unit||'').trim():'',rate,ex:total,vat:0,total,payBy:old?.payBy||null,narration:String(c.narration||'').trim(),remark:String(c.note||'').trim()}});
  }
  const changed=todo.filter(({old,line})=>!old||['desc','supplier','qty','unit','total','narration','remark','cat','itemCat'].some(k=>String(old[k]??'')!==String(line[k]??'')));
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

/* ---------- cost variance booking (Requirement E) ---------- */
async function saveVariance(F1){
  if(!can('variance'))return;
  const jobId=F1.dataset.job,j=S.jobs[jobId];
  if(!j||!(j.closed||j.installedAt))return toast('Cost variance can only be booked on completed or closed jobs');
  const reason=(F1.elements.reason?.value||'').trim();
  if(!reason)return toast('Type the reason / narration for booking cost variance');
  const picks=[];
  for(const c of linesOf(jobId)){
    if(dueOf(c)<=0.0005)continue;
    const chk=F1.querySelector(`[name="cv_chk_${CSS.escape(c._id)}"]`);
    if(!chk||!chk.checked)continue;
    const amt=dec(F1.querySelector(`[name="cv_amt_${CSS.escape(c._id)}"]`)?.value);
    const maxAvail=requestable(c);
    if(!amt||amt<=0)return toast(`Enter a positive variance amount for "${c.desc}"`);
    if(amt>maxAvail+0.0005)return toast(`"${c.desc}": max ${f(maxAvail)} available (open requests excluded)`);
    picks.push({c,amt:r3(amt)});
  }
  if(!picks.length)return toast('Select at least one unpaid cost line');
  const btn=F1.querySelector('button');btn.disabled=true;
  const totalVar=r3(sum(picks,p=>p.amt)),s=stamp(),jc=jobCalc(j),vid=uid('CV-');
  const varDoc={
    job:jobId,cust:j.cust||'',amount:totalVar,originalBudget:jc.budgetTotal,paidAmt:jc.paid,reason,
    lines:picks.map(p=>({costId:p.c._id,desc:p.c.desc,supplier:p.c.supplier||'',varianceAmt:p.amt})),...s
  };
  let cur=j;try{const sn=await db.doc('jobs/'+jobId).get();if(sn.exists)cur=sn.data()}catch(e){}
  const nextLog=[...(Array.isArray(cur?.statusLog)?cur.statusLog:[]),{kind:'costing',title:`Cost Variance Booked (${f(totalVar)} ${CUR()})`,note:reason,at:s.at,byId:myId||null,byName:myName||''}];
  const ops=[
    {op:'set',path:'variances/'+vid,expect:null,data:varDoc},
    ...picks.map(p=>({op:'update',path:'costs/'+p.c._id,expect:{varianceBooked:p.c.varianceBooked??null},data:{varianceBooked:r3(num(p.c.varianceBooked)+p.amt),varianceAt:s.at,varianceById:myId||null}})),
    {op:'update',path:'jobs/'+jobId,data:{statusLog:nextLog}}
  ];
  if(!await putAll(ops)){btn.disabled=false;return}
  await logIt('Cost variance booked',`Job ${jobId}: ${f(totalVar)} ${CUR()} · ${reason}`);
  toast(`Cost Variance ${f(totalVar)} ${CUR()} booked for Job ${jobId}`);
  F1.remove();done();
}

/* ---------- extra cost ---------- */
async function ensureGeneralJob(){
  if(S.jobs.GEN)return true;
  const doc={job:'GEN',cust:'General Cost',group:'overhead',status:'In progress',statusManual:true,...stamp()};
  if(!await put('jobs/GEN',doc))return false;
  S.jobs.GEN={...doc,_id:'GEN'};IX=null;return true;
}
function readExtraCost(v){
  const raw=(v.amount||'').trim(),total=raw===''?0:dec(raw);
  if(total===null||total<0){toast('Type the cost as a positive number, or leave it blank');return null}
  let supplier=(v.supplier||'').trim();
  if(supplier==='__new'){supplier=(v.sup_name||'').trim();if(!supplier){toast('Type the new supplier name');return null}}
  return {total,supplier};
}
async function putExtraCost(x,exId,{total,supplier},s){
  if(x.job==='GEN'&&!await ensureGeneralJob())return null;
  if(supplier){const same=supplierNames().find(n=>n.toLowerCase()===supplier.toLowerCase());
    if(same)supplier=same;else if(!await put('suppliers/'+uid('sup-'),{name:supplier,trade:'',phone:'',terms:'',...stamp()}))return null}
  const costId=uid(x.job+'-x');
  const line={job:x.job,extra:true,extraId:exId,extraKind:x.kind,type:supplier?'third':'material',desc:x.desc,cat:EXTRA_CAT[x.kind]||'Other',element:'other',supplier,materialId:null,qty:x.qty,unit:x.unit,rate:+(total/x.qty).toFixed(6),ex:total,vat:0,total:r3(total),payBy:null,narration:x.note,remark:x.note,addedAt:s.at,...s};
  if(!await put('costs/'+costId,line))return null;
  S.costs[costId]={...line,_id:costId};IX=null;return costId;
}
async function saveExtra(F1){
  if(!can('extra'))return;const v=fd(F1),job=S.jobs[v.job],kind=EXTRA_KINDS[v.kind]?v.kind:'material',addCost=!!v.addCost;
  const general=v.job==='GEN',ask=F1.dataset.ask==='1';delete F1.dataset.ask;
  if(general?job?.closed:!job||job.closed)return toast('Choose the job, or General Cost');
  const desc=(v.desc||'').trim()||(kind==='material'?'':EXTRA_KINDS[kind]),qty=dec(v.qty)??1;
  if(!desc)return toast('Type what is needed');
  if(!(qty>0))return toast('Quantity must be more than 0');
  const money=addCost?readExtraCost(v):null;
  if(addCost&&!money)return;
  if(ask&&!(money?.total>0))return toast('To send a payment request, tick Add to cost and type the amount');
  const btn=F1.querySelector('button:not([type=button])');btn.disabled=true;
  const exId=uid('X-'),s=stamp(),x={job:v.job,kind,desc,qty,unit:(v.unit||'').trim(),note:(v.note||'').trim()};
  let costId='';
  if(addCost){costId=await putExtraCost(x,exId,money,s);if(!costId){btn.disabled=false;return}}
  if(!await put('extras/'+exId,{...x,costId,...s})){btn.disabled=false;return}
  S.extras[exId]={...x,costId,...s,_id:exId};IX=null;
  const sent=ask?await requestFor(costId):null;
  await logIt(EXTRA_KINDS[kind]+' added',`Job ${x.job}: ${desc} × ${f(qty)}${addCost?'':' · log only'}`);
  toast(sent?`Added to cost and ${sent} sent to Accounts`:addCost?`Added to ${x.job==='GEN'?'General Cost':'job '+x.job+' cost'}`:'Saved in the log');extraJob='';extraNote='';F.extraTab='log';delete F1.dataset.dirty;F1.reset();btn.disabled=false;document.activeElement?.blur();lastMainHtml=null;done();
}
async function saveExtraCost(F1){
  const exId=F1.dataset.id,x=S.extras[exId];if(!can('extra')||!x||x.costId)return;
  const job=S.jobs[x.job],ask=F1.dataset.ask==='1';delete F1.dataset.ask;
  if(x.job==='GEN'?job?.closed:!job||job.closed)return toast('The job is closed');
  const money=readExtraCost(fd(F1));if(!money)return;
  if(ask&&!(money.total>0))return toast('Type the amount to send a payment request');
  const btn=F1.querySelector('button:not([type=button])');btn.disabled=true;
  const costId=await putExtraCost(x,exId,money,stamp());
  if(!costId||!await put('extras/'+exId,{costId},true)){btn.disabled=false;return}
  S.extras[exId]={...x,costId};IX=null;
  const sent=ask?await requestFor(costId):null;
  await logIt('Extra added to cost',`Job ${x.job}: ${x.desc} × ${f(x.qty)}`);
  toast(sent?`Added to cost and ${sent} sent to Accounts`:`Added to ${x.job==='GEN'?'General Cost':'job '+x.job+' cost'}`);extraCostFor='';delete F1.dataset.dirty;F1.remove();document.activeElement?.blur();lastMainHtml=null;done();
}

/* ---------- payment requests & receipts ---------- */
async function sendRequest(btn){
  if(!can('request'))return;
  const lines=[];
  for(const id in reqSel){const c=S.costs[id];if(!c)continue;const amt=dec(reqSel[id]),max=requestable(c);
    if(!amt||amt<=0)return toast(`Type an amount for "${c.desc}"`);
    if(amt>max+0.0005)return toast(`"${c.desc}": at most ${f(max)} can be requested`);
    lines.push({costId:id,job:c.job,desc:c.desc,supplier:c.supplier||'',amount:r3(amt),cancelled:false})}
  if(!lines.length)return toast('Tick at least one cost line');
  btn.disabled=true;
  const no=await createRequest(lines,$('#reqnote').value.trim());
  if(!no){btn.disabled=false;return}
  for(const k in reqSel)delete reqSel[k];toast(`${no} sent to Accounts`);location.hash='pr-'+no;
}
async function createRequest(lines,note){
  let n=Math.max(0,...Object.keys(S.requests).map(k=>Number((k.match(/(\d+)$/)||[])[1])||0))+1;
  for(let tries=0;tries<20;tries++,n++){
    const no='PR-'+String(n).padStart(4,'0'),ref=db.doc('requests/'+no),doc={no,lines,note,...stamp()};
    try{const lease=await ref.acquire({holder:myId||uid('h'),ttlMs:5000});if(!lease.acquired)continue;
      if((await ref.get()).exists)continue;
      await ref.set(doc)}catch(e){writeFail(e);return null}
    S.requests[no]={...doc,_id:no};IX=null;return no;
  }
  toast('Could not get a request number. Try again.');return null;
}
async function requestFor(costId){
  const c=S.costs[costId];if(!c||!can('request'))return null;
  return createRequest([{costId,job:c.job,desc:c.desc,supplier:c.supplier||'',amount:r3(num(c.total)),cancelled:false}],c.supplier?'Extra cost':'Extra cost: direct payment');
}
async function confirmPay(btn){
  if(!can('pay'))return;
  const r=S.requests[arg];if(!r)return;const picks=[];
  for(const l of r.lines){const key=r.no+'|'+l.costId;if(paySel[key]===undefined)continue;
    const s=lineState(r,l),amt=dec(paySel[key]);if(s.pending<=0.0005)continue;
    if(!amt||amt<=0)return toast(`Type an amount for "${l.desc}"`);
    if(amt>s.pending+0.0005)return toast(`"${l.desc}": only ${f(s.pending)} is pending`);
    picks.push({l,amt:r3(amt),paid:s.paid,key})}
  if(!picks.length)return toast('Tick the lines you paid');
  const date=$('#pdate').value||today(),method=$('#pmethod').value,ref=$('#pref').value.trim(),pcId=$('#pcashbook')?.value||'',cb=S.cashbooks[pcId],paidBy=($('#ppaidby')?.value||'').trim()||cb?.holder||myName||'';
  if(!armed(btn,`Tap again: ${f(sum(picks,p=>p.amt))} has been paid`))return;
  await recordPayments(r,picks,{date,method,ref,cb,paidBy},btn);
}
const METHOD_FOR={Cash:'Cash',Bank:'Bank transfer','Petty Cash':'Petty cash'};
async function payLine(btn){
  if(!can('pay'))return;
  const r=S.requests[arg],key=btn.dataset.key,l=r?.lines.find(x=>r.no+'|'+x.costId===key);if(!l)return;
  const s=lineState(r,l),amt=paySel[key]===undefined?s.pending:dec(paySel[key]),cb=S.cashbooks[lineCb[key]||''];
  if(s.pending<=0.0005)return toast('Nothing is pending on this line');
  if(!cb)return toast(cashbookList().length?'Choose the Payment Ledger for this line':'Add a Payment Ledger first (Payment Ledger page)');
  if(!amt||amt<=0)return toast(`Type an amount for "${l.desc}"`);
  if(amt>s.pending+0.0005)return toast(`"${l.desc}": only ${f(s.pending)} is pending`);
  if(!armed(btn,`Tap again: pay ${f(amt)} from ${cb.name}`))return;
  await recordPayments(r,[{l,amt:r3(amt),paid:s.paid,key}],{date:$('#pdate')?.value||today(),method:METHOD_FOR[cb.type]||$('#pmethod')?.value||METHODS[0],ref:$('#pref')?.value.trim()||'',cb,paidBy:cb.holder||myName||''},btn);
}
async function recordPayments(r,picks,{date,method,ref,cb,paidBy},btn){
  btn.disabled=true;let n=0,tot=0,stale=0;
  try{const lease=await db.doc('requests/'+r.no).acquire({holder:myId||uid('h'),ttlMs:8000});if(!lease.acquired){toast('Someone else is confirming this request. Try again.');btn.disabled=false;return}}
  catch(e){writeFail(e);btn.disabled=false;return}
  for(const p of picks){
    IX=null;if(p.amt>lineState(S.requests[r.no],p.l).pending+0.0005)continue;
    let pid=`P-${r.no}-${p.l.costId}-${Math.round(p.paid*1000)}`;while(S.payments[pid])pid+='b';
    try{if((await db.doc('payments/'+pid).get()).exists){stale++;continue}}catch(e){writeFail(e);break}
    if(!await put('payments/'+pid,{job:p.l.job,costId:p.l.costId,requestId:r.no,supplier:p.l.supplier,desc:p.l.desc,amount:p.amt,date,method,ref,cashbookId:cb?._id||'',cashbookName:cb?.name||'',paidByName:paidBy,...stamp()}))break;
    delete paySel[p.key];n++;tot+=p.amt}
  if(n)await logIt('Payment confirmed',`${r.no}: ${n} line${n>1?'s':''}, ${f(tot)}${cb?' · '+cb.name:''}${paidBy?' · by '+paidBy:''}`);
  toast(stale?'Not saved: someone else just paid this line.':n?`${n} line${n>1?'s':''} confirmed paid: ${f(tot)}`:'');done();
}
async function saveReceipt(F1){
  if(!canPostReceipt())return;
  const v=fd(F1),shown=S.stages[F1.dataset.id],amt=dec(v.amount);
  if(!amt||amt<=0)return toast('Type the amount');
  const jobDoc=S.jobs[shown.job];
  if(!jobDoc||jobDoc.closed)return toast('Cannot record or post a receipt on a closed job');
  const o=openReceipts(jobDoc).find(x=>x.id===shown._id),max=o?o.amount:r3(num(shown.amount)-num(shown.receivedAmt));
  if(amt>max+0.0005)return toast(`Only ${f(max)} is open on this stage`);
  const pendAmt=r3(sum(pendingRecsFor(shown._id),r=>r.amount));
  if(amt>r3(max-pendAmt)+0.0005)return toast(pendAmt>0.0005?(can('receipt')?'Pending receipt(s) already posted on this stage — approve or reject them in Receipts → Posted first':`Only ${f(Math.max(0,r3(max-pendAmt)))} remaining on this stage (${f(pendAmt)} already pending approval)`):`Only ${f(max)} is open on this stage`);
  const cb=S.cashbooks[v.cashbookId||''],by=(v.receivedByName||'').trim()||cb?.holder||myName||'',nowIso=new Date().toISOString();
  if(!can('receipt')){
    const recId=uid('REC-'),cust=S.jobs[shown.job]?.cust||'';
    if(!await put('receipts/'+recId,{job:shown.job,cust,stageId:shown._id,stage:shown.stage||'',amount:r3(amt),date:v.date,cashbookId:cb?._id||'',cashbookName:cb?.name||'',receivedByName:by,status:'pending',postedById:myId||null,postedByName:myName||'',postedByRole:role(),postedAt:nowIso,...stamp()}))return;
    await logIt('Receipt posted for approval',`Job ${shown.job} · ${shown.stage}: ${f(amt)} on ${dt(v.date)}`);
    toast('Receipt posted for Accounts/Admin approval');F1.remove();done();return;
  }
  let st,job;
  try{const ref=db.doc('stages/'+shown._id),lease=await ref.acquire({holder:myId||uid('h'),ttlMs:5000});
    if(!lease.acquired)return toast('Someone else is saving this stage. Try again.');
    st=(await ref.get()).data();job=(await db.doc('jobs/'+shown.job).get()).data()}catch(e){return writeFail(e)}
  if(amt>r3(num(st.amount)-num(st.receivedAmt))+0.0005){toast('Someone else just recorded a receipt here.');F1.remove();done();return}
  const hasT=job.tally!==null&&job.tally!==undefined&&job.tally!=='',cut=hasT?Math.min(amt,num(job.tally)):amt;
  const recId=F1.dataset.recId||(F1.dataset.recId=uid('REC-'));
  if(!await putAll([
    {op:'update',path:'stages/'+shown._id,expect:{receivedAmt:st.receivedAmt??null},data:{receivedAmt:r3(num(st.receivedAmt)+amt),receivedDate:v.date,tallyMiss:r3(num(st.tallyMiss)+amt-cut),cashbookId:cb?._id||'',cashbookName:cb?.name||'',receivedByName:by,...stamp()}},
    ...(hasT?[{op:'update',path:'jobs/'+shown.job,expect:{tally:job.tally},data:{tally:r3(num(job.tally)-cut)}}]:[]),
    {op:'set',path:'receipts/'+recId,expect:null,data:{job:shown.job,cust:job.cust||'',stageId:shown._id,stage:shown.stage||'',amount:r3(amt),date:v.date,cashbookId:cb?._id||'',cashbookName:cb?.name||'',receivedByName:by,status:'approved',postedById:myId||null,postedByName:myName||'',postedByRole:role(),postedAt:nowIso,approvedById:myId||null,approvedByName:myName||'',approvedAt:nowIso,...stamp()}}]))return;
  await logIt('Client receipt',`Job ${shown.job} · ${shown.stage}: ${f(amt)} on ${dt(v.date)}${cb?' · '+cb.name:''}${by?' · by '+by:''}`);toast('Receipt saved');F1.remove();done();
}

/* ---------- Excel & PDF exports ---------- */
const loadScript=(src,test)=>test()?Promise.resolve():new Promise((ok,no)=>{const s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=()=>{s.remove();no(new Error('load'))};document.head.appendChild(s)});
const loadXlsx=()=>loadScript('/vendor/xlsx.full.min.js',()=>window.XLSX);
async function saveFile(filename,data){
  const dl=await claude.use('downloads');if(!dl)return toast('Download is not available here');
  try{await dl.save({filename,data});toast('Saved')}catch(e){if(e?.code!=='declined')toast('Could not save the file')}
}
async function saveXlsx(filename,sheets){
  try{await loadXlsx()}catch(e){return toast('Could not load the Excel writer')}
  const wb=XLSX.utils.book_new();
  for(const [name,rows,widths] of sheets){const ws=XLSX.utils.aoa_to_sheet(rows);ws['!cols']=widths.map(w=>({wch:w}));XLSX.utils.book_append_sheet(wb,ws,name)}
  await saveFile(filename,XLSX.write(wb,{bookType:'xlsx',type:'array'}));
}
const personName=r=>r.byName||names[r.byId]||'';
const prTable=r=>({head:['Job','Customer','Cost line','Supplier',`Cost total (${CUR()})`,`Requested (${CUR()})`,`Paid (${CUR()})`,`Pending (${CUR()})`,'Status'],rows:reqSummary(r).ls.map(({l,s})=>[l.job,S.jobs[l.job]?.cust||'',l.desc,l.supplier||'',num(S.costs[l.costId]?.total),num(l.amount),s.paid,s.pending,s.status+(s.label?' - '+s.label:'')])});
function prXls(){if(!can('export'))return;const r=S.requests[arg],s=reqSummary(r),t=prTable(r);return saveXlsx(`${r.no} payment request.xlsx`,[['Payment request',[['Shades Oman CRM - Payment Request '+r.no],['Requested',dtm(r.at),'By',personName(r)],['Note',r.note||''],[],t.head,...t.rows,['','','',`TOTAL (${CUR()})`,'',r3(s.asked),r3(s.paid),r3(s.pending)]],[8,22,36,24,14,14,14,14,34]]])}
async function prPdf(){
  if(!can('export'))return;const r=S.requests[arg],s=reqSummary(r),t=prTable(r);
  const money=v=>num(v).toLocaleString('en-US',{minimumFractionDigits:3,maximumFractionDigits:3}),body=t.rows.map(x=>x.map((v,i)=>i>=4&&i<=7?money(v):String(v)));
  const foot=['','','',`TOTAL (${CUR()})`,'',money(s.asked),money(s.paid),money(s.pending),''],title=`Shades Oman CRM - Payment Request ${r.no}`,meta=`Requested ${dtm(r.at)}${personName(r)?' by '+personName(r):''}${r.note?'   Note: '+r.note:''}`;
  if(!/[^\x00-\xff]/.test(title+meta+body.flat().join(''))){
    try{await loadScript('/vendor/jspdf.umd.min.js',()=>window.jspdf);await loadScript('/vendor/jspdf.plugin.autotable.min.js',()=>window.jspdf?.jsPDF.API.autoTable)}catch(e){return toast('Could not load the PDF writer')}
    const doc=new window.jspdf.jsPDF({orientation:'landscape',unit:'mm',format:'a4'});
    doc.setFontSize(16);doc.text(title,14,16);doc.setFontSize(9);doc.text(doc.splitTextToSize(meta,268),14,23);
    doc.autoTable({startY:30,head:[t.head],body,foot:[foot],showFoot:'lastPage',styles:{fontSize:8,cellPadding:2},headStyles:{fillColor:[11,31,58]},footStyles:{fillColor:[240,238,235],textColor:20},didParseCell:h=>{if(h.column.index>=4&&h.column.index<=7)h.cell.styles.halign='right'}});
    let y=doc.lastAutoTable.finalY+22;if(y>190){doc.addPage();y=30}
    ['Requested by (Implementation)','Checked by','Paid by (Accounts)'].forEach((l,i)=>{doc.line(14+i*92,y,84+i*92,y);doc.text(l,14+i*92,y+5)});
    await saveFile(`${r.no} payment request.pdf`,doc.output('arraybuffer'));
  }else{
    const tr=a=>'<tr>'+a.map(v=>`<td dir="auto">${esc(v)}</td>`).join('')+'</tr>';
    await saveFile(`${r.no} payment request.html`,`<!DOCTYPE html><meta charset="utf-8"><title>${esc(r.no)}</title><style>@page{size:A4 landscape}body{font:12px sans-serif}table{border-collapse:collapse;width:100%}td{border:1px solid #999;padding:4px}</style><h2>${esc(title)}</h2><p dir="auto">${esc(meta)}</p><table>${tr(t.head)}${body.map(tr).join('')}${tr(foot)}</table><p style="margin-top:60px">Requested by ____________ &nbsp; Checked by ____________ &nbsp; Paid by ____________</p>`);
  }
}
const xlsLog=()=>saveXlsx(`Shades Oman Payment request log ${today()}.xlsx`,[['Log',[['Request','Requested at','Requested by','Job','Cost line','Supplier',`Requested (${CUR()})`,`Paid (${CUR()})`,`Pending (${CUR()})`,'Paid at','Hours','Status','Delay note'],...reqsSorted().flatMap(r=>reqSummary(r).ls.map(({l,s})=>[r.no,dtm(r.at),personName(r),l.job,l.desc,l.supplier||'',num(l.amount),s.paid,s.pending,s.lastAt?dtm(s.lastAt):'',l.cancelled?'':+(s.age/H).toFixed(1),s.status,s.label]))],[10,17,16,8,34,24,14,14,14,17,10,11,34]]]);
function xlsDash(){
  const sc=seesCost(),cur=CUR(),head=['Job','Customer','Category','Channel','Start date',`Sale incl. VAT (${cur})`,`Net Sales (${cur})`,'Cost status','Status','Remarks','Schedule',`Received (${cur})`,`Receivable (${cur})`,...(sc?[`Cost VAT incl. (${cur})`,`Variance (${cur})`,`Paid (${cur})`,`Payable (${cur})`,`GP (${cur})`,'GP %']:[])];
  const rows=[head,...dashJobs().map(j=>{const c=jobCalc(j),s=scheduleState(j);return [j.job,j.cust,categoryOf(j),channelLabel(j),startDate(j)||'',c.sale,c.net,costingState(j).label,effectiveStatus(j),j.implRemarks||j.progress||'',s.label,c.received,c.receivable,...(sc?[c.pending?'':c.total,c.variance,c.paid,c.payable,c.gp===null?'':c.gp,c.gpPct===null?'':+c.gpPct.toFixed(4)]:[])]})];
  return saveXlsx(`Shades Oman CRM dashboard ${today()}.xlsx`,[['Jobs',rows,head.map(()=>16)]]);
}
function xlsSum(){
  if(!can('export'))return;const cur=CUR(),{inc,wait,over,T,W,O}=summaryTotals(summaryRows());
  const line=({j,c,s,inc,st,remarks})=>[j.job,j.cust,categoryOf(j),channelLabel(j),c.sale,c.net,c.pending?'Costing pending':c.total,c.variance,c.paid,c.payable,s?s.label:'',st,remarks,inc?r3(c.net-c.total):'',inc&&c.net?+((c.net-c.total)/c.net).toFixed(4):''];
  const tot=(l,t,gp,pct)=>[l,'','','',t.sale,t.net,t.total,t.variance,t.paid,t.payable,'','','',gp,pct];
  const rows=[['Job','Customer','Category','Channel',`Sale incl. VAT (${cur})`,`Net Sales (${cur})`,`Cost VAT incl. (${cur})`,`Variance (${cur})`,`Paid (${cur})`,`Payable (${cur})`,'Schedule','Status','Remarks',`GP (${cur})`,'GP %'],...inc.map(line),tot(`TOTAL, costed (${cur})`,T,T.gp,T.net?+(T.gp/T.net).toFixed(4):'')];
  if(wait.length)rows.push([],['Awaiting costing'],...wait.map(line),tot('Awaiting costing',W,'',''));
  if(over.length)rows.push([],['General overhead'],...over.map(line));
  if(O.total)rows.push([],[`GP after general overhead (${cur})`,'','','','','','','','','','','','',r3(T.gp-O.total)]);
  return saveXlsx(`Shades Oman Job summary ${today()}.xlsx`,[['Job summary',rows,[12,24,18,20,14,14,15,12,14,14,12,18,36,14,8]]]);
}
function xlsSup(name){
  if(!can('export')||!seesCost())return;const cur=CUR(),rows=supplierData().filter(r=>!name||r.name===name),sm=[['Supplier','Job','Customer','Status',`Booked (${cur})`,`Paid (${cur})`,`Payable (${cur})`]],lg=[['Supplier','Job','Date','Particulars','Request / ref',`Cost booked (${cur})`,`Paid / Var (${cur})`,`Balance (${cur})`]];
  for(const r of rows)for(const x of r.jobs){sm.push([r.name,x.j.job,x.j.cust,jobStage(x.j),r3(x.booked),r3(x.paid),r3(x.payable)]);for(const e of supLedger(x.lines))lg.push([r.name,x.j.job,e.date||'',e.text,e.ref,e.booked||'',e.paid||'',e.bal])}
  sm.push([`TOTAL (${cur})`,'','','',r3(sum(rows,r=>r.booked)),r3(sum(rows,r=>r.paid)),r3(sum(rows,r=>r.payable))]);
  return saveXlsx(`Shades Oman Supplier ledger ${name?safeId(name)+' ':''}${today()}.xlsx`,[['Summary',sm,[28,9,24,18,14,14,14]],['Ledger',lg,[28,9,11,48,26,14,14,14]]]);
}
function xlsClosed(){
  if(!can('export'))return;const cur=CUR(),rows=closedRows(),sc=seesCost(),T=closedTotals(rows);
  const head=['Job','Customer','Category','Channel','Start date',...(sc?[`Sale incl. VAT (${cur})`,`Net Sales (${cur})`,`CRM Budget (${cur})`,`Cost Variance (${cur})`,`CRM Effective Exp (${cur})`,`Actual Tally Exp (${cur})`,`Diff Tally-CRM (${cur})`,`Proj. GP (${cur})`,`Actual GP (${cur})`]:[]),'Due date','Delivered','Delivery'];
  const body=rows.map(({j,c,crm,diff,proj,tally,actual,d})=>[j.job,j.cust,categoryOf(j),channelLabel(j),d.start.d||'',...(sc?[c.sale,c.net,c.budgetTotal,c.variance,crm===null?'':crm,tally===null?'':tally,diff===null?'':diff,proj===null?'':proj,actual===null?'':actual]:[]),d.due||'',d.done||'',d.label]);
  if(sc)body.push([`TOTAL (${cur})`,'','','','',r3(sum(rows,r=>r.c.sale)),T.net,r3(sum(rows,r=>r.c.budgetTotal)),T.variance,T.crm,T.tally,T.diff===null?'':T.diff,T.proj,T.actual===null?'':T.actual]);
  return saveXlsx(`Shades Oman Closed jobs ${today()}.xlsx`,[['Closed jobs',[head,...body],head.map(()=>15)]]);
}
function xlsVariances(){
  if(!can('export')||!seesCost())return;const cur=CUR(),booked=list('variances').sort((a,b)=>String(b.at||'').localeCompare(String(a.at||'')));
  const rows=[['Date','Job','Customer',`Budgeted CRM (${cur})`,`Paid (${cur})`,`Variance Booked (${cur})`,`Effective CRM (${cur})`,`Tally Actual (${cur})`,'Reason / Narration','By'],
    ...booked.map(v=>{const j=S.jobs[v.job],c=j?jobCalc(j):null;return [dtm(v.at),v.job,v.cust||j?.cust||'',num(v.originalBudget),num(v.paidAmt),num(v.amount),c?c.total:'',j&&dec(j.tallyCogs)!==null?num(j.tallyCogs):'',v.reason||'',personName(v)]})];
  rows.push(['TOTAL','','','','',r3(sum(booked,v=>v.amount)),'','','','']);
  return saveXlsx(`Shades Oman Cost variance ${today()}.xlsx`,[['Cost Variances',rows,[17,10,22,14,14,15,15,14,38,16]]]);
}
function xlsCash(){
  if(!can('export')||!seesCost())return;
  const cur=CUR(),L=cashForecast(F.overdue==='yes',F.includeUnreq==='yes',Number(F.horizon)||60,{chan:F.chan,cat:F.cat}),rows=cashJobRows(),{T,baseOpen,filtered,actualCash,projectedCash}=crmCashTotals(rows),M=crmCashMovements(rows);
  const startLabel=filtered?'Segment start (filtered)':'Opening cash';
  const fSheet=[['Date','Type','Job','Item',`In (${cur})`,`Out (${cur})`,`Balance (${cur})`],['','','',startLabel,0,0,L.open],...L.rows.map(r=>[r.date,r.kind,r.job,r.text,r.in||'',r.out||'',r.bal])];
  const jSheet=[['Job','Customer','Status',`Sale incl. VAT (${cur})`,`Net Sales (${cur})`,`Received (${cur})`,`Receivable (${cur})`,`Paid (${cur})`,`Payable (${cur})`,`Net cash (${cur})`],
    ...rows.map(({j,c,oh,netCash})=>[j.job,j.cust,oh?'Overhead':effectiveStatus(j),c.sale,c.net,c.received,c.receivable,c.paid,c.payable,netCash]),
    [`TOTAL (${cur})`,'','',T.sale,T.net,T.received,T.receivable,T.paid,T.payable,r3(T.received-T.paid)],
    [],[startLabel,baseOpen],[filtered?'Net segment cash':'Net CRM cash',actualCash],['Projected cash',projectedCash]];
  const mSheet=[['Date','Job','Item',`In (${cur})`,`Out (${cur})`,`Balance (${cur})`],['','',startLabel,0,0,M.baseOpen],...M.rows.map(r=>[r.date||'',r.job,r.text,r.in||'',r.out||'',r.bal])];
  return saveXlsx(`Shades Oman Cash flow ${today()}.xlsx`,[['Rolling Forecast',fSheet,[12,10,10,50,14,14,14]],['Job Cash Flow',jSheet,[10,24,18,14,14,14,14,14,14,14]],['Actual Movements',mSheet,[12,10,54,14,14,14]]]);
}
function xlsCashbooks(){
  if(!can('export')||!canCb())return;
  const cur=CUR(),cbs=cashbookList().map(cb=>({cb,L:cashbookLedger(cb)}));
  const sm=[['Payment Ledger','Type','Holder',`Opening (${cur})`,`Total In (${cur})`,`Total Out (${cur})`,`Balance (${cur})`,'Notes'],...cbs.map(({cb,L})=>[cb.name,cb.type||'Cash',cb.holder||'',L.opening,L.totalIn,L.totalOut,L.balance,cb.notes||''])];
  if(cbs.length)sm.push([`TOTAL (${cur})`,'','',r3(sum(cbs,x=>x.L.opening)),r3(sum(cbs,x=>x.L.totalIn)),r3(sum(cbs,x=>x.L.totalOut)),r3(sum(cbs,x=>x.L.balance)),'']);
  const tx=[['Payment Ledger','Date','Job','Type','Particulars','Received / Paid By',`In (${cur})`,`Out (${cur})`,`Balance (${cur})`]];
  for(const {cb,L} of cbs)for(const r of L.rows)tx.push([cb.name,r.date||'',r.job,r.kind,r.desc,r.by,r.inAmt||'',r.outAmt||'',r.bal]);
  return saveXlsx(`Shades Oman Payment ledgers ${today()}.xlsx`,[['Summary',sm,[26,12,20,14,14,14,14,32]],['Transactions',tx,[24,11,8,16,38,20,14,14,14]]]);
}
function xlsCrmLog(){
  const head=['Job #','Customer','Category','Channel','Job Date','Adv Receipt','Costed Date','Payment Req','Status','Remarks','Delivery Date','Actual Delivery','Schedule Status'];
  const rows=[head,...crmRows().map(j=>{const d=deliveryState(j),cs=costingState(j);return [j.job,j.cust,categoryOf(j),channelLabel(j),dt(startDate(j))||'',crmAdvSummary(j),j.costingDoneAt?dt(j.costingDoneAt):cs.label,crmReqSummary(j),effectiveStatus(j),j.implRemarks||'',d.planned?dt(d.planned):'',d.done?dt(d.done):'',scheduleState(j).label]})];
  return saveXlsx(`Shades Oman Job log ${today()}.xlsx`,[['Job Log',rows,head.map(()=>16)]]);
}
function xlsCategory(cat,chanKey,statKey,qKey){
  if(!can('export'))return;const cur=CUR(),sc=seesCost(),{filtered}=categoryHubRows({cat,chanKey,statKey,qKey});
  const head=['Job','Customer','Channel','Products / Scope','Cost status','Status',`Net Sales (${cur})`,...(sc?[`Cost VAT incl. (${cur})`,`GP (${cur})`]:[]),'Schedule'];
  const rows=[head,...filtered.map(j=>{const c=jobCalc(j);return [j.job,j.cust,channelLabel(j),j.desc||itemsSummaryText(j.items),costingState(j).label,effectiveStatus(j),c.net,...(sc?[c.pending?'':c.total,c.gp===null?'':c.gp]:[]),scheduleState(j).label]})];
  return saveXlsx(`Shades Oman ${safeId(cat)} ${today()}.xlsx`,[[cat.slice(0,31),rows,head.map(()=>16)]]);
}
function xlsReceipts(){
  if(!can('export'))return;const cur=CUR();
  const openRows=receiptRows().filter(r=>recJobMatch(r.j.job)&&((!F.from&&!F.to)||inRange(r.e.date)));
  const pendRows=list('receipts').filter(r=>r.status==='pending'&&recJobMatch(r.job));
  const appRows=list('receipts').filter(r=>r.status==='approved'&&recJobMatch(r.job));
  const openSheet=[['Expected','Job','Customer','Stage','Type',`Outstanding (${cur})`],...openRows.map(r=>[r.e.date||'',r.j.job,r.j.cust,r.x.stage,GATES[r.x.gate]||'Not tagged',r.x.amount])];
  const pendSheet=[['Posted at','Posted by','Job','Customer','Stage','Payment Ledger','Received by',`Amount (${cur})`],...pendRows.map(r=>[dtm(r.postedAt||r.at),r.postedByName||nm(r.postedById,''),r.job,r.cust||S.jobs[r.job]?.cust||'',r.stage||'',r.cashbookName||'',r.receivedByName||'',r.amount])];
  const appSheet=[['Date','Job','Customer','Stage','Payment Ledger','Received by','Approved by',`Amount (${cur})`],...appRows.map(r=>[r.date||dayOf(r.approvedAt||r.at)||'',r.job,r.cust||S.jobs[r.job]?.cust||'',r.stage||'',r.cashbookName||'',r.receivedByName||'',r.approvedByName||nm(r.approvedById,''),r.amount])];
  return saveXlsx(`Shades Oman Receipts ${today()}.xlsx`,[['Open Receipts',openSheet,[12,10,22,20,18,14]],['Pending Approval',pendSheet,[17,18,10,22,20,18,18,14]],['Approved',appSheet,[12,10,22,20,18,18,18,14]]]);
}
function xlsExtras(){
  if(!can('export'))return;const cur=CUR(),sc=seesCost();
  const head=['Date & time','Job','Customer','Type','Description','Qty','Unit',...(sc?[`Cost incl. VAT (${cur})`,'Supplier']:[]),'Entered by','Narration'];
  const rows=[head,...extrasSorted().map(x=>{const c=S.costs[x.costId],j=S.jobs[x.job];return [dtm(x.at),x.job,j?.cust||'',EXTRA_KINDS[x.kind]||'Extra',x.desc,x.qty,x.unit||'',...(sc?[c?c.total:'',c?.supplier||'']:[]),nm(x.byId,x.byName),x.note||'']})];
  return saveXlsx(`Shades Oman Extra costs ${today()}.xlsx`,[['Extra Costs',rows,head.map(()=>16)]]);
}
function quickExport(){
  if(!can('export'))return;
  return ({
    summary:xlsSum,crmlog:xlsCrmLog,requests:xlsLog,pr:prXls,cash:xlsCash,cashbooks:xlsCashbooks,
    suppliers:xlsSup,receipts:xlsReceipts,extra:xlsExtras,
    commercial:()=>xlsCategory(COMM_CFG.cat,COMM_CFG.chanKey,COMM_CFG.statKey,COMM_CFG.qKey),
    events:()=>xlsCategory(EV_CFG.cat,EV_CFG.chanKey,EV_CFG.statKey,EV_CFG.qKey),
  })[view]?.()
    ||(view==='jobs'&&F.jobs==='closed'?xlsClosed():view==='jobs'&&F.jobs==='variance'?xlsVariances():xlsDash());
}

/* ---------- table sorting ---------- */
const sortState={},tables=()=>$$('#main .scroll>table'),sortKey=i=>view+'|'+(({home:F.dash,jobs:F.jobs,cash:F.cashTab,commercial:F.commTab,events:F.evTab,receipts:F.recTab,admin:F.adminTab,materials:F.matTab,extra:F.extraTab,job:jobTab})[view]||'')+'|'+i;
function cellVal(td){const inp=td?.querySelector('input,select'),t=(inp?inp.value:td?td.innerText:'').split('\n')[0].replace(/^[▸▾]\s*/,'').trim();
  if(!t||t==='—')return null;const d=t.match(/^(\d{2})-([A-Z][a-z]{2})-(\d{2})/);if(d)return (+d[3])*10000+(MON.indexOf(d[2])/3+1)*100+(+d[1]);
  const x=Number(t.replace(/[,%+]/g,''));return isNaN(x)?t.toLowerCase():x}
function applySort(){
  tables().forEach((tb,i)=>{
    if(tb.hasAttribute('data-nosort')||!tb.querySelector(':scope>tbody>tr.click'))return;
    const st=sortState[sortKey(i)];
    [...tb.tHead.rows[0].cells].forEach((th,k)=>{th.classList.add('sortable');th.dataset.dir=st&&st.col===k?st.dir:''});
    if(!st||tb.dataset.paged)return;
    const body=tb.tBodies[0];let run=[];
    const cmp=(a,b)=>{const x=cellVal(a[0].cells[st.col]),y=cellVal(b[0].cells[st.col]);if(x===null||y===null)return (x===null)-(y===null);
      const r=typeof x==='number'&&typeof y==='number'?x-y:COLL.compare(String(x),String(y));return st.dir==='asc'?r:-r};
    const flush=before=>{run.sort(cmp);for(const g of run)for(const r of g)body.insertBefore(r,before);run=[]};
    for(const r of [...body.rows]){if(r.classList.contains('click'))run.push([r]);else if(r.classList.contains('detail')&&run.length)run[run.length-1].push(r);else flush(r)}
    flush(null);
  });
}

/* ---------- material import ---------- */
async function readMaterials(file){
  try{await loadXlsx()}catch(e){return toast('Could not load the Excel reader')}
  let rows;try{const wb=XLSX.read(await file.arrayBuffer(),{type:'array'});rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,defval:''})}catch(e){return toast('Could not read that file')}
  const hi=rows.findIndex(r=>r.some(c=>/^\s*(name|material|material name|description|item)\s*$/i.test(String(c))));
  if(hi<0)return toast('No header found. Add a column called Name or Material.');
  const head=rows[hi].map(c=>String(c).trim().toLowerCase()),col=re=>head.findIndex(h=>re.test(h));
  const cn=col(/^(name|material|material name|description|item)$/),cu=col(/^(unit|uom)$/),cr=col(/rate|price/),cc=col(/category|group/),seen=new Map();
  for(const r of rows.slice(hi+1)){const name=String(r[cn]||'').trim();if(!name)continue;const cat=cc>=0?String(r[cc]||'').trim():'',known=costCats().find(c=>c.toLowerCase()===cat.toLowerCase());
    seen.set(name.toLowerCase(),{name,unit:cu>=0?String(r[cu]||'').trim():'',rate:cr>=0&&dec(r[cr])>=0?dec(r[cr]):null,cat:known||cat||'Other'})}
  if(!seen.size)return toast('No material rows found');
  const have=new Set(list('materials').map(m=>m.name.toLowerCase()));
  matPlan={rows:[...seen.values()],added:[...seen.keys()].filter(k=>!have.has(k)).length};render(true);
}
async function matApply(btn){
  if(!can('master')||!matPlan)return;btn.disabled=true;const have=new Map(list('materials').map(m=>[m.name.toLowerCase(),m._id]));let n=0;
  for(const r of matPlan.rows){btn.textContent=`Saving ${n+1} of ${matPlan.rows.length}`;if(!await put('materials/'+(have.get(r.name.toLowerCase())||uid('M-')),{...r,...stamp()}))break;n++}
  matPlan=null;toast(`${n} materials imported`);done();
}

/* ---------- routing, sidebar navigation & chrome ---------- */
let view='home',arg=null,raf=0,forced=false,restoring=false,dataReady=new Set();
const VIEWS={home:vHome,summary:vSummary,crmlog:vCrmLog,sales:vSales,jobs:vJobs,commercial:vCommercial,events:vEvents,requests:vRequests,extra:vExtra,newrequest:vNewRequest,receipts:vReceipts,cash:vCash,notices:vNotices,materials:vMaterials,suppliers:vSuppliers,cashbooks:vCashbooks,admin:vAdmin};
const PAGE_TITLES={home:'Dashboard',summary:'Job Summary',crmlog:'Job Log',notices:'Notices',sales:'Sales & Bookings',extra:'Extra Cost',jobs:'Jobs & Costing',commercial:'Commercial Projects',events:'Events',requests:'Payment Requests',newrequest:'New Payment Request',receipts:'Receipts',cash:'Cash Flow & Forecast',materials:'Materials & Products',suppliers:'Suppliers',cashbooks:'Payment Ledger',admin:'Admin'};
const ICONS={
  home:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>',
  summary:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3v18h18"/><path d="m7 14 4-4 4 4 5-6"/></svg>',
  crmlog:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></svg>',
  notices:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
  extra:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>',
  sales:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><circle cx="7" cy="7" r="1.5"/></svg>',
  jobs:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
  commercial:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01"/></svg>',
  events:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
  requests:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></svg>',
  receipts:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 2v20l3-2 3 2 3-2 3 2 3-2 3 2V2z"/><path d="M8 7h8M8 11h8M8 15h5"/></svg>',
  cash:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/></svg>',
  materials:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m7.5 4.27 9 5.15M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/></svg>',
  suppliers:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>',
  cashbooks:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
  admin:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
};

function navGroups(){
  const ov=[['home','Dashboard'],...(seesCost()?[['summary','Job Summary']]:[]),['crmlog','Job Log'],['notices','Notices']];
  const sp=[['sales','Sales & Bookings'],['extra','Extra Cost'],['jobs','Jobs & Costing'],['commercial','Commercial Projects'],['events','Events']];
  const fo=[...(hasOpt('viewRequests')||can('request')||can('pay')?[['requests','Payment Requests']]:[]),['receipts','Receipts'],...(hasOpt('viewCash')&&seesCost()?[['cash','Cash Flow & Forecast']]:[])];
  const ms=[...(hasOpt('viewMaterials')||can('master')?[['materials','Materials & Products']]:[]),...(hasOpt('viewSuppliers')||can('master')?[['suppliers','Suppliers']]:[]),...(can('cash')?[['cashbooks','Payment Ledger']]:[]),...(isAdmin()?[['admin','Admin']]:[])];
  return [['Overview',ov],['Sales & Projects',sp],['Finance & Operations',fo],['Masters & System',ms]].filter(g=>g[1].length);
}
function route(){
  const h=(location.hash||'#home').slice(1);
  if(h.startsWith('job-')){view='job';arg=decodeURIComponent(h.slice(4))}else if(h.startsWith('pr-')){view='pr';arg=h.slice(3)}else{view=VIEWS[h]?h:'home';arg=null}
  for(const k in paySel)delete paySel[k];for(const k in draft)delete draft[k];
  document.body.classList.remove('sb-open');render(true);scrollTo(0,0);
}
function render(force){forced=forced||!!force;cancelAnimationFrame(raf);raf=requestAnimationFrame(draw)}

let lastNavHtml=null,lastCtaHtml=null,lastBannerHtml=null,lastNoticeKey=null,lastMainHtml=null;
function drawChrome(){
  const b=baseRole(),r=role(),w=$('#whoami'),whoKey=[b,viewAs,myName].join('|');
  if(w.dataset.k!==whoKey){w.dataset.k=whoKey;w.innerHTML=b?`<div class="sb-user-row"><b>${esc(myName||'Signed in')}</b><span class="role-badge">${esc(ROLES[b])}</span></div>${b==='admin'?`<label class="sb-viewas">View as <select id="viewas" aria-label="View as role"><option value="">Admin</option>${opts({sales:'Sales',impl:'Implementation',accounts:'Accounts'},viewAs)}</select></label>`:''}`:''}
  const titleEl=$('#page-title');
  if(titleEl)titleEl.textContent=view==='job'?`Job ${arg}`:view==='pr'?`Payment Request ${arg}`:(PAGE_TITLES[view]||'Shades Oman CRM');
  const setHtml=(el,prev,html,set)=>{if(prev!==html){el.innerHTML=html;set(html)}};
  if(!r){
    setHtml($('#nav'),lastNavHtml,'',v=>lastNavHtml=v);setHtml($('#top-cta'),lastCtaHtml,'',v=>lastCtaHtml=v);
    setHtml($('#banner'),lastBannerHtml,'',v=>lastBannerHtml=v);if(lastNoticeKey!=='h'){$('#top-notices').hidden=true;lastNoticeKey='h'}return;
  }
  const a=alerts(),red=a.filter(x=>x.lvl==='red'),cur=view==='job'?'jobs':view==='pr'||view==='newrequest'?'requests':view;
  const navHtml=navGroups().map(([grp,items])=>`<div class="sb-grp"><div class="sb-grp-lbl">${esc(grp)}</div>${items.map(([k,l])=>`<a href="#${k}" class="${cur===k?'on':''}" title="${esc(l)}">${ICONS[k]||''}<span class="sb-lbl">${esc(l)}</span>${k==='notices'&&a.length?`<i>${a.length}</i>`:''}</a>`).join('')}</div>`).join('');
  setHtml($('#nav'),lastNavHtml,navHtml,v=>lastNavHtml=v);

  const ctas=[];
  if(['sales','jobs'].includes(view)&&can('sale'))ctas.push('<button type="button" class="small gold" data-act="goNewSale">+ New Sale</button>');
  else if(view==='commercial'&&can('sale'))ctas.push('<button type="button" class="small gold" data-act="newCatSale" data-cat="Commercial Projects">+ New Commercial Project</button>');
  else if(view==='events'&&can('sale'))ctas.push('<button type="button" class="small gold" data-act="newCatSale" data-cat="Events">+ New Event</button>');
  else if(view==='requests'&&can('request'))ctas.push('<button type="button" class="small" data-act="goNewReq">+ Payment Request</button>');
  else if(view==='suppliers'&&can('master'))ctas.push('<button type="button" class="small" data-act="newSup">+ New Supplier</button>');
  else if(view==='cashbooks'&&canCb())ctas.push('<button type="button" class="small" data-act="newCb">+ New Payment Ledger</button>');
  if(can('export')&&(['home','summary','crmlog','requests','pr','cash','jobs','commercial','events','receipts','extra'].includes(view)||((view==='suppliers'||view==='cashbooks')&&seesCost())))ctas.push('<button type="button" class="small ghost" data-act="quickExport">Export</button>');
  setHtml($('#top-cta'),lastCtaHtml,ctas.join(''),v=>lastCtaHtml=v);

  const np=$('#top-notices'),nk=a.length?`${a.length}|${red.length?1:0}`:'h';
  if(lastNoticeKey!==nk){lastNoticeKey=nk;if(a.length){np.hidden=false;np.className='notice-pill'+(red.length?' red':'');np.textContent=`${a.length} notice${a.length===1?'':'s'}`}else np.hidden=true}
  const top=red.length?red:a,banHtml=view!=='notices'&&top.length?`<div class="alert ${red.length?'red':'amber'}"><span>${esc(top[0].text)}${top.length>1?` · and ${top.length-1} more`:''}</span><a href="#notices">See all notices</a></div>`:'';
  setHtml($('#banner'),lastBannerHtml,banHtml,v=>lastBannerHtml=v);
}

function draw(){
  if(restoring)return;
  const force=forced;forced=false;
  const rk=role();if(IX&&(IX.rk!==rk||Date.now()-IX.now>30000))IX=null;if(!IX)ix().rk=rk;
  const m=$('#main');if(!db){drawChrome();return}
  if(!isOwner&&!dataReady.has('roles'))return;
  drawChrome();
  const ae=document.activeElement;
  if(!force&&(m.querySelector('form[data-open] [data-dirty], form[data-dirty]')||(ae&&m.contains(ae)&&ae.matches('input:not([data-q]),textarea,select'))||m.querySelector('form[data-open]:not(#saleform:not([data-id]))')||m.querySelector('[data-sure="1"]')))return;
  if(!force&&ae?.dataset?.q){const map={summary:sumTable,jobs:jobsTable,suppliers:supTable,crmlog:crmTable,recJob:receiptsTable,commercial:commBody,events:evBody};if(map[ae.dataset.q]){lastMainHtml=null;$('#qbody').innerHTML=map[ae.dataset.q]();applySort();return}}
  if(!role()){lastMainHtml=null;m.innerHTML=myId?'<h1>Waiting for access</h1><p class="lead">Your sign-in is recorded. Ask Admin to give you a role (Sales, Implementation, or Accounts).</p>':'<h1>Sign in needed</h1>';return}
  const qName=ae&&m.contains(ae)&&ae.dataset?ae.dataset.q:null,qPos=qName&&typeof ae.selectionStart==='number'?ae.selectionStart:null;
  const html=view==='job'?vJob(arg):view==='pr'?vRequest(arg):VIEWS[view]();
  if(!force&&html===lastMainHtml&&m.dataset.v===view+'|'+arg)return;
  lastMainHtml=html;m.dataset.v=view+'|'+arg;m.innerHTML=html;
  applySort();
  if(qName){const ni=m.querySelector(`[data-q="${qName}"]`);if(ni){ni.focus();if(qPos!==null)try{ni.setSelectionRange(qPos,qPos)}catch(e){}}}
  resolveNames();
}
async function resolveNames(){
  if(!userCap||!wantNames.size)return;
  const ids=[...wantNames].filter(i=>!names[i]);wantNames.clear();if(!ids.length)return;
  const ps=await userCap.profiles(ids);let got=false;
  for(const id of ids)if(ps[id]?.name){names[id]=ps[id].name;got=true}
  if(got)render();
}

/* ---------- events ---------- */
function goSaleForm(cat=''){salePresetCat=cat;if(location.hash==='#sales')done();else location.hash='sales';setTimeout(()=>{const f1=$('#saleform');if(f1){f1.scrollIntoView({behavior:'smooth',block:'start'});f1.querySelector('[name=cust]')?.focus()}},60)}
const ACT={
  cancel:t=>{const f1=t.closest('form');f1?.remove();cancelAnimationFrame(raf);forced=true;draw()},
  dashStat:t=>{F.dashStatus=t.dataset.k||'all';done()},
  goNewSale:()=>goSaleForm(''),newCatSale:t=>goSaleForm(t.dataset.cat||''),goNewReq:()=>{reqJob='';location.hash='newrequest'},quickExport:()=>quickExport(),
  xlsVariances:()=>xlsVariances(),
  tab:t=>{const form=t.closest('form');if(!form)return;const tab=t.dataset.tab;for(const btn of form.querySelectorAll('.form-tab'))btn.classList.toggle('on',btn.dataset.tab===tab);for(const pane of form.querySelectorAll('.tab-pane'))pane.classList.toggle('on',pane.id===tab)},
  addSaleItem:t=>{const F1=t.closest('form');if(F1)F1.dataset.dirty='1';saleItems.push(makeDefaultItem(t.dataset.prod||catalog()[0].name));refreshItemsDom(F1)},
  rmSaleItem:t=>{const F1=t.closest('form');if(F1)F1.dataset.dirty='1';saleItems.splice(Number(t.dataset.idx),1);refreshItemsDom(F1)},
  pickVar:t=>{const F1=t.closest('form');if(F1)F1.dataset.dirty='1';const idx=Number(t.dataset.idx),it=saleItems[idx];if(it){it.variation=it.variation===t.dataset.var?'':t.dataset.var;refreshItemsDom(F1)}},
  catAddP:t=>{t.closest('form').dataset.dirty='1';catDraft.push({name:'',cat:'',items:[]});done()},
  catAddI:t=>{t.closest('form').dataset.dirty='1';catDraft[Number(t.dataset.p)]?.items.push({name:'',cat:'',sizes:[]});done()},
  catDelP:t=>{const p=catDraft[Number(t.dataset.p)];if(!p||!armed(t,`Tap again to delete ${p.name||'this product'}`))return;t.closest('form').dataset.dirty='1';catDraft.splice(Number(t.dataset.p),1);done()},
  catDelI:t=>{t.closest('form').dataset.dirty='1';catDraft[Number(t.dataset.p)]?.items.splice(Number(t.dataset.i),1);done()},
  catReset:()=>{catDraft=null;done()},
  syncFromItems:()=>{saleDescManual=false;saleAmtManual=false;syncSaleFromItems(true);toast('Synced scope & total from sales lines')},
  addStageRow:()=>$('#stbody').insertAdjacentHTML('beforeend',saleStageRow()),
  editSale:()=>{$('#saleedit').innerHTML=saleForm(S.jobs[arg])},
  delSale:async t=>{if(!isOwner||!isAdmin())return;const j=S.jobs[arg];if(!j||isOverhead(j))return;
    if((ix().paysByJob[j.job]||[]).length||stagesOf(j.job).some(s=>num(s.receivedAmt)>0.0005))return toast('Unpay payments and undo receipts on this job first');
    if(!armed(t,'Tap again to delete sale'))return;
    const ops=[];
    for(const c of ['stages','costs','receipts','extras','variances'])for(const d of list(c))if(d.job===j.job)ops.push({op:'delete',path:c+'/'+d._id});
    for(const r of list('requests')){if(!r.lines?.some(l=>l.job===j.job))continue;const rest=r.lines.filter(l=>l.job!==j.job);ops.push(rest.length?{op:'update',path:'requests/'+r.no,data:{lines:rest}}:{op:'delete',path:'requests/'+r.no})}
    ops.push({op:'delete',path:'jobs/'+j.job});
    for(let i=0;i<ops.length;i+=20)if(!await putAll(ops.slice(i,i+20)))return;
    await logIt('Sale deleted',`Job ${j.job} · ${j.cust}`);toast(`Sale ${j.job} deleted`);location.hash='sales'},
  openCosting:()=>{if(!can('cost')||costLocked(S.jobs[arg]))return;$('#lineform').innerHTML=costingForm(S.jobs[arg]);$('#costform').scrollIntoView({block:'start'})},
  ccAddItem:t=>{costCards.push({...makeDefaultItem(t.dataset.prod),key:uid('C'),costId:null,sub:false,matCat:'',unit:''});refreshCostCards()},
  ccAddMat:t=>{const i=Number(t.dataset.i),c=costCards[i];if(!c)return;let at=i+1;while(at<costCards.length&&costCards[at].sub&&costCards[at].key===c.key)at++;costCards.splice(at,0,blankMaterial(c.key));refreshCostCards();$(`[data-cc="${at}"][data-ccf="itemName"]`)?.focus()},
  ccRemove:t=>{costCards.splice(Number(t.dataset.i),1);refreshCostCards()},
  openVariance:t=>{const box=$('#cvedit');if(!box)return;box.innerHTML=varianceForm(t.dataset.id);box.scrollIntoView({block:'center'})},
  undoVariance:async t=>{if(!isAdmin())return;const v=S.variances[t.dataset.id];if(!v||!armed(t,'Tap again to reverse'))return;
    const ops=[{op:'delete',path:'variances/'+v._id}];
    for(const l of v.lines||[]){const c=S.costs[l.costId];if(c)ops.push({op:'update',path:'costs/'+l.costId,data:{varianceBooked:Math.max(0,r3(num(c.varianceBooked)-num(l.varianceAmt)))}})}
    if(await putAll(ops)){await logIt('Cost variance reversed',`Job ${v.job}: ${f(v.amount)} ${CUR()}`);toast('Cost variance reversed');done()}},
  goExtra:t=>{extraJob=t.dataset.job||'';extraNote=t.dataset.note||'';F.extraTab='add';if(location.hash==='#extra'){lastMainHtml=null;done()}else location.hash='extra';setTimeout(()=>$('#exform')?.scrollIntoView({block:'start'}),60)},
  xcOpen:t=>{extraCostFor=t.dataset.id;lastMainHtml=null;done();setTimeout(()=>$('#xcform')?.scrollIntoView({block:'center'}),60)},
  saveAndAsk:t=>{const F1=t.closest('form');F1.dataset.ask='1';F1.requestSubmit();delete F1.dataset.ask},
  jobTab:t=>{jobTab=t.dataset.k;
    for(const b of document.querySelectorAll('.jobtabs button')){const on=b.dataset.k===jobTab;b.classList.toggle('on',on);b.setAttribute('aria-selected',String(on))}
    for(const p of document.querySelectorAll('[data-jp]'))p.hidden=p.dataset.jp!==jobTab},
  xcCancel:t=>{extraCostFor='';delete t.closest('form').dataset.dirty;t.closest('form').remove();lastMainHtml=null;done()},
  addLine:t=>{$('#lineform').innerHTML=lineForm(t.dataset.k);$('#lineform input:not([type=hidden])').focus()},
  editLine:t=>{const c=S.costs[t.dataset.id];$('#lineform').innerHTML=lineForm(typeOf(c),c);$('#lf').scrollIntoView({block:'center'})},
  delLine:async t=>{const id=t.dataset.id,c=S.costs[id];if(!can('cost'))return;if(costLocked(S.jobs[c.job])&&!c.extra)return toast('Cost sheet is locked. Use Re-cost first.');if((ix().paysByCost[id]||[]).length)return toast('This line has payments. Admin must unpay first.');
    if(openReq(id)>0.0005)return toast('Cancel its payment request first');
    if(!armed(t,'Tap again to delete'))return;if(await del('costs/'+id)){await logIt('Cost line deleted',`Job ${c.job} · ${c.desc} · ${f(c.total)}`);t.closest('form').remove();done()}},
  submitCost:async t=>{if(!can('cost')||!armed(t,'Tap again to submit'))return;
    const j=S.jobs[arg],at=new Date().toISOString(),c=jobCalc(j),upd={costingDoneAt:at,costingById:myId||null,costingPending:false},rev=j.recostAt?(j.costRevs||[]).slice(-1)[0]:null;
    if(!j.jobStatus||j.jobStatus==='Awaiting Costing'){upd.jobStatus='Costed / Material Order';upd.jobStatusAt=at}
    if(j.recostAt){upd.recostAt=null;upd.costRevs=(j.costRevs||[]).map((r,i,a)=>i===a.length-1?{...r,newEx:r3(c.ex),newTotal:r3(c.total),closedAt:at,closedById:myId||null}:r)}
    if(await put('jobs/'+arg,upd,true)){await logIt(rev?'Revised cost sheet submitted':'Cost sheet submitted',rev?`Job ${arg} · Rev ${rev.no}: ${f(rev.total)} → ${f(c.total)}`:`Job ${arg}: ${f(c.total)}`);toast('Cost sheet submitted');done()}},
  recost:()=>{if(!can('cost')||!costLocked(S.jobs[arg]))return;$('#lineform').innerHTML=recostForm();$('#rvform input').focus()},
  reqForJob:()=>{reqJob=arg;location.hash='newrequest'},
  directPay:t=>{const row=document.getElementById('pf-'+t.dataset.id);row.hidden=false;row.firstElementChild.innerHTML=payLineForm(S.costs[t.dataset.id])},
  unpay:async t=>{if(!isAdmin())return;const p=S.payments[t.dataset.id];if(!armed(t,'Tap again to unpay'))return;if(await del('payments/'+p._id)){await logIt('Payment reversed (unpay)',`Job ${p.job} · ${p.desc} · ${f(p.amount)}${p.requestId?' · '+p.requestId:''}`);toast('Line is unpaid again');done()}},
  orderMat:async t=>{const j=S.jobs[arg];if(!can('stage')||!j||!costingState(j).done||j.materialOrderedAt||!armed(t,'Tap again: material is ordered'))return;
    if(await put('jobs/'+arg,{materialOrderedAt:new Date().toISOString()},true)){await logIt('Material ordered',`Job ${arg}`);done()}},
  doneStage:async t=>{if(!can('stage'))return;const k=t.dataset.k,j=S.jobs[arg];
    if(k==='deliveredAt'&&!deliveryState(j).unlocked)return;
    const g=installGate(j),isOverride=k==='installedAt'&&!g.ok;
    if(isOverride){if(!armed(t,'Client receipt missing — tap again to override & mark installed (CRITICAL notice)'))return}
    else if(!armed(t))return;
    const nextSt={fabDoneAt:'In Painting / Coating',paintDoneAt:'Ready for Delivery',deliveredAt:'Delivered',installedAt:'Installed / Handover'}[k];
    const at=new Date().toISOString();
    if(isOverride){
      const reason=installGateReason(g);
      const upd={installedAt:at,jobStatus:'Installed / Handover',jobStatusAt:at,installOverride:true,installOverrideAt:at,installOverrideById:myId||null,installOverrideByName:myName||'',installOverrideReason:reason};
      const entry={kind:'status',status:'Installed / Handover',title:'Installation Override (No Receipt)',note:reason,at,byId:myId||null,byName:myName||''};
      if(await appendStatusLog(arg,entry,upd)){await logIt('Installation override (no receipt)',`Job ${arg} → Installed / Handover (${reason})`);toast('Installation overridden without receipt — CRITICAL notice raised');done()}
      return;
    }
    const upd={[k]:at,...(nextSt?{jobStatus:nextSt,jobStatusAt:at}:{})};
    if(await put('jobs/'+arg,upd,true)){await logIt('Stage completed',`Job ${arg}: ${t.closest('.step').querySelector('b').textContent}`);done()}},
  undoStage:async t=>{if(!armed(t))return;if(await put('jobs/'+arg,{[t.dataset.k]:null},true)){await logIt('Stage undone',`Job ${arg}: ${t.closest('.step').querySelector('b').textContent}`);done()}},
  closeJob:async t=>{const j=S.jobs[arg],open=openReceipts(j),pends=pendingRecsForJob(arg);
    if(pends.length)return toast(`${pends.length} pending receipt(s) waiting approval — approve or reject them before closing`);
    if((open.length||!j.installedAt)&&!isAdmin())return;
    if(!armed(t,open.length?`${f(sum(open,x=>x.amount))} not received. Tap to close anyway`:'Tap again to close'))return;
    const at=new Date().toISOString();
    if(await put('jobs/'+arg,{closed:true,status:'Completed',jobStatus:'Completed',jobStatusAt:at,statusManual:true,closedAt:at,closedById:myId||null},true)){await logIt('Job closed',`Job ${arg}${open.length?' with '+f(sum(open,x=>x.amount))+' open':''}`);done()}},
  reopen:async()=>{if(await put('jobs/'+arg,{closed:false,status:'In progress',jobStatus:'Installed / Handover',statusManual:true},true)){await logIt('Job reopened',`Job ${arg}`);done()}},
  recv:t=>{const row=document.getElementById('rf-'+t.dataset.id);row.hidden=false;row.firstElementChild.innerHTML=recvForm(S.stages[t.dataset.id])},
  unrecv:async t=>{if(!isAdmin())return;const s=S.stages[t.dataset.id],j=S.jobs[s.job];if(!armed(t,'Tap again to undo'))return;
    const back=Math.max(0,r3(num(s.receivedAmt)-num(s.tallyMiss))),hasT=j.tally!==null&&j.tally!==undefined&&j.tally!=='',nowIso=new Date().toISOString();
    const appRecs=list('receipts').filter(r=>r.stageId===s._id&&r.status==='approved');
    const ops=[
      {op:'update',path:'stages/'+s._id,data:{receivedAmt:0,receivedDate:null,tallyMiss:0,cashbookId:'',cashbookName:'',receivedByName:'',...stamp()}},
      ...(hasT?[{op:'update',path:'jobs/'+j.job,data:{tally:r3(num(j.tally)+back)}}]:[]),
      ...appRecs.map(r=>({op:'update',path:'receipts/'+r._id,data:{status:'voided',voidedAt:nowIso,voidedById:myId||null,voidedByName:myName||''}}))
    ];
    if(await putAll(ops)){await logIt('Receipt undone',`Job ${s.job} · ${s.stage}: ${f(s.receivedAmt)}${appRecs.length?` (${appRecs.length} record${appRecs.length===1?'':'s'} voided)`:''}`);done()}},
  sendRequest:t=>sendRequest(t),editReq:()=>{if(!isAdmin()||!S.requests[arg])return;$('#reqedit').innerHTML=reqEditForm(S.requests[arg]);$('#reqedit input[name=note]')?.focus()},
  delReq:async t=>{if(!isAdmin())return;const r=S.requests[arg];if(!r)return;const s=reqSummary(r);
    if(s.paid>0.0005)return toast('This request has payments. Unpay them first before deleting.');
    if(!armed(t,'Tap again to delete'))return;
    if(await del('requests/'+r.no)){await logIt('Payment request deleted',`${r.no} · ${f(s.asked)}`);toast(`${r.no} deleted`);location.hash='requests'}},
  payAll:()=>{const r=S.requests[arg];for(const l of r.lines){const s=lineState(r,l);if(s.pending>0.0005)paySel[r.no+'|'+l.costId]=String(s.pending)}document.activeElement.blur();done()},confirmPay:t=>confirmPay(t),payLine:t=>payLine(t),
  cancelLine:async t=>{if(!can('request'))return;const r=S.requests[arg],i=Number(t.dataset.i);if(!armed(t,'Tap again to cancel'))return;
    const lines=r.lines.map((l,k)=>{if(k!==i)return {...l};const paid=lineState(r,l).paid;return paid>0.0005?{...l,amount:paid}:{...l,cancelled:true}});
    if(await put('requests/'+r.no,{lines},true)){await logIt('Request line cancelled',`${r.no} · ${r.lines[i].desc}`);done()}},
  prPdf:()=>prPdf(),
  closedDates:t=>{$('#cdedit').innerHTML=closedDatesForm(S.jobs[t.dataset.id]);$('#cdedit').scrollIntoView({block:'center'})},xlsSup:t=>xlsSup(t.dataset.name),
  newCb:()=>{$('#cbedit').innerHTML=cbForm();$('#cbedit input').focus()},editCb:t=>{$('#cbedit').innerHTML=cbForm(S.cashbooks[t.dataset.id]);$('#cbedit').scrollIntoView({block:'center'})},
  delCb:async t=>{if(!isAdmin())return;const id=t.dataset.id;if(armed(t,'Tap again to delete')&&await del('cashbooks/'+id)){if(cbOpen===id)cbOpen=null;await logIt('Payment ledger deleted',S.cashbooks[id]?.name||id);t.closest('form').remove();done()}},
  newSup:()=>{$('#supedit').innerHTML=supForm();$('#supedit input').focus()},newMat:()=>{if(!(isAdmin()||role()==='impl')||!can('master'))return;$('#matedit').innerHTML=matForm(null,true);$('#matedit input[name=name]')?.focus();$('#matedit').scrollIntoView({block:'center'})},editMat:t=>{if(!(isAdmin()||role()==='impl')||!can('master'))return;$('#matedit').innerHTML=matForm(S.materials[t.dataset.id]);$('#matedit').scrollIntoView({block:'center'})},
  delMat:async t=>{if(armed(t,'Tap again to delete')&&await del('materials/'+t.dataset.id)){t.closest('form').remove();done()}},
  matApply:t=>matApply(t),matCancel:()=>{matPlan=null;done()},editSup:t=>{$('#supedit').innerHTML=supForm(S.suppliers[t.dataset.id]);$('#supedit').scrollIntoView({block:'center'})},
  delCostCat:async t=>{if(!can('master'))return;const name=t.dataset.cat,cur=costCats();
    if(cur.length<=1)return toast('Keep at least one cost category');
    if(!armed(t,'Tap again to delete'))return;
    const next=cur.filter(c=>c!==name);
    if(await put('meta/settings',{...S.settings,costCategories:next,materialCategories:null})){if(mCat===name)mCat='';await logIt('Cost category deleted',name);toast(`Cost category "${name}" deleted`);done()}},
  resetCostCats:async t=>{if(!can('master')||!armed(t,'Tap again to restore defaults'))return;
    if(await put('meta/settings',{...S.settings,costCategories:[...CATS],materialCategories:null})){await logIt('Cost categories reset',`${CATS.length} defaults`);toast('Default cost categories restored');done()}},
  delSaleCat:async t=>{if(!can('master'))return;const key=t.dataset.key,cur=saleCats();
    if(cur.length<=1)return toast('Keep at least one sale category');
    const found=cur.find(c=>c.key===key);if(!found||!armed(t,'Tap again to delete'))return;
    const next=cur.filter(c=>c.key!==key);
    if(await put('meta/settings',{...S.settings,saleCategories:next})){await logIt('Sale category deleted',found.label);toast(`Sale category "${found.label}" deleted`);done()}},
  resetSaleCats:async t=>{if(!can('master')||!armed(t,'Tap again to restore defaults'))return;
    if(await put('meta/settings',{...S.settings,saleCategories:DEFAULT_SALE_CATS.map(x=>({...x}))})){await logIt('Sale categories reset',`${DEFAULT_SALE_CATS.length} defaults`);toast('Default sale categories restored');done()}},
  delChannel:async t=>{if(!isAdmin())return;const key=t.dataset.key,cur=saleChannels();
    if(cur.length<=1)return toast('Keep at least one sales channel');
    const found=cur.find(c=>c.key===key);if(!found||!armed(t,'Tap again to delete'))return;
    const next=cur.filter(c=>c.key!==key);
    if(await put('meta/settings',{...S.settings,saleChannels:next})){if(F.chan===key)F.chan='all';if(F.commChan===key)F.commChan='all';if(F.evChan===key)F.evChan='all';await logIt('Sales channel deleted',found.label);toast(`Sales channel "${found.label}" deleted`);done()}},
  resetChannels:async t=>{if(!isAdmin()||!armed(t,'Tap again to restore defaults'))return;
    if(await put('meta/settings',{...S.settings,saleChannels:DEFAULT_SALE_CHANNELS.map(x=>({...x}))})){await logIt('Sales channels reset',`${DEFAULT_SALE_CHANNELS.length} defaults`);toast('Default sales channels restored');done()}},
  resetRoleOpts:async t=>{if(!isAdmin()||!armed(t,'Tap again to reset defaults'))return;
    const ro={sales:[...DEFAULT_ROLE_OPTS.sales],impl:[...DEFAULT_ROLE_OPTS.impl],accounts:[...DEFAULT_ROLE_OPTS.accounts]};
    if(await put('meta/settings',{...S.settings,roleOptions:ro,salesSeesCost:false})){await logIt('Role options reset','Restored defaults');toast('Role options reset to defaults');done()}},
  viewDrawings:t=>{const mr=$('#modal-root');if(mr)mr.innerHTML=renderDrawingModal(t.dataset.id)},closeModal:()=>{const mr=$('#modal-root');if(mr)mr.innerHTML=''},
  delDrawing:async t=>{const job=t.dataset.job,fid=t.dataset.fid,j=S.jobs[job];if(!j||!(can('sale')||can('cost')||can('stage'))||!armed(t,'Tap again to remove'))return;
    if(await put('jobs/'+job,{drawings:(j.drawings||[]).filter(x=>x.id!==fid)},true)){await logIt('Drawing removed',`Job ${job}`);toast('Drawing removed');done()}},
  recPage:t=>{recPage=Math.max(0,Number(t.dataset.p)||0);done()},
  page:t=>{const pg=pages[t.dataset.key];if(!pg)return;pg.p=Math.max(0,Number(t.dataset.p)||0);const tb=t.closest('.pager')?.previousElementSibling;if(tb&&tb.getBoundingClientRect().top<0)tb.scrollIntoView({block:'start'});done()},
  approveRec:async t=>{if(!can('receipt'))return;const r=S.receipts[t.dataset.id];if(!r||r.status!=='pending')return;
    let st,job;
    try{const ref=db.doc('stages/'+r.stageId),lease=await ref.acquire({holder:myId||uid('h'),ttlMs:5000});
      if(!lease.acquired)return toast('Someone else is saving this stage. Try again.');
      st=(await ref.get()).data();job=(await db.doc('jobs/'+r.job).get()).data()}catch(e){return writeFail(e)}
    const amt=r3(num(r.amount)),open=r3(num(st.amount)-num(st.receivedAmt));
    if(!job||job.closed)return toast('Job is closed — reopen it or reject this pending receipt');
    if(amt<=0||amt>open+0.0005)return toast(`Only ${f(Math.max(0,open))} is open on this stage`);
    const hasT=job.tally!==null&&job.tally!==undefined&&job.tally!=='',cut=hasT?Math.min(amt,num(job.tally)):amt,recDate=r.date||today();
    if(!await putAll([
      {op:'update',path:'stages/'+r.stageId,expect:{receivedAmt:st.receivedAmt??null},data:{receivedAmt:r3(num(st.receivedAmt)+amt),receivedDate:recDate,tallyMiss:r3(num(st.tallyMiss)+amt-cut),cashbookId:r.cashbookId||'',cashbookName:r.cashbookName||'',receivedByName:r.receivedByName||'',...stamp()}},
      ...(hasT?[{op:'update',path:'jobs/'+r.job,expect:{tally:job.tally},data:{tally:r3(num(job.tally)-cut)}}]:[]),
      {op:'update',path:'receipts/'+r._id,expect:{status:'pending'},data:{status:'approved',approvedById:myId||null,approvedByName:myName||'',approvedAt:new Date().toISOString()}}]))return;
    await logIt('Receipt approved',`Job ${r.job} · ${r.stage}: ${f(amt)} on ${dt(recDate)}`);
    toast('Receipt approved');done()},
  rejectRec:async t=>{if(!can('receipt'))return;const r=S.receipts[t.dataset.id];if(!r||r.status!=='pending'||!armed(t,'Tap again to reject'))return;
    if(await put('receipts/'+r._id,{status:'rejected',rejectedById:myId||null,rejectedByName:myName||'',rejectedAt:new Date().toISOString()},true)){await logIt('Receipt rejected',`Job ${r.job} · ${r.stage}: ${f(r.amount)}`);toast('Receipt rejected');done()}}
};

const SUBMIT={
  saleform:saveSale,costform:saveCosting,cvform:saveVariance,exform:saveExtra,xcform:saveExtraCost,lf:saveLine,rcf:saveReceipt,bkform:F1=>restore(F1),
  lognoteform:async F1=>{if(!can('status'))return;const jobId=F1.dataset.job,note=(F1.elements.note?.value||'').trim();if(!note)return;
    const at=new Date().toISOString();if(await appendStatusLog(jobId,{kind:'other',title:'Log Note',note,at,byId:myId||null,byName:myName||''})){await logIt('Job log note',`Job ${jobId}: ${note}`);toast('Log note added');F1.reset();done()}},
  reqform:async F1=>{if(!isAdmin())return;const r=S.requests[F1.dataset.id];if(!r)return;const lines=[];
    for(let i=0;i<r.lines.length;i++){const l=r.lines[i],st=lineState(r,l),rm=!!F1.querySelector(`[name="rm_${i}"]`)?.checked;
      if(rm){if(st.paid>0.0005)return toast(`"${l.desc}" already has payments`);continue}
      if(l.cancelled){lines.push({...l});continue}
      const amt=dec(F1.elements['amt_'+i]?.value),c=S.costs[l.costId],maxAmt=r3(st.paid+(c?st.pending+requestable(c):0));
      if(!amt||amt<=0)return toast(`Type an amount for "${l.desc}"`);
      if(amt<st.paid-0.0005)return toast(`"${l.desc}": cannot be less than paid (${f(st.paid)})`);
      if(c&&amt>maxAmt+0.0005)return toast(`"${l.desc}": at most ${f(maxAmt)} allowed`);
      lines.push({...l,amount:r3(amt)})}
    const addId=F1.elements.add_cost?.value;
    if(addId){const c=S.costs[addId];if(c){const raw=F1.elements.add_amt?.value.trim(),amt=raw?dec(raw):requestable(c);
      if(!amt||amt<=0||amt>requestable(c)+0.0005)return toast(`Added line amount must be between 0 and ${f(requestable(c))}`);
      lines.push({costId:c._id,job:c.job,desc:c.desc,supplier:c.supplier||'',amount:r3(amt),cancelled:false})}}
    if(!lines.length)return toast('Keep at least one line or use Delete');
    const note=F1.elements.note.value.trim();
    if(await put('requests/'+r.no,{note,lines,editedAt:new Date().toISOString(),editedById:myId||null},true)){
      await logIt('Payment request edited',`${r.no} · ${lines.length} line(s) · ${f(sum(lines.filter(x=>!x.cancelled),x=>x.amount))}`);
      toast(`${r.no} updated`);F1.remove();done()}},
  rvform:async F1=>{const j=S.jobs[arg],reason=fd(F1).reason.trim();if(!can('cost')||j.closed||!costLocked(j))return;if(!reason)return toast('Type the reason');
    const at=new Date().toISOString(),c=jobCalc(j),no=(j.costRevs||[]).length+1,lines=linesOf(arg).map(l=>({type:typeOf(l),desc:l.desc,supplier:l.supplier||'',ex:num(l.ex),total:num(l.total)}));
    const rev={no,reason,openedAt:at,openedById:myId||null,prevDoneAt:j.costingDoneAt||null,ex:r3(c.ex),total:r3(c.total),lines};F1.querySelector('button').disabled=true;
    if(await put('jobs/'+arg,{recostAt:at,firstCostedAt:j.firstCostedAt||j.costingDoneAt||null,costingDoneAt:null,costingById:null,costRevs:[...(j.costRevs||[]),rev]},true)){await logIt('Re-costing opened',`Job ${arg} · Rev ${no}: ${reason}`);toast('Cost sheet reopened');F1.remove();done()}},
  implform:async F1=>{if(!can('stage'))return;const v=fd(F1);if([v.fabDays,v.paintDays].some(x=>x.trim()!==''&&!(dec(x)>=0)))return toast('Days must be 0 or more');
    const inf=inferStatusFromRemarks(v.implRemarks),upd={deliveryDate:v.deliveryDate||null,fabDays:dec(v.fabDays),paintDays:dec(v.paintDays),implRemarks:v.implRemarks.trim()};
    if(inf&&inf!==effectiveStatus(S.jobs[arg])){upd.jobStatus=inf;upd.jobStatusAt=new Date().toISOString()}
    if(await put('jobs/'+arg,upd,true)){toast('Saved');delete F1.dataset.dirty;done()}},
  dpf:async F1=>{if(!isAdmin())return;const v=fd(F1),c=S.costs[F1.dataset.id],amt=dec(v.amount);if(!amt||amt<=0||amt>dueOf(c)+0.0005)return toast(`Amount must be between 0 and ${f(dueOf(c))}`);
    const cb=S.cashbooks[v.cashbookId||''],paidBy=(v.paidByName||'').trim()||cb?.holder||myName||'';
    if(await put('payments/'+uid('P-'),{job:c.job,costId:c._id,supplier:c.supplier||'',desc:c.desc,amount:amt,date:v.date,method:v.method,ref:v.ref,cashbookId:cb?._id||'',cashbookName:cb?.name||'',paidByName:paidBy,note:v.why,...stamp()})){await logIt('Direct payment (no request)',`Job ${c.job} · ${c.desc} · ${f(amt)} · ${v.why}`);F1.remove();done()}},
  cashform:async F1=>{if(can('cash')&&await put('cash/opening',{amount:dec(fd(F1).amount),...stamp()})){toast('Opening cash saved');document.activeElement.blur();done()}},
  matform:async F1=>{if(!can('master'))return;const v=fd(F1),name=v.name.trim(),id=F1.dataset.id||uid('M-');if(v.rate.trim()!==''&&!(dec(v.rate)>=0))return toast('Rate must be 0 or more');
    if(list('materials').some(m=>m.name.toLowerCase()===name.toLowerCase()&&m._id!==id))return toast('That material is already in the list');
    if(await put('materials/'+id,{name,unit:v.unit.trim(),rate:dec(v.rate),cat:v.cat,...stamp()})){toast('Material saved');F.matTab='list';F1.reset();delete F1.dataset.dirty;if(F1.dataset.id||F1.dataset.inline)F1.remove();document.activeElement.blur();done()}},
  costcataddform:async F1=>{if(!can('master'))return;const name=(F1.elements.cat?.value||'').trim();
    if(!name)return toast('Type the cost category name');
    const cur=costCats();
    if(cur.some(c=>c.toLowerCase()===name.toLowerCase()))return toast('That cost category already exists');
    if(await put('meta/settings',{...S.settings,costCategories:[...cur,name],materialCategories:null})){await logIt('Cost category added',name);toast(`Cost category "${name}" added`);F1.reset();delete F1.dataset.dirty;document.activeElement?.blur();done()}},
  salecataddform:async F1=>{if(!can('master'))return;const label=(F1.elements.label?.value||'').trim(),needSupplier=!!F1.elements.needSupplier?.checked;
    if(!label)return toast('Type the sale category name');
    const cur=saleCats();
    if(cur.some(c=>c.label.toLowerCase()===label.toLowerCase()))return toast('That sale category already exists');
    let base=label.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'')||'sale_cat',key=base,n=2;
    while(cur.some(c=>c.key===key))key=`${base}_${n++}`;
    if(await put('meta/settings',{...S.settings,saleCategories:[...cur,{key,label,needSupplier}]})){await logIt('Sale category added',`${label}${needSupplier?' (supplier required)':''}`);toast(`Sale category "${label}" added`);F1.reset();delete F1.dataset.dirty;document.activeElement?.blur();done()}},
  chanaddform:async F1=>{if(!isAdmin())return;const label=(F1.elements.label?.value||'').trim();
    if(!label)return toast('Type the sales channel name');
    const cur=saleChannels();
    if(cur.some(c=>c.label.toLowerCase()===label.toLowerCase()))return toast('That sales channel already exists');
    let base=label.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'')||'channel',key=base,n=2;
    while(cur.some(c=>c.key===key))key=`${base}_${n++}`;
    if(await put('meta/settings',{...S.settings,saleChannels:[...cur,{key,label}]})){await logIt('Sales channel added',label);toast(`Sales channel "${label}" added`);F1.reset();delete F1.dataset.dirty;document.activeElement?.blur();done()}},
  supform:async F1=>{if(!can('master'))return;const v=fd(F1),name=v.name.trim(),id=F1.dataset.id||uid('sup-');
    if(!F1.dataset.id&&list('suppliers').some(s=>s.name.toLowerCase()===name.toLowerCase()))return toast('That supplier already exists');
    if(await put('suppliers/'+id,{name,trade:v.trade,phone:v.phone,terms:v.terms,...stamp()})){toast('Supplier saved');F1.remove();document.activeElement.blur();done()}},
  cbform:async F1=>{if(!canCb())return;const v=fd(F1),name=v.name.trim(),id=F1.dataset.id||uid('CB-');
    if(!name)return toast('Type the payment ledger name');
    const op=v.opening.trim()===''?0:dec(v.opening);if(op===null||op<0)return toast('Opening balance must be 0 or more');
    if(list('cashbooks').some(c=>c.name.toLowerCase()===name.toLowerCase()&&c._id!==id))return toast('That payment ledger name already exists');
    if(await put('cashbooks/'+id,{name,type:CB_TYPES.includes(v.type)?v.type:'Cash',holder:(v.holder||'').trim(),opening:r3(op),notes:(v.notes||'').trim(),...stamp()})){await logIt(F1.dataset.id?'Payment ledger updated':'Payment ledger added',name);toast('Payment ledger saved');F1.remove();document.activeElement.blur();done()}},
  catform:async F1=>{if(!can('master')||!catDraft)return;
    const sm=saleCatMap(),prods=catDraft.map(p=>({name:String(p.name||'').trim(),cat:sm[p.cat]?p.cat:'',items:p.items.map(x=>({name:String(x.name||'').trim(),...(sm[x.cat]?{cat:x.cat}:{}),...(x.sizes?.length?{sizes:x.sizes}:{})})).filter(x=>x.name)}));
    if(!prods.length)return toast('Keep at least one product');
    if(prods.some(p=>!p.name))return toast('Every product needs a name');
    const dup=prods.map(p=>p.name.toLowerCase()).find((n,i,a)=>a.indexOf(n)!==i);if(dup)return toast(`Two products are called “${dup}”`);
    if(await put('meta/settings',{...S.settings,productCatalog:prods})){await logIt('Products & items changed',prods.map(p=>p.name).join(', '));catDraft=null;toast('Products & items saved');delete F1.dataset.dirty;document.activeElement.blur();done()}},
  roleoptsform:async F1=>{if(!isAdmin())return;
    const roleOptions={sales:[],impl:[],accounts:[]};
    for(const rk of ['sales','impl','accounts'])for(const [,items] of ROLE_OPT_GROUPS)for(const [opt] of items){
      if(F1.querySelector(`[name="ro_${rk}_${opt}"]`)?.checked)roleOptions[rk].push(opt);
    }
    if(await put('meta/settings',{...S.settings,roleOptions,salesSeesCost:roleOptions.sales.includes('seeCost')})){
      await logIt('Role options updated',`Sales: ${roleOptions.sales.length}, Impl: ${roleOptions.impl.length}, Accounts: ${roleOptions.accounts.length}`);
      toast('Role options saved');delete F1.dataset.dirty;document.activeElement?.blur();done()}},
  setform:async F1=>{if(!isAdmin())return;const v=fd(F1),fb=dec(v.fabDays),pt=dec(v.paintDays),dd=dec(v.deliverDays),vr=dec(v.vatRate),cur=(v.currency||'OMR').trim()||'OMR';
    if(fb===null||pt===null||dd===null||vr===null||fb<0||pt<0||dd<0||vr<0||vr>50)return toast('Enter valid numbers for days and VAT %');
    const limits=Object.fromEntries(Object.values(SLA_STEPS).map(s=>[s.key,dec(v[s.key])]));
    if(Object.values(limits).some(x=>x===null||x<=0))return toast('Type each time limit as hours, more than 0');
    const nextSet={...S.settings,...limits,currency:cur,vatRate:vr,fabDays:fb,paintDays:pt,deliverDays:dd,countStart:v.countStart};
    if(await put('meta/settings',nextSet)){await logIt('Settings changed',`Currency ${cur}, VAT ${vr}%, Fab ${fb}d, Paint ${pt}d, Delivery ${dd}d`);toast('Settings saved');delete F1.dataset.dirty;document.activeElement.blur();done()}},
  cdform:async F1=>{if(!can('stage'))return;const v=fd(F1),id=F1.dataset.id,j=S.jobs[id],upd={deliveryDate:v.deliveryDate||null};if(!j.bookedAt)upd.startOn=v.startOn||null;
    const start=j.bookedAt?dayOf(j.bookedAt):v.startOn||startDate({...j,startOn:null}),was=j.deliveredAt?dayOf(j.deliveredAt):'';
    if(v.deliveredAt!==undefined&&v.deliveredAt!==was){if(v.deliveredAt&&v.deliveredAt>today())return toast('Delivered date cannot be in the future');upd.deliveredAt=v.deliveredAt||null;upd.deliveredManual=!!v.deliveredAt}
    const done1=v.deliveredAt!==undefined?v.deliveredAt:was;if(done1&&start&&done1<start)return toast('Delivered date is before the start date');
    if(await put('jobs/'+id,upd,true)){S.jobs[id]={...S.jobs[id],...upd};IX=null;await logIt('Closed job dates saved',`Job ${id}`);toast('Dates saved');F1.remove();document.activeElement.blur();done()}},
  drawform:async F1=>{if(!(can('sale')||can('cost')||can('stage')))return;const id=F1.dataset.job,j=S.jobs[id];if(!j||j.closed)return;const btn=F1.querySelector('button');btn.disabled=true;
    const up=await uploadDrawings(id,F1);btn.disabled=false;if(up===null)return;if(!up.length)return toast('Choose a Technical or Site drawing file first');
    if(await put('jobs/'+id,{drawings:[...(j.drawings||[]),...up]},true)){await logIt('Drawings uploaded',`Job ${id}: ${up.map(x=>x.name).join(', ')}`);toast(`${up.length} drawing${up.length===1?'':'s'} uploaded`);F1.reset();delete F1.dataset.dirty;done()}}
};

document.addEventListener('submit',async e=>{e.preventDefault();const F1=e.target,fn=SUBMIT[F1.id];if(fn)await fn(F1)});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){const mr=$('#modal-root');if(mr?.innerHTML){mr.innerHTML='';return}}
  if(e.key==='Enter'&&e.target.matches('[data-quick-remark]')){e.preventDefault();e.target.blur();return}
  if((e.key==='Enter'||e.key===' ')&&e.target.matches('.kpi[data-go]')){e.preventDefault();e.target.click()}
});
document.addEventListener('click',async e=>{
  if(e.target.id==='draw-modal-back'){$('#modal-root').innerHTML='';return}
  if(e.target.id==='sb-backdrop'){document.body.classList.remove('sb-open');return}
  if(e.target.closest('#menu-btn')){document.body.classList.toggle('sb-open');return}
  if(e.target.closest('#sb-collapse')){const c=document.body.classList.toggle('sb-collapsed');localStorage.setItem('shades_sb_col',c?'1':'0');$('#sb-collapse').textContent=c?'▶':'◀';return}
  if(e.target.closest('#theme-btn')){const cur=document.documentElement.dataset.theme||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'),next=cur==='dark'?'light':'dark';document.documentElement.dataset.theme=next;localStorage.setItem('shades_theme',next);$('#theme-btn').textContent=next==='dark'?'☀':'☾';return}
  const th=e.target.closest('th.sortable');
  if(th){const i=tables().indexOf(th.closest('table')),k=sortKey(i),st=sortState[k];if(!st||st.col!==th.cellIndex)sortState[k]={col:th.cellIndex,dir:'asc'};else if(st.dir==='asc')st.dir='desc';else{delete sortState[k];done();return}if(th.closest('table').dataset.paged)done();else applySort();return}
  const tile=e.target.closest('.kpi[data-go]');
  if(tile){if(tile.dataset.dash)F.dash=tile.dataset.dash;if(location.hash==='#'+tile.dataset.go)done();else location.hash=tile.dataset.go;return}
  const t=e.target.closest('button,tr.click');if(!t)return;
  if(t.matches('tr.click')){if(e.target.closest('a,input,select,button'))return;if(t.dataset.sup){supOpen=supOpen===t.dataset.sup?null:t.dataset.sup;done();return}if(t.dataset.cb){cbOpen=cbOpen===t.dataset.cb?null:t.dataset.cb;done();return}if(t.dataset.job)location.hash='job-'+t.dataset.job;else if(t.dataset.pr)location.hash='pr-'+t.dataset.pr;return}
  const d=t.dataset;if(d.seg){F[d.seg]=d.k;if(d.seg==='recTab')recPage=0;done()}else if(d.act&&ACT[d.act])await ACT[d.act](t);else if(t.id==='bkdown')backupDown();
});
document.addEventListener('input',e=>{
  const t=e.target,F1=t.closest('form');if(F1)F1.dataset.dirty='1';
  if(t.dataset.q){Q[t.dataset.q]=t.value;if(t.dataset.q==='recJob')recPage=0;const map={summary:sumTable,jobs:jobsTable,suppliers:supTable,crmlog:crmTable,recJob:receiptsTable,commercial:commBody,events:evBody};if(map[t.dataset.q]){lastMainHtml=null;$('#qbody').innerHTML=map[t.dataset.q]();applySort()}else done();return}
  if(['reqnote','pdate','pmethod','pref','pcashbook','ppaidby'].includes(t.id))draft[t.id]=t.value;
  if(t.id==='ppaidby'||(F1?.id==='rcf'&&t.name==='receivedByName')||(F1?.id==='dpf'&&t.name==='paidByName')){t.dataset.custom=t.value.trim()?'1':'';delete t.dataset.auto}
  if(t.id==='mq'){mQ=t.value;filterMatRows();return}
  if(F1?.id==='lf'){
    if(t.name==='desc'&&F1.dataset.type==='material'){const inp=F1.querySelector('[name=desc]'),m=list('materials').find(x=>x.name.toLowerCase()===inp.value.trim().toLowerCase());F1.querySelector('[data-newmat]').hidden=!!m||!inp.value.trim();if(m){F1.elements.unit.value=m.unit||'';if(m.rate!==null&&m.rate!==undefined)F1.elements.rate.value=m.rate;if(costCats().includes(m.cat)){F1.elements.cat.value=m.cat;F1.elements.element.value=elementOf({cat:m.cat})}}}
    if(t.name==='cat')F1.elements.element.value=elementOf({cat:t.value});
    if(t.name==='supplier'){const isNew=t.value==='__new';F1.querySelector('[data-newsup]').hidden=!isNew;F1.elements.sup_name.required=isNew;if(isNew)F1.elements.sup_name.focus()}
  }
  if(t.dataset.cc!==undefined){const i=Number(t.dataset.cc),c=costCards[i],fl=t.dataset.ccf;if(c){c[fl]=t.value;
    if((fl==='qty'||fl==='rate')&&dec(c.rate)!==null){c.amount=String(r3((dec(c.qty)??0)*dec(c.rate)));const a=$(`[data-cc="${i}"][data-ccf="amount"]`);if(a)a.value=c.amount}
    if(fl==='itemName'&&c.sub){const m=list('materials').find(m=>m.name.toLowerCase()===t.value.trim().toLowerCase());if(m){c.matCat=m.cat||c.matCat;c.unit=m.unit||c.unit;if(dec(c.rate)===null&&num(m.rate)){c.rate=String(m.rate);c.amount=String(r3((dec(c.qty)??1)*num(m.rate)))}
      for(const [k,v] of [['unit',c.unit],['rate',c.rate],['amount',c.amount]]){const el=$(`[data-cc="${i}"][data-ccf="${k}"]`);if(el)el.value=v}const s=$(`[data-ccmatcat="${i}"]`);if(s)s.value=c.matCat}}
    $('#cost-totals').innerHTML=costTotalsHtml()}return}
  if(t.dataset.catF){const p=catDraft?.[Number(t.dataset.catP)],x=t.dataset.catI===undefined?p:p?.items[Number(t.dataset.catI)];if(x)x[t.dataset.catF]=t.dataset.catF==='sizes'?t.value.split(',').map(s=>s.trim()).filter(Boolean):t.value;return}
  if(F1?.id==='saleform'){
    if(t.name==='job'){updateDupCheck(F1);return}
    if(t.dataset.itemField==='itemName'){const idx=Number(t.dataset.idx),it=saleItems[idx];if(it){const before=catItem(it);it.itemName=t.value;const ci=catItem(it);
      if(ci!==before){if(ci&&saleCatMap()[ci.cat])it.category=ci.cat;if(!saleCatNeedsSup(it.category)){it.supplier='';it.newSupplier=false}if(!(ci?.sizes||[]).includes(it.variation))it.variation='';
        const pos=t.selectionStart;refreshItemsDom(F1);const ni=F1.querySelector(`[data-item-field="itemName"][data-idx="${idx}"]`);if(ni){ni.focus();try{ni.setSelectionRange(pos,pos)}catch(e){}}}
      syncSaleFromItems(false)}return}
    if(t.dataset.itemField){const idx=Number(t.dataset.idx),fld=t.dataset.itemField,it=saleItems[idx];if(it){it[fld]=t.value;if(fld==='qty'||fld==='rate'||fld==='discount'){const q=dec(it.qty)??0,r=dec(it.rate),d=Math.max(0,dec(it.discount)||0);if(r!==null){it.amount=String(Math.max(0,r3(q*r-d)));const aInp=F1.querySelector(`[data-item-field="amount"][data-idx="${idx}"]`);if(aInp)aInp.value=it.amount}}syncSaleFromItems(false)}return}
    if(t.name==='desc')saleDescManual=true;if(t.name==='sale')saleAmtManual=true;
    updateSaleMath(F1);
  }
  if(t.dataset.reqamt){const id=t.dataset.reqamt;if(t.value.trim()==='')delete reqSel[id];else reqSel[id]=t.value;const c=$(`[data-req="${id}"]`);if(c)c.checked=reqSel[id]!==undefined;$('#reqtotal').textContent=reqTotalText()}
  if(t.dataset.payamt){const k=t.dataset.payamt;if(t.value.trim()==='')delete paySel[k];else paySel[k]=t.value;const c=$(`[data-paychk="${k}"]`);if(c)c.checked=paySel[k]!==undefined}
});
document.addEventListener('invalid',e=>{const p=e.target.closest?.('.tab-pane');if(!p||p.classList.contains('on'))return;const b=p.closest('form')?.querySelector(`.form-tab[data-tab="${p.id}"]`);if(b)ACT.tab(b)},true);
function filterMatRows(){const q=mQ.toLowerCase(),mc=mCat;for(const r of $$('[data-mrow]'))r.hidden=(!!q&&!r.dataset.mrow.includes(q))||(!!mc&&r.dataset.mcat!==mc)}
document.addEventListener('change',async e=>{
  const t=e.target,d=t.dataset;
  if(t.id==='mcat'){mCat=t.value;filterMatRows();return}
  if(t.id==='viewas'){viewAs=t.value;t.blur();done()}
  else if(t.id==='pcashbook'||((t.closest('#rcf')||t.closest('#dpf'))&&t.name==='cashbookId')){const cb=S.cashbooks[t.value],inp=t.id==='pcashbook'?$('#ppaidby'):t.closest('form')?.querySelector(t.closest('#rcf')?'[name=receivedByName]':'[name=paidByName]');if(inp&&cb?.holder&&(!inp.dataset.custom||inp.dataset.auto==='1'||!inp.value.trim())){inp.value=cb.holder;inp.dataset.auto='1';delete inp.dataset.custom}if(t.id==='pcashbook'){draft.pcashbook=t.value;if(inp)draft.ppaidby=inp.value}}
  else if(d.itemProd!==undefined){const idx=Number(d.itemProd),F1=t.closest('form');if(F1)F1.dataset.dirty='1';const it=saleItems[idx];if(it){const nx=makeDefaultItem(t.value);saleItems[idx]={...nx,qty:it.qty,rate:it.rate,discount:it.discount,amount:it.amount,narration:it.narration,note:it.note,customSpec:it.customSpec};refreshItemsDom(F1)}}
  else if(d.itemCat!==undefined){const idx=Number(d.itemCat),F1=t.closest('form'),it=saleItems[idx];if(F1)F1.dataset.dirty='1';if(it){it.category=t.value;if(!saleCatNeedsSup(it.category)){it.supplier='';it.newSupplier=false}refreshItemsDom(F1)}}
  else if(d.itemSup!==undefined){const idx=Number(d.itemSup),F1=t.closest('form'),it=saleItems[idx];if(F1)F1.dataset.dirty='1';if(it){it.newSupplier=t.value==='__new';it.supplier=it.newSupplier?'':t.value;refreshItemsDom(F1);if(it.newSupplier)F1.querySelector(`[data-item-field="supplier"][data-idx="${idx}"]`)?.focus()}}
  else if(d.filter){if(d.filter==='period'){const k=t.value;F.period=k;F.from=k==='month'?today().slice(0,8)+'01':k==='30'?addDays(today(),-30):'';F.to=k==='all'?'':k==='custom'?F.to:today()}else{F[d.filter]=t.value;if(d.filter==='from'||d.filter==='to')F.period='custom'}if(['period','from','to'].includes(d.filter))recPage=0;done()}
  else if(d.tcogs){if(!can('tally'))return;const id=d.tcogs,old=dec(S.jobs[id].tallyCogs),raw=t.value.trim(),v=dec(raw);if(raw!==''&&(v===null||v<0)){toast('Type Actual Tally Exp as a positive amount');t.value=old??'';return}
    const val=v===null?null:r3(v);if(val===old)return;
    if(await put('jobs/'+id,{tallyCogs:val,tallyCogsById:myId||null,tallyCogsAt:new Date().toISOString()},true)){S.jobs[id]={...S.jobs[id],tallyCogs:val};IX=null;refreshClosed(id);if(view==='job')done();toast('Actual Tally Exp saved');await logIt('Actual Tally Exp entered',`Job ${id}: ${old===null?'blank':f(old)} → ${val===null?'blank':f(val)}`)}else t.value=old??''}
  else if(d.quickStatus){const id=d.quickStatus;t.disabled=true;if(!await setJobStatus(id,t.value)){t.disabled=false;t.value=effectiveStatus(S.jobs[id])}}
  else if(d.quickRemark){const id=d.quickRemark;t.disabled=true;if(!await setJobRemark(id,t.value))t.disabled=false}
  else if(d.reqjob!==undefined){reqJob=t.value;done()}
  else if(d.req){const c=S.costs[d.req],inp=$(`[data-reqamt="${d.req}"]`);if(t.checked){reqSel[d.req]=String(requestable(c));inp.value=reqSel[d.req]}else{delete reqSel[d.req];inp.value=''}$('#reqtotal').textContent=reqTotalText()}
  else if(t.name==='addCost'&&t.closest('#exform')){t.closest('form').querySelector('[data-costonly]').hidden=!t.checked}
  else if(t.name==='supplier'&&t.closest('#exform,#xcform')){const F1=t.closest('form'),isNew=t.value==='__new';F1.querySelector('[data-newsup]').hidden=!isNew;F1.elements.sup_name.required=isNew;if(isNew)F1.elements.sup_name.focus()}
  else if(d.cccat!==undefined){const c=costCards[Number(d.cccat)];if(c){c.category=t.value;if(!saleCatNeedsSup(c.category)){c.supplier='';c.newSupplier=false}refreshCostCards()}}
  else if(d.ccsup!==undefined){const i=Number(d.ccsup),c=costCards[i];if(c){c.newSupplier=t.value==='__new';c.supplier=c.newSupplier?'':t.value;refreshCostCards();if(c.newSupplier)$(`[data-cc="${i}"][data-ccf="supplier"]`)?.focus()}}
  else if(d.ccmatcat!==undefined){const c=costCards[Number(d.ccmatcat)];if(c)c.matCat=t.value}
  else if(d.linecb!==undefined){lineCb[d.linecb]=t.value}
  else if(d.paychk){const k=d.paychk,inp=$(`[data-payamt="${k}"]`);if(t.checked){paySel[k]=inp.placeholder;inp.value=paySel[k]}else{delete paySel[k];inp.value=''}}
  else if(d.gate){if(can('sale')&&await put('stages/'+d.gate,{gate:t.value,gateById:myId||null},true)){toast('Stage type saved');t.blur();done()}}
  else if(d.role){if(!isAdmin())return;const id=d.role,v=t.value;t.blur();const ok=v?await put('roles/'+id,{role:v,...stamp()}):await del('roles/'+id);if(ok){await logIt('Role changed',`${names[id]||'A user'}: ${ROLES[v]||'No access'}`);toast('Role saved');done()}}
  else if(t.id==='matfile'&&t.files[0])readMaterials(t.files[0]);
});

/* ---------- backup and restore ---------- */
const backupHtml=()=>`<h2>Backup and restore</h2><p class="note">Download all saved data as one file, or restore it into this copy.</p><div class="bar"><button type="button" class="ghost" id="bkdown">Download backup (.json)</button></div><form class="card" id="bkform"><div class="grid"><label>Backup file (.json)<input type="file" name="bk" accept=".json,application/json" required></label></div><div class="act"><button>Restore backup</button></div></form><p class="note" id="bkmsg">${esc(bkText)}</p>`;
let bkText='';const bkSay=t=>{bkText=t;const e=document.getElementById('bkmsg');if(e)e.textContent=t};
async function backupDown(){
  const out={app:'shades-oman-crm',version:2,exportedAt:new Date().toISOString(),exportedBy:who.value,collections:{}};
  for(const c of COLS){out.collections[c]={};for(const d of list(c)){const x={...d};delete x._id;out.collections[c][d._id]=x}}
  out.collections.meta={settings:{...S.settings}};if(S.cash.opening)out.collections.cash={opening:strip(S.cash.opening)};
  await saveFile('Shades Oman CRM backup '+today()+'.json',new TextEncoder().encode(JSON.stringify(out,null,1)));
}
async function restore(F1){
  if(!isAdmin())return;const file=F1.bk.files[0];if(!file)return;document.activeElement?.blur();
  let data;try{data=JSON.parse(await file.text())}catch(e){return bkSay('That file is not a valid JSON backup.')}
  const C=data?.collections;if(!C||typeof C!=='object')return bkSay('That file is not a backup from this app.');
  const ops=[];for(const c of [...COLS,'meta','cash']){const g=C[c];if(!g||typeof g!=='object')continue;for(const id in g)if(/^[A-Za-z0-9_.~:@+-]+$/.test(id)&&g[id]&&typeof g[id]==='object')ops.push([c+'/'+id,g[id]])}
  if(!ops.length)return bkSay('No records found in that file.');
  const btn=F1.querySelector('button');if(Object.keys(S.jobs).length&&btn.dataset.sure!=='1'){btn.dataset.sure='1';btn.textContent=`This copy already has data. Tap again to write ${ops.length} records`;return}
  btn.disabled=true;restoring=true;let n=0,bad=0;
  for(const [path,d] of ops){bkSay(`Restoring ${n+1} of ${ops.length}…`);try{await db.doc(path).set(d);n++}catch(e){if(e?.code==='invalid_argument'){restoring=false;return bkSay('Your access does not allow this.')}bad++}}
  restoring=false;IX=null;bkSay(`Restored ${n} records${bad?`, ${bad} failed`:''}.`);toast(`Restored ${n} records`);done();
}

/* ---------- init preferences & connect ---------- */
(()=>{
  const th=localStorage.getItem('shades_theme');if(th==='light'||th==='dark')document.documentElement.dataset.theme=th;
  const cur=document.documentElement.dataset.theme||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'),tb=$('#theme-btn');
  if(tb)tb.textContent=cur==='dark'?'☀':'☾';
  if(localStorage.getItem('shades_sb_col')==='1'){document.body.classList.add('sb-collapsed');const b=$('#sb-collapse');if(b)b.textContent='▶'}
})();
window.addEventListener('hashchange',route);route();setInterval(()=>render(),60000);
(async()=>{
  const setConn=(txt,cls)=>{const c=$('#conn');if(!c)return;c.textContent=txt;c.className='conn-pill'+(cls?' '+cls:'')};
  const timer=setTimeout(()=>setConn('Cannot reach saved data yet',''),10000);
  try{userCap=await claude.use('user');if(userCap){const me=await userCap.me();myId=me.id;myName=me.name;isOwner=me.isOwner;if(myId&&myName)names[myId]=myName;if(await userCap.can('data.write').catch(()=>null)===false)canWrite=false}}catch(e){}
  db=await claude.use('db');
  if(!db){clearTimeout(timer);setConn('Saved data not available','err');$('#main').innerHTML='<h1>Sign in needed</h1><p class="lead">Sign in to load Shades Oman CRM.</p>';return}
  const lost=()=>{clearTimeout(timer);setConn('Connection lost. Reload the page.','err')};
  for(const k of [...COLS,'roles','members'])db.collection(k).onSnapshot(snap=>{const o={};for(const d of snap.docs)o[d.id]=tidy(k,{...d.data(),_id:d.id});S[k]=o;if(k==='log'||k==='members'){if(IX)delete IX.lists[k]}else IX=null;if(!snap.metadata.fromCache){dataReady.add(k);if(COLS.every(c=>dataReady.has(c))){clearTimeout(timer);setConn(canWrite?'Live':'Live · view only','live')}}render()},lost);
  db.doc('meta/settings').onSnapshot(s=>{S.settings=s.exists?{...s.data()}:{};IX=null;render()},()=>{});
  db.doc('cash/opening').onSnapshot(s=>{S.cash=s.exists?{opening:{...s.data()}}:{};IX=null;render()},()=>{});
  if(myId&&canWrite){try{const r=db.doc('members/'+myId);if(!(await r.get()).exists)await r.set({firstAt:new Date().toISOString()})}catch(e){}}
})();
