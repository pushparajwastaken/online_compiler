import { serve } from "bun";
import index from "./index.html";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:3000";

/** Forwards /api/* to the API, so the browser only ever talks to this server. */
async function forwardToApi(req: Request): Promise<Response> {
  const { pathname, search } = new URL(req.url);
  const target = `${BACKEND_URL}${pathname.replace(/^\/api/, "")}${search}`;
  try {
    const response = await fetch(target, {
      method: req.method,
      headers: { "Content-Type": req.headers.get("Content-Type") ?? "application/json" },
      body: req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer(),
      redirect: "manual",
    });
    return new Response(response.body, {
      status: response.status,
      headers: { "Content-Type": response.headers.get("Content-Type") ?? "application/json" },
    });
  } catch {
    return Response.json({ error: "The API is not reachable." }, { status: 503 });
  }
}

const server = serve({
  hostname: "127.0.0.1",
  port: Number(process.env.FRONTEND_PORT ?? 3003),
  routes: {
    "/api/*": forwardToApi,
    "/*": index,
  },
  development: process.env.NODE_ENV !== "production" && { hmr: true, console: true },
});

console.log(`Open http://localhost:${server.port}`);
