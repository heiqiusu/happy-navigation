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
  const header = request.headers.get("Authorization") || "";
  const ok = !!env.ADMIN_TOKEN && header === `Bearer ${env.ADMIN_TOKEN}`;
  return json({ok}, ok ? 200 : 401);
}
