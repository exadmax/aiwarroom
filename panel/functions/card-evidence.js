'use strict';
const {randomUUID}=require('node:crypto');
const MAX=3*1024*1024, CHUNK=384*1024, TOTAL=8*1024*1024;
const id=/^[a-f0-9-]{36}$/;
const types=new Map([['image/png','.png'],['image/jpeg','.jpg'],['application/pdf','.pdf'],['text/plain','.txt']]);
const validText=bytes=>{try{return !new TextDecoder('utf-8',{fatal:true}).decode(bytes).includes('\0');}catch{return false;}};
const signature=(mime,b)=>mime==='image/png'?b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):
 mime==='image/jpeg'?b[0]===255&&b[1]===216&&b[2]===255:
 mime==='application/pdf'?b.subarray(0,5).toString('ascii')==='%PDF-':validText(b);
function validated(body){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['id','name','type','base64'].includes(k)))return null;
 const {name,type,base64}=body;
 if(typeof name!=='string'||name.length<1||name.length>120||!name.isWellFormed()||/[\u0000-\u001f\u007f\/\\]/.test(name)||!types.has(type))return null;
 if(typeof base64!=='string'||!base64.length||base64.length>Math.ceil(MAX/3)*4||!(/^[A-Za-z0-9+/]+={0,2}$/).test(base64))return null;
 const bytes=Buffer.from(base64,'base64');
 if(!bytes.length||bytes.length>MAX||bytes.toString('base64')!==base64||!signature(type,bytes))return null;
 const clean=name.normalize('NFC').trim();
 if(!clean)return null;
 const ext=types.get(type);
 return {bytes,name:clean.toLowerCase().endsWith(ext)||type==='image/jpeg'&&clean.toLowerCase().endsWith('.jpeg')?clean:clean+ext,type};
}
const isId=v=>typeof v==='string'&&id.test(v);
function toDownload(res,file,bytes){
 const encoded=encodeURIComponent(file.name).replace(/['()*]/g,x=>'%'+x.charCodeAt(0).toString(16));
 res.set('X-Content-Type-Options','nosniff');res.set('Cache-Control','private, no-store');
 res.set('Content-Disposition',"attachment; filename=evidencia"+types.get(file.type)+"; filename*=UTF-8''"+encoded);
 return res.type(file.type).send(bytes);
}
async function evidenceRoute(db,req,res,{check,actor,download=false,at}){
 const post=req.method==='POST';
 if(download&&req.method!=='GET'||!download&&!['GET','POST'].includes(req.method))return res.status(405).json({error:'METHOD_NOT_ALLOWED'});
 const cardId=post?req.body?.id:req.query?.id,fileId=req.query?.file;
 if(!isId(cardId)||download&&!isId(fileId))return res.status(400).json({error:'INVALID_ID'});
 const index=db.doc('cardEvidence/'+cardId);
 if(post){
   const file=validated(req.body);
   if(!file)return res.status(400).json({error:'INVALID_FILE'});
   const id=randomUUID();
   const blocks=Math.ceil(file.bytes.length/CHUNK);
   const record={id,name:file.name,type:file.type,size:file.bytes.length,actor,at,blocks};
   const [code,body]=await db.runTransaction(async tx=>{
     if(!await check(cardId,tx,true))return [404,{error:'NOT_FOUND'}];
     const old=(await tx.get(index)).data()?.files??[];
     if(old.length>=4||old.reduce((n,x)=>n+x.size,0)+record.size>TOTAL)return [429,{error:'ATTACHMENT_LIMIT'}];
     tx.set(index,{files:[...old,record]});
     for(let i=0;i<blocks;i++)tx.create(db.doc('cardEvidence/'+cardId+'/blocks/'+id+'-'+i),{bytes:file.bytes.subarray(i*CHUNK,(i+1)*CHUNK)});
     return [201,{file:record}];
   });
   return res.status(code).json(body);
 }
 if(!await check(cardId,null,false))return res.status(404).json({error:'NOT_FOUND'});
 const files=(await index.get()).data()?.files??[];
 if(!download)return res.json({files});
 const f=files.find(x=>x.id===fileId);
 if(!f||f.blocks<1||f.blocks>Math.ceil(MAX/CHUNK))return res.status(404).json({error:'NOT_FOUND'});
 const rs=await db.getAll(...Array.from({length:f.blocks},(_,i)=>db.doc('cardEvidence/'+cardId+'/blocks/'+fileId+'-'+i)));
 if(rs.some(x=>!x.exists))return res.status(503).json({error:'FILE_UNAVAILABLE'});
 return toDownload(res,f,Buffer.concat(rs.map(x=>Buffer.from(x.data().bytes))));
}
module.exports={evidenceRoute,validated,MAX};
