const headers = {"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"};
const DEFAULT_QQ = "1654702836";
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers});}
function authorized(request,env){return !!env.ADMIN_TOKEN && request.headers.get("Authorization")===`Bearer ${env.ADMIN_TOKEN}`;}
async function ensureTable(DB){await DB.prepare("CREATE TABLE IF NOT EXISTS site_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)").run();}
export async function onRequestGet({request,env}){
  if(!env.DB) return json({value:DEFAULT_QQ});
  await ensureTable(env.DB);
  const key=new URL(request.url).searchParams.get("key")||"qq";
  if(key!=="qq") return json({error:"Unknown setting"},400);
  const row=await env.DB.prepare("SELECT value FROM site_settings WHERE key=?").bind(key).first();
  return json({key,value:row?.value||DEFAULT_QQ});
}
export async function onRequestPost({request,env}){
  if(!authorized(request,env)) return json({error:"Unauthorized"},401);
  if(!env.DB) return json({error:"D1 database is not configured"},503);
  let body;try{body=await request.json()}catch{return json({error:"Invalid JSON"},400)}
  const key=String(body.key||"");
  const value=String(body.value||"").trim();
  if(key!=="qq" || !/^\\d{5,12}$/.test(value)) return json({error:"Invalid QQ number"},400);
  await ensureTable(env.DB);
  await env.DB.prepare("INSERT INTO site_settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(key,value).run();
  return json({ok:true,key,value});
}