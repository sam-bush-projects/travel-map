import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { build } from "vite";

const SUB_PATH = "/some/path/";
const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
};

/** What the built `_headers` file adds to every response: its `/*` rule only. */
async function headersIn(outDir: string) {
  const text = await readFile(join(outDir, "_headers"), "utf8").catch(() => "");
  const rule = /^\/\*[ \t]*\r?\n((?:[ \t]+.*(?:\r?\n|$))*)/m.exec(text)?.[1] ?? "";
  const lines = rule.matchAll(/^[ \t]+([^#\s:][^:]*):[ \t]*(.*?)[ \t]*$/gm);
  return Object.fromEntries([...lines].map(([, name, value]) => [name!.toLowerCase(), value!]));
}

/**
 * Builds the site, serves it with its own headers under a sub-path on 127.0.0.1 and starts Chrome.
 */
export async function openSite() {
  const outDir = await mkdtemp(join(tmpdir(), "travel-map-site-"));
  const root = fileURLToPath(new URL("..", import.meta.url));
  await build({ root, logLevel: "silent", build: { outDir, emptyOutDir: true } });
  const headers = await headersIn(outDir);
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    const file = path.startsWith(SUB_PATH) ? path.slice(SUB_PATH.length) || "index.html" : "..";
    readFile(join(outDir, file)).then(
      (body) => {
        res.writeHead(200, { ...headers, "content-type": TYPES[extname(file)] ?? "" });
        res.end(body);
      },
      () => res.writeHead(404, headers).end(),
    );
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address() as { port: number };
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
    args: [
      "--no-sandbox",
      "--enable-unsafe-swiftshader",
      "--use-angle=swiftshader",
      // Chrome is outside the network guard: stop it resolving any other host.
      "--no-proxy-server",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    ],
  });
  const close = async () => {
    await browser.close();
    server.close();
    await rm(outDir, { recursive: true, force: true });
  };
  return { browser, url: `http://127.0.0.1:${address.port}${SUB_PATH}`, close };
}
