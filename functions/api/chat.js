const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});
const admin=(r,e)=>!!e.ADMIN_TOKEN&&r.headers.get("Authorization")==="Bearer "+e.ADMIN_TOKEN;
async function init(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS chat_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, sender TEXT NOT NULL CHECK(sender IN ('visitor','admin')), message TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')))").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS idx_chat_session_id ON chat_messages(session_id,id)").run();
}
const validId=s=>typeof s==="string"&&/^[a-f0-9-]{20,80}$/i.test(s);
export async function onRequestGet({request,env}){
 if(!env.DB)return json({error:"D1 database is not configured"},503);
 await init(env.DB);
 const u=new URL(request.url);
 if(u.searchParams.get("admin")==="1"){
  if(!admin(request,env))return json({error:"Unauthorized"},401);
  const {results=[]}=await env.DB.prepare("SELECT session_id, MAX(created_at) AS updated_at, COUNT(*) AS message_count, (SELECT message FROM chat_messages m2 WHERE m2.session_id=m.session_id ORDER BY id DESC LIMIT 1) AS last_message FROM chat_messages m GROUP BY session_id ORDER BY MAX(id) DESC LIMIT 100").all();
  return json({conversations:results});
 }
 const sid=u.searchParams.get("session");
 if(!validId(sid))return json({error:"Invalid session"},400);
 const {results=[]}=await env.DB.prepare("SELECT id,sender,message,created_at FROM chat_messages WHERE session_id=? ORDER BY id ASC LIMIT 200").bind(sid).all();
 return json({messages:results});
}
export async function onRequestPost({request,env}){
 if(!env.DB)return json({error:"D1 database is not configured"},503);
 await init(env.DB);
 let b;try{b=await request.json()}catch{return json({error:"Invalid JSON"},400)}
 if(!validId(b.session_id)||typeof b.message!=="string")return json({error:"Invalid message"},400);
 const message=b.message.trim();
 if(!message||message.length>1000)return json({error:"Message must be 1-1000 characters"},400);
 if(!admin(request,env)){
  const {results=[]}=await env.DB.prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE session_id=? AND sender='visitor' AND created_at >= datetime('now','-1 minute')").bind(b.session_id).all();
  if((results[0]?.n||0)>=10)return json({error:"发送太频繁，请稍后再试"},429);
 }
 const sender=admin(request,env)?"admin":"visitor";
 const result=await env.DB.prepare("INSERT INTO chat_messages(session_id,sender,message) VALUES(?,?,?)").bind(b.session_id,sender,message).run();
 return json({ok:true,id:result.meta.last_row_id},201);
}
