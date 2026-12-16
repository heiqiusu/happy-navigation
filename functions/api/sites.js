const cors = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};
const SESSION_COOKIE = "__Host-318_admin";
function json(data, status=200){ return new Response(JSON.stringify(data), {status, headers:cors}); }
function getCookie(request, name){
  for(const part of (request.headers.get("Cookie")||"").split(";")){
    const item=part.trim(), index=item.indexOf("=");
    if(index>0 && item.slice(0,index)===name) return item.slice(index+1);
  }
  return "";
}
async function authorized(request, env){
  if(!env.DB) return false;
  const token=getCookie(request,SESSION_COOKIE);
  if(!token) return false;
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
  const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
  const now=Math.floor(Date.now()/1000);
  const row=await env.DB.prepare(`SELECT s.expires_at FROM admin_sessions s
    JOIN admin_mfa m ON m.id=1 AND m.enabled=1
    WHERE s.token_hash=?`).bind(hash).first();
  return !!row && row.expires_at>now;
}
function sameOrigin(request){
  const origin=request.headers.get("Origin");
  return !!origin && origin===new URL(request.url).origin;
}
function valid(s){
  if(s && s.category==="文字") return typeof s.name==="string" && s.name.trim().length>0;
  return s && typeof s.name==="string" && s.name.trim().length>0 &&
    typeof s.url==="string" && /^https?:\/\//i.test(s.url) &&
    ["搜索","社交","影音","工具","学习","其他"].includes(s.category);
}
export async function onRequestGet({request, env}){
  if(!env.DB) return json({error:"D1 database is not configured"},503);
  const {results=[]}=await env.DB.prepare("SELECT id,name,description AS desc,url,icon,category FROM sites ORDER BY category,name").all();
  return json({sites:results});
}
export async function onRequestPost({request, env}){
  if(!sameOrigin(request)) return json({error:"Invalid request origin"},403);
  if(!await authorized(request,env)) return json({error:"Unauthorized"},401);
  if(!env.DB) return json({error:"D1 database is not configured"},503);
  let s;try{s=await request.json()}catch{return json({error:"Invalid JSON"},400)}
  if(!valid(s)) return json({error:"Invalid site data"},400);
  const id=String(s.id||crypto.randomUUID());
  await env.DB.prepare("INSERT INTO sites (id,name,description,url,icon,category) VALUES (?,?,?,?,?,?)")
    .bind(id,s.name.trim(),s.desc||"",s.url||"",s.icon||"🔗",s.category).run();
  return json({ok:true,id},201);
}
export async function onRequestPut({request, env}){
  if(!sameOrigin(request)) return json({error:"Invalid request origin"},403);
  if(!await authorized(request,env)) return json({error:"Unauthorized"},401);
  if(!env.DB) return json({error:"D1 database is not configured"},503);
  let s;try{s=await request.json()}catch{return json({error:"Invalid JSON"},400)}
  if(!valid(s)||!s.id) return json({error:"Invalid site data"},400);
  const result=await env.DB.prepare("UPDATE sites SET name=?,description=?,url=?,icon=?,category=? WHERE id=?")
    .bind(s.name.trim(),s.desc||"",s.url||"",s.icon||"🔗",s.category,String(s.id)).run();
  if(!result.meta.changes) return json({error:"Site not found"},404);
  return json({ok:true});
}
export async function onRequestDelete({request, env}){
  if(!sameOrigin(request)) return json({error:"Invalid request origin"},403);
  if(!await authorized(request,env)) return json({error:"Unauthorized"},401);
  if(!env.DB) return json({error:"D1 database is not configured"},503);
  let body;try{body=await request.json()}catch{return json({error:"Invalid JSON"},400)}
  if(!body.id) return json({error:"Missing id"},400);
  await env.DB.prepare("DELETE FROM sites WHERE id=?").bind(String(body.id)).run();
  return json({ok:true});
}
