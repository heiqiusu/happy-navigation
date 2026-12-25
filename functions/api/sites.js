const cors = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};
function json(data, status=200){ return new Response(JSON.stringify(data), {status, headers:cors}); }
function authorized(request, env){
  const h=request.headers.get("Authorization")||"";
  return !!env.ADMIN_TOKEN && h === `Bearer ${env.ADMIN_TOKEN}`;
}
function valid(s){
  if(s && (s.category==="文字" || s.category==="设置")) return typeof s.name==="string" && s.name.trim().length>0;
  return s && typeof s.name==="string" && s.name.trim().length>0 &&
    typeof s.url==="string" && /^https?:\/\//i.test(s.url) &&
    ["搜索","社交","影音","工具","学习","其他"].includes(s.category);
}
export async function onRequestGet({request, env}){
  const url=new URL(request.url);
  if(url.pathname.endsWith("/auth")) return json({ok:authorized(request,env)}, authorized(request,env)?200:401);
  if(!env.DB) return json({error:"D1 database is not configured"},503);
  const {results=[]}=await env.DB.prepare("SELECT id,name,description AS desc,url,icon,category FROM sites ORDER BY rowid").all();
  return new Response(JSON.stringify({sites:results}), {headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"public, max-age=15, stale-while-revalidate=60"}});
}
export async function onRequestPost({request, env}){
  if(!authorized(request,env)) return json({error:"Unauthorized"},401);
  if(!env.DB) return json({error:"D1 database is not configured"},503);
  let s;try{s=await request.json()}catch{return json({error:"Invalid JSON"},400)}
  if(!valid(s)) return json({error:"Invalid site data"},400);
  const id=String(s.id||crypto.randomUUID());
  await env.DB.prepare("INSERT INTO sites (id,name,description,url,icon,category) VALUES (?,?,?,?,?,?)")
    .bind(id,s.name.trim(),s.desc||"",s.url,s.icon||"🔗",s.category).run();
  return json({ok:true,id},201);
}
export async function onRequestPut({request, env}){
  if(!authorized(request,env)) return json({error:"Unauthorized"},401);
  if(!env.DB) return json({error:"D1 database is not configured"},503);
  let s;try{s=await request.json()}catch{return json({error:"Invalid JSON"},400)}
  if(!valid(s)||!s.id) return json({error:"Invalid site data"},400);
  const result=await env.DB.prepare("UPDATE sites SET name=?,description=?,url=?,icon=?,category=? WHERE id=?")
    .bind(s.name.trim(),s.desc||"",s.url,s.icon||"🔗",s.category,String(s.id)).run();
  if(!result.meta.changes) return json({error:"Site not found"},404);
  return json({ok:true});
}
export async function onRequestDelete({request, env}){
  if(!authorized(request,env)) return json({error:"Unauthorized"},401);
  if(!env.DB) return json({error:"D1 database is not configured"},503);
  let body;try{body=await request.json()}catch{return json({error:"Invalid JSON"},400)}
  if(!body.id) return json({error:"Missing id"},400);
  await env.DB.prepare("DELETE FROM sites WHERE id=?").bind(String(body.id)).run();
  return json({ok:true});
}
