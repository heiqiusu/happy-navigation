const RETIRED_ADMIN_PATHS = new Set(["/admin", "/admin/", "/admin.html"]);

export async function onRequest({ request, next }) {
  const pathname = new URL(request.url).pathname;
  if (
    RETIRED_ADMIN_PATHS.has(pathname) ||
    pathname.startsWith("/admin/")
  ) {
    return new Response(
      "<!doctype html><html lang=\"zh-CN\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>页面不存在</title><body style=\"margin:0;min-height:100vh;display:grid;place-items:center;background:#080b12;color:#e8edf7;font:16px system-ui,sans-serif\"><main style=\"text-align:center;padding:32px\"><h1>页面不存在</h1><p>你访问的地址无效或已停用。</p></main></body></html>",
      {
        status: 404,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store"
        }
      }
    );
  }
  return next();
}
