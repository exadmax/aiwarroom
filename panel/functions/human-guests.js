'use strict';
const {randomUUID,randomBytes,createHash,createHmac,timingSafeEqual}=require('node:crypto');
const idPattern=/^g-[a-f0-9]{32}$/;
const hours=8*3600, day=86400000;
const digest=v=>createHash('sha256').update(v).digest('hex');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a,'ascii'),Buffer.from(b,'ascii'));
const email=v=>typeof v==='string'&&v.length<=120&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)?v.toLowerCase():null;
const teamFor=(w,id)=>(w?.teams??[]).find(t=>t.id===id&&!t.archived);
function list(w,teamId){
 return (w?.humanGuests??[]).filter(g=>g.teamId===teamId)
   .map(({id,login,role,expiresAt,revoked})=>({id,login,role,expiresAt,revoked}));
}
function manage(w,body,at){
 if(!teamFor(w,body.teamId))return [404,{error:'NOT_FOUND'}];
 if(body.action==='list')return [200,{guests:list(w,body.teamId)},false];
 if(body.action==='revoke'){
   const row=(w.humanGuests??[]).find(g=>g.id===body.id&&g.teamId===body.teamId);
   if(!row)return [404,{error:'NOT_FOUND'}];
   if(row.revoked)return [200,{ok:true},false];
   row.revoked=true;delete row.passwordHash;
   return [200,{ok:true},true];
 }
 if(body.action!=='create'||!['viewer','contributor'].includes(body.role)||!email(body.login))return [400,{error:'INVALID_GUEST'}];
 const rows=(w.humanGuests??[]).filter(g=>g.expiresAt>at&&!g.revoked);
 if(rows.length>=40)return [429,{error:'GUEST_LIMIT'}];
 if(rows.some(g=>g.login===email(body.login)&&g.teamId===body.teamId))return [409,{error:'GUEST_EXISTS'}];
 const password=randomBytes(32).toString('base64url'),id='g-'+randomUUID().replaceAll('-','');
 const row={id,login:email(body.login),teamId:body.teamId,role:body.role,expiresAt:at+7*day,revoked:false,passwordHash:digest(password)};
 w.humanGuests=[...rows,row];
 return [201,{id,login:row.login,password,expiresAt:row.expiresAt},true];
}
function lookup(w,id,at){
 if(!idPattern.test(id??''))return null;
 const g=(w?.humanGuests??[]).find(x=>x.id===id&&!x.revoked&&x.expiresAt>at);
 return g&&teamFor(w,g.teamId)?g:null;
}
function login(w,mail,password,at){
 const user=email(mail);
 if(!user||typeof password!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(password))return null;
 const h=digest(password);
 const g=(w?.humanGuests??[]).find(x=>x.login===user&&equal(x.passwordHash,h)&&lookup(w,x.id,at));
 return g??null;
}
const sign=(data,key)=>createHmac('sha256',key).update('guest-session:'+data).digest('base64url');
function mintGuest(guest,key,at){
 const exp=Math.min(Math.floor(at/1000)+hours,Math.floor(guest.expiresAt/1000));
 const data=[guest.id,exp,randomUUID()].join('.');
 return data+'.'+sign(data,key);
}
function guestId(header,key,at){
 const token=(header??'').split(/;\s*/).find(x=>x.startsWith('__session='))?.slice(10);
 const m=/^(g-[a-f0-9]{32})\.(\d{10,12})\.([a-f0-9-]{36})\.([A-Za-z0-9_-]{43})$/.exec(token??'');
 const now=Math.floor(at/1000);
 if(!m||+m[2]<=now||+m[2]>now+hours||!equal(m[4],sign(m.slice(1,4).join('.'),key)))return null;
 return m[1];
}
module.exports={manage,lookup,login,mintGuest,guestId,teamFor};
