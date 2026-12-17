const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const clock = require("./clock");

test("local time validates input and handles skipped and repeated hours", () => {
    const system = { UtcOffset: ms => ms < 7200000 ? 0 : 3600 };
    assert.deepEqual(clock.resolveTime(system, 0, "02:20"), []);
    assert.deepEqual(clock.resolveTime(system, 0, "24:00"), []);
    assert.deepEqual(clock.resolveTime(system, 0, "03:00"), [7200000]);
    system.UtcOffset = ms => ms < 7200000 ? 3600 : 0;
    assert.deepEqual(clock.resolveTime(system, 0, "02:00"), [3600000, 7200000]);
});

function host() {
    let picker, visible;
    const ui = new Proxy({}, { get: (_, kind) => (props, children = []) =>
        ({ kind, ...(kind === "text" ? { content: props } : props), children: Array.isArray(children) ? children.filter(Boolean) : [] }) });
    function nodes() {
        assert.equal(visible, "picker");
        const flatten = n => [n, ...n.children.flatMap(flatten)];
        return flatten(picker.render({ Memo: (_, __, fn) => fn() }));
    }
    function press(text) {
        const button = nodes().find(n => n.text === text);
        assert.ok(button && !button.disabled);
        button.onPress();
    }
    let now = 1000, list = [], timer, pill, text = "hello";
    const store = { Get: () => structuredClone(list), Set: v => list = structuredClone(v), Version: () => 0 };
    const calls = [];
    const services = {
        System: { Now: () => now, UtcOffset: () => 0, RandomId: () => crypto.randomUUID() },
        Store: { Value: () => store },
        Server: { EncodeUri: encodeURIComponent, RequestAsync: async (method, path, body, opts) => {
            calls.push({ method, path, body, opts });
            return { ok: true, json: { data: { id: body?.id } } };
        } },
        Tabs: { List: () => [{ active: true, id: "tab", kind: "draft", server: "remote" }] },
        Composer: { Text: () => text, SetText: v => text = v, Model: () => ({ modelId: "m", providerId: "p" }), Directory: () => "/project" },
        I18n: { Date: String }, Toast: { Success() {}, Error: assert.fail },
        Dialog: { SelectAsync: async () => "0", Open: id => visible = id, Close: () => visible = null, ConfirmAsync: async () => true }
    };
    const ctx = { CreateSignal: () => ({ Fire() {}, Version: () => 1 }), AddDialog: p => picker = p, GetService: k => services[k], AddComposerPill: p => pill = p, AddSlot() {} };
    function load(file) {
        vm.runInNewContext(fs.readFileSync(file, "utf8"), {
            module: {}, task: { delay: (_, fn) => timer = fn, wait: async () => {} },
            require: k => k === "@opencode/ui" ? ui : k === "./clock" ? clock : { defineApp: f => f(ctx), defineWindow: f => f(ctx) }
        });
    }
    load("init.js");
    return { nodes, press, services, calls, store, load, tick: () => timer(), time: t => now = t,
        click: async () => { pill.run(); await new Promise(setImmediate); } };
}

test("draft survives restart, missed deadline and lost acknowledgement", async () => {
    const h = host();
    await h.click();
    h.press("Schedule");
    assert.equal(h.services.Composer.Text(), "");
    h.load("app.js");
    await h.tick();
    assert.equal(h.calls.length, 0);
    h.time(1000000);
    const request = h.services.Server.RequestAsync;
    h.services.Server.RequestAsync = async (...args) => {
        const result = await request(...args);
        if (args[1].endsWith("/prompt")) throw Error("disconnected");
        return result;
    };
    h.load("app.js");
    await h.tick();
    const first = h.calls.at(-1);
    assert.match(first.path, /^\/api\/session\/ses_\w{26}\/prompt$/);
    assert.match(first.body.id, /^msg_\w{26}$/);
    assert.equal(first.body.text, "hello");
    assert.equal(first.opts.server, "remote");
    assert.equal(h.calls[0].body.location.directory, "/project");
    assert.equal(h.calls[0].body.model.id, "m");
    h.services.Server.RequestAsync = request;
    h.time(1010000);
    h.load("app.js");
    await h.tick();
    assert.equal(h.calls.at(-1).body.id, first.body.id);
    assert.equal(h.calls.at(-1).path, first.path);
    assert.equal(h.store.Get().length, 0);
});

test("cancel removes only selected job", async () => {
    const h = host();
    await h.click();
    h.press("Schedule");
    const job = h.store.Get()[0];
    h.store.Set([job, { ...job, id: "other" }]);
    h.services.Dialog.SelectAsync = async () => job.id;
    await h.click();
    assert.equal(h.store.Get().length, 1);
    assert.equal(h.store.Get()[0].id, "other");
});
test("wheel, trackpad and date choice work together without extra dialogs", async () => {
    const h = host();
    await h.click();
    assert.equal(h.nodes().find(n => n.text === "Today").variant, "primary");
    const [hour, minute] = h.nodes().filter(n => n.kind === "surface");
    hour.onScroll({ dy: -100 });
    minute.onScroll({ dy: -12, precise: true });
    minute.onScroll({ dy: -12, precise: true });
    minute.onPointerDown({ y: 90 });
    h.press("Tomorrow");
    h.press("Schedule");
    assert.equal(h.store.Get()[0].at, clock.DAY + 78 * 60000);
    h.services.Composer.SetText("next");
    await h.click();
    h.press("Tomorrow");
    h.press("Today");
    h.press("Schedule");
    assert.equal(h.store.Get()[0].at, 16 * 60000);
});

test("late night default rolls over; cancel keeps the draft", async () => {
    const h = host();
    h.time(clock.DAY - 60000);
    await h.click();
    assert.equal(h.nodes().find(n => n.text === "Tomorrow").variant, "primary");
    h.press("Cancel");
    assert.equal(h.services.Composer.Text(), "hello");
    assert.equal(h.store.Get().length, 0);
});
test("calendar crosses years, disables past days and preserves time on leap day", async () => {
    const h = host();
    h.time(Date.UTC(2023, 11, 31, 13, 45));
    await h.click();
    h.press("Custom");
    assert.ok(h.nodes().find(n => n.text === "30").disabled);
    h.press("›");
    h.press("›");
    assert.ok(!h.nodes().some(n => n.text === "30"));
    h.press("29");
    assert.ok(h.nodes().some(n => n.content === "Thu, Feb 29, 2024 · 14:00"));
    assert.ok(!h.nodes().some(n => n.text === "›"));
    h.press("Schedule");
    assert.equal(h.store.Get()[0].at, Date.UTC(2024, 1, 29, 14));
});
test("English preview follows both wheel directions and matches the saved local time", async () => {
    const h = host();
    h.services.System.UtcOffset = () => 19800;
    h.time(Date.UTC(2026, 11, 30, 15, 15));
    await h.click();
    const preview = () => h.nodes().find(n => n.content?.includes(" · ") && n.content.includes(","))?.content;
    assert.equal(preview(), "Wed, Dec 30, 2026 · 21:00");
    h.press("Day after tomorrow");
    const [hours, minutes] = h.nodes().filter(n => n.kind === "surface");
    hours.onScroll({ dy: 40 });
    minutes.onScroll({ dy: -40 });
    assert.equal(preview(), "Fri, Jan 1, 2027 · 20:01");
    let toast;
    h.services.Toast.Success = (_, detail) => toast = detail;
    h.press("Schedule");
    assert.equal(toast, "Fri, Jan 1, 2027 · 20:01 UTC+05:30");
    assert.equal(h.store.Get()[0].at, Date.UTC(2027, 0, 1, 14, 31));
});