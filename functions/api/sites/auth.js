function json(data, status=200){
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

export async function onRequestGet({request, env}){
  const configured = typeof env.ADMIN_TOKEN === "string" && env.ADMIN_TOKEN.length > 0;
  const header = request.headers.get("Authorization") || "";
  const ok = configured && header === `Bearer ${env.ADMIN_TOKEN}`;
  return json({ok, configured}, ok ? 200 : 401);
}
