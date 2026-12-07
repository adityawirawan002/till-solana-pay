// Cloudflare Workers entrypoint. Static imports only; build-worker bundles it.
import { handleRequest } from './app.mjs';

export default {
  async fetch(request, env, ctx) {
    return handleRequest(request, env, ctx);
  }
};
