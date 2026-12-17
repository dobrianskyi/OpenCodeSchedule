const DAY = 86400000;

function local(system, ms) {
    return ms + system.UtcOffset(ms) * 1000;
}

function midnight(system, ms) {
    return Math.floor(local(system, ms) / DAY) * DAY;
}

// A local minute may occur twice or be skipped when the clocks change.
function resolveTime(system, day, input) {
    const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(input.trim());
    if (!match) return [];
    const target = day + (+match[1] * 60 + +match[2]) * 60000;
    const result = [];
    for (const probe of [target - DAY, target, target + DAY]) {
        const ms = target - system.UtcOffset(probe) * 1000;
        if (local(system, ms) === target && !result.includes(ms)) result.push(ms);
    }
    return result.sort((a, b) => a - b);
}

// Work on local calendar days, independent of the JS runtime's time zone.
function monthOf(day) {
    let year = 1970;
    let start = 0;
    const leap = y => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
    while (true) {
        const next = start + (leap(year) ? 366 : 365) * DAY;
        if (next > day) break;
        start = next;
        year++;
    }
    const lengths = [31, leap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    let month = 0;
    while (start + lengths[month] * DAY <= day) start += lengths[month++] * DAY;
    return { year, month, start, length: lengths[month] };
}

module.exports = { DAY, monthOf, midnight, resolveTime };
