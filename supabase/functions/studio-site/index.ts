const assets: Record<string, { file: string; type: string }> = {
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/index.html": { file: "index.html", type: "text/html; charset=utf-8" },
  "/styles.css": { file: "styles.css", type: "text/css; charset=utf-8" },
  "/app.js": { file: "app.js", type: "text/javascript; charset=utf-8" },
  "/config.js": { file: "config.js", type: "text/javascript; charset=utf-8" }
};

Deno.serve(async (request: Request) => {
  const url = new URL(request.url);
  const prefix = "/functions/v1/studio-site";
  let path = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : url.pathname;
  if (!path || path === "") path = "/";
  if (path.includes("..")) return new Response("Not found", { status: 404 });
  const asset = assets[path];
  if (!asset) return new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  try {
    const body = await Deno.readTextFile(new URL("./" + asset.file, import.meta.url));
    return new Response(body, {
      headers: {
        "content-type": asset.type,
        "cache-control": path === "/" || path === "/index.html" ? "no-cache" : "public, max-age=300",
        "x-content-type-options": "nosniff",
        "referrer-policy": "strict-origin-when-cross-origin"
      }
    });
  } catch {
    return new Response("Site asset not found", { status: 500 });
  }
});
