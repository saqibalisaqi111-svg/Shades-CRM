/* ---------- writes ---------- */
const toast=t=>{const e=$('#toast');e.textContent=t;e.classList.add('show');clearTimeout(e._t);e._t=setTimeout(()=>e.classList.remove('show'),3000)};
const stamp=()=>({byId:myId||null,byName:'',at:new Date().toISOString()});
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
// Several records that must be saved together or not at all.
async function putAll(writes){
  if(!db){toast('Not connected: nothing saved');return false}
  try{await db.batch(writes);IX=null;return true}catch(e){writeFail(e);return false}
}
const logIt=(action,detail)=>put('log/'+uid('L-'),{action,detail,...stamp()});
const strip=o=>{const c={...(o||{})};delete c._id;return c};
const fd=form=>Object.fromEntries(new FormData(form).entries());
const done=()=>{render(true)};
function armed(btn,msg){if(btn.dataset.sure==='1')return true;const o=btn.textContent;btn.dataset.sure='1';btn.textContent=msg||'Tap again to confirm';setTimeout(()=>{if(btn.isConnected){btn.dataset.sure='';btn.textContent=o}},3500);return false}

/* ---------- product configurator sync ---------- */
function syncSaleFromItems(force){
  const F1=$('#saleform');if(!F1)return;
  const sumEl=$('#items-summary');if(sumEl)sumEl.innerHTML=renderItemsSummaryHtml();
  const scope=saleItemsScope(),t=saleItemsTotals();
  if((force||!saleDescManual)&&scope)F1.elements.desc.value=scope;
  if((force||!saleAmtManual)&&t.tot>0){F1.elements.sale.value=t.tot;updateSaleMath(F1)}
}
const showExVat=F1=>{const s=dec(F1.elements.sale.value);F1.querySelector('#exvat').value=s?f(exVat(s)):''};
function updateSaleMath(F1){
  const sale=dec(F1.elements.sale.value)||0;showExVat(F1);
  for(const tr of F1.querySelectorAll('[data-row]')){const p=tr.querySelector('[name=st_pct]'),a=tr.querySelector('[name=st_amount]');if(p.value)a.value=r3(sale*(dec(p.value)||0)/100)}
  const tot=sum([...F1.querySelectorAll('[name=st_amount]')],a=>dec(a.value)||0);
  F1.querySelector('#stcheck').textContent=sale?(Math.abs(tot-sale)<0.0015?'Stages match the sale amount.':`Stages total ${f(tot)}, difference ${f(sale-tot)}.`):'';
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
  for(const kind of Object.keys(DRAWING_KINDS)){
    const inp=formEl.querySelector(`[name=draw_${kind}]`);if(!inp?.files?.length)continue;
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

/* ---------- provisional sale ---------- */
async function saveSale(F1){
  if(!can('sale'))return;
  const g=new FormData(F1),v=k=>String(g.get(k)||'').trim(),editing=F1.dataset.id,id=editing||safeId(v('job')),sale=dec(v('sale'));
  const packedItems=saleItems.map(it=>packItem({...it,lid:it.lid||uid('L')}));let desc=v('desc')||(packedItems.length?saleItemsScope():'');
  if(!id)return toast('Type the job number');
  if(!desc)return toast('Type the scope of work or add a product');
  if(!sale||sale<=0)return toast('Type the sale amount');
  const rows=[...F1.querySelectorAll('[data-row]')].map(tr=>{const q=n=>tr.querySelector(`[name=${n}]`).value.trim();return {id:tr.dataset.id,stage:q('st_name'),gate:q('st_gate'),amount:dec(q('st_amount'))||0,due:q('st_due')||null}}).filter(x=>x.amount);
  if(!rows.length)return toast('Add at least one payment stage with an amount');
  if(rows.some(x=>x.amount<0))return toast('A payment stage cannot be negative');
  if(rows.some(x=>!x.gate))return toast('Choose a type for every payment stage');
  const tot=r3(sum(rows,x=>x.amount));
  if(Math.abs(tot-sale)>0.0015)return toast(`Stages add up to ${f(tot)} but the sale is ${f(sale)}`);
  if(editing)for(const old of stagesOf(id)){const got=num(old.receivedAmt);if(got&&!rows.some(x=>x.id===old._id&&x.amount>=got-0.0005))return toast(`"${old.stage}" already received ${f(got)}: keep at least that amount`)}
  const noCat=saleItems.findIndex(it=>!ITEM_CATS[it.category]);
  if(noCat>=0){ACT.tab(F1.querySelector('.form-tab[data-tab="sf-products"]'));return toast(`Choose a category for item #${noCat+1}`)}
  const noSup=saleItems.findIndex(it=>it.newSupplier&&!String(it.supplier||'').trim());
  if(noSup>=0){ACT.tab(F1.querySelector('.form-tab[data-tab="sf-products"]'));return toast(`Type the new supplier name for item #${noSup+1}`)}
  if(!collectDrawings(F1))return;
  // New supplier names typed on a line join the Supplier list (an existing name, any case, is reused).
  const known=new Map(supplierNames().map(n=>[n.toLowerCase(),n]));
  for(const it of packedItems)if(it.supplier){const k=it.supplier.toLowerCase();
    if(known.has(k))it.supplier=known.get(k);else if(await put('suppliers/'+uid('sup-'),{name:it.supplier,trade:'',phone:'',terms:'',...stamp()}))known.set(k,it.supplier);else return}
  const s=stamp(),base={cust:v('cust'),phone:v('phone'),loc:v('loc'),desc,sale,saleChannel:CHANNELS[v('saleChannel')]?v('saleChannel'):'standard',jobCategory:JOB_CATEGORIES.includes(v('jobCategory'))?v('jobCategory'):'General',items:packedItems};
  if(!editing){
    const ref=db.doc('jobs/'+id);
    try{const lease=await ref.acquire({holder:myId||uid('h'),ttlMs:5000}),cur=await ref.get();
      if(!lease.acquired||(cur.exists&&cur.data().cust))return toast(`Job ${id} already exists. Use another number.`)}
    catch(e){return writeFail(e)}
    if(!await put('jobs/'+id,{job:id,...base,drawings:[],group:'running',status:'In progress',statusManual:true,progress:'',tally:null,costingPending:true,crmOnly:true,bookedAt:s.at,bookedById:myId||null,...s}))return;
  }else{
    const cur=S.jobs[id],upd={...base,...s};if(num(cur.sale)!==sale&&cur.tally!==null&&cur.tally!==undefined)upd.tally=null;
    if(!await put('jobs/'+id,upd,true))return;
  }
  const uploaded=await uploadDrawings(id,F1);
  if(uploaded?.length){const prev=Array.isArray(S.jobs[id]?.drawings)?S.jobs[id].drawings:[];await put('jobs/'+id,{drawings:[...prev,...uploaded]},true)}
  const keep=new Set();
  for(let i=0;i<rows.length;i++){const x=rows[i],sid=x.id||uid('S'+id+'-n'+i),old=S.stages[sid];keep.add(sid);
    await put('stages/'+sid,{job:id,stage:x.stage||GATES[x.gate],gate:x.gate,amount:x.amount,due:x.due,receivedAmt:old?num(old.receivedAmt):0,receivedDate:old?.receivedDate??null,...s})}
  if(editing){for(const old of stagesOf(id))if(!keep.has(old._id)&&!num(old.receivedAmt))await del('stages/'+old._id);await logIt('Sale edited',`Job ${id}: sale ${f(sale)} (${base.jobCategory})`);toast('Sale updated')}
  else{await logIt('Provisional sale booked',`Job ${id} · ${base.cust} · ${base.jobCategory} · ${f(sale)}`);toast(`Job ${id} booked. Costing clock started.`)}
  salePresetCat='';salePresetChan='';saleItems=[];F1.remove();location.hash='job-'+id;done();
}

/* ---------- cost lines ---------- */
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
  const vat=vatOn(ex,v.vat);if(vat===null)return toast('VAT must be 0 or more, or left blank');
  const total=r3(ex+vat);
  if(old){const floor=r3(costPaid(id)+openReq(id));if(total<floor-0.0005)return toast(`Cannot go below ${f(floor)}: already paid or requested`)}
  const btn=F1.querySelector('button');btn.disabled=true;
  let materialId=old?.materialId||null;
  if(type==='material'&&!old?.extra){const m=list('materials').find(m=>m.name.toLowerCase()===desc.toLowerCase());
    if(m)materialId=m._id;else{materialId=uid('M-');await put('materials/'+materialId,{name:desc,unit:v.unit.trim(),rate,cat:v.cat,...stamp()})}}
  await ensureSupplier(supplier,F1);
  if(job.job!=='GEN'&&!job.bookedAt&&!job.costingDoneAt&&!job.recostAt&&!job.costingPending&&!linesOf(arg).length)await put('jobs/'+arg,{costingPending:true},true);
  const ok=await put('costs/'+id,{...strip(old),job:arg,type,desc,cat:v.cat,element:v.element,supplier,materialId,qty,unit:type==='material'?v.unit.trim():'',rate,ex,vat,total,payBy:v.payBy||null,remark:v.remark||'',...stamp()});
  if(!ok){btn.disabled=false;return}
  if(old&&num(old.total)!==total)await logIt('Cost line changed',`Job ${arg} · ${desc}: ${f(old.total)} → ${f(total)}`);
  toast('Cost line saved');F1.remove();done();
}

/* ---------- extra material ---------- */
// General material is costed on one "General Cost" record, made the first time it is needed.
async function ensureGeneralJob(){
  if(S.jobs.GEN)return true;
  const doc={job:'GEN',cust:'General Cost',group:'overhead',status:'In progress',statusManual:true,...stamp()};
  if(!await put('jobs/GEN',doc))return false;
  S.jobs.GEN={...doc,_id:'GEN'};IX=null;return true;
}
// Amount and supplier typed on a form: null (with a message) if they cannot be used.
function readExtraCost(v){
  const raw=(v.amount||'').trim(),ex=raw===''?0:dec(raw);
  if(ex===null||ex<0){toast('Type the cost as a positive number, or leave it blank');return null}
  const vat=vatOn(ex,v.vat);if(vat===null){toast('VAT must be 0 or more, or left blank');return null}
  let supplier=(v.supplier||'').trim();
  if(supplier==='__new'){supplier=(v.sup_name||'').trim();if(!supplier){toast('Type the new supplier name');return null}}
  return {ex:r3(ex),vat,total:r3(ex+vat),supplier};
}
// Writes the Extra Cost line for a logged item (adding a new supplier first). Returns its id, or null.
async function putExtraCost(x,exId,{ex,vat,total,supplier},s){
  if(x.job==='GEN'&&!await ensureGeneralJob())return null;
  if(supplier){const same=supplierNames().find(n=>n.toLowerCase()===supplier.toLowerCase());
    if(same)supplier=same;else if(!await put('suppliers/'+uid('sup-'),{name:supplier,trade:'',phone:'',terms:'',...stamp()}))return null}
  const costId=uid(x.job+'-x');
  const line={job:x.job,extra:true,extraId:exId,extraKind:x.kind,type:supplier?'third':'material',desc:x.desc,cat:EXTRA_CAT[x.kind]||'Other',element:'other',supplier,materialId:null,qty:x.qty,unit:x.unit,rate:+(ex/x.qty).toFixed(6),ex,vat,total,payBy:null,remark:x.note,addedAt:s.at,...s};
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
  toast(sent?`Added to cost and ${sent} sent to Accounts`:addCost?`Added to ${x.job==='GEN'?'General Cost':'job '+x.job+' cost'}`:'Saved in the log');extraJob='';extraNote='';delete F1.dataset.dirty;F1.reset();btn.disabled=false;document.activeElement?.blur();lastMainHtml=null;done();
}
// An item that was only logged goes into the job's cost later.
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
// A payment request for the whole of one new cost line.
async function requestFor(costId){
  const c=S.costs[costId];if(!c||!can('request'))return null;
  return createRequest([{costId,job:c.job,desc:c.desc,supplier:c.supplier||'',amount:r3(num(c.total)),cancelled:false}],c.supplier?'Extra material':'Extra material: direct payment');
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
  if(!cb)return toast(cashbookList().length?'Choose the Cash Book for this line':'Add a Cash Book first (Cash Books page)');
  if(!amt||amt<=0)return toast(`Type an amount for "${l.desc}"`);
  if(amt>s.pending+0.0005)return toast(`"${l.desc}": only ${f(s.pending)} is pending`);
  if(!armed(btn,`Tap again: pay ${f(amt)} from ${cb.name}`))return;
  await recordPayments(r,[{l,amt:r3(amt),paid:s.paid,key}],{date:$('#pdate')?.value||today(),method:METHOD_FOR[cb.type]||$('#pmethod')?.value||METHODS[0],ref:$('#pref')?.value.trim()||'',cb,paidBy:cb.holder||myName||''},btn);
}
async function recordPayments(r,picks,{date,method,ref,cb,paidBy},btn){
  btn.disabled=true;let n=0,tot=0,stale=0;
  try{const lease=await db.doc('requests/'+r.no).acquire({holder:myId||uid('h'),ttlMs:8000});if(!lease.acquired){toast('Someone else is confirming this request. Try again in a moment.');btn.disabled=false;return}}
  catch(e){writeFail(e);btn.disabled=false;return}
  for(const p of picks){
    IX=null;if(p.amt>lineState(S.requests[r.no],p.l).pending+0.0005)continue;
    let pid=`P-${r.no}-${p.l.costId}-${Math.round(p.paid*1000)}`;while(S.payments[pid])pid+='b';
    try{if((await db.doc('payments/'+pid).get()).exists){stale++;continue}}catch(e){writeFail(e);break}
    if(!await put('payments/'+pid,{job:p.l.job,costId:p.l.costId,requestId:r.no,supplier:p.l.supplier,desc:p.l.desc,amount:p.amt,date,method,ref,cashbookId:cb?._id||'',cashbookName:cb?.name||'',paidByName:paidBy,...stamp()}))break;
    delete paySel[p.key];n++;tot+=p.amt}
  if(n)await logIt('Payment confirmed',`${r.no}: ${n} line${n>1?'s':''}, ${f(tot)}${cb?' · '+cb.name:''}${paidBy?' · by '+paidBy:''}`);
  toast(stale?'Not saved: someone else just paid this line. Check the figures and try again.':n?`${n} line${n>1?'s':''} confirmed paid: ${f(tot)}`:'');done();
}
async function saveReceipt(F1){
  if(!canPostReceipt())return;
  const v=fd(F1),shown=S.stages[F1.dataset.id],amt=dec(v.amount);
  if(!amt||amt<=0)return toast('Type the amount');
  const o=openReceipts(S.jobs[shown.job]).find(x=>x.id===shown._id),max=o?o.amount:r3(num(shown.amount)-num(shown.receivedAmt));
  if(amt>max+0.0005)return toast(`Only ${f(max)} is open on this stage`);
  const cb=S.cashbooks[v.cashbookId||''],by=(v.receivedByName||'').trim()||cb?.holder||myName||'',nowIso=new Date().toISOString();
  if(!can('receipt')){
    const recId=uid('REC-'),cust=S.jobs[shown.job]?.cust||'';
    if(!await put('receipts/'+recId,{job:shown.job,cust,stageId:shown._id,stage:shown.stage||'',amount:r3(amt),date:v.date,cashbookId:cb?._id||'',cashbookName:cb?.name||'',receivedByName:by,status:'pending',postedById:myId||null,postedByName:myName||'',postedByRole:role(),postedAt:nowIso,...stamp()}))return;
    await logIt('Receipt posted for approval',`Job ${shown.job} · ${shown.stage}: ${f(amt)} on ${dt(v.date)}${cb?' · '+cb.name:''}${by?' · by '+by:''}`);
    toast('Receipt posted for Accounts/Admin approval');F1.remove();done();return;
  }
  let st,job;
  try{const ref=db.doc('stages/'+shown._id),lease=await ref.acquire({holder:myId||uid('h'),ttlMs:5000});
    if(!lease.acquired)return toast('Someone else is saving this stage. Try again.');
    st=(await ref.get()).data();job=(await db.doc('jobs/'+shown.job).get()).data()}catch(e){return writeFail(e)}
  if(amt>r3(num(st.amount)-num(st.receivedAmt))+0.0005){toast('Someone else just recorded a receipt here. Check and try again.');F1.remove();done();return}
  const hasT=job.tally!==null&&job.tally!==undefined&&job.tally!=='',cut=hasT?Math.min(amt,num(job.tally)):amt;
  const recId=F1.dataset.recId||(F1.dataset.recId=uid('REC-'));
  if(!await putAll([
    {op:'update',path:'stages/'+shown._id,expect:{receivedAmt:st.receivedAmt??null},data:{receivedAmt:r3(num(st.receivedAmt)+amt),receivedDate:v.date,tallyMiss:r3(num(st.tallyMiss)+amt-cut),cashbookId:cb?._id||'',cashbookName:cb?.name||'',receivedByName:by,...stamp()}},
    ...(hasT?[{op:'update',path:'jobs/'+shown.job,expect:{tally:job.tally},data:{tally:r3(num(job.tally)-cut)}}]:[]),
    {op:'set',path:'receipts/'+recId,expect:null,data:{job:shown.job,cust:job.cust||'',stageId:shown._id,stage:shown.stage||'',amount:r3(amt),date:v.date,cashbookId:cb?._id||'',cashbookName:cb?.name||'',receivedByName:by,status:'approved',postedById:myId||null,postedByName:myName||'',postedByRole:role(),postedAt:nowIso,approvedById:myId||null,approvedByName:myName||'',approvedAt:nowIso,...stamp()}}]))return;
  await logIt('Client receipt',`Job ${shown.job} · ${shown.stage}: ${f(amt)} on ${dt(v.date)}${cb?' · '+cb.name:''}${by?' · by '+by:''}`);toast('Receipt saved');F1.remove();done();
}

/* ---------- excel and pdf ---------- */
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
function prXls(){if(!can('export'))return;const r=S.requests[arg],s=reqSummary(r),t=prTable(r);return saveXlsx(`${r.no} payment request.xlsx`,[['Payment request',[['Shades CRM - Payment Request '+r.no],['Requested',dtm(r.at),'By',personName(r)],['Note',r.note||''],[],t.head,...t.rows,['','','',`TOTAL (${CUR()})`,'',r3(s.asked),r3(s.paid),r3(s.pending)]],[8,22,36,24,14,14,14,14,34]]])}
async function prPdf(){
  if(!can('export'))return;const r=S.requests[arg],s=reqSummary(r),t=prTable(r);
  const money=v=>num(v).toLocaleString('en-US',{minimumFractionDigits:3,maximumFractionDigits:3}),body=t.rows.map(x=>x.map((v,i)=>i>=4&&i<=7?money(v):String(v)));
  const foot=['','','',`TOTAL (${CUR()})`,'',money(s.asked),money(s.paid),money(s.pending),''],title=`Shades CRM - Payment Request ${r.no}`,meta=`Requested ${dtm(r.at)}${personName(r)?' by '+personName(r):''}${r.note?'   Note: '+r.note:''}`;
  if(!/[^\x00-\xff]/.test(title+meta+body.flat().join(''))){
    try{await loadScript('/vendor/jspdf.umd.min.js',()=>window.jspdf);await loadScript('/vendor/jspdf.plugin.autotable.min.js',()=>window.jspdf?.jsPDF.API.autoTable)}catch(e){return toast('Could not load the PDF writer')}
    const doc=new window.jspdf.jsPDF({orientation:'landscape',unit:'mm',format:'a4'});
    doc.setFontSize(16);doc.text(title,14,16);doc.setFontSize(9);doc.text(doc.splitTextToSize(meta,268),14,23);
    doc.autoTable({startY:30,head:[t.head],body,foot:[foot],showFoot:'lastPage',styles:{fontSize:8,cellPadding:2},headStyles:{fillColor:[26,45,76]},footStyles:{fillColor:[240,238,235],textColor:20},didParseCell:h=>{if(h.column.index>=4&&h.column.index<=7)h.cell.styles.halign='right'}});
    let y=doc.lastAutoTable.finalY+22;if(y>190){doc.addPage();y=30}
    ['Requested by (Implementation)','Checked by','Paid by (Accounts)'].forEach((l,i)=>{doc.line(14+i*92,y,84+i*92,y);doc.text(l,14+i*92,y+5)});
    await saveFile(`${r.no} payment request.pdf`,doc.output('arraybuffer'));
  }else{
    const tr=a=>'<tr>'+a.map(v=>`<td dir="auto">${esc(v)}</td>`).join('')+'</tr>';
    await saveFile(`${r.no} payment request.html`,`<!DOCTYPE html><meta charset="utf-8"><title>${esc(r.no)}</title><style>@page{size:A4 landscape}body{font:12px sans-serif}table{border-collapse:collapse;width:100%}td{border:1px solid color-mix(in srgb,currentColor,transparent 60%);padding:4px}</style><h2>${esc(title)}</h2><p dir="auto">${esc(meta)}</p><table>${tr(t.head)}${body.map(tr).join('')}${tr(foot)}</table><p style="margin-top:60px">Requested by ____________ &nbsp; Checked by ____________ &nbsp; Paid by ____________</p><p>Open this file and press Ctrl+P to print.</p>`);
  }
}
const xlsLog=()=>saveXlsx(`Shades Payment request log ${today()}.xlsx`,[['Log',[['Request','Requested at','Requested by','Job','Cost line','Supplier',`Requested (${CUR()})`,`Paid (${CUR()})`,`Pending (${CUR()})`,'Paid at','Hours taken or waiting','Status','Delay note'],...reqsSorted().flatMap(r=>reqSummary(r).ls.map(({l,s})=>[r.no,dtm(r.at),personName(r),l.job,l.desc,l.supplier||'',num(l.amount),s.paid,s.pending,s.lastAt?dtm(s.lastAt):'',l.cancelled?'':+(s.age/H).toFixed(1),s.status,s.label]))],[10,17,16,8,34,24,14,14,14,17,12,11,36]]]);
function xlsDash(){
  const sc=seesCost(),cur=CUR(),head=['Job','Customer','Category','Channel','Start date',`Sale incl VAT (${cur})`,`Sale ex VAT (${cur})`,'Cost status','Stage','Fabrication','Painting','Implementation remarks','Schedule','Issues',`Received (${cur})`,`Receivable (${cur})`,...(sc?[`COGS ex VAT (${cur})`,`Paid (${cur})`,`Payable (${cur})`,`GP (${cur})`,'GP %']:[])];
  const rows=[head,...dashJobs().map(j=>{const c=jobCalc(j),s=scheduleState(j);return [j.job,j.cust,categoryOf(j),channelLabel(j),startDate(j)||'',c.sale,r3(c.net),costingState(j).label,stageName(j),prodText(prodState(j,'fab')),prodText(prodState(j,'paint')),j.implRemarks||j.progress||'',s.label,s.reasons.join('; '),r3(c.received),r3(c.receivable),...(sc?[c.pending?'':r3(c.ex),r3(c.paid),r3(c.payable),c.gp===null?'':r3(c.gp),c.gpPct===null?'':+c.gpPct.toFixed(3)]:[])]})];
  const rec=[['Expected','Job','Customer','Stage','Depends on',`Amount (${cur})`,'Overdue'],...receiptRows().map(r=>[r.e.date||'',r.j.job,r.j.cust,r.x.stage,GATES[r.x.gate]||'Not tagged',r.x.amount,r.e.date&&r.e.date<today()?'Yes':''])];
  return saveXlsx(`Shades CRM dashboard ${today()}.xlsx`,[['Jobs',rows,[8,24,18,22,11,13,13,18,16,28,28,36,12,36,13,13,13,13,13,13,8]],['Client receipts',rec,[11,8,24,34,18,14,8]]]);
}
function xlsSum(){
  if(!can('export'))return;const cur=CUR(),{inc,wait,over,T,W,O}=summaryTotals(summaryRows());
  const line=({j,c,s,inc,stage,remarks})=>[j.job,j.cust,categoryOf(j),channelLabel(j),c.sale,r3(c.net),c.pending?'Costing pending':r3(c.ex),r3(c.paid),r3(c.payable),s?s.label:'',stage,remarks,inc?r3(c.net-c.ex):'',inc&&c.net?+((c.net-c.ex)/c.net).toFixed(4):''];
  const tot=(l,t,gp,pct)=>[l,'','','',r3(t.sale),r3(t.net),r3(t.cogs),r3(t.paid),r3(t.payable),'','','',gp,pct];
  const rows=[['Job','Customer','Category','Channel',`Sales (${cur})`,`Net sales (${cur})`,`COGS (${cur})`,`Paid (${cur})`,`Payable (${cur})`,'Status','Stage','Remarks',`GP (${cur})`,'GP %'],...inc.map(line),tot(`TOTAL, costed jobs (${cur})`,T,r3(T.gp),T.net?+(T.gp/T.net).toFixed(4):'')];
  if(wait.length)rows.push([],['Awaiting costing: not included in the sales total'],...wait.map(line),tot('Awaiting costing',W,'',''));
  if(over.length)rows.push([],['General overhead'],...over.map(line));
  if(O.cogs)rows.push([],[`GP after general overhead (${cur})`,'','','','','','','','','','','',r3(T.gp-O.cogs)]);
  return saveXlsx(`Shades Job summary ${today()}.xlsx`,[['Job summary',rows,[12,24,18,20,14,14,18,14,14,12,16,44,14,8]]]);
}
function xlsSup(name){
  if(!can('export')||!seesCost())return;const cur=CUR(),rows=supplierData().filter(r=>!name||r.name===name),sm=[['Supplier','Job','Customer','Stage',`Booked (${cur})`,`Paid (${cur})`,`Payable (${cur})`]],lg=[['Supplier','Job','Date','Particulars','Request / ref',`Cost booked (${cur})`,`Paid (${cur})`,`Balance (${cur})`]];
  for(const r of rows)for(const x of r.jobs){sm.push([r.name,x.j.job,x.j.cust,jobStage(x.j),r3(x.booked),r3(x.paid),r3(x.payable)]);for(const e of supLedger(x.lines))lg.push([r.name,x.j.job,e.date||'',e.text,e.ref,e.booked||'',e.paid||'',e.bal])}
  sm.push([`TOTAL (${cur})`,'','','',r3(sum(rows,r=>r.booked)),r3(sum(rows,r=>r.paid)),r3(sum(rows,r=>r.payable))]);
  return saveXlsx(`Shades Supplier ledger ${name?safeId(name)+' ':''}${today()}.xlsx`,[['Summary',sm,[28,9,24,16,14,14,14]],['Ledger',lg,[28,9,11,48,26,14,14,14]]]);
}
function xlsClosed(){
  if(!can('export'))return;const cur=CUR(),rows=closedRows(),sc=seesCost(),T=closedTotals(rows);
  const head=['Job','Customer','Category','Channel','Start date','Start from',...(sc?[`Sale incl VAT (${cur})`,`Net sales (${cur})`,`CRM cost ex VAT (${cur})`,`Proj. GP (${cur})`,`Tally COGS (${cur})`,`Actual GP (${cur})`]:[]),'Due date','Due basis','Delivered','Delivery','Days delayed'];
  const body=rows.map(({j,c,crm,proj,tally,actual,d})=>[j.job,j.cust,categoryOf(j),channelLabel(j),d.start.d||'',d.start.from,...(sc?[r3(c.sale),r3(c.net),crm===null?'':r3(crm),proj===null?'':r3(proj),tally===null?'':tally,actual===null?'':r3(actual)]:[]),d.due||'',d.due?d.basis:'',d.done||'',d.label,d.state==='late'?d.days:'']);
  if(sc)body.push([`TOTAL (${cur})`,'','','','','',r3(sum(rows,r=>r.c.sale)),r3(sum(rows,r=>r.c.net)),r3(T.crm),r3(T.proj),r3(T.tally),T.actual===null?'':r3(T.actual)]);
  return saveXlsx(`Shades Closed jobs ${today()}.xlsx`,[['Closed jobs',[head,...body],head.map((h,i)=>i===1?24:15)]]);
}
function xlsCash(){
  if(!can('export')||!seesCost())return;
  const cur=CUR(),rows=cashJobRows(),{T,open,actualCash,projectedCash}=crmCashTotals(rows),M=crmCashMovements(rows);
  const jSheet=[['Job','Customer','Category','Channel','Stage',`Sales (${cur})`,`Received (${cur})`,`Receivable (${cur})`,`Paid (${cur})`,`Payable (${cur})`,`Net cash (${cur})`],
    ...rows.map(({j,c,oh,netCash})=>[j.job,j.cust,oh?'Overhead':categoryOf(j),oh?'':channelLabel(j),oh?'Overhead':stageName(j),r3(c.sale),r3(c.received),r3(c.receivable),r3(c.paid),r3(c.payable),netCash]),
    [`TOTAL (${cur})`,'','','','',T.sale,T.received,T.receivable,T.paid,T.payable,r3(T.received-T.paid)],
    [],['Opening cash',open||0],['Net CRM cash (Opening + Received - Paid)',actualCash],['Projected cash (Net + Receivable - Payable)',projectedCash]];
  const mSheet=[['Date','Job','Item',`In (${cur})`,`Out (${cur})`,`Balance (${cur})`],['','','Opening cash',0,0,open||0],...M.rows.map(r=>[r.date||'',r.job,r.text,r.in||'',r.out||'',r.bal])];
  return saveXlsx(`Shades Cash flow ${today()}.xlsx`,[['Job cash flow',jSheet,[10,24,18,20,16,14,14,14,14,14,14]],['Cash movements',mSheet,[11,8,60,14,14,14]]]);
}
function xlsCashbooks(){
  if(!can('export')||!canCb())return;
  const cur=CUR(),cbs=cashbookList().map(cb=>({cb,L:cashbookLedger(cb)}));
  const sm=[['Cashbook Ledger','Type','Holder',`Opening (${cur})`,`Total In (${cur})`,`Total Out (${cur})`,`Balance (${cur})`,'Notes'],...cbs.map(({cb,L})=>[cb.name,cb.type||'Cash',cb.holder||'',L.opening,L.totalIn,L.totalOut,L.balance,cb.notes||''])];
  if(cbs.length)sm.push([`TOTAL (${cur})`,'','',r3(sum(cbs,x=>x.L.opening)),r3(sum(cbs,x=>x.L.totalIn)),r3(sum(cbs,x=>x.L.totalOut)),r3(sum(cbs,x=>x.L.balance)),'']);
  const tx=[['Cashbook','Date','Job','Type','Particulars','Received / Paid By',`In (${cur})`,`Out (${cur})`,`Balance (${cur})`]];
  for(const {cb,L} of cbs)for(const r of L.rows)tx.push([cb.name,r.date||'',r.job,r.kind,r.desc,r.by,r.inAmt||'',r.outAmt||'',r.bal]);
  return saveXlsx(`Shades Cashbook ledgers ${today()}.xlsx`,[['Summary',sm,[26,12,20,14,14,14,14,32]],['Transactions',tx,[24,11,8,16,38,20,14,14,14]]]);
}
function xlsCrmLog(){
  const head=['Job #','Customer','Category','Channel','Job Date','Costed Date','Delivery Date','Actual Delivery','Material','Fabrication Days','Schedule Status','Stage','Remarks'];
  const rows=[head,...crmRows().map(j=>{const d=deliveryState(j),cs=costingState(j);
    return [j.job,j.cust,categoryOf(j),channelLabel(j),dt(startDate(j))||'',j.costingDoneAt?dt(j.costingDoneAt):cs.label,d.planned?dt(d.planned):'',d.done?dt(d.done):'',matState(j)[0],fabDaysInfo(j).label,scheduleState(j).label,stageName(j),j.implRemarks||j.progress||'']})];
  return saveXlsx(`Shades CRM log ${today()}.xlsx`,[['CRM Log',rows,[8,22,18,20,11,16,12,12,24,14,24,18,36]]]);
}
function quickExport(){
  if(!can('export'))return;
  return ({summary:xlsSum,crmlog:xlsCrmLog,requests:xlsLog,pr:prXls,cash:xlsCash,cashbooks:xlsCashbooks,suppliers:xlsSup})[view]?.()||(view==='jobs'&&F.jobs==='closed'?xlsClosed():xlsDash());
}

/* ---------- table sorting ---------- */
const sortState={},tables=()=>$$('#main .scroll>table'),sortKey=i=>view+'|'+(view==='home'?F.dash:'')+'|'+i;
function cellVal(td){const inp=td?.querySelector('input'),t=(inp?inp.value:td?td.innerText:'').split('\n')[0].replace(/^[▸▾]\s*/,'').trim();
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
  for(const r of rows.slice(hi+1)){const name=String(r[cn]||'').trim();if(!name)continue;const cat=cc>=0?String(r[cc]||'').trim():'',known=CATS.find(c=>c.toLowerCase()===cat.toLowerCase());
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
const VIEWS={home:vHome,summary:vSummary,crmlog:vCrmLog,sales:vSales,jobs:vJobs,commercial:vCommercial,events:vEvents,requests:vRequests,extra:vExtra,newrequest:vNewRequest,receipts:vReceipts,booking:vBooking,cash:vCash,notices:vNotices,materials:vMaterials,suppliers:vSuppliers,cashbooks:vCashbooks,admin:vAdmin};
const PAGE_TITLES={home:'Dashboard',summary:'Job summary',crmlog:'CRM Log',notices:'Notices',sales:'Sales & bookings',extra:'Extra Material',jobs:'Jobs & costing',commercial:'Commercial Projects',events:'Events',requests:'Payment requests',newrequest:'New payment request',receipts:'Receipts',booking:'Accounts Booking',cash:'Cash flow',materials:'Materials & products',suppliers:'Suppliers',cashbooks:'Cashbook Ledger',admin:'Admin'};
const ICONS={
  home:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>',
  summary:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3v18h18"/><path d="m7 14 4-4 4 4 5-6"/></svg>',
  crmlog:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></svg>',
  notices:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
  extra:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>',
  sales:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><circle cx="7" cy="7" r="1.5"/></svg>',
  jobs:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
  commercial:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/></svg>',
  events:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
  requests:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></svg>',
  booking:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="m8 12 3 3 5-6"/></svg>',
  receipts:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 2v20l3-2 3 2 3-2 3 2 3-2 3 2V2z"/><path d="M8 7h8M8 11h8M8 15h5"/></svg>',
  cash:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/></svg>',
  materials:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m7.5 4.27 9 5.15M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/></svg>',
  suppliers:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  cashbooks:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M8 7h8M8 11h6"/></svg>',
  admin:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
};

function navGroups(){
  const r=role();
  const ov=[['home','Dashboard'],...(seesCost()?[['summary','Job summary']]:[]),['crmlog','CRM Log'],['notices','Notices']];
  const sp=[['sales','Sales & bookings'],['extra','Extra Material'],['jobs','Jobs & costing'],['commercial','Commercial Projects'],['events','Events']];
  const fo=[...(r!=='sales'?[['requests','Payment requests']]:[]),['receipts','Receipts'],...(r==='accounts'||r==='admin'?[['booking','Accounts Booking']]:[]),...(seesCost()&&r!=='sales'?[['cash','Cash flow']]:[])];
  const ms=[...(r==='impl'||r==='admin'?[['materials','Materials & products']]:[]),...(r==='impl'||r==='accounts'||r==='admin'?[['suppliers','Suppliers']]:[]),...(r==='accounts'||r==='admin'?[['cashbooks','Cashbook Ledger']]:[]),...(r==='admin'?[['admin','Admin']]:[])];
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
  if(titleEl)titleEl.textContent=view==='job'?`Job ${arg}`:view==='pr'?`Payment Request ${arg}`:(PAGE_TITLES[view]||'Shades CRM');
  const setHtml=(el,prev,html,set)=>{if(prev!==html){el.innerHTML=html;set(html)}};
  if(!r){
    setHtml($('#nav'),lastNavHtml,'',v=>lastNavHtml=v);setHtml($('#top-cta'),lastCtaHtml,'',v=>lastCtaHtml=v);
    setHtml($('#banner'),lastBannerHtml,'',v=>lastBannerHtml=v);if(lastNoticeKey!=='h'){$('#top-notices').hidden=true;lastNoticeKey='h'}return;
  }
  const a=alerts(),red=a.filter(x=>x.lvl==='red'),cur=view==='job'?'jobs':view==='pr'||view==='newrequest'?'requests':view;
  const navHtml=navGroups().map(([grp,items])=>`<div class="sb-grp"><div class="sb-grp-lbl">${esc(grp)}</div>${items.map(([k,l])=>`<a href="#${k}" class="${cur===k?'on':''}" title="${esc(l)}">${ICONS[k]||''}<span class="sb-lbl">${esc(l)}</span>${k==='notices'&&a.length?`<i>${a.length}</i>`:''}</a>`).join('')}</div>`).join('');
  setHtml($('#nav'),lastNavHtml,navHtml,v=>lastNavHtml=v);

  const ctas=[];
  if(['home','sales','jobs'].includes(view)&&can('sale'))ctas.push('<button type="button" class="small gold" data-act="goNewSale">+ New Sale</button>');
  else if(view==='commercial'&&can('sale'))ctas.push('<button type="button" class="small gold" data-act="newCatSale" data-cat="Commercial Projects">+ New Commercial Project</button>');
  else if(view==='events'&&can('sale'))ctas.push('<button type="button" class="small gold" data-act="newCatSale" data-cat="Events">+ New Event</button>');
  else if(view==='requests'&&can('request'))ctas.push('<button type="button" class="small" data-act="goNewReq">+ Payment Request</button>');
  else if(view==='suppliers'&&can('master'))ctas.push('<button type="button" class="small" data-act="newSup">+ New Supplier</button>');
  else if(view==='cashbooks'&&canCb())ctas.push('<button type="button" class="small" data-act="newCb">+ New Cashbook Ledger</button>');
  if(can('export')&&(['home','summary','crmlog','requests','pr','cash'].includes(view)||(view==='jobs'&&F.jobs==='closed')||((view==='suppliers'||view==='cashbooks')&&seesCost())))ctas.push('<button type="button" class="small ghost" data-act="quickExport">Export</button>');
  const ctaHtml=ctas.join('');
  setHtml($('#top-cta'),lastCtaHtml,ctaHtml,v=>lastCtaHtml=v);

  const np=$('#top-notices'),nk=a.length?`${a.length}|${red.length?1:0}`:'h';
  if(lastNoticeKey!==nk){lastNoticeKey=nk;if(a.length){np.hidden=false;np.className='notice-pill'+(red.length?' red':'');np.textContent=`${a.length} notice${a.length===1?'':'s'}`}else np.hidden=true}
  const top=red.length?red:a,banHtml=view!=='notices'&&top.length?`<div class="alert ${red.length?'red':'amber'}"><span>${esc(top[0].text)}${top.length>1?` · and ${top.length-1} more`:''}</span><a href="#notices">See all notices</a></div>`:'';
  setHtml($('#banner'),lastBannerHtml,banHtml,v=>lastBannerHtml=v);
}

function draw(){
  if(restoring)return;
  const force=forced;forced=false;
  // Data changes clear IX where they happen; here only the clock and the role (notices hide amounts by role) age it.
  const rk=role();if(IX&&(IX.rk!==rk||Date.now()-IX.now>30000))IX=null;if(!IX)ix().rk=rk;
  const m=$('#main');if(!db){drawChrome();return}
  if(!isOwner&&!dataReady.has('roles'))return;
  drawChrome();
  const ae=document.activeElement;
  if(!force&&(m.querySelector('form[data-open] [data-dirty], form[data-dirty]')||(ae&&m.contains(ae)&&ae.matches('input:not([data-q]),textarea,select'))||m.querySelector('form[data-open]:not(#saleform:not([data-id]))')||m.querySelector('[data-sure="1"]')))return;
  if(!force&&ae?.dataset?.q){const map={summary:sumTable,jobs:jobsTable,suppliers:supTable,crmlog:crmTable,recJob:receiptsTable,booking:bookTable};if(map[ae.dataset.q]){lastMainHtml=null;$('#qbody').innerHTML=map[ae.dataset.q]();applySort();return}}
  if(!role()){lastMainHtml=null;m.innerHTML=myId?'<h1>Waiting for access</h1><p class="lead">Your sign-in is recorded. Ask Admin to give you a role (Sales, Implementation or Accounts). This page opens by itself once they do.</p>':'<h1>No identity for this sign-in</h1><p class="lead">The app cannot tell who you are, so it cannot give you a role. Open it signed in and tell Admin if this stays.</p>';return}
  const qName=ae&&m.contains(ae)&&ae.dataset?ae.dataset.q:null,qPos=qName&&typeof ae.selectionStart==='number'?ae.selectionStart:null;
  const html=view==='job'?vJob(arg):view==='pr'?vRequest(arg):VIEWS[view]();
  // Parsing and layout dominate (≈1s for 600 rows); a background redraw that yields identical HTML can keep the DOM.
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
function goSaleForm(cat=''){salePresetCat=cat;salePresetChan='';if(location.hash==='#sales')done();else location.hash='sales';setTimeout(()=>{const f1=$('#saleform');if(f1){f1.scrollIntoView({behavior:'smooth',block:'start'});f1.querySelector('[name=cust]')?.focus()}},60)}
const ACT={
  cancel:t=>{const f1=t.closest('form');f1?.remove();cancelAnimationFrame(raf);forced=true;draw()},
  goNewSale:()=>goSaleForm(''),newCatSale:t=>goSaleForm(t.dataset.cat||''),goNewReq:()=>{reqJob='';location.hash='newrequest'},quickExport:()=>quickExport(),
  tab:t=>{const form=t.closest('form');if(!form)return;const tab=t.dataset.tab;for(const btn of form.querySelectorAll('.form-tab'))btn.classList.toggle('on',btn.dataset.tab===tab);for(const pane of form.querySelectorAll('.tab-pane'))pane.classList.toggle('on',pane.id===tab)},
  addSaleItem:t=>{const F1=t.closest('form');if(F1)F1.dataset.dirty='1';saleItems.push(makeDefaultItem(t.dataset.prod||''));refreshItemsDom(F1)},
  rmSaleItem:t=>{const F1=t.closest('form');if(F1)F1.dataset.dirty='1';saleItems.splice(Number(t.dataset.idx),1);refreshItemsDom(F1)},
  pickVar:t=>{const F1=t.closest('form');if(F1)F1.dataset.dirty='1';const idx=Number(t.dataset.idx),it=saleItems[idx];if(it){it.variation=it.variation===t.dataset.var?'':t.dataset.var;refreshItemsDom(F1)}},
  catAddP:t=>{t.closest('form').dataset.dirty='1';catDraft.push({name:'',cat:'',items:[]});done()},
  catAddI:t=>{t.closest('form').dataset.dirty='1';catDraft[Number(t.dataset.p)]?.items.push({name:'',cat:'',sizes:[]});done()},
  catDelP:t=>{const p=catDraft[Number(t.dataset.p)];if(!p||!armed(t,`Tap again to delete ${p.name||'this product'}`))return;t.closest('form').dataset.dirty='1';catDraft.splice(Number(t.dataset.p),1);done()},
  catDelI:t=>{t.closest('form').dataset.dirty='1';catDraft[Number(t.dataset.p)]?.items.splice(Number(t.dataset.i),1);done()},
  catReset:()=>{catDraft=null;done()},
  syncFromItems:()=>{saleDescManual=false;saleAmtManual=false;syncSaleFromItems(true);toast('Synced scope & total from product items')},
  addStageRow:()=>$('#stbody').insertAdjacentHTML('beforeend',saleStageRow()),
  editSale:()=>{$('#saleedit').innerHTML=saleForm(S.jobs[arg])},
  openCosting:()=>{if(!can('cost')||costLocked(S.jobs[arg]))return;$('#lineform').innerHTML=costingForm(S.jobs[arg]);$('#costform').scrollIntoView({block:'start'})},
  ccAddItem:t=>{costCards.push({...makeDefaultItem(t.dataset.prod),key:uid('C'),costId:null,sub:false,matCat:'',unit:''});refreshCostCards()},
  ccAddMat:t=>{const i=Number(t.dataset.i),c=costCards[i];if(!c)return;let at=i+1;while(at<costCards.length&&costCards[at].sub&&costCards[at].key===c.key)at++;costCards.splice(at,0,blankMaterial(c.key));refreshCostCards();$(`[data-cc="${at}"][data-ccf="itemName"]`)?.focus()},
  ccRemove:t=>{costCards.splice(Number(t.dataset.i),1);refreshCostCards()},
  goExtra:t=>{extraJob=t.dataset.job||'';extraNote=t.dataset.note||'';if(location.hash==='#extra'){lastMainHtml=null;done()}else location.hash='extra';setTimeout(()=>$('#exform')?.scrollIntoView({block:'start'}),60)},
  xcOpen:t=>{extraCostFor=t.dataset.id;lastMainHtml=null;done();setTimeout(()=>$('#xcform')?.scrollIntoView({block:'center'}),60)},
  saveAndAsk:t=>{const F1=t.closest('form');F1.dataset.ask='1';F1.requestSubmit();delete F1.dataset.ask},
  jobTab:t=>{jobTab=t.dataset.k;
    for(const b of document.querySelectorAll('.jobtabs button'))b.classList.toggle('on',b.dataset.k===jobTab);
    for(const p of document.querySelectorAll('[data-jp]'))p.hidden=p.dataset.jp!==jobTab},
  xcCancel:t=>{extraCostFor='';delete t.closest('form').dataset.dirty;t.closest('form').remove();lastMainHtml=null;done()},
  addLine:t=>{$('#lineform').innerHTML=lineForm(t.dataset.k);$('#lineform input:not([type=hidden])').focus()},
  editLine:t=>{const c=S.costs[t.dataset.id];$('#lineform').innerHTML=lineForm(typeOf(c),c);$('#lf').scrollIntoView({block:'center'})},
  delLine:async t=>{const id=t.dataset.id,c=S.costs[id];if(!can('cost'))return;if(costLocked(S.jobs[c.job])&&!c.extra)return toast('Cost sheet is locked. Use Re-cost first.');if((ix().paysByCost[id]||[]).length)return toast('This line has payments. Admin must unpay first.');
    if(openReq(id)>0.0005)return toast('Cancel its payment request first');
    if(!armed(t,'Tap again to delete'))return;if(await del('costs/'+id)){await logIt('Cost line deleted',`Job ${c.job} · ${c.desc} · ${f(c.total)}`);t.closest('form').remove();done()}},
  submitCost:async t=>{if(!can('cost')||!armed(t,'Tap again to submit'))return;
    const j=S.jobs[arg],at=new Date().toISOString(),c=jobCalc(j),upd={costingDoneAt:at,costingById:myId||null,costingPending:false},rev=j.recostAt?(j.costRevs||[]).slice(-1)[0]:null;
    if(j.recostAt){upd.recostAt=null;upd.costRevs=(j.costRevs||[]).map((r,i,a)=>i===a.length-1?{...r,newEx:r3(c.ex),newTotal:r3(c.total),closedAt:at,closedById:myId||null}:r)}
    if(await put('jobs/'+arg,upd,true)){await logIt(rev?'Revised cost sheet submitted':'Cost sheet submitted',rev?`Job ${arg} · Rev ${rev.no}: ${f(rev.total)} → ${f(c.total)}`:`Job ${arg}: ${f(c.total)}`);toast('Cost sheet submitted');done()}},
  recost:()=>{if(!can('cost')||!costLocked(S.jobs[arg]))return;$('#lineform').innerHTML=recostForm();$('#rvform input').focus()},
  rfapply:()=>applyPlan(),rfcancel:()=>{RF.plan=null;RF.msg='';done()},
  reqForJob:()=>{reqJob=arg;location.hash='newrequest'},
  directPay:t=>{const row=document.getElementById('pf-'+t.dataset.id);row.hidden=false;row.firstElementChild.innerHTML=payLineForm(S.costs[t.dataset.id])},
  unpay:async t=>{if(!isAdmin())return;const p=S.payments[t.dataset.id];if(!armed(t,'Tap again to unpay'))return;if(await del('payments/'+p._id)){await logIt('Payment reversed (unpay)',`Job ${p.job} · ${p.desc} · ${f(p.amount)}${p.requestId?' · '+p.requestId:''}`);toast('Line is unpaid again');done()}},
  orderMat:async t=>{const j=S.jobs[arg];if(!can('stage')||!j||!costingState(j).done||j.materialOrderedAt||!armed(t,'Tap again: material is ordered'))return;
    if(await put('jobs/'+arg,{materialOrderedAt:new Date().toISOString()},true)){await logIt('Material ordered',`Job ${arg}`);done()}},
  bookIt:async t=>{const K=BOOK_KINDS[t.dataset.kind],id=t.dataset.id,r=K&&S[K.coll][id],undo=t.dataset.undo==='1';
    if(!can('book')||!r||!armed(t,undo?'Tap again to undo':'Tap again to confirm'))return;
    const upd=undo?{accAt:null,accById:null,accAmt:null}:{accAt:new Date().toISOString(),accById:myId||null,accAmt:r3(K.amount(r))};
    if(await put(K.coll+'/'+id,upd,true)){S[K.coll][id]={...S[K.coll][id],...upd};IX=null;await logIt(undo?'Accounts booking removed':'Booked in accounts',`${K.one} · Job ${r.job||id}${r.desc&&K.coll!=='jobs'?' · '+r.desc:''} · ${f(K.amount(r))}`);done()}},
  doneStage:async t=>{if(!can('stage'))return;const k=t.dataset.k,j=S.jobs[arg];if((k==='deliveredAt'&&!deliveryState(j).unlocked)||(k==='installedAt'&&!installGate(j).ok)||!armed(t))return;
    if(await put('jobs/'+arg,{[k]:new Date().toISOString()},true)){await logIt('Stage completed',`Job ${arg}: ${t.closest('.step').querySelector('b').textContent}`);done()}},
  undoStage:async t=>{if(!armed(t))return;if(await put('jobs/'+arg,{[t.dataset.k]:null},true)){await logIt('Stage undone',`Job ${arg}: ${t.closest('.step').querySelector('b').textContent}`);done()}},
  closeJob:async t=>{const open=openReceipts(S.jobs[arg]);if((open.length||!S.jobs[arg].installedAt)&&!isAdmin())return;
    if(!armed(t,open.length?`${f(sum(open,x=>x.amount))} not received. Tap to close anyway`:'Tap again to close'))return;
    if(await put('jobs/'+arg,{closed:true,status:'Completed',statusManual:true,closedAt:new Date().toISOString(),closedById:myId||null},true)){await logIt('Job closed',`Job ${arg}${open.length?' with '+f(sum(open,x=>x.amount))+' open':''}`);done()}},
  reopen:async()=>{if(await put('jobs/'+arg,{closed:false,status:'In progress',statusManual:true},true)){await logIt('Job reopened',`Job ${arg}`);done()}},
  recv:t=>{const row=document.getElementById('rf-'+t.dataset.id);row.hidden=false;row.firstElementChild.innerHTML=recvForm(S.stages[t.dataset.id])},
  unrecv:async t=>{if(!isAdmin())return;const s=S.stages[t.dataset.id],j=S.jobs[s.job];if(!armed(t,'Tap again to undo'))return;
    const back=Math.max(0,r3(num(s.receivedAmt)-num(s.tallyMiss)));
    if(await put('stages/'+s._id,{receivedAmt:0,receivedDate:null,tallyMiss:0,cashbookId:'',cashbookName:'',receivedByName:'',...stamp()},true)){if(j.tally!==null&&j.tally!==undefined&&j.tally!=='')await put('jobs/'+j.job,{tally:r3(num(j.tally)+back)},true);await logIt('Receipt undone',`Job ${s.job} · ${s.stage}: ${f(s.receivedAmt)}`);done()}},
  sendRequest:t=>sendRequest(t),payAll:()=>{const r=S.requests[arg];for(const l of r.lines){const s=lineState(r,l);if(s.pending>0.0005)paySel[r.no+'|'+l.costId]=String(s.pending)}document.activeElement.blur();done()},confirmPay:t=>confirmPay(t),payLine:t=>payLine(t),
  cancelLine:async t=>{if(!can('request'))return;const r=S.requests[arg],i=Number(t.dataset.i);if(!armed(t,'Tap again to cancel'))return;
    const lines=r.lines.map((l,k)=>{if(k!==i)return {...l};const paid=lineState(r,l).paid;return paid>0.0005?{...l,amount:paid}:{...l,cancelled:true}});
    if(await put('requests/'+r.no,{lines},true)){await logIt('Request line cancelled',`${r.no} · ${r.lines[i].desc}`);done()}},
  prPdf:()=>prPdf(),prXls:()=>prXls(),xlsLog:()=>xlsLog(),xlsDash:()=>xlsDash(),xlsCash:()=>xlsCash(),xlsCashbooks:()=>xlsCashbooks(),xlsSum:()=>xlsSum(),xlsClosed:()=>xlsClosed(),xlsCrmLog:()=>xlsCrmLog(),
  closedDates:t=>{$('#cdedit').innerHTML=closedDatesForm(S.jobs[t.dataset.id]);$('#cdedit').scrollIntoView({block:'center'})},xlsSup:t=>xlsSup(t.dataset.name),
  newCb:()=>{$('#cbedit').innerHTML=cbForm();$('#cbedit input').focus()},editCb:t=>{$('#cbedit').innerHTML=cbForm(S.cashbooks[t.dataset.id]);$('#cbedit').scrollIntoView({block:'center'})},
  delCb:async t=>{if(!isAdmin())return;const id=t.dataset.id;if(armed(t,'Tap again to delete')&&await del('cashbooks/'+id)){if(cbOpen===id)cbOpen=null;await logIt('Cashbook deleted',S.cashbooks[id]?.name||id);t.closest('form').remove();done()}},
  newSup:()=>{$('#supedit').innerHTML=supForm();$('#supedit input').focus()},editMat:t=>{$('#matedit').innerHTML=matForm(S.materials[t.dataset.id]);$('#matedit').scrollIntoView({block:'center'})},
  delMat:async t=>{if(armed(t,'Tap again to delete')&&await del('materials/'+t.dataset.id)){t.closest('form').remove();done()}},
  matApply:t=>matApply(t),matCancel:()=>{matPlan=null;done()},editSup:t=>{$('#supedit').innerHTML=supForm(S.suppliers[t.dataset.id]);$('#supedit').scrollIntoView({block:'center'})},
  viewDrawings:t=>{const mr=$('#modal-root');if(mr)mr.innerHTML=renderDrawingModal(t.dataset.id)},closeModal:()=>{const mr=$('#modal-root');if(mr)mr.innerHTML=''},
  delDrawing:async t=>{const job=t.dataset.job,fid=t.dataset.fid,j=S.jobs[job];if(!j||!(can('sale')||can('cost'))||!armed(t,'Tap again to remove'))return;
    if(await put('jobs/'+job,{drawings:(j.drawings||[]).filter(x=>x.id!==fid)},true)){await logIt('Drawing removed',`Job ${job}`);toast('Drawing removed');done()}},
  recPage:t=>{recPage=Math.max(0,Number(t.dataset.p)||0);done()},
  page:t=>{const pg=pages[t.dataset.key];if(!pg)return;pg.p=Math.max(0,Number(t.dataset.p)||0);const tb=t.closest('.pager')?.previousElementSibling;if(tb&&tb.getBoundingClientRect().top<0)tb.scrollIntoView({block:'start'});done()},
  approveRec:async t=>{if(!can('receipt'))return;const r=S.receipts[t.dataset.id];if(!r||r.status!=='pending')return;
    let st,job;
    try{const ref=db.doc('stages/'+r.stageId),lease=await ref.acquire({holder:myId||uid('h'),ttlMs:5000});
      if(!lease.acquired)return toast('Someone else is saving this stage. Try again.');
      st=(await ref.get()).data();job=(await db.doc('jobs/'+r.job).get()).data()}catch(e){return writeFail(e)}
    const amt=r3(num(r.amount)),open=r3(num(st.amount)-num(st.receivedAmt));
    if(amt<=0||amt>open+0.0005)return toast(`Only ${f(Math.max(0,open))} is open on this stage`);
    const hasT=job.tally!==null&&job.tally!==undefined&&job.tally!=='',cut=hasT?Math.min(amt,num(job.tally)):amt,recDate=r.date||today();
    if(!await putAll([
      {op:'update',path:'stages/'+r.stageId,expect:{receivedAmt:st.receivedAmt??null},data:{receivedAmt:r3(num(st.receivedAmt)+amt),receivedDate:recDate,tallyMiss:r3(num(st.tallyMiss)+amt-cut),cashbookId:r.cashbookId||'',cashbookName:r.cashbookName||'',receivedByName:r.receivedByName||'',...stamp()}},
      ...(hasT?[{op:'update',path:'jobs/'+r.job,expect:{tally:job.tally},data:{tally:r3(num(job.tally)-cut)}}]:[]),
      {op:'update',path:'receipts/'+r._id,expect:{status:'pending'},data:{status:'approved',approvedById:myId||null,approvedByName:myName||'',approvedAt:new Date().toISOString()}}]))return;
    await logIt('Receipt approved',`Job ${r.job} · ${r.stage}: ${f(amt)} on ${dt(recDate)}${r.cashbookName?' · '+r.cashbookName:''}${r.receivedByName?' · by '+r.receivedByName:''}`);
    toast('Receipt approved');done()},
  rejectRec:async t=>{if(!can('receipt'))return;const r=S.receipts[t.dataset.id];if(!r||r.status!=='pending'||!armed(t,'Tap again to reject'))return;
    if(await put('receipts/'+r._id,{status:'rejected',rejectedById:myId||null,rejectedByName:myName||'',rejectedAt:new Date().toISOString()},true)){await logIt('Receipt rejected',`Job ${r.job} · ${r.stage}: ${f(r.amount)}`);toast('Receipt rejected');done()}}
};
const SUBMIT={
  saleform:saveSale,costform:saveCosting,exform:saveExtra,xcform:saveExtraCost,rfform:makePlan,lf:saveLine,rcf:saveReceipt,bkform:F1=>restore(F1),
  rvform:async F1=>{const j=S.jobs[arg],reason=fd(F1).reason.trim();if(!can('cost')||j.closed||!costLocked(j))return;if(!reason)return toast('Type the reason');
    const at=new Date().toISOString(),c=jobCalc(j),no=(j.costRevs||[]).length+1,lines=linesOf(arg).map(l=>({type:typeOf(l),desc:l.desc,supplier:l.supplier||'',ex:num(l.ex),total:num(l.total)}));
    const rev={no,reason,openedAt:at,openedById:myId||null,prevDoneAt:j.costingDoneAt||null,ex:r3(c.ex),total:r3(c.total),lines};F1.querySelector('button').disabled=true;
    if(await put('jobs/'+arg,{recostAt:at,firstCostedAt:j.firstCostedAt||j.costingDoneAt||null,costingDoneAt:null,costingById:null,costRevs:[...(j.costRevs||[]),rev]},true)){await logIt('Re-costing opened',`Job ${arg} · Rev ${no}: ${reason}`);toast('Cost sheet reopened');F1.remove();done()}},
  implform:async F1=>{if(!can('stage'))return;const v=fd(F1);if([v.fabDays,v.paintDays].some(x=>x.trim()!==''&&!(dec(x)>=0)))return toast('Days must be 0 or more');
    if(await put('jobs/'+arg,{deliveryDate:v.deliveryDate||null,fabDays:dec(v.fabDays),paintDays:dec(v.paintDays),implRemarks:v.implRemarks.trim()},true)){toast('Saved');delete F1.dataset.dirty;done()}},
  dpf:async F1=>{if(!isAdmin())return;const v=fd(F1),c=S.costs[F1.dataset.id],amt=dec(v.amount);if(!amt||amt<=0||amt>dueOf(c)+0.0005)return toast(`Amount must be between 0 and ${f(dueOf(c))}`);
    const cb=S.cashbooks[v.cashbookId||''],paidBy=(v.paidByName||'').trim()||cb?.holder||myName||'';
    if(await put('payments/'+uid('P-'),{job:c.job,costId:c._id,supplier:c.supplier||'',desc:c.desc,amount:amt,date:v.date,method:v.method,ref:v.ref,cashbookId:cb?._id||'',cashbookName:cb?.name||'',paidByName:paidBy,note:v.why,...stamp()})){await logIt('Direct payment (no request)',`Job ${c.job} · ${c.desc} · ${f(amt)} · ${v.why}${cb?' · '+cb.name:''}${paidBy?' · by '+paidBy:''}`);F1.remove();done()}},
  cashform:async F1=>{if(can('cash')&&await put('cash/opening',{amount:dec(fd(F1).amount),...stamp()})){toast('Opening cash saved');document.activeElement.blur();done()}},
  matform:async F1=>{if(!can('master'))return;const v=fd(F1),name=v.name.trim(),id=F1.dataset.id||uid('M-');if(v.rate.trim()!==''&&!(dec(v.rate)>=0))return toast('Rate must be 0 or more');
    if(list('materials').some(m=>m.name.toLowerCase()===name.toLowerCase()&&m._id!==id))return toast('That material is already in the list');
    if(await put('materials/'+id,{name,unit:v.unit.trim(),rate:dec(v.rate),cat:v.cat,...stamp()})){toast('Material saved');F1.reset();delete F1.dataset.dirty;if(F1.dataset.id)F1.remove();document.activeElement.blur();done()}},
  supform:async F1=>{if(!can('master'))return;const v=fd(F1),name=v.name.trim(),id=F1.dataset.id||uid('sup-');
    if(!F1.dataset.id&&list('suppliers').some(s=>s.name.toLowerCase()===name.toLowerCase()))return toast('That supplier already exists');
    if(await put('suppliers/'+id,{name,trade:v.trade,phone:v.phone,terms:v.terms,...stamp()})){toast('Supplier saved');F1.remove();document.activeElement.blur();done()}},
  cbform:async F1=>{if(!canCb())return;const v=fd(F1),name=v.name.trim(),id=F1.dataset.id||uid('CB-');
    if(!name)return toast('Type the cashbook name');
    const op=v.opening.trim()===''?0:dec(v.opening);if(op===null||op<0)return toast('Opening balance must be 0 or more');
    if(list('cashbooks').some(c=>c.name.toLowerCase()===name.toLowerCase()&&c._id!==id))return toast('That cashbook name already exists');
    if(await put('cashbooks/'+id,{name,type:CB_TYPES.includes(v.type)?v.type:'Cash',holder:(v.holder||'').trim(),opening:r3(op),notes:(v.notes||'').trim(),...stamp()})){await logIt(F1.dataset.id?'Cashbook updated':'Cashbook added',`${name} (${v.type})${(v.holder||'').trim()?' · '+v.holder.trim():''}`);toast('Cashbook saved');F1.remove();document.activeElement.blur();done()}},
  catform:async F1=>{if(!isAdmin()||!catDraft)return;
    const prods=catDraft.map(p=>({name:String(p.name||'').trim(),cat:ITEM_CATS[p.cat]?p.cat:'',items:p.items.map(x=>({name:String(x.name||'').trim(),...(ITEM_CATS[x.cat]?{cat:x.cat}:{}),...(x.sizes?.length?{sizes:x.sizes}:{})})).filter(x=>x.name)}));
    if(!prods.length)return toast('Keep at least one product');
    if(prods.some(p=>!p.name))return toast('Every product needs a name');
    const dup=prods.map(p=>p.name.toLowerCase()).find((n,i,a)=>a.indexOf(n)!==i);if(dup)return toast(`Two products are called “${dup}”`);
    if(await put('meta/settings',{...S.settings,productCatalog:prods})){await logIt('Products & items changed',prods.map(p=>`${p.name} (${ITEM_CATS[p.cat]||'any'}, ${p.items.length} items)`).join('; '));catDraft=null;toast('Products & items saved');delete F1.dataset.dirty;document.activeElement.blur();done()}},
  setform:async F1=>{if(!isAdmin())return;const v=fd(F1),fb=dec(v.fabDays),pt=dec(v.paintDays),dd=dec(v.deliverDays),vp=dec(v.vatPct),cur=(v.currency||'OMR').trim()||'OMR';
    if(fb===null||pt===null||dd===null||fb<0||pt<0||dd<0)return toast('Type the days as numbers');
    if(vp===null||vp<0||vp>100)return toast('Type VAT as a percentage from 0 to 100');
    const limits=Object.fromEntries(Object.values(SLA_STEPS).map(s=>[s.key,dec(v[s.key])]));
    if(Object.values(limits).some(x=>x===null||x<=0))return toast('Type each time limit as hours, more than 0');
    const nextSet={...S.settings,...limits,currency:cur,vatPct:vp,fabDays:fb,paintDays:pt,deliverDays:dd,countStart:v.countStart,salesSeesCost:!!v.salesSeesCost};delete nextSet.endDate;
    if(await put('meta/settings',nextSet)){await logIt('Settings changed',`Currency ${cur}, time limits ${Object.values(limits).join('/')} h, VAT ${vp}%, fabrication ${fb}d, painting ${pt}d, delivery ${dd}d, countdown from ${v.countStart}, sales sees cost: ${v.salesSeesCost?'yes':'no'}`);toast('Settings saved');delete F1.dataset.dirty;document.activeElement.blur();done()}},
  cdform:async F1=>{if(!can('stage'))return;const v=fd(F1),id=F1.dataset.id,j=S.jobs[id],upd={deliveryDate:v.deliveryDate||null};if(!j.bookedAt)upd.startOn=v.startOn||null;
    const start=j.bookedAt?dayOf(j.bookedAt):v.startOn||startDate({...j,startOn:null}),was=j.deliveredAt?dayOf(j.deliveredAt):'';
    if(v.deliveredAt!==undefined&&v.deliveredAt!==was){if(v.deliveredAt&&v.deliveredAt>today())return toast('Delivered date cannot be in the future');upd.deliveredAt=v.deliveredAt||null;upd.deliveredManual=!!v.deliveredAt}
    const done1=v.deliveredAt!==undefined?v.deliveredAt:was;if(done1&&start&&done1<start)return toast('Delivered date is before the start date');
    if(await put('jobs/'+id,upd,true)){S.jobs[id]={...S.jobs[id],...upd};IX=null;await logIt('Closed job dates saved',`Job ${id}: start ${dt(start)||'blank'}, committed ${dt(v.deliveryDate)||'blank'}, delivered ${dt(done1)||'blank'}`);toast('Dates saved');F1.remove();document.activeElement.blur();done()}},
  drawform:async F1=>{if(!(can('sale')||can('cost')))return;const id=F1.dataset.job,j=S.jobs[id];if(!j||j.closed)return;const btn=F1.querySelector('button');btn.disabled=true;
    const up=await uploadDrawings(id,F1);btn.disabled=false;if(up===null)return;if(!up.length)return toast('Choose a drawing file first');
    if(await put('jobs/'+id,{drawings:[...(j.drawings||[]),...up]},true)){await logIt('Drawings uploaded',`Job ${id}: ${up.map(x=>x.name).join(', ')}`);toast(`${up.length} drawing${up.length===1?'':'s'} uploaded`);F1.reset();delete F1.dataset.dirty;done()}}
};

document.addEventListener('submit',async e=>{e.preventDefault();const F1=e.target,fn=SUBMIT[F1.id];if(fn)await fn(F1)});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){const mr=$('#modal-root');if(mr?.innerHTML){mr.innerHTML='';return}}
  if((e.key==='Enter'||e.key===' ')&&e.target.matches('.kpi[data-go]')){e.preventDefault();e.target.click()}
});
document.addEventListener('click',async e=>{
  if(e.target.id==='draw-modal-back'){$('#modal-root').innerHTML='';return}
  if(e.target.id==='sb-backdrop'){document.body.classList.remove('sb-open');return}
  if(e.target.closest('#menu-btn')){document.body.classList.toggle('sb-open');return}
  if(e.target.closest('#sb-collapse')){const c=document.body.classList.toggle('sb-collapsed');localStorage.setItem('shades_sb_col',c?'1':'0');return}
  if(e.target.closest('#theme-btn')){const cur=document.documentElement.dataset.theme||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'),next=cur==='dark'?'light':'dark';document.documentElement.dataset.theme=next;localStorage.setItem('shades_theme',next);return}
  const th=e.target.closest('th.sortable');
  if(th){const i=tables().indexOf(th.closest('table')),k=sortKey(i),st=sortState[k];if(!st||st.col!==th.cellIndex)sortState[k]={col:th.cellIndex,dir:'asc'};else if(st.dir==='asc')st.dir='desc';else{delete sortState[k];done();return}if(th.closest('table').dataset.paged)done();else applySort();return}
  const tile=e.target.closest('.kpi[data-go]');
  if(tile){if(tile.dataset.dash)F.dash=tile.dataset.dash;if(location.hash==='#'+tile.dataset.go)done();else location.hash=tile.dataset.go;return}
  const t=e.target.closest('button,tr.click');if(!t)return;
  if(t.matches('tr.click')){if(e.target.closest('a,input,select'))return;if(t.dataset.sup){supOpen=supOpen===t.dataset.sup?null:t.dataset.sup;done();return}if(t.dataset.cb){cbOpen=cbOpen===t.dataset.cb?null:t.dataset.cb;done();return}if(t.dataset.job)location.hash='job-'+t.dataset.job;else if(t.dataset.pr)location.hash='pr-'+t.dataset.pr;return}
  const d=t.dataset;if(d.seg){F[d.seg]=d.k;if(d.seg==='recTab')recPage=0;done()}else if(d.act&&ACT[d.act])await ACT[d.act](t);else if(t.id==='bkdown')backupDown();
});
document.addEventListener('input',e=>{
  const t=e.target,F1=t.closest('form');if(F1)F1.dataset.dirty='1';
  if(t.dataset.q){Q[t.dataset.q]=t.value;if(t.dataset.q==='recJob')recPage=0;const map={summary:sumTable,jobs:jobsTable,suppliers:supTable,crmlog:crmTable,recJob:receiptsTable,booking:bookTable};if(map[t.dataset.q]){lastMainHtml=null;$('#qbody').innerHTML=map[t.dataset.q]();applySort()}else done();return}
  if(['reqnote','pdate','pmethod','pref','pcashbook','ppaidby'].includes(t.id))draft[t.id]=t.value;
  if(t.id==='ppaidby'||(F1?.id==='rcf'&&t.name==='receivedByName')||(F1?.id==='dpf'&&t.name==='paidByName')){t.dataset.custom=t.value.trim()?'1':'';delete t.dataset.auto}
  if(t.id==='mq'){mQ=t.value;const q=mQ.toLowerCase();for(const r of $$('[data-mrow]'))r.hidden=!r.dataset.mrow.includes(q);return}
  if(F1?.id==='lf'){
    if(t.name==='desc'&&F1.dataset.type==='material'){const inp=F1.querySelector('[name=desc]'),m=list('materials').find(x=>x.name.toLowerCase()===inp.value.trim().toLowerCase());F1.querySelector('[data-newmat]').hidden=!!m||!inp.value.trim();if(m){F1.elements.unit.value=m.unit||'';if(m.rate!==null&&m.rate!==undefined)F1.elements.rate.value=m.rate;if(CATS.includes(m.cat)){F1.elements.cat.value=m.cat;F1.elements.element.value=elementOf({cat:m.cat})}}}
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
    // Picking a listed item applies its category (if it has its own) and shows its sizes; typing anything else is fine.
    if(t.dataset.itemField==='itemName'){const idx=Number(t.dataset.idx),it=saleItems[idx];if(it){const before=catItem(it);it.itemName=t.value;const ci=catItem(it);
      if(ci!==before){if(ci&&ITEM_CATS[ci.cat])it.category=ci.cat;if(!SUPPLIER_CATS.includes(it.category)){it.supplier='';it.newSupplier=false}if(!(ci?.sizes||[]).includes(it.variation))it.variation='';
        const pos=t.selectionStart;refreshItemsDom(F1);const ni=F1.querySelector(`[data-item-field="itemName"][data-idx="${idx}"]`);if(ni){ni.focus();try{ni.setSelectionRange(pos,pos)}catch(e){}}}
      syncSaleFromItems(false)}return}
    if(t.dataset.itemField){const idx=Number(t.dataset.idx),fld=t.dataset.itemField,it=saleItems[idx];if(it){it[fld]=t.value;if(fld==='qty'||fld==='rate'){const q=dec(it.qty)??0,r=dec(it.rate);if(r!==null){it.amount=String(r3(q*r));const aInp=F1.querySelector(`[data-item-field="amount"][data-idx="${idx}"]`);if(aInp)aInp.value=it.amount}}syncSaleFromItems(false)}return}
    if(t.name==='desc')saleDescManual=true;if(t.name==='sale')saleAmtManual=true;
    const sale=dec(F1.elements.sale.value)||0;showExVat(F1);
    for(const tr of F1.querySelectorAll('[data-row]')){const p=tr.querySelector('[name=st_pct]'),a=tr.querySelector('[name=st_amount]');if(p.value&&(t===p||t.name==='sale'))a.value=r3(sale*(dec(p.value)||0)/100);if(t===a)p.value=''}
    const tot=sum([...F1.querySelectorAll('[name=st_amount]')],a=>dec(a.value)||0);
    F1.querySelector('#stcheck').textContent=sale?(Math.abs(tot-sale)<0.0015?'Stages match the sale amount.':`Stages total ${f(tot)}, difference ${f(sale-tot)}.`):'';
  }
  if(t.dataset.reqamt){const id=t.dataset.reqamt;if(t.value.trim()==='')delete reqSel[id];else reqSel[id]=t.value;const c=$(`[data-req="${id}"]`);if(c)c.checked=reqSel[id]!==undefined;$('#reqtotal').textContent=reqTotalText()}
  if(t.dataset.payamt){const k=t.dataset.payamt;if(t.value.trim()==='')delete paySel[k];else paySel[k]=t.value;const c=$(`[data-paychk="${k}"]`);if(c)c.checked=paySel[k]!==undefined}
});
document.addEventListener('invalid',e=>{const p=e.target.closest?.('.tab-pane');if(!p||p.classList.contains('on'))return;const b=p.closest('form')?.querySelector(`.form-tab[data-tab="${p.id}"]`);if(b)ACT.tab(b)},true);
document.addEventListener('change',async e=>{
  const t=e.target,d=t.dataset;
  if(t.id==='viewas'){viewAs=t.value;t.blur();done()}
  else if(t.id==='pcashbook'||((t.closest('#rcf')||t.closest('#dpf'))&&t.name==='cashbookId')){const cb=S.cashbooks[t.value],inp=t.id==='pcashbook'?$('#ppaidby'):t.closest('form')?.querySelector(t.closest('#rcf')?'[name=receivedByName]':'[name=paidByName]');if(inp&&cb?.holder&&(!inp.dataset.custom||inp.dataset.auto==='1'||!inp.value.trim())){inp.value=cb.holder;inp.dataset.auto='1';delete inp.dataset.custom}if(t.id==='pcashbook'){draft.pcashbook=t.value;if(inp)draft.ppaidby=inp.value}}
  else if(d.itemProd!==undefined){const idx=Number(d.itemProd),F1=t.closest('form');if(F1)F1.dataset.dirty='1';const it=saleItems[idx];if(it){const nx=makeDefaultItem(t.value);saleItems[idx]={...nx,qty:it.qty,rate:it.rate,amount:it.amount,note:it.note,customSpec:it.customSpec};refreshItemsDom(F1)}}
  else if(d.itemCat!==undefined){const idx=Number(d.itemCat),F1=t.closest('form'),it=saleItems[idx];if(F1)F1.dataset.dirty='1';if(it){it.category=t.value;if(!SUPPLIER_CATS.includes(it.category)){it.supplier='';it.newSupplier=false}refreshItemsDom(F1)}}
  else if(d.itemSup!==undefined){const idx=Number(d.itemSup),F1=t.closest('form'),it=saleItems[idx];if(F1)F1.dataset.dirty='1';if(it){it.newSupplier=t.value==='__new';it.supplier=it.newSupplier?'':t.value;refreshItemsDom(F1);if(it.newSupplier)F1.querySelector(`[data-item-field="supplier"][data-idx="${idx}"]`)?.focus()}}
  else if(d.filter){if(d.filter==='period'){const k=t.value;F.period=k;F.from=k==='month'?today().slice(0,8)+'01':k==='30'?addDays(today(),-30):'';F.to=k==='all'?'':k==='custom'?F.to:today()}else{F[d.filter]=t.value;if(d.filter==='from'||d.filter==='to')F.period='custom'}if(['period','from','to'].includes(d.filter))recPage=0;done()}
  else if(d.tcogs){if(!can('tally'))return;const id=d.tcogs,old=dec(S.jobs[id].tallyCogs),raw=t.value.trim(),v=dec(raw);if(raw!==''&&(v===null||v<0)){toast('Type Tally COGS as a positive amount');t.value=old??'';return}
    const val=v===null?null:r3(v);if(val===old)return;
    if(await put('jobs/'+id,{tallyCogs:val,tallyCogsById:myId||null,tallyCogsAt:new Date().toISOString()},true)){S.jobs[id]={...S.jobs[id],tallyCogs:val};IX=null;refreshClosed(id);toast('Tally COGS saved');await logIt('Tally COGS entered',`Job ${id}: ${old===null?'blank':f(old)} → ${val===null?'blank':f(val)}`)}else t.value=old??''}
  else if(d.reqjob!==undefined){reqJob=t.value;done()}
  else if(d.req){const c=S.costs[d.req],inp=$(`[data-reqamt="${d.req}"]`);if(t.checked){reqSel[d.req]=String(requestable(c));inp.value=reqSel[d.req]}else{delete reqSel[d.req];inp.value=''}$('#reqtotal').textContent=reqTotalText()}
  else if(t.name==='addCost'&&t.closest('#exform')){t.closest('form').querySelector('[data-costonly]').hidden=!t.checked}
  else if(t.name==='supplier'&&t.closest('#exform,#xcform')){const F1=t.closest('form'),isNew=t.value==='__new';F1.querySelector('[data-newsup]').hidden=!isNew;F1.elements.sup_name.required=isNew;if(isNew)F1.elements.sup_name.focus()}
  else if(d.cccat!==undefined){const c=costCards[Number(d.cccat)];if(c){c.category=t.value;if(!SUPPLIER_CATS.includes(c.category)){c.supplier='';c.newSupplier=false}refreshCostCards()}}
  else if(d.ccsup!==undefined){const i=Number(d.ccsup),c=costCards[i];if(c){c.newSupplier=t.value==='__new';c.supplier=c.newSupplier?'':t.value;refreshCostCards();if(c.newSupplier)$(`[data-cc="${i}"][data-ccf="supplier"]`)?.focus()}}
  else if(d.ccmatcat!==undefined){const c=costCards[Number(d.ccmatcat)];if(c)c.matCat=t.value}
  else if(d.linecb!==undefined){lineCb[d.linecb]=t.value}
  else if(d.paychk){const k=d.paychk,inp=$(`[data-payamt="${k}"]`);if(t.checked){paySel[k]=inp.placeholder;inp.value=paySel[k]}else{delete paySel[k];inp.value=''}}
  else if(d.gate){if(can('sale')&&await put('stages/'+d.gate,{gate:t.value,gateById:myId||null},true)){toast('Stage type saved');t.blur();done()}}
  else if(d.role){if(!isAdmin())return;const id=d.role,v=t.value;t.blur();const ok=v?await put('roles/'+id,{role:v,...stamp()}):await del('roles/'+id);if(ok){await logIt('Role changed',`${names[id]||'A user'}: ${ROLES[v]||'No access'}`);toast('Role saved');done()}}
  else if(t.id==='matfile'&&t.files[0])readMaterials(t.files[0]);
});

/* ---------- backup and restore ---------- */
const backupHtml=()=>`<h2>Backup and restore</h2><p class="note">Download all saved data as one file, or restore such a file into this copy. Records with the same id are replaced, others are left alone. This file does not contain uploaded drawing files: the server keeps copies of those in its backups folder.</p><div class="bar"><button type="button" class="ghost" id="bkdown">Download backup (.json)</button></div><form class="card" id="bkform"><div class="grid"><label>Backup file (.json)<input type="file" name="bk" accept=".json,application/json" required></label></div><div class="act"><button>Restore backup</button></div></form><p class="note" id="bkmsg">${esc(bkText)}</p>`;
let bkText='';const bkSay=t=>{bkText=t;const e=document.getElementById('bkmsg');if(e)e.textContent=t};
async function backupDown(){
  const out={app:'shades-crm',version:2,exportedAt:new Date().toISOString(),exportedBy:who.value,collections:{}};
  for(const c of COLS){out.collections[c]={};for(const d of list(c)){const x={...d};delete x._id;out.collections[c][d._id]=x}}
  out.collections.meta={settings:{...S.settings}};if(S.cash.opening)out.collections.cash={opening:strip(S.cash.opening)};
  await saveFile('Shades CRM backup '+today()+'.json',new TextEncoder().encode(JSON.stringify(out,null,1)));
}
async function restore(F1){
  if(!isAdmin())return;const file=F1.bk.files[0];if(!file)return;document.activeElement?.blur();
  let data;try{data=JSON.parse(await file.text())}catch(e){return bkSay('That file is not a backup (.json) from this app.')}
  const C=data?.collections;if(!C||typeof C!=='object')return bkSay('That file is not a backup from this app.');
  const ops=[];for(const c of [...COLS,'meta','cash']){const g=C[c];if(!g||typeof g!=='object')continue;for(const id in g)if(/^[A-Za-z0-9_.~:@+-]+$/.test(id)&&g[id]&&typeof g[id]==='object')ops.push([c+'/'+id,g[id]])}
  if(!ops.length)return bkSay('No records found in that file.');
  const btn=F1.querySelector('button');if(Object.keys(S.jobs).length&&btn.dataset.sure!=='1'){btn.dataset.sure='1';btn.textContent=`This copy already has data. Tap again to write ${ops.length} records`;return}
  btn.disabled=true;restoring=true;let n=0,bad=0;
  for(const [path,d] of ops){bkSay(`Restoring ${n+1} of ${ops.length}…`);try{await db.doc(path).set(d);n++}catch(e){if(e?.code==='invalid_argument'){restoring=false;return bkSay('Your access does not allow this: restore stopped.')}bad++}}
  restoring=false;IX=null;bkSay(`Restored ${n} records${bad?`, ${bad} failed (press Restore again to retry)`:''}.`);toast(`Restored ${n} records`);done();
}

/* ---------- init preferences & connect ---------- */
(()=>{
  const th=localStorage.getItem('shades_theme');if(th==='light'||th==='dark')document.documentElement.dataset.theme=th;
  const cur=document.documentElement.dataset.theme||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'),tb=$('#theme-btn');
  if(localStorage.getItem('shades_sb_col')==='1'){document.body.classList.add('sb-collapsed')}
})();
window.addEventListener('hashchange',route);route();setInterval(()=>render(),60000);
(async()=>{
  const setConn=(txt,cls)=>{const c=$('#conn');if(!c)return;c.textContent=txt;c.className='conn-pill'+(cls?' '+cls:'')};
  const timer=setTimeout(()=>setConn('Cannot reach saved data yet',''),10000);
  try{userCap=await claude.use('user');if(userCap){const me=await userCap.me();myId=me.id;myName=me.name;isOwner=me.isOwner;if(myId&&myName)names[myId]=myName;if(await userCap.can('data.write').catch(()=>null)===false)canWrite=false}}catch(e){}
  db=await claude.use('db');
  if(!db){clearTimeout(timer);setConn('Saved data not available','err');$('#main').innerHTML='<h1>Sign in needed</h1><p class="lead">Sign in to load Shades CRM.</p>';return}
  const lost=()=>{clearTimeout(timer);setConn('Connection lost. Reload the page.','err')};
  for(const k of [...COLS,'roles','members'])db.collection(k).onSnapshot(snap=>{const o={};for(const d of snap.docs)o[d.id]=tidy(k,{...d.data(),_id:d.id});S[k]=o;if(k==='log'||k==='members'){if(IX)delete IX.lists[k]}else IX=null;if(!snap.metadata.fromCache){dataReady.add(k);if(COLS.every(c=>dataReady.has(c))){clearTimeout(timer);setConn(canWrite?'Live':'Live · view only','live')}}render()},lost);
  db.doc('meta/settings').onSnapshot(s=>{S.settings=s.exists?{...s.data()}:{};IX=null;render()},()=>{});
  db.doc('cash/opening').onSnapshot(s=>{S.cash=s.exists?{opening:{...s.data()}}:{};IX=null;render()},()=>{});
  if(myId&&canWrite){try{const r=db.doc('members/'+myId);if(!(await r.get()).exists)await r.set({firstAt:new Date().toISOString()})}catch(e){}}
})();
