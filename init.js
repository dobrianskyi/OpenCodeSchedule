const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");
const { DAY, midnight, resolveTime, monthOf } = require("./clock");

module.exports = plugin.defineWindow(ctx => {
    const jobs = ctx.GetService("Store").Value("jobs", []);
    const system = ctx.GetService("System");
    const dialog = ctx.GetService("Dialog");
    const toast = ctx.GetService("Toast");
    const composer = ctx.GetService("Composer");
    const tabs = ctx.GetService("Tabs");
    const active = () => tabs.List().find(t => t.active);

    const changed = ctx.CreateSignal();
    const digits = n => String(n).padStart(2, "0");
    let draft;

    function after(minutes) {
        const ms = Math.ceil(system.Now() / 60000) * 60000 + minutes * 60000;
        draft.day = midnight(system, ms);
        const localMinutes = Math.floor((ms + system.UtcOffset(ms) * 1000 - draft.day) / 60000);
        draft.hour = Math.floor(localMinutes / 60);
        draft.minute = localMinutes % 60;
        changed.Fire();
    }

    function schedule() {
        const tab = active();
        const text = composer.Text();
        const picked = composer.Model();
        if (!tab || !text.trim() || !picked || (tab.kind === "session" && !tab.sessionId)) {
            toast.Info("Enter a message and select a model");
            return;
        }
        const directory = composer.Directory();
        const today = midnight(system, system.Now());
        draft = { tab, text, directory, today, calendar: null, name: picked.name, scroll: { hour: 0, minute: 0 },
            target: tab.kind === "session" ? tab.title : "New chat · " + directory,
            model: { id: picked.modelId, providerID: picked.providerId,
                ...(picked.variant ? { variant: picked.variant } : {}) } };
        after(15);
        dialog.Open("picker");
    }

    function selected() {
        const time = digits(draft.hour) + ":" + digits(draft.minute);
        return resolveTime(system, draft.day, time).find(ms => ms > system.Now());
    }

    function save() {
        if (!draft) return;
        const at = selected();
        if (!at) return void toast.Error("Choose a future time");
        const { tab, text, directory, target, model } = draft;
        const job = { id: system.RandomId(), at, text, target, directory, server: tab.server, model,
            session: tab.sessionId || null };
        jobs.Set([...jobs.Get(), job].sort((a, b) => a.at - b.at));
        draft = null;
        dialog.Close();
        if (active()?.id === tab.id && composer.Text() === text) composer.SetText("");
        toast.Success("Message scheduled", stamp(at));
    }

    function wheel(key, limit) {
        const value = offset => (draft[key] + offset + limit) % limit;
        function step(delta) {
            if (!draft) return;
            draft[key] = value(delta % limit);
            changed.Fire();
        }
        function scroll(event) {
            if (!draft || !event.dy) return;
            // Rune reports movement of the content: wheel up is positive.
            if (!event.precise) return step(event.dy > 0 ? -1 : 1);
            const delta = draft.scroll[key] - event.dy;
            const ticks = delta < 0 ? Math.ceil(delta / 20) : Math.floor(delta / 20);
            draft.scroll[key] = delta - ticks * 20;
            if (ticks) step(ticks);
        }
        const neighbor = offset => ui.button({ text: digits(value(offset)), variant: "ghost-muted",
            w: 80, h: 30, onPress: () => step(offset) });
        return ui.col({ key, w: 80, h: 104 }, [
            neighbor(-1),
            ui.frame({ w: 80, h: 44, center: true, radius: 8, fill: "surface-1" },
                [ui.text(digits(value(0)), { size: 26, tabular: true })]),
            neighbor(1),
            // Pin the wheel target to the digits, outside the column's normal layout.
            ui.surface({ key: key + "-input", pin: { top: 0, left: 0 }, w: 80, h: 104,
                cursor: "ns-resize", label: key, onScroll: scroll,
                onPointerDown: e => {
                    if (e.y < 30) step(-1);
                    else if (e.y >= 74) step(1);
                }
            })
        ]);
    }

    const months = ["January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December"];

    function dateTime(day, hour, minute) {
        const { year, month, start } = monthOf(day);
        const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][(day / DAY + 4) % 7];
        return weekday + ", " + months[month].slice(0, 3) + " " + (1 + (day - start) / DAY) +
            ", " + year + " · " + digits(hour) + ":" + digits(minute);
    }

    function zone(ms) {
        const offset = system.UtcOffset(ms) / 60;
        const total = Math.abs(offset);
        return "UTC" + (offset < 0 ? "-" : "+") + digits(Math.floor(total / 60)) + ":" + digits(total % 60);
    }

    function stamp(ms) {
        const day = midnight(system, ms);
        const minutes = Math.floor((ms + system.UtcOffset(ms) * 1000 - day) / 60000);
        return dateTime(day, Math.floor(minutes / 60), minutes % 60) + " " + zone(ms);
    }

    function chooseDay(day) {
        draft.day = day;
        draft.calendar = null;
        changed.Fire();
    }

    function dateBar() {
        const { day, today } = draft;
        const custom = day > today + 2 * DAY;
        const date = monthOf(day);
        const shortcut = (text, value) => ui.button({ text, size: "small", grow: 1,
            variant: day === value ? "primary" : "neutral", onPress: () => chooseDay(value) });
        return ui.row({ w: "full", gap: 6 }, [
            shortcut("Today", today),
            shortcut("Tomorrow", today + DAY),
            shortcut("Day after tomorrow", today + 2 * DAY),
            ui.button({ text: "Custom", icon: "calendar", size: "small", grow: 1,
                variant: custom ? "primary" : "neutral", pressed: !!draft.calendar,
                onPress: () => {
                    draft.calendar = draft.calendar ? null : date;
                    changed.Fire();
                } })
        ]);
    }

    function calendar() {
        const { start, month, year, length } = draft.calendar;
        const first = (start / DAY + 3) % 7; // Monday first; Jan 1, 1970 was Thursday.
        const navigate = day => {
            draft.calendar = monthOf(day);
            changed.Fire();
        };
        const rows = [
            ui.row({ w: "full", align: "center" }, [
                ui.button({ text: "‹", variant: "ghost", disabled: start <= draft.today,
                    onPress: () => navigate(start - DAY) }),
                ui.spacer({ grow: 1 }),
                ui.text(months[month] + " " + year),
                ui.spacer({ grow: 1 }),
                ui.button({ text: "›", variant: "ghost", onPress: () => navigate(start + length * DAY) })
            ]),
            ui.row({ center: true }, ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map(name =>
                ui.box({ w: 40, h: 22, center: true }, [ui.text(name, { size: 12 })])))
        ];
        for (let week = -first; week < length; week += 7) {
            const cells = [];
            for (let i = week; i < week + 7; i++) {
                const day = start + i * DAY;
                cells.push(i < 0 || i >= length ? ui.box({ w: 40, h: 30 }) :
                    ui.button({ text: String(i + 1), w: 40, h: 30, size: "small",
                        disabled: day < draft.today,
                        variant: day === draft.day ? "primary" : day === draft.today ? "outline" : "ghost",
                        onPress: () => chooseDay(day) }));
            }
            rows.push(ui.row({ center: true }, cells));
        }
        return ui.col({ gap: 2, w: "full" }, rows);
    }

    function picker() {
        const at = selected();
        const count = jobs.Get().length;
        return ui.col({ pad: 16, gap: 10, w: "full", shrink: true, minH: 0 }, [
            ui.text(draft.name + " · " + draft.target, { truncate: true }),
            ui.text(draft.text, { truncate: true, size: 13 }),
            dateBar(),
            draft.calendar ? ui.col({ shrink: true, minH: 0, scrollY: true }, [calendar()]) : null,
            ui.row({ center: true, gap: 10 }, [
                wheel("hour", 24), ui.text(":", { size: 22 }), wheel("minute", 60)
            ]),
            ui.col({ w: "full", align: "center", gap: 4, py: 10, radius: 8, fill: "surface-1" }, [
                ui.text(at ? "Scheduled for · " + zone(at) : "Choose a future time", { size: 12 }),
                ui.text(dateTime(draft.day, draft.hour, draft.minute), { size: 16, tabular: true })
            ]),
            ui.row({ gap: 8, align: "center", w: "full" }, [
                count ? ui.button({ text: "Queue (" + count + ")", variant: "ghost", onPress: () => {
                    dialog.Close();
                    draft = null;
                    showQueue();
                } }) : null,
                ui.spacer({ grow: 1 }),
                ui.button({ text: "Cancel", variant: "ghost", onPress: () => { draft = null; dialog.Close(); } }),
                ui.button({ text: "Schedule", variant: "primary", disabled: !at, onPress: save })
            ])
        ]);
    }

    ctx.AddDialog({ id: "picker", title: "Schedule message", size: "tall",
        render: view => draft ? view.Memo("picker", changed.Version() + ":" + jobs.Version(), picker) : null,
        onDismiss: () => { draft = null; } });
    async function open() {
        const list = jobs.Get();
        if (!list.length) return schedule();
        const id = await dialog.SelectAsync({ title: "Scheduled messages", options: [
            { value: "new", label: "+ Schedule current message" },
            ...list.map(j => ({ value: j.id, label: stamp(j.at) + " · " + j.target,
                description: (j.sending ? "Sending · " : j.error ? "Failed, retrying · " : "") +
                    j.text.slice(0, 90) }))
        ] });
        if (!id) return;
        if (id === "new") return schedule();
        const job = list.find(j => j.id === id);
        if (!job || job.sending) return;
        if (!await dialog.ConfirmAsync({ title: job.target + " · " + stamp(job.at),
            body: job.model.id + "\n" + (job.error ? job.error + "\n" : "") + job.text.slice(0, 500),
            confirmLabel: "Cancel message", cancelLabel: "Keep scheduled" })) return;
        if (!jobs.Get().some(j => j.id === id && !j.sending)) return void toast.Info("Delivery has already started");
        jobs.Set(jobs.Get().filter(j => j.id !== id));
        toast.Success("Scheduled message canceled");
    }

    const showQueue = () => { open().catch(e => toast.Error("Scheduling failed", String(e))); };
    const run = () => composer.Text().trim() ? schedule() : showQueue();
    const title = list => "Schedule a message or view the queue" +
        (list.length ? " · " + list.length + " scheduled" : "") +
        (list.some(j => j.error) ? " · Delivery failed, retrying" : "");
    ctx.AddComposerPill({ id: "schedule", order: 2, run, show: () => {
        jobs.Version();
        const list = jobs.Get();
        // Rune reserves a gap after a leading icon even with an empty label.
        // Use one glyph like the adjacent Voice controls.
        return { label: list.some(j => j.error) ? "❗" : "📅", title: title(list) };
    } });
    ctx.AddSlot({ id: "schedule-draft", at: "new-session.composer.after",
        render: view => view.Memo("schedule", String(jobs.Version()), () => {
            const list = jobs.Get();
            const help = title(list);
            return ui.row({ gap: 4 }, [ui.frame({ h: 28, w: 28, center: true, radius: 14, role: "button",
                fill: "surface-1", border: "border-weak", hover: "surface-hover", press: "surface-press",
                cursor: "pointer", label: help, help, onPress: run },
                [ui.icon("calendar", { size: 16, tone: list.some(j => j.error) ? "danger" : undefined })])]);
        }) });
});