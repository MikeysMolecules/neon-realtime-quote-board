import { createApp } from "./app.js";
import { createNeonHttpStore } from "./db.js";
import { createNeonRealtimeSealer } from "./realtime.js";
import { CLIENT_BUNDLE } from "./generated/client_bundle.js";

export default {
  async fetch(request, env) {
    const store = createNeonHttpStore(env.DATABASE_URL);
    const realtimeSealer = createNeonRealtimeSealer({
      realtimeUrl: env.NEON_REALTIME_URL,
      realtimeSecret: env.NEON_REALTIME_SECRET,
      dbName: env.NEON_DB_NAME || "neondb",
    });
    const handle = createApp({
      store,
      realtimeSealer,
      clientBundle: CLIENT_BUNDLE,
      operatorToken: env.OPERATOR_TOKEN || "",
    });
    return handle(request);
  },
};
