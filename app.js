const plugin = require("@opencode/plugin");

module.exports = plugin.defineApp(ctx => {
    const jobs = ctx.GetService("Store").Value("jobs", []);
    const server = ctx.GetService("Server");
    const system = ctx.GetService("System");
    // Match Rune's 48-bit timestamp prefix and random suffix (client/ids.rs).
    function identifier(session) {
        const value = (system.Now() % 0x1000000000) * 4096 + 1;
        const prefix = (session ? 0xffffffffffff - value : value).toString(16).padStart(12, "0");
        return (session ? "ses_" : "msg_") + prefix + system.RandomId().replace(/-/g, "").slice(-14);
    }

    // Re-read after every await: another window may have added or cancelled a job.
    function update(id, patch) {
        jobs.Set(jobs.Get().filter(j => j.id !== id || patch)
            .map(j => j.id === id ? { ...j, ...patch } : j));
    }

    async function deliver(job) {
        async function request(method, path, body = undefined) {
            const response = await server.RequestAsync(method, path, body, { server: job.server });
            if (!response.ok) throw new Error(response.json?.message || response.error || "HTTP " + response.status);
            return response.json?.data;
        }
        const model = job.model;
        let session = job.session;
        if (!session) {
            const created = await request("POST", "/api/session", { id: job.newSession, location: { directory: job.directory }, model });
            if (!created?.id) throw new Error("Missing new session ID");
            session = created.id;
            update(job.id, { session });
        }
        const path = "/api/session/" + server.EncodeUri(session);
        const current = (await request("GET", path))?.model;
        if (current?.id !== model.id || current.providerID !== model.providerID ||
            (current.variant || "") !== (model.variant || "")) {
            await request("POST", path + "/model", { model });
        }
        await request("POST", path + "/prompt", { id: job.message, text: job.text, delivery: "queue" });
    }

    // One dispatcher for all windows. Recover interrupted sends with the same inbox ID.
    if (jobs.Get().some(j => j.sending)) jobs.Set(jobs.Get().map(j => ({ ...j, sending: false })));
    async function tick() {
        const now = system.Now();
        const job = jobs.Get().find(j => j.at <= now && (!j.retry || j.retry <= now));
        if (!job) return;
        try {
            const ids = { message: job.message || identifier(false),
                newSession: job.newSession || (job.session ? null : identifier(true)) };
            update(job.id, { ...ids, sending: true });
            // Flush both idempotency keys before any network side effect.
            await task.wait(0.4);
            await deliver({ ...job, ...ids });
            update(job.id, null);
        } catch (error) {
            const attempts = (job.attempts || 0) + 1;
            update(job.id, { sending: false, attempts, error: String(error).slice(0, 300),
                retry: system.Now() + Math.min(300000, 5000 * 2 ** Math.min(attempts - 1, 6)) });
        }
    }
    async function loop() {
        try { await tick(); }
        finally { task.delay(1, loop); }
    }
    task.delay(1, loop);
});
