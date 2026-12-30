const { DateTime } = luxon;

const HOUR = 3_600_000;
const HOME_ZONE = "Europe/Berlin";

// ---------- Year automation ----------
function getTargetYear() {
    // Stay on the current wave for all of Jan 1 UTC: the Americas and the
    // Pacific are still crossing for ~12 hours after UTC midnight.
    const now = DateTime.utc();
    return now.month === 1 && now.day === 1 ? now.year : now.year + 1;
}

// ---------- Timezones ----------
const zones = Intl.supportedValuesOf ? Intl.supportedValuesOf("timeZone") : ["UTC"];

// Browsers still report some outdated city names
const RENAMED = {
    Calcutta: "Kolkata",
    Katmandu: "Kathmandu",
    Rangoon: "Yangon",
    Saigon: "Ho Chi Minh City",
    Kiev: "Kyiv",
    Godthab: "Nuuk",
};

// Shown first when many zones flip together, so people see places they know
const WELL_KNOWN = [
    "Kiritimati", "Auckland", "Fiji", "Sydney", "Melbourne", "Brisbane", "Adelaide", "Darwin",
    "Tokyo", "Seoul", "Shanghai", "Singapore", "Hong Kong", "Bangkok", "Jakarta", "Ho Chi Minh City",
    "Dhaka", "Kolkata", "Colombo", "Karachi", "Tashkent", "Dubai", "Baku", "Istanbul", "Moscow", "Riyadh",
    "Athens", "Cairo", "Helsinki", "Berlin", "Paris", "Rome", "Madrid", "London", "Dublin", "Lisbon",
    "Azores", "Cape Verde", "Nuuk", "Sao Paulo", "Buenos Aires", "Santiago", "Halifax", "Caracas",
    "New York", "Toronto", "Havana", "Chicago", "Mexico City", "Denver", "Phoenix",
    "Los Angeles", "Vancouver", "Anchorage", "Honolulu", "Pago Pago",
];

function cityName(zone) {
    const name = zone.split("/").pop().replace(/_/g, " ");
    return RENAMED[name] ?? name;
}

function rank(city) {
    const i = WELL_KNOWN.indexOf(city);
    return i < 0 ? WELL_KNOWN.length : i;
}

function buildEvents(year) {
    return zones
        .map((zone) => {
            const midnight = DateTime.fromObject({ year, month: 1, day: 1 }, { zone });
            if (!midnight.isValid) return null;
            return { zone, city: cityName(zone), utcMillis: midnight.toMillis(), offsetMin: midnight.offset };
        })
        .filter(Boolean)
        .sort((a, b) => a.utcMillis - b.utcMillis || rank(a.city) - rank(b.city));
}

function groupByMoment(items) {
    const groups = [];
    for (const it of items) {
        const last = groups[groups.length - 1];
        if (last && last.utcMillis === it.utcMillis) last.items.push(it);
        else groups.push({ utcMillis: it.utcMillis, offsetMin: it.offsetMin, items: [it] });
    }
    return groups;
}

// ---------- Formatting helpers ----------
function fmtOffset(min) {
    const abs = Math.abs(min);
    const hh = String(Math.floor(abs / 60)).padStart(2, "0");
    const mm = String(abs % 60).padStart(2, "0");
    return `UTC${min >= 0 ? "+" : "-"}${hh}:${mm}`;
}

function fmtCountdown(ms) {
    const s = Math.ceil(ms / 1000);
    const pad = (n) => String(n).padStart(2, "0");
    const days = Math.floor(s / 86400);
    const hours = Math.floor(s / 3600) % 24;
    return `${days ? days + "d " : ""}${pad(hours)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

function fmtPlaces(items, max) {
    // Never end on "and 1 more", just name it
    const shown = items.length <= max + 1 ? items : items.slice(0, max);
    const names = shown.map((x) => x.city).join(", ");
    const rest = items.length - shown.length;
    return rest ? `${names} and ${rest} more` : names;
}

function fmtTime(ms, zone, format = "HH:mm") {
    return DateTime.fromMillis(ms, { zone }).toFormat(format);
}

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const elFilter = $("filter");
const elDedupe = $("dedupe");
const elList = $("list");
const elEmpty = $("empty");
const elJumpNext = $("jumpNext");
const elUtcLine = $("utcLine");
const elNextLead = $("nextLead");
const elCountdown = $("countdown");
const elNextPlaces = $("nextPlaces");
const elCrossedLine = $("crossedLine");
const elWaveInfo = $("waveInfo");
const elBars = $("bars");
const elAxis = $("axis");

function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
}

// ---------- State ----------
let targetYear;
let allItems = [];
let rows = []; // list rows: { utcMillis, el, elCount }
let moments = []; // filtered groups, drive the hero
let bars = []; // every moment: { group, el }
let waveStart, waveEnd;
const elNow = make("div", "now");

const wavePos = (ms) => `${((ms - waveStart) / (waveEnd - waveStart)) * 100}%`;

// ---------- Build (only when year / filter / grouping change) ----------
function buildYear() {
    targetYear = getTargetYear();
    allItems = buildEvents(targetYear);
    document.title = `NYE ${targetYear} – Timezone Wave`;
    $("pageTitle").textContent = `NYE ${targetYear}`;
    buildWave();
    buildList();
}

function buildWave() {
    const groups = groupByMoment(allItems);
    const tallest = Math.max(...groups.map((g) => g.items.length));
    waveStart = groups[0].utcMillis - HOUR / 2;
    waveEnd = groups[groups.length - 1].utcMillis + HOUR / 2;

    elBars.replaceChildren(elNow);
    bars = groups.map((group) => {
        const el = make("div", "bar");
        el.style.left = wavePos(group.utcMillis);
        el.style.height = `${(group.items.length / tallest) * 100}%`;
        elBars.append(el);
        return { group, el };
    });

    elAxis.replaceChildren();
    for (let t = Math.ceil(waveStart / HOUR) * HOUR; t <= waveEnd; t += HOUR) {
        if (DateTime.fromMillis(t, { zone: HOME_ZONE }).hour % 6) continue;
        const tick = make("span", "", fmtTime(t, HOME_ZONE));
        tick.style.left = wavePos(t);
        elAxis.append(tick);
    }
}

function buildList() {
    const filter = elFilter.value.trim().toLowerCase();
    const items = allItems.filter((x) => `${x.zone} ${x.city}`.toLowerCase().includes(filter));
    moments = groupByMoment(items);

    const matching = new Set(moments.map((g) => g.utcMillis));
    for (const { group, el } of bars) el.classList.toggle("dim", !matching.has(group.utcMillis));

    const entries = elDedupe.checked
        ? moments
        : items.map((it) => ({ utcMillis: it.utcMillis, offsetMin: it.offsetMin, items: [it] }));

    rows = entries.map((entry) => {
        const el = make("li", "row");
        const time = make("div", "time", fmtTime(entry.utcMillis, HOME_ZONE));
        time.append(make("small", "", fmtTime(entry.utcMillis, HOME_ZONE, "d LLL")));

        const zone = make("div", "zone", fmtPlaces(entry.items, 5));
        const utc = fmtTime(entry.utcMillis, "utc", "d LLL HH:mm 'UTC'");
        const name = entry.items.length === 1 ? `${entry.items[0].zone}, ` : "";
        zone.append(make("small", "", `${name}${fmtOffset(entry.offsetMin)}, flips at ${utc}`));

        const elCount = make("div", "count");
        el.append(time, zone, elCount);
        return { utcMillis: entry.utcMillis, el, elCount };
    });

    elList.replaceChildren(...rows.map((r) => r.el));
    elEmpty.hidden = rows.length > 0;
    elEmpty.textContent = `No timezone matches “${elFilter.value.trim()}”.`;
    tick();
}

// ---------- Tick (every second) ----------
function setText(el, text) {
    if (el.textContent !== text) el.textContent = text;
}

function tick() {
    const now = Date.now();
    const next = moments.find((g) => g.utcMillis > now);

    setText(elUtcLine, `${fmtTime(now, "utc", "HH:mm:ss")} UTC`);

    // Hero
    if (next) {
        setText(elNextLead, `Next into ${targetYear}`);
        setText(elCountdown, fmtCountdown(next.utcMillis - now));
        setText(elNextPlaces, fmtPlaces(next.items, 3));
    } else if (moments.length) {
        setText(elNextLead, elFilter.value.trim() ? "Already there" : "The whole world is in");
        setText(elCountdown, String(targetYear));
        setText(elNextPlaces, "Happy New Year");
    } else {
        setText(elNextLead, "No matching timezone");
        setText(elCountdown, "--:--:--");
        setText(elNextPlaces, "");
    }
    elCountdown.classList.toggle("long", elCountdown.textContent.length > 8);

    // Wave
    const crossed = moments.reduce((n, g) => n + (g.utcMillis <= now ? g.items.length : 0), 0);
    const total = moments.reduce((n, g) => n + g.items.length, 0);
    setText(elCrossedLine, `${crossed} of ${total} zones in ${targetYear}`);
    for (const { group, el } of bars) {
        el.classList.toggle("done", group.utcMillis <= now);
        el.classList.toggle("next", group.utcMillis === next?.utcMillis);
    }
    elNow.hidden = now < waveStart || now > waveEnd;
    elNow.style.left = wavePos(now);

    // List
    for (const r of rows) {
        const done = r.utcMillis <= now;
        r.el.classList.toggle("done", done);
        r.el.classList.toggle("next", r.utcMillis === next?.utcMillis);
        setText(r.elCount, done ? `in ${targetYear}` : fmtCountdown(r.utcMillis - now));
    }
    elJumpNext.disabled = !next;
}

function loop() {
    if (getTargetYear() !== targetYear) buildYear();
    else tick();
    // Re-align to the clock each time so no second gets skipped
    setTimeout(loop, 1000 - (Date.now() % 1000));
}

// ---------- Interaction ----------
function scrollToMoment(utcMillis) {
    rows.find((r) => r.utcMillis === utcMillis)?.el.scrollIntoView({ block: "center" });
}

function barAt(event) {
    const box = elBars.getBoundingClientRect();
    const ms = waveStart + ((event.clientX - box.left) / box.width) * (waveEnd - waveStart);
    return bars.reduce((best, b) =>
        Math.abs(b.group.utcMillis - ms) < Math.abs(best.group.utcMillis - ms) ? b : best
    );
}

const WAVE_HINT = "Berlin time";
elWaveInfo.textContent = WAVE_HINT;

function clearHover() {
    for (const b of bars) b.el.classList.remove("hover");
    elWaveInfo.textContent = WAVE_HINT;
}

elBars.addEventListener("pointermove", (e) => {
    const { group, el } = barAt(e);
    clearHover();
    el.classList.add("hover");
    elWaveInfo.textContent = `${fmtTime(group.utcMillis, HOME_ZONE)} ${fmtPlaces(group.items, 2)}`;
});
elBars.addEventListener("pointerleave", clearHover);
elBars.addEventListener("click", (e) => scrollToMoment(barAt(e).group.utcMillis));

elJumpNext.addEventListener("click", () => {
    const next = moments.find((g) => g.utcMillis > Date.now());
    if (next) scrollToMoment(next.utcMillis);
});
elFilter.addEventListener("input", buildList);
elDedupe.addEventListener("change", buildList);

buildYear();
loop();
