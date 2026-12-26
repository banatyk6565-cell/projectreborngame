'use strict';
const crypto=require('node:crypto');
const {isIP}=require('node:net');
const MAX_REPORT_BYTES=250000;
const REPORT_PATH='/server-data/mod_storage/lakeivysherifftablet/Grayfall-PlayerHub-v3.txt';
const MAX_MS=18000;
const failure=code=>Object.assign(new Error(code),{code});
const fail=code=>{throw failure(code)};
const hash=buffer=>crypto.createHash('sha256').update(buffer).digest('base64').replace(/=+$/,'');
const pinPattern=/^SHA256:[A-Za-z0-9+/]{43}=?$/;
const secretPattern=/^[0-9a-f]{64}$/i;
function config(env=process.env) {
  const host=env.GRAYFALL_SFTP_HOST?.trim();
  const username=env.GRAYFALL_SFTP_USER;
  const password=env.GRAYFALL_SFTP_PASSWORD;
  const port=Number(env.GRAYFALL_SFTP_PORT||22);
  const pin=env.GRAYFALL_SFTP_HOSTKEY?.trim();
  if(!host||(!isIP(host)&&!/^([a-z0-9-]+\.)+[a-z0-9-]+$/i.test(host))||
     !username||username.length>200||!password||password.length>1000||
     !Number.isInteger(port)||port<1||port>65535||!pinPattern.test(pin||''))fail('CLOUD_CONFIG');
  const pinDigest=pin.slice(7).replace(/=+$/,'');
  const hostVerifier=key=>{
    if(!Buffer.isBuffer(key))return false;
    const actual=Buffer.from(hash(key),'ascii');
    const expected=Buffer.from(pinDigest,'ascii');
    return actual.length===expected.length&&crypto.timingSafeEqual(actual,expected);
  };
  return {host,port,username,password,hostVerifier,readyTimeout:9000,tryKeyboard:false};
}
function configured(env=process.env) {
  try{config(env);return secretPattern.test(env.GRAYFALL_CLOUD_TRIGGER||'')}catch{return false}
}
function verifyTrigger(header,env=process.env){
  const secret=env.GRAYFALL_CLOUD_TRIGGER||'';
  if(!secretPattern.test(secret)||typeof header!=='string')return false;
  const expected=Buffer.from('Bearer '+secret,'utf8');
  const actual=Buffer.from(header,'utf8');
  return expected.length===actual.length&&crypto.timingSafeEqual(expected,actual);
}
// Read one fixed server-side file. No request parameter can change host/path or command.
function fetchReport({env=process.env,makeClient,timeoutMs=MAX_MS}={}){
  const opts=config(env);
  return new Promise((resolve,reject)=>{
    const client=makeClient?makeClient():new (require('ssh2').Client)();
    let done=false, stream, timer, startStat, verified=false;
    const originalVerify=opts.hostVerifier;
    opts.hostVerifier=key=>{verified=originalVerify(key);return verified};
    const finish=(error,report)=>{
      if(done)return;done=true;clearTimeout(timer);
      if(stream)try{stream.destroy()}catch{}
      try{client.end()}catch{}
      if(error)reject(failure(error));else resolve(report);
    };
    timer=setTimeout(()=>{finish('CLOUD_TIMEOUT');try{client.destroy()}catch{}},timeoutMs);
    client.on('error',()=>finish(verified?'CLOUD_CONNECTION':'CLOUD_HOSTKEY_OR_CONNECTION'));
    client.on('close',()=>{if(!done)finish('CLOUD_CONNECTION')});
    client.once('ready',()=>{
      if(!verified){finish('CLOUD_HOSTKEY_OR_CONNECTION');return}
      client.sftp((error,sftp)=>{
        if(done)return;
        if(error||!sftp){finish('CLOUD_SFTP');return}
        sftp.stat(REPORT_PATH,(error,stat)=>{
          if(done)return;
          if(error||!stat||!Number.isSafeInteger(stat.size)||stat.size<1){finish('CLOUD_REPORT_MISSING');return}
          if(stat.size>MAX_REPORT_BYTES){finish('CLOUD_REPORT_SIZE');return}
          startStat=stat;
          const chunks=[];let size=0;
          try{
            stream=sftp.createReadStream(REPORT_PATH);
            stream.on('error',()=>finish('CLOUD_REPORT_READ'));
            stream.on('data',chunk=>{
              if(done)return;
              size+=chunk.length;
              if(size>MAX_REPORT_BYTES||size>startStat.size){finish('CLOUD_REPORT_CHANGED');return}
              chunks.push(chunk);
            });
            stream.once('end',()=>{
              if(done)return;
              sftp.stat(REPORT_PATH,(error,endStat)=>{
                if(done)return;
                if(error||!endStat||endStat.size!==startStat.size||endStat.mtime!==startStat.mtime||size!==startStat.size){finish('CLOUD_REPORT_CHANGED');return}
                try{const raw=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size));finish(null,raw)}
                catch{finish('CLOUD_REPORT_INVALID')}
              });
            });
          }catch{finish('CLOUD_REPORT_READ')}
        });
      });
    });
    try{client.connect(opts)}catch{finish('CLOUD_CONNECTION')}
  });
}
module.exports={configured,verifyTrigger,fetchReport,config,REPORT_PATH,MAX_REPORT_BYTES};
