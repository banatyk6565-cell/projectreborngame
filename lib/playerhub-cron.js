'use strict';
// The owner's API key is used only for this HTTPS request, never persisted.
const URL='https://grayfall.pl/api/team?playerhub=1&action=cloud-sync';
const TITLE='Grayfall Player Hub CLOUD2';
const fail=message=>{throw Object.assign(new Error(message),{status:502})};
async function configureCron(apiKey,token,{request=fetch}={}){
  // Treat the provider's key as opaque. Do not assume its alphabet or length.
  // Allow the common copied Authorization/Bearer prefix; reject embedded whitespace
  // and control characters to prevent malformed HTTP headers.
  const key=typeof apiKey==='string'?apiKey.trim().replace(/^(?:Authorization:[ \t]*)?Bearer[ \t]+/i,''):'';
  if(!/^[!-~]{1,1024}$/.test(key))
    throw Object.assign(new Error('Wklej klucz API z cron-job.org bez dodatkowych spacji lub nowych linii.'),{status:400});
  const headers={Authorization:'Bearer '+key,'Content-Type':'application/json'};
  const call=async(path,method,body)=>{
    let res;
    try{res=await request('https://api.cron-job.org'+path,{method,headers,redirect:'error',signal:AbortSignal.timeout(8000),...(body?{body:JSON.stringify(body)}:{})})}
    catch{fail('Nie udało się połączyć z cron-job.org. Spróbuj ponownie.')}
    if(res.status===401||res.status===403)fail('cron-job.org odrzucił klucz API. Sprawdź jego uprawnienia.');
    if(!res.ok)fail('cron-job.org nie przyjął konfiguracji. Spróbuj ponownie.');
    if(method==='PATCH')return {};
    try{return await res.json()}catch{fail('Nieprawidłowa odpowiedź cron-job.org.')}
  };
  const existing=await call('/jobs','GET');
  if(!Array.isArray(existing?.jobs)||existing.someFailed)fail('Nie udało się odczytać istniejących harmonogramów.');
  const matches=existing.jobs.filter(j=>j.title===TITLE&&j.url===URL&&Number.isSafeInteger(j.jobId)&&j.jobId>0);
  if(matches.length>1)fail('W cron-job.org istnieje kilka zadań CLOUD2. Pozostaw jedno i ponów próbę.');
  const job={title:TITLE,url:URL,enabled:true,saveResponses:false,requestMethod:1,redirectSuccess:false,
    requestTimeout:30,extendedData:{headers:{Authorization:'Bearer '+token},body:''},
    schedule:{timezone:'UTC',expiresAt:0,hours:[-1],mdays:[-1],minutes:Array.from({length:20},(_,i)=>i*3),months:[-1],wdays:[-1]}};
  if(matches.length){await call('/jobs/'+matches[0].jobId,'PATCH',{job});return matches[0].jobId}
  const created=await call('/jobs','PUT',{job});
  if(!Number.isSafeInteger(created?.jobId)||created.jobId<1)fail('Nie udało się potwierdzić utworzenia harmonogramu.');
  return created.jobId;
}
module.exports={configureCron,URL,TITLE};
