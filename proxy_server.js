// ============================================================
//  Private Notifier — WebSocket Proxy Server
//  Deploy FREE on Railway.app or Render.com
//  
//  HOW TO DEPLOY ON RAILWAY (5 minutes):
//  1. Go to railway.app and sign in with GitHub
//  2. Click "New Project" → "Deploy from GitHub repo"
//     OR click "New Project" → "Empty project" → Add service → paste this file
//  3. Set these environment variables in Railway dashboard:
//       SUPABASE_URL  = https://omwcyoeamejzsekjyjkp.supabase.co
//       SUPABASE_KEY  = eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...  (your anon key)
//       SUPABASE_TABLE = brainrot_events
//  4. Railway gives you a public URL like: wss://yourapp.railway.app
//  5. Put that URL in the Lua script's Config.WebSocketUrl
// ============================================================

const { createClient } = require('@supabase/supabase-js');
const WebSocket        = require('ws');

const SUPABASE_URL   = process.env.SUPABASE_URL;
const SUPABASE_KEY   = process.env.SUPABASE_KEY;
const SUPABASE_TABLE = process.env.SUPABASE_TABLE || 'brainrot_events';
const PORT           = process.env.PORT || 8080;

if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.error('[ERROR] Missing SUPABASE_URL or SUPABASE_KEY environment variables.');
    process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// ── WebSocket server (Roblox executors connect here) ─────────
const wss = new WebSocket.Server({ port: PORT });
console.log(`[Server] WebSocket proxy listening on port ${PORT}`);

const clients = new Set();

wss.on('connection', (ws, req) => {
    const ip = req.socket.remoteAddress;
    console.log(`[Client] Connected from ${ip}. Total: ${clients.size + 1}`);
    clients.add(ws);

    // Send a welcome/ping so the executor knows it's connected
    ws.send(JSON.stringify({ type: 'connected', message: 'Private Notifier proxy connected' }));

    ws.on('close', () => {
        clients.delete(ws);
        console.log(`[Client] Disconnected. Total: ${clients.size}`);
    });

    ws.on('error', (err) => {
        console.error(`[Client] Error: ${err.message}`);
        clients.delete(ws);
    });
});

// ── Broadcast to all connected Roblox clients ─────────────────
function broadcast(payload) {
    const msg = JSON.stringify(payload);
    for (const ws of clients) {
        if (ws.readyState === WebSocket.OPEN) {
            try { ws.send(msg); } catch(e) {}
        }
    }
}

// ── Subscribe to Supabase Realtime ───────────────────────────
function startRealtimeSubscription() {
    console.log(`[Supabase] Subscribing to table: ${SUPABASE_TABLE}`);

    supabase
        .channel('brainrot-inserts')
        .on(
            'postgres_changes',
            {
                event:  'INSERT',           // fires on every new row
                schema: 'public',
                table:  SUPABASE_TABLE,
            },
            (payload) => {
                const row = payload.new;
                if (!row || !row.name) return;

                console.log(`[Event] New brainrot: ${row.name} | ${row.gen} | ${row.tier}`);

                // Forward instantly to all connected Roblox clients
                broadcast({
                    type:      'brainrot',
                    id:        row.id,
                    name:      row.name       || 'Unknown',
                    tier:      row.tier       || 'Normal',
                    gen:       row.gen        || '?/s',
                    gen_value: row.gen_value  || 0,
                    mutation:  row.mutation   || null,
                    place_id:  row.place_id   || null,
                    job_id:    row.job_id     || null,
                    created_at: row.created_at || null,
                });
            }
        )
        .subscribe((status) => {
            console.log(`[Supabase] Realtime status: ${status}`);
            if (status === 'SUBSCRIBED') {
                console.log('[Supabase] ✅ Listening for new rows in real-time');
            } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                console.error('[Supabase] ❌ Realtime subscription failed, retrying in 5s...');
                setTimeout(startRealtimeSubscription, 5000);
            }
        });
}

startRealtimeSubscription();

// ── Keepalive ping to all clients every 30s ───────────────────
setInterval(() => {
    for (const ws of clients) {
        if (ws.readyState === WebSocket.OPEN) {
            try { ws.ping(); } catch(e) {}
        }
    }
}, 30_000);
