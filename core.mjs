// Pure, deterministic CSV ingestion and analytics. No browser APIs or network.
export const BANKS = {chase:"Chase", bofa:"Bank of America"};
export const TYPES = new Set(["expense","income","transfer","card_payment","refund","investment","unknown"]);
const ALIASES = {
  transaction_date:[/^(transaction date|transaction dt)$/, /^(trans(?:action)? dat(?:e)?|txn date|purchase date|date|dat|dt)$/],
  posting_date:[/^(post date|posted date|posting date)$/, /^post(?:ed|ing)? (dt|dat)$/],
  description:[/^(description|original description|transaction description)$/, /^(details|memo|narrative)$/],
  merchant:[/^(payee|merchant|merchant name)$/, /^(payee name|mearchant|vendor|vendor name)$/],
  amount:[/^(amount|transaction amount)$/, /^(amt|trans amount|txn amount)$/],
  category:[/^(category|spending category)$/, /^(transaction category|categorization)$/],
  transaction_id:[/^(transaction id|reference number)$/, /^(reference id|reference no|ref(?:erence)?|txn id)$/],
  transaction_type:[/^transaction type$/], bank_type:[/^type$/], currency:[/^(currency|currency code)$/]
};
export const normalize = value => value.trim().replace(/([a-z])([A-Z])/g,"$1 $2").toLowerCase().replace(/[^a-z0-9]+/g," ").trim().replace(/\s+/g," ");

export function csvRows(text) {
  text=text.replace(/^\uFEFF/,"");
  const rows=[]; let row=[], field="", quoted=false, closed=false;
  const pushRow=()=>{row.push(field);if(row.some(c=>c.trim()))rows.push(row);row=[];field="";closed=false;};
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){
      if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}
      else field+=c;
    } else if(c===','){row.push(field);field="";closed=false;}
    else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;pushRow();}
    else if(c==='"'){if(field||closed)throw Error("Unexpected quote in CSV");quoted=true;}
    else {if(closed)throw Error("Unexpected text after closing CSV quote");field+=c;}
  }
  if(quoted)throw Error("Unclosed CSV quote");
  if(field||row.length||closed)pushRow();
  return rows;
}

export function mapColumns(header){
  const names=header.map(normalize);
  if(new Set(names).size!==names.length)throw Error("Duplicate column labels");
  const mapping={};
  for(const [field,patterns] of Object.entries(ALIASES)){
    for(const regex of patterns){
      const matches=names.flatMap((name,i)=>regex.test(name)?[i]:[]);
      if(matches.length>1)throw Error("Ambiguous "+field+" columns");
      if(matches.length){mapping[field]=matches[0];break;}
    }
  }
  return mapping;
}

export function parseDate(value){
  let year,month,day,match;
  if((match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim()))){[,year,month,day]=match;}
  else if((match=/^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/.exec(value.trim()))){
    [,month,day,year]=match;
    if(year.length===2)year=String(+year+(+year<=68?2000:1900));
  }else throw Error("Expected US or ISO date");
  const date=new Date(Date.UTC(+year,+month-1,+day));
  if(+year<1900||+year>2100||date.getUTCFullYear()!==+year||date.getUTCMonth()!==+month-1||date.getUTCDate()!==+day)throw Error("Invalid or unsupported date");
  return date.toISOString().slice(0,10);
}

export function cents(value){
  let text=value.trim();if(/^\(.*\)$/.test(text))text="-"+text.slice(1,-1);
  if(!/^[+-]?\$?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(text))throw Error("Invalid amount");
  const negative=text.startsWith("-");
  const [whole,fraction=""]=text.replace(/[+$,\-]/g,"").split(".");
  const amount=Number(whole)*100+Number(fraction.padEnd(2,"0"));
  if(!Number.isSafeInteger(amount))throw Error("Amount too large");
  return negative?-amount:amount;
}

export function classify(description,type,amount){
  const text=(type+" "+description).toUpperCase().replace(/[^A-Z0-9]+/g," ");
  if(/\b(BROKERAGE|INVESTMENT|DIVIDEND)\b/.test(text))return "investment";
  if(type.toUpperCase()==="PAYMENT"||/CREDIT CARD PAYMENT|PAYMENT THANK YOU|THANK YOU.*PAYMENT|AUTOPAY PAYMENT|PAYMENT RECEIVED|PAYMENT FROM CHK|CHASE CREDIT CRD|BA ELECTRONIC PAYMENT/.test(text))return "card_payment";
  if(/\b(TRANSFER|XFER)\b/.test(text))return "transfer";
  if(amount>0){
    if(/\b(REFUND|RETURN|REVERSAL)\b/.test(text))return "refund";
    if(/\b(PAYROLL|SALARY|INTEREST PAID)\b/.test(text))return "income";
  }
  return amount<0?"expense":"unknown";
}

export function identify(path,header,mapping,options={}){
  const parts=path.replace(/\\/g,"/").split("/");const filename=parts.pop();
  const bankHint=text=>/^chase$/i.test(text)?"chase":/^(bofa|bank[ _-]*of[ _-]*america)$/i.test(text)?"bofa":null;
  const folderBanks=[...new Set(parts.map(bankHint).filter(Boolean))];
  let bank=options.bank&&options.bank!=="auto"?options.bank:null;
  if(!bank){
    if(folderBanks.length>1)throw Error("Conflicting bank folders. Select a bank override.");
    bank=folderBanks[0];
  }
  if(!bank){
    const labels=new Set(header.map(normalize));
    if(/chase/i.test(filename)||["category","type","memo"].every(c=>labels.has(c)))bank="chase";
    else if(/bofa|currenttransaction|bank.?of.?america/i.test(filename)||["payee","reference number"].every(c=>labels.has(c)))bank="bofa";
  }
  if(!["chase","bofa","generic"].includes(bank))throw Error("Unknown bank. Select a bank override under Extra.");
  let account=options.account?.trim();
  if(!account){
    const patterns=[/chase(\d{4,})[_ -]/i,/currenttransaction[_ -](\d{4,})/i,/(?:account|acct)[_ -]?(\d{4,})/i];
    for(const pattern of patterns){const match=pattern.exec(filename);if(match){account=match[1];break;}}
  }
  if(!account&&/^\d{4,}$/.test(parts.at(-1)||""))account=parts.at(-1);
  if(!account)throw Error("Unknown account. Enter an account identifier under Extra.");
  const bofaPayee=bank==="bofa"&&["payee","payee name"].includes(normalize(header[mapping.merchant]||""));
  const labels=header.map(normalize);
  let accountType=options.accountType&&options.accountType!=="auto"?options.accountType:null;
  if(!accountType){
    if(bofaPayee||(bank==="chase"&&["category","type","memo"].every(c=>labels.includes(c))))accountType="card";
    else if(labels.includes("details")||labels.some(c=>c.includes("running bal")))accountType="checking";
    else throw Error("Unknown account type. Select it under Extra.");
  }
  if(!["card","checking","savings","investment"].includes(accountType))throw Error("Invalid account type");
  const sign=options.sign||"signed";
  if(!["signed","positive_expenses"].includes(sign))throw Error("Invalid amount convention");
  if(bank==="generic"&&(!options.institution?.trim()||!options.sign))throw Error("Generic CSVs require institution and amount convention overrides.");
  return {bank,account,accountType,sign,institution:BANKS[bank]||options.institution.trim(),bofaPayee};
}

export async function parseCSV(text,path,options={},hash){
  const rows=csvRows(text);
  // Header candidates require all three structural groups. This ignores preambles.
  const candidate=header=>{
    const labels=header.map(normalize);
    const matches=fields=>fields.some(f=>ALIASES[f].some(p=>labels.some(n=>p.test(n))));
    return matches(["amount"])&&matches(["merchant","description"])&&matches(["transaction_date","posting_date"]);
  };
  const index=rows.findIndex(candidate);
  if(index<0)throw Error("Missing recognizable transaction header");
  const header=rows[index],mapping=mapColumns(header),profile=identify(path,header,mapping,options);
  if(!hash)throw Error("A local transaction ID function is required");
  let signNote="";
  if(profile.bofaPayee&&profile.accountType==="card"&&!options.sign){
    const directions=new Set();
    for(const row of rows.slice(index+1)){
      const description=(row[mapping.description]||row[mapping.merchant]||"").trim();
      if(classify(description,(row[mapping.bank_type]||"").trim(),0)==="card_payment"){
        const amount=cents(row[mapping.amount]||"");
        if(amount)directions.add(amount>0?"signed":"positive_expenses");
      }
    }
    if(directions.size>1)throw Error("Conflicting repayment signs. Select an amount convention override.");
    if(directions.size){profile.sign=[...directions][0];signNote="Amount convention inferred from recognized card repayment signs.";}
    else signNote="BofA Payee format defaults to signed amounts. Review signs or set an override.";
  }
  const records=[],counts=new Map(),references=new Map();
  for(const input of rows.slice(index+1)){
    const row=[...input];
    if(profile.bank==="chase"&&row.length===header.length+1&&row.at(-1)==="")row.pop();
    if(row.length!==header.length)throw Error("Incorrect CSV field count");
    const val=(field,fallback="")=>(row[mapping[field]]??fallback).trim();
    const description=val("description")||val("merchant");
    if(profile.bank==="bofa"&&/^beginning balance/i.test(description)&&!val("amount"))continue;
    if(!description)throw Error("Missing description or payee");
    const posting=val("posting_date")?parseDate(val("posting_date")):null;
    const day=parseDate(val("transaction_date")||posting||"");
    const amount=cents(val("amount"))*(profile.sign==="positive_expenses"?-1:1);
    const currency=val("currency","USD").toUpperCase();if(currency!=="USD")throw Error("Only USD supported");
    const merchant=(val("merchant")||description).toUpperCase().trim().replace(/\s+/g," ").replace(/\s+#\d+$/,"");
    const kind=val("transaction_type").toLowerCase().replace(/ /g,"_")||classify(description,val("bank_type"),amount);
    if(!TYPES.has(kind))throw Error("Unsupported transaction type");
    const key=JSON.stringify([profile.institution,profile.account,day,description.toUpperCase().trim().replace(/\s+/g," "),amount,currency]);
    counts.set(key,(counts.get(key)||0)+1);
    const reference=val("transaction_id");
    if(reference&&references.has(reference)&&references.get(reference)!==key)throw Error("Conflicting reference ID in file");
    if(reference)references.set(reference,key);
    const identity=reference?[profile.institution,profile.account,"external",reference]:[...JSON.parse(key),counts.get(key)];
    records.push({transaction_id:await hash(JSON.stringify(identity)),institution:profile.institution,
      account_id:profile.account,account_type:profile.accountType,transaction_date:day,posting_date:posting,
      merchant,original_description:description,amount_cents:amount,currency,transaction_type:kind,
      category:val("category")||(kind==="expense"&&merchant.includes("CAFE")?"Dining":"Uncategorized"),source:profile.bank+"_csv"});
  }
  if(!records.length)throw Error("No transaction rows");
  const dates=records.map(r=>r.transaction_date).sort();
  const notes=[];
  if(mapping.transaction_date===undefined)notes.push("Posting dates used because transaction dates are unavailable.");
  if(signNote)notes.push(signNote);
  return {records,report:{file:path,bank:profile.institution,account:profile.account,account_type:profile.accountType,
    first:dates[0],last:dates.at(-1),mapping:Object.fromEntries(Object.entries(mapping).map(([f,i])=>[f,header[i]])),notes}};
}

export function mergeRecords(existing,incoming){
  const map=new Map(existing.map(r=>[r.transaction_id,r]));let inserted=0,skipped=0;
  for(const row of incoming){
    const old=map.get(row.transaction_id);
    if(old){
      if(old.transaction_date!==row.transaction_date||old.amount_cents!==row.amount_cents||old.currency!==row.currency)throw Error("Existing transaction ID has a conflicting date, amount or currency");
      skipped++;
    }else{map.set(row.transaction_id,row);inserted++;}
  }
  return {records:[...map.values()],inserted,skipped};
}

export function todayInNewYork(){
  const parts=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()).map(p=>[p.type,p.value]));
  return parts.year+"-"+parts.month+"-"+parts.day;
}
export function view(records,bank="total",window="month",today=todayInNewYork()){
  if(!["total","bofa","chase"].includes(bank)||!["week","month","year","five","all"].includes(window))throw Error("Unknown bank or window");
  parseDate(today);
  const iso=d=>d.toISOString().slice(0,10),utc=s=>new Date(s+"T12:00:00Z");
  const byBank=records.filter(r=>bank==="total"||r.institution===BANKS[bank]);
  let start=today,end=today,dt=utc(today);
  if(window==="week"){dt.setUTCDate(dt.getUTCDate()-(dt.getUTCDay()+6)%7);start=iso(dt);}
  else if(window==="month")start=today.slice(0,7)+"-01";
  else if(window==="year")start=today.slice(0,4)+"-01-01";
  else if(window==="five"){dt.setUTCDate(1);dt.setUTCMonth(dt.getUTCMonth()-59);start=iso(dt);}
  else if(byBank.length){const dates=byBank.map(r=>r.transaction_date).sort();start=dates[0];end=dates.at(-1)>today?dates.at(-1):today;}
  const rows=byBank.filter(r=>r.transaction_date>=start&&r.transaction_date<=end).sort((a,b)=>b.transaction_date.localeCompare(a.transaction_date)||a.transaction_id.localeCompare(b.transaction_id));
  const monthly=["year","five","all"].includes(window),observed=new Set(),spending=new Map(),payees=new Map();
  const sum={spending:0,refunds:0,income:0,net_spending:0,count:rows.length};let unreviewed=0;
  for(const r of rows){
    const bucket=monthly?r.transaction_date.slice(0,7):r.transaction_date;observed.add(bucket);
    if(r.transaction_type==="refund")sum.refunds+=r.amount_cents;
    if(r.transaction_type==="income")sum.income+=r.amount_cents;
    if(r.transaction_type==="unknown")unreviewed++;
    if(r.transaction_type!=="expense")continue;
    const value=-r.amount_cents;sum.spending+=value;spending.set(bucket,(spending.get(bucket)||0)+value);
    const p=payees.get(r.merchant)||{payee:r.merchant,spending:0,purchases:0};p.spending+=value;p.purchases++;payees.set(r.merchant,p);
  }
  sum.net_spending=sum.spending-sum.refunds;
  if(!Object.values(sum).every(Number.isSafeInteger))throw Error("Aggregate exceeds safe integer range");
  const series=[];dt=utc(monthly?start.slice(0,7)+"-01":start);
  while(iso(dt)<=end){const key=monthly?iso(dt).slice(0,7):iso(dt);series.push({date:key,spending:observed.has(key)?spending.get(key)||0:null});if(monthly)dt.setUTCMonth(dt.getUTCMonth()+1);else dt.setUTCDate(dt.getUTCDate()+1);}
  const dates=rows.map(r=>r.transaction_date).sort();
  return {bank,window,start,end,granularity:monthly?"month":"day",series,summary:sum,rows,
    top_payees:[...payees.values()].sort((a,b)=>b.spending-a.spending||(a.payee<b.payee?-1:a.payee>b.payee?1:0)).slice(0,10),
    first:dates[0]||null,last:dates.at(-1)||null,unreviewed};
}
