const { DateTime } = luxon;

const HOUR = 3_600_000;
const HOME_ZONE = "Europe/Berlin";
const CELEBRATE_MS = 15_000;
const FIREWORKS_MS = 20 * 60_000; // keep offering a stream this long after midnight

// Official streams, checked by hand. They get new addresses every year, so they
// only show for the year below: update both when the next New Year comes around.
const STREAMS_YEAR = 2027;
const STREAMS = [
    { zone: "Australia/Sydney", place: "Sydney", url: "https://www.youtube.com/watch?v=mz-QvjKEcxs" }, // ABC
    { zone: "Asia/Seoul", place: "Seoul", url: "https://www.youtube.com/watch?v=JkYBG0M-op4" }, // YTN
    { zone: "Asia/Hong_Kong", place: "Hong Kong", url: "https://www.youtube.com/watch?v=9ZmGmObEO5g" }, // Tourism Board
    { zone: "Asia/Bangkok", place: "Bangkok", url: "https://www.youtube.com/watch?v=gb88OJ8A-IM" }, // ICONSIAM
    { zone: "Asia/Dubai", place: "Dubai", url: "https://www.youtube.com/watch?v=e9eUa-Ab06Q" }, // Emaar
    { zone: "Europe/Berlin", place: "Berlin", url: "https://www.zdf.de/live-tv" }, // ZDF
    { zone: "Europe/London", place: "London", url: "https://www.youtube.com/watch?v=M-HzzLqE8O0" }, // BBC
    { zone: "America/New_York", place: "New York", url: "https://www.youtube.com/watch?v=ndBNcbSdlQk" }, // Times Square Alliance
    { zone: "America/Chicago", place: "Chicago", url: "https://www.chicago.gov/live" }, // City of Chicago
    { zone: "America/Los_Angeles", place: "Las Vegas", url: "https://www.fox5vegas.com/livestream/" }, // FOX5
];
// Offered next to the countdown when the next midnight has no stream of its own
const WORLDWIDE = {
    url: "https://www.youtube.com/@ABCNews/live", // ABC News (US). Channel link, since they split the night into several videos
    from: Date.UTC(2026, 11, 31, 11),
    until: Date.UTC(2027, 0, 1, 7, 20),
};

// ---------- Year automation ----------
function getTargetYear() {
    // Stay on the current wave for all of Jan 1 UTC: the Americas and the
    // Pacific are still crossing for ~12 hours after UTC midnight.
    const now = DateTime.utc();
    return now.month === 1 && now.day === 1 ? now.year : now.year + 1;
}

// ---------- Timezones ----------
// Firefox also lists technical zones like "Etc/GMT-14" that no place uses, so keep real ones only
const zones = (Intl.supportedValuesOf?.("timeZone") ?? ["UTC"]).filter(
    (zone) => zone === "UTC" || (zone.includes("/") && !zone.startsWith("Etc/"))
);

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

function buildEvents(year, names = zones) {
    return names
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

function streamFor(items) {
    if (targetYear !== STREAMS_YEAR) return undefined;
    return STREAMS.find((s) => items.some((x) => x.zone === s.zone));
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
const elWatchLink = $("watchLink");
const elCountdown = $("countdown");
const elNextPlaces = $("nextPlaces");
const elCrossedLine = $("crossedLine");
const elWaveInfo = $("waveInfo");
const elBars = $("bars");
const elAxis = $("axis");
const elMap = $("worldMap");
const elZoneMap = $("zoneMap");

function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
}

function makeSvg(tag, attrs) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
}

// ---------- State ----------
let targetYear;
let allItems = [];
let rows = []; // list rows: { utcMillis, items, el, elCount }
let moments = []; // filtered groups, drive the hero
let bars = []; // every moment: { group, els: [wave bar, map dots, zone shapes] }
let waveStart, waveEnd;
let zoneShapes; // { timezone: svg path }, fetched the first time Zones is opened
const elNow = make("div", "now");

const wavePos = (ms) => `${((ms - waveStart) / (waveEnd - waveStart)) * 100}%`;

function toggleClass(bar, name, on) {
    for (const el of bar.els) el.classList.toggle(name, on);
}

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
    elMap.replaceChildren(makeSvg("path", { class: "land", d: MAP_LAND }));
    bars = groups.map((group) => {
        const el = make("div", "bar");
        el.style.left = wavePos(group.utcMillis);
        el.style.height = `${(group.items.length / tallest) * 100}%`;
        elBars.append(el);

        const dots = makeSvg("g", { class: "dots" });
        for (const { zone } of group.items) {
            const pos = MAP_CITIES[zone];
            if (pos) dots.append(makeSvg("circle", { cx: pos[0], cy: pos[1] }));
        }
        elMap.append(dots);
        return { group, els: [el, dots] };
    });

    if (zoneShapes) buildZoneMap();

    elAxis.replaceChildren();
    for (let t = Math.ceil(waveStart / HOUR) * HOUR; t <= waveEnd; t += HOUR) {
        if (DateTime.fromMillis(t, { zone: HOME_ZONE }).hour % 6) continue;
        const tick = make("span", "", fmtTime(t, HOME_ZONE));
        tick.style.left = wavePos(t);
        elAxis.append(tick);
    }
}

function buildZoneMap() {
    // One column per hour of UTC offset: 15 degrees wide, centred on 15 x offset
    const columnX = (hours) => 169 + 15 * hours;
    let lines = "";
    for (let h = -11; h <= 13; h++) lines += `M${columnX(h) - 7.5} 0V137`;
    elZoneMap.replaceChildren(makeSvg("path", { class: "columns", d: lines }));

    for (const b of bars) {
        const hours = b.group.offsetMin / 60;
        const shade = hours % 1 ? "half" : hours % 2 ? "odd" : "even";
        b.region = makeSvg("g", { class: `region ${shade}` });
        if (shade !== "half") {
            // +13 and +14 lie across the date line, so they share a column with -11 and -10
            const wraps = hours > 12;
            const label = makeSvg("text", {
                x: columnX(wraps ? hours - 24 : hours),
                y: wraps ? 149 : 143.5,
                class: hours % 3 || wraps ? "minor" : "",
            });
            label.textContent = hours === 0 ? "UTC" : `${hours > 0 ? "+" : "−"}${Math.abs(hours)}`;
            b.region.append(label);
        }
        b.els[2] = b.region;
        elZoneMap.append(b.region);
    }
    // One shape covers every timezone that shares its clock, so place it by its own midnight
    for (const { zone, utcMillis } of buildEvents(targetYear, Object.keys(zoneShapes))) {
        const bar = bars.find((b) => b.group.utcMillis === utcMillis);
        bar?.region.append(makeSvg("path", { d: zoneShapes[zone] }));
    }
}

async function loadZoneMap() {
    if (zoneShapes) return;
    const res = await fetch("./map-zones.json?v=0.4.0");
    zoneShapes = await res.json();
    buildZoneMap();
    buildList(); // applies the current filter and colours
}

function buildList() {
    const filter = elFilter.value.trim().toLowerCase();
    const items = allItems.filter((x) => `${x.zone} ${x.city}`.toLowerCase().includes(filter));
    moments = groupByMoment(items);

    const matching = new Set(moments.map((g) => g.utcMillis));
    for (const b of bars) toggleClass(b, "dim", !matching.has(b.group.utcMillis));

    const entries = elDedupe.checked
        ? moments
        : items.map((it) => ({ utcMillis: it.utcMillis, offsetMin: it.offsetMin, items: [it] }));

    rows = entries.map((entry) => {
        const el = make("li", "row");
        const time = make("div", "time", fmtTime(entry.utcMillis, HOME_ZONE));
        time.append(make("small", "", fmtTime(entry.utcMillis, HOME_ZONE, "d LLL")));

        const zone = make("div", "zone");
        const title = make("button", "", fmtPlaces(entry.items, 5));
        title.type = "button";
        zone.append(title);
        const utc = fmtTime(entry.utcMillis, "utc", "d LLL HH:mm 'UTC'");
        const name = entry.items.length === 1 ? `${entry.items[0].zone}, ` : "";
        zone.append(make("small", "", `${name}${fmtOffset(entry.offsetMin)}, flips at ${utc}`));

        const elCount = make("div", "count");
        const side = make("div", "side");
        side.append(elCount);

        const stream = streamFor(entry.items);
        if (stream) {
            const link = make("a", "play");
            link.href = stream.url;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.title = `Watch ${stream.place}`;
            link.setAttribute("aria-label", link.title);
            const icon = makeSvg("svg", { viewBox: "0 0 10 10", "aria-hidden": "true" });
            icon.append(makeSvg("path", { d: "M1.5 0.5L9.5 5L1.5 9.5Z" }));
            link.append(icon);
            side.append(link);
        }
        el.append(time, zone, side);
        return { utcMillis: entry.utcMillis, items: entry.items, el, elCount };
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
    const fresh = moments.find((g) => g.utcMillis <= now && now - g.utcMillis < CELEBRATE_MS);

    setText(elUtcLine, `${fmtTime(now, "utc", "HH:mm:ss")} UTC`);

    // Hero
    document.body.classList.toggle("celebrate", !!fresh);
    if (fresh) {
        setText(elNextLead, "Happy New Year");
        setText(elCountdown, String(targetYear));
        setText(elNextPlaces, fmtPlaces(fresh.items, 3));
    } else if (next) {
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
    // Fireworks that are still going win over the next countdown
    const recent = moments.findLast((g) => g.utcMillis <= now && now - g.utcMillis < FIREWORKS_MS);
    const worldwide = next && now >= WORLDWIDE.from && now < WORLDWIDE.until ? WORLDWIDE : undefined;
    const stream = (recent && streamFor(recent.items)) ?? (next && streamFor(next.items)) ?? worldwide;
    elWatchLink.hidden = !stream;
    if (stream && elWatchLink.href !== stream.url) {
        elWatchLink.href = stream.url;
        elWatchLink.textContent = stream.place ? `Watch ${stream.place} live` : "Watch worldwide";
    }

    elCountdown.classList.toggle("long", elCountdown.textContent.length > 8);

    // Wave
    const crossed = moments.reduce((n, g) => n + (g.utcMillis <= now ? g.items.length : 0), 0);
    const total = moments.reduce((n, g) => n + g.items.length, 0);
    setText(elCrossedLine, `${crossed} of ${total} zones in ${targetYear}`);
    for (const b of bars) {
        toggleClass(b, "done", b.group.utcMillis <= now);
        toggleClass(b, "fresh", b.group.utcMillis === fresh?.utcMillis);
        toggleClass(b, "next", b.group.utcMillis === next?.utcMillis);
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
let scrollFrame;

// Light up the rows we just jumped to (several when grouping is off)
function flash(els) {
    for (const el of els) {
        el.classList.remove("flash");
        void el.offsetWidth; // restart the animation on a repeat click
        el.classList.add("flash");
    }
}

function scrollToMoment(utcMillis) {
    const els = rows.filter((r) => r.utcMillis === utcMillis).map((r) => r.el);
    const el = els[0];
    if (!el) return;
    const box = el.getBoundingClientRect();
    smoothScroll(scrollY + box.top - (innerHeight - box.height) / 2, () => flash(els));
}

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

function smoothScroll(target, onArrive) {
    const from = scrollY;
    const max = document.documentElement.scrollHeight - innerHeight;
    const to = Math.min(max, Math.max(0, target));
    if (reducedMotion.matches) {
        scrollTo(0, to);
        onArrive();
        return;
    }

    // Longer trips take a bit longer, but never drag
    const duration = Math.min(1400, 500 + Math.abs(to - from) * 0.3);
    const start = performance.now();

    cancelAnimationFrame(scrollFrame);
    const step = (time) => {
        const t = Math.min(1, Math.max(0, (time - start) / duration));
        const eased = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
        scrollTo(0, from + (to - from) * eased);
        if (t < 1) scrollFrame = requestAnimationFrame(step);
        else onArrive();
    };
    scrollFrame = requestAnimationFrame(step);
}

// The visitor's own scrolling always wins over a running jump
for (const type of ["wheel", "touchstart", "keydown"]) {
    window.addEventListener(type, () => cancelAnimationFrame(scrollFrame), { passive: true });
}

function barAt(event) {
    const box = elBars.getBoundingClientRect();
    const ms = waveStart + ((event.clientX - box.left) / box.width) * (waveEnd - waveStart);
    return bars.reduce((best, b) =>
        Math.abs(b.group.utcMillis - ms) < Math.abs(best.group.utcMillis - ms) ? b : best
    );
}

// The other way round: from a list row up to its bar / dots / region
let spotTimer;

function spotlight(row) {
    const bar = bars.find((b) => b.group.utcMillis === row.utcMillis);
    const wave = elBars.parentElement;
    const endSpot = () => {
        spotTimer = undefined;
        wave.classList.remove("spotting");
        for (const b of bars) toggleClass(b, "spot", false);
        clearHover();
    };
    clearTimeout(spotTimer);
    endSpot();
    smoothScroll(scrollY + wave.getBoundingClientRect().bottom - innerHeight, () => {
        wave.classList.add("spotting");
        toggleClass(bar, "spot", true);
        elWaveInfo.textContent = `${fmtTime(row.utcMillis, HOME_ZONE)} ${fmtPlaces(row.items, 2)}`;
        spotTimer = setTimeout(endSpot, 3500);
    });
}

// Nearest city to the pointer: { bar, item }
function cityAt(event) {
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(elMap.getScreenCTM().inverse());
    let best;
    let bestDist = Infinity;
    for (const bar of bars) {
        for (const item of bar.group.items) {
            const pos = MAP_CITIES[item.zone];
            const dist = pos ? Math.hypot(pos[0] - p.x, pos[1] - p.y) : Infinity;
            if (dist < bestDist) [best, bestDist] = [{ bar, item }, dist];
        }
    }
    return best;
}

function clearHover() {
    for (const b of bars) toggleClass(b, "hover", false);
    elWaveInfo.textContent = "Berlin time";
}

function hover(bar, places) {
    if (spotTimer) return;
    clearHover();
    toggleClass(bar, "hover", true);
    elWaveInfo.textContent = `${fmtTime(bar.group.utcMillis, HOME_ZONE)} ${places}`;
}

// The view lives in the URL, so a big screen can open #map directly
async function changeView() {
    const { hash } = location;
    if (hash === "#zones") await loadZoneMap();
    if (hash !== location.hash) return; // switched again while loading

    if (!document.startViewTransition || reducedMotion.matches) return showView();
    // "ready" rejects when a transition is skipped, e.g. by quick clicking; the view still changes
    document.startViewTransition(showView).ready.catch(() => {});
}

function showView() {
    const isMap = location.hash === "#map";
    const isZones = location.hash === "#zones";
    document.body.classList.toggle("mapView", isMap || isZones);
    document.body.classList.toggle("zonesView", isZones);
    $("showMap").toggleAttribute("aria-current", isMap);
    $("showZones").toggleAttribute("aria-current", isZones);
    $("showWave").toggleAttribute("aria-current", !isMap && !isZones);
    if (!spotTimer) clearHover();
}

elBars.addEventListener("pointermove", (e) => {
    const bar = barAt(e);
    hover(bar, fmtPlaces(bar.group.items, 2));
});
elBars.addEventListener("pointerleave", clearHover);
elBars.addEventListener("click", (e) => scrollToMoment(barAt(e).group.utcMillis));

elMap.addEventListener("pointermove", (e) => {
    const { bar, item } = cityAt(e);
    hover(bar, item.city);
});
elMap.addEventListener("pointerleave", clearHover);
elMap.addEventListener("click", (e) => scrollToMoment(cityAt(e).bar.group.utcMillis));

const regionAt = (event) => bars.find((b) => b.region?.contains(event.target));

elZoneMap.addEventListener("pointermove", (e) => {
    const bar = regionAt(e);
    if (bar) hover(bar, fmtPlaces(bar.group.items, 2));
    else clearHover(); // open sea
});
elZoneMap.addEventListener("pointerleave", clearHover);
elZoneMap.addEventListener("click", (e) => {
    const bar = regionAt(e);
    if (bar) scrollToMoment(bar.group.utcMillis);
});

window.addEventListener("hashchange", changeView);

elJumpNext.addEventListener("click", () => {
    const next = moments.find((g) => g.utcMillis > Date.now());
    if (next) scrollToMoment(next.utcMillis);
});
elList.addEventListener("click", (e) => {
    if (e.target.closest("a")) return; // stream links just open
    const row = rows.find((r) => r.el.contains(e.target));
    if (row) spotlight(row);
});
elFilter.addEventListener("input", buildList);
elDedupe.addEventListener("change", buildList);

buildYear();
showView();
if (location.hash === "#zones") loadZoneMap();
loop();
