#!/usr/bin/env node
// Local Node HTTP dev server. Identical routing to the Worker entrypoint.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleRequest } from './app.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 8787);

function loadEnv() {
  const envPath = path.resolve(here, '..', '.env');
  const env = {};
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !line.trim().startsWith('#')) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  for (const [k, v] of Object.entries(process.env)) if (k.startsWith('COINGECKO') || k === 'SOLANA_RPC_URL') env[k] = v;
  return env;
}

const env = loadEnv();

const server = http.createServer(async (req, res) => {
  const host = req.headers.host || `localhost:${port}`;
  const url = `http://${host}${req.url}`;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const request = new Request(url, {
    method: req.method,
    headers: req.headers,
    body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body
  });
  try {
    const response = await handleRequest(request, env);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    const buf = Buffer.from(await response.arrayBuffer());
    res.end(buf);
  } catch (err) {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end(`Server error: ${err.message}`);
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`TILL dev server http://localhost:${port} (demo: /?mode=demo, live: /?mode=live)`);
});
