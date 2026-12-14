import {parseCSV,mergeRecords} from "./core.mjs";

// Public identifiers, not credentials. GitHub enforces access to the repository.
export const PRIVATE_LEDGER = Object.freeze({owner:"Jerryppa",ownerId:5795188,
  repo:"money-app-web",repoId:1495625145});
const API="https://api.github.com";
const PREFIX="/repos/"+PRIVATE_LEDGER.owner+"/"+PRIVATE_LEDGER.repo;

export class GitHubAccessError extends Error {}

export function createGitHubSession(accessKey,{fetchImpl=globalThis.fetch}={}){
  let key=accessKey.trim();
  if(!/^github_pat_[A-Za-z0-9_]{10,500}$/.test(key))
    throw new GitHubAccessError("Use a fine-grained GitHub access key with Contents read-only permission for money-app-web.");
  const controller=new AbortController();let closed=false;
  const assertOpen=()=>{if(closed||controller.signal.aborted)throw new GitHubAccessError("Session closed. Connect again to load your ledger.");};
  async function request(path,raw=false){
    assertOpen();
    if(!(path==="/user"||path.startsWith(PREFIX+"/")||path===PREFIX))throw new GitHubAccessError("Unexpected API destination");
    let response;
    try{
      response=await fetchImpl(API+path,{method:"GET",headers:{Authorization:"Bearer "+key,
        Accept:raw?"application/vnd.github.raw+json":"application/vnd.github+json"},
        cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",signal:controller.signal});
    }catch{
      assertOpen();throw new GitHubAccessError("Cannot reach GitHub. Check your connection and try again.");
    }
    assertOpen();
    if(response.redirected||(response.url&&new URL(response.url).origin!==API))throw new GitHubAccessError("Unexpected GitHub redirect rejected.");
    if(!response.ok){
      if(response.status===401)throw new GitHubAccessError("GitHub rejected the access key. It may have expired or been revoked.");
      if(response.status===403)throw new GitHubAccessError("GitHub denied access or reached its rate limit. Check repository selection and Contents read-only permission.");
      if(response.status===404)throw new GitHubAccessError("The private repository is unavailable to this key. Select money-app-web when creating the key.");
      throw new GitHubAccessError("GitHub could not complete the request. Try again later.");
    }
    try{return raw?await response.text():await response.json();}
    catch{throw new GitHubAccessError("GitHub returned an unreadable response.");}
  }
  async function verify(){
    const user=await request("/user");
    if(user.id!==PRIVATE_LEDGER.ownerId||user.login?.toLowerCase()!==PRIVATE_LEDGER.owner.toLowerCase())
      throw new GitHubAccessError("This personal ledger is restricted to Jerryppa. No financial files were requested.");
    const repo=await request(PREFIX);
    if(repo.id!==PRIVATE_LEDGER.repoId||repo.owner?.id!==PRIVATE_LEDGER.ownerId||repo.private!==true)
      throw new GitHubAccessError("The expected private ledger repository could not be verified.");
    return {login:user.login,id:user.id,branch:repo.default_branch};
  }
  return Object.freeze({
    async load({hash,onProgress=()=>{}}={}){
      const identity=await verify();assertOpen();
      if(!identity.branch||typeof identity.branch!=="string")throw new GitHubAccessError("Repository branch unavailable.");
      const tree=await request(PREFIX+"/git/trees/"+encodeURIComponent(identity.branch)+"?recursive=1");
      if(tree.truncated||!Array.isArray(tree.tree))throw new GitHubAccessError("Repository listing is incomplete. No partial ledger was loaded.");
      const files=tree.tree.filter(f=>f.type==="blob"&&f.mode!=="120000"&&typeof f.path==="string"
        &&/^data\/(CHASE|BOFA)\/(?:[^/]+\/)*[^/]+\.csv$/i.test(f.path)
        &&!f.path.split("/").some(part=>part==="."||part===".."||part.includes("\\")))
        .sort((a,b)=>a.path.localeCompare(b.path));
      let records=[];const reports=[];
      for(let i=0;i<files.length;i++){
        assertOpen();const file=files[i];
        if(!/^[a-f0-9]{40,64}$/i.test(file.sha))throw new GitHubAccessError("Invalid repository file identifier.");
        onProgress(i+1,files.length);
        // Fetch immutable blobs from this repository, never download_url or raw redirects.
        if(!Number.isSafeInteger(file.size)||file.size<0||file.size>20_000_000){
          reports.push({file:file.path,status:"error",message:"CSV is larger than 20 MB or has no valid size."});continue;
        }
        const text=await request(PREFIX+"/git/blobs/"+file.sha,true);assertOpen();
        try{
          const parsed=await parseCSV(text,file.path,{},hash);assertOpen();
          const result=mergeRecords(records,parsed.records);records=result.records;
          reports.push({...parsed.report,status:"ok",inserted:result.inserted,skipped:result.skipped});
        }catch(error){
          assertOpen();reports.push({file:file.path,status:"error",message:error.message});
        }
      }
      assertOpen();return {records,reports,identity,complete:reports.every(r=>r.status==="ok")};
    },
    close(){closed=true;key="";controller.abort();},
  });
}
