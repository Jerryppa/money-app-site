import {mergeRecords} from "./core.mjs";

let database;
export async function openLedger(name="money-pages-ledger-v1:"+new URL("./",location.href).pathname){
  if(database)return database;
  database=await new Promise((resolve,reject)=>{
    const request=indexedDB.open(name,1);
    request.onupgradeneeded=()=>request.result.createObjectStore("transactions",{keyPath:"transaction_id"});
    request.onsuccess=()=>{request.result.onversionchange=()=>{request.result.close();database=null;};resolve(request.result);};
    request.onerror=()=>reject(Error("Browser storage unavailable. Allow site storage and use a normal browser window."));
    request.onblocked=()=>reject(Error("Close other copies of this page and reload to open storage."));
  });
  return database;
}

export async function readLedger(){
  const db=await openLedger();
  return new Promise((resolve,reject)=>{
    const request=db.transaction("transactions","readonly").objectStore("transactions").getAll();
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(Error("Unable to read browser storage"));
  });
}

export async function importRecords(records){
  const db=await openLedger();
  return new Promise((resolve,reject)=>{
    const transaction=db.transaction("transactions","readwrite"),store=transaction.objectStore("transactions");
    let result, failure;
    const request=store.getAll();
    request.onsuccess=()=>{
      try{
        result=mergeRecords(request.result,records);
        const oldIds=new Set(request.result.map(r=>r.transaction_id));
        for(const row of result.records)if(!oldIds.has(row.transaction_id))store.add(row);
      }catch(error){failure=error;transaction.abort();}
    };
    transaction.oncomplete=()=>resolve(result);
    transaction.onabort=()=>reject(failure||Error("Browser storage write failed. No rows from this file were saved."));
    transaction.onerror=()=>{failure=Error("Browser storage write failed. Check available space.");};
  });
}

export async function hashIdentity(text){
  if(!globalThis.crypto?.subtle)throw Error("Use HTTPS or localhost to enable local transaction IDs.");
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,"0")).join("");
}
