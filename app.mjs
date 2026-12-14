import {parseCSV, mergeRecords, view} from "./core.mjs";
import {readLedger, importRecords, hashIdentity} from "./storage.mjs";
import {samples} from "./demo.mjs";
let bank="total", current=null, demo=false, records=[], busy=false;
const el=id=>document.getElementById(id);
const usd=cents=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(cents/100);
const node=(tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;};
function emptyRow(body,message,columns){const tr=node("tr",""),td=node("td",message);td.colSpan=columns;tr.append(td);body.append(tr);}
function svg(tag,attributes={},text){
  const n=document.createElementNS("http://www.w3.org/2000/svg",tag);
  for(const [k,v] of Object.entries(attributes))n.setAttribute(k,String(v));
  if(text!==undefined)n.textContent=text;
  return n;
}
function chart(data){
  el("chart").replaceChildren(); el("chart-values").replaceChildren();
  for(const p of data.series){
    const tr=node("tr","");tr.append(node("td",p.date),node("td",p.spending===null?"No records":usd(p.spending),"amount"));el("chart-values").append(tr);
  }
  const available=data.series.filter(p=>p.spending!==null);
  if(!available.length){el("chart").append(node("div","No records in this period. Choose another window or add CSV files.","empty"));return;}
  const w=1000,h=290,left=80,right=20,top=20,bottom=45,base=h-bottom;
  const plot=svg("svg",{viewBox:"0 0 "+w+" "+h,role:"img","aria-label":"Spending by "+data.granularity+". Bars show recorded spending. Straight lines join available points; missing periods stay blank.",class:"plot"});
  const maximum=Math.max(100,...available.map(p=>p.spending));
  const ceiling=Math.ceil(maximum/100)*100;
  const step=(w-left-right)/data.series.length;
  const x=i=>left+step*(i+.5), y=value=>base-value/ceiling*(base-top);
  for(let i=0;i<=4;i++){
    const value=ceiling*i/4,yy=y(value);
    plot.append(svg("line",{x1:left,x2:w-right,y1:yy,y2:yy,class:"grid-line"}),
      svg("text",{x:left-12,y:yy+4,"text-anchor":"end",class:"chart-label"},usd(value)));
  }
  const points=[];
  data.series.forEach((p,i)=>{
    if(p.spending===null)return;
    const bar=svg("rect",{x:x(i)-Math.min(step*.55,48)/2,y:y(p.spending),
      width:Math.min(step*.55,48),height:Math.max(0,base-y(p.spending)),rx:3,class:"bar"});
    bar.append(svg("title",{},p.date+" · "+usd(p.spending))); plot.append(bar);
    points.push([x(i),y(p.spending),p]);
  });
  plot.append(svg("polyline",{points:points.map(p=>p[0]+","+p[1]).join(" "),class:"trend"}));
  points.forEach(([xx,yy,p])=>{const dot=svg("circle",{cx:xx,cy:yy,r:4,class:"point"});dot.append(svg("title",{},p.date+" · "+usd(p.spending)));plot.append(dot);});
  const every=Math.max(1,Math.ceil(data.series.length/7));
  data.series.forEach((p,i)=>{
    if(i%every!==0 && i!==data.series.length-1)return;
    if(i===data.series.length-1 && i%every!==0 && i%every<every/2)return;
    const dt=new Date(p.date+(p.date.length===7?"-01":"")+"T12:00:00");
    const label=new Intl.DateTimeFormat("en-US",data.granularity==="month"?{month:"short",year:"2-digit"}:{month:"short",day:"numeric"}).format(dt);
    plot.append(svg("text",{x:x(i),y:h-15,"text-anchor":"middle",class:"chart-label"},label));
  });
  el("chart").append(plot);
}
function history(){
  if(!current)return;
  const query=el("search").value.trim().toLowerCase();el("rows").replaceChildren();
  const rows=current.rows.filter(r=>[r.merchant,r.original_description,r.institution,r.account_id,r.category,r.transaction_type].join(" ").toLowerCase().includes(query));
  rows.forEach(r=>{
    const tr=node("tr",""),payee=node("td",r.merchant),account=node("td",r.institution);
    payee.title=r.original_description;account.append(node("small",r.account_id));
    tr.append(node("td",r.transaction_date),payee,account,node("td",r.category),
      node("td",r.transaction_type.replaceAll("_"," ")),
      node("td",usd(r.amount_cents),r.amount_cents>0?"amount positive":"amount"));el("rows").append(tr);
  });
  if(!rows.length)emptyRow(el("rows"),"No matching transactions.",6);
}
function render(data){
  current=data;
  el("spending").textContent=usd(data.summary.spending);
  el("range").textContent=data.start+" — "+data.end+" · "+(data.granularity==="day"?"Daily":"Monthly")+" totals";
  el("coverage").textContent=data.first?"Records present from "+data.first+" to "+data.last+". Export coverage may be incomplete.":"No records available for this bank and period.";
  el("status").textContent=(demo?"Synthetic demo · ":"")+({total:"All institutions",bofa:"Bank of America",chase:"Chase"}[bank])+" · "+el("window").selectedOptions[0].textContent;
  el("count").textContent=data.summary.count+" transactions in this window";
  el("payees").replaceChildren();
  data.top_payees.forEach((r,i)=>{const tr=node("tr","");tr.append(node("td",i+1,"rank"),node("td",r.payee,"payee"),node("td",r.purchases,"amount"),node("td",usd(r.spending),"amount"));el("payees").append(tr);});
  if(!data.top_payees.length)emptyRow(el("payees"),"No recorded expenses in this window.",4);
  const purchases=data.rows.filter(r=>r.transaction_type==="expense").length;
  el("purchase-count").textContent=purchases+" PURCHASE"+(purchases===1?"":"S");
  el("other-totals").textContent="Income "+usd(data.summary.income)+" · Refunds "+usd(data.summary.refunds)+" · Net spending "+usd(data.summary.net_spending)+" · "+data.unreviewed+" unclassified transactions";
  chart(data);history();
}

function reports(items){
  el("reports").replaceChildren();
  if(!items.length){el("reports").append(node("p","No files selected this session.","muted"));return;}
  for(const report of items){
    const item=node("details","","report"+(report.status==="error"?" error":""));
    item.append(node("summary",report.file+" · "+(report.status==="error"?"Needs attention":report.inserted+" added, "+report.skipped+" existing")));
    if(report.status==="error")item.append(node("p",report.message));
    else{
      item.append(node("p",report.bank+" · "+report.account+" · "+report.account_type+" · Records dated "+report.first+" to "+report.last));
      item.append(node("pre",Object.entries(report.mapping).map(([field,column])=>column+" → "+field).join("\n"),"mapping"));
      report.notes.forEach(note=>item.append(node("p",note)));
    }
    el("reports").append(item);
  }
}
function loadView(){
  try{render(view(records,bank,el("window").value));}
  catch(error){el("status").textContent=error.message;}
}
function mode(){
  el("mode").textContent=demo?"SYNTHETIC DEMO":"BROWSER LEDGER";
  el("show-demo").textContent=demo?"Return to saved ledger":"Try synthetic demo";
  el("storage-status").textContent=demo?"Demo records exist in memory only. Your saved ledger is unchanged.":"Imports are stored on this browser and origin. Clearing site data removes them. Keep your original CSVs.";
}
function setBusy(value){
  busy=value;
  ["choose-folder","choose-files","show-demo","folder-input","files-input"].forEach(id=>el(id).disabled=value);
}
function options(){
  return {bank:el("bank-override").value,account:el("account-override").value,
    accountType:el("type-override").value,institution:el("institution-override").value,sign:el("sign-override").value};
}
async function importSelection(files){
  if(busy)return;
  const csvs=[...files].filter(f=>/\.csv$/i.test(f.name)).sort((a,b)=>(a.webkitRelativePath||a.name).localeCompare(b.webkitRelativePath||b.name));
  if(!csvs.length){el("import-status").textContent="No CSV files found in this selection.";return;}
  setBusy(true);const results=[];let added=0,skipped=0;
  try{
    records=await readLedger();demo=false;mode();
    const overrides=options();
    for(let i=0;i<csvs.length;i++){
      const file=csvs[i],path=file.webkitRelativePath||file.name;
      el("import-status").textContent="Reading local file "+(i+1)+" of "+csvs.length+"…";
      try{
        if(file.size>20_000_000)throw Error("Choose CSV files smaller than 20 MB");
        const text=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
        const parsed=await parseCSV(text,path,overrides,hashIdentity);
        const result=await importRecords(parsed.records);
        records=result.records;added+=result.inserted;skipped+=result.skipped;
        results.push({...parsed.report,status:"ok",inserted:result.inserted,skipped:result.skipped});
      }catch(error){
        results.push({file:path,status:"error",message:error instanceof TypeError?"Unsupported file encoding; use UTF-8 CSV.":error.message});
      }
    }
    reports(results);loadView();
    el("import-status").textContent=added+" added · "+skipped+" existing · "+results.filter(r=>r.status==="error").length+" files need attention. Reports are under Extra.";
  }catch(error){el("import-status").textContent=error.message;}
  finally{setBusy(false);el("folder-input").value="";el("files-input").value="";}
}
const tabs=[...document.querySelectorAll("[data-bank]")];
function selectBank(button){
  bank=button.dataset.bank;
  tabs.forEach(tab=>{tab.setAttribute("aria-selected",String(tab===button));tab.tabIndex=tab===button?0:-1;});
  el("dashboard").setAttribute("aria-labelledby",button.id);loadView();
}
tabs.forEach((tab,i)=>{
  tab.onclick=()=>selectBank(tab);
  tab.onkeydown=event=>{
    let next;if(event.key==="ArrowRight")next=(i+1)%tabs.length;else if(event.key==="ArrowLeft")next=(i+tabs.length-1)%tabs.length;else if(event.key==="Home")next=0;else if(event.key==="End")next=tabs.length-1;else return;
    event.preventDefault();tabs[next].focus();selectBank(tabs[next]);
  };
});
el("window").onchange=loadView;el("search").oninput=history;
el("choose-folder").onclick=()=>el("folder-input").click();
el("choose-files").onclick=()=>el("files-input").click();
el("folder-input").onchange=()=>importSelection(el("folder-input").files);
el("files-input").onchange=()=>importSelection(el("files-input").files);
el("show-demo").onclick=async()=>{
  if(busy)return;setBusy(true);
  try{
    if(demo){records=await readLedger();demo=false;}
    else{
      let synthetic=[];
      for(const sample of samples){const parsed=await parseCSV(sample.text,sample.path,{},hashIdentity);synthetic=mergeRecords(synthetic,parsed.records).records;}
      records=synthetic;demo=true;el("window").value="all";
    }
    el("import-status").textContent="";mode();loadView();
  }catch(error){el("import-status").textContent=error.message;}finally{setBusy(false);}
};
setBusy(true);
readLedger().then(saved=>{records=saved;mode();reports([]);loadView();setBusy(false);})
  .catch(error=>{el("status").textContent=error.message;el("storage-status").textContent="Storage could not open. Imports are disabled until site storage is available.";});
