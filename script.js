// Product Roadmap
//
// Two views of the same data: the Timeline Roadmap (Epics in priority order) and the
// Workstream Roadmap (Epics grouped into colored workstream lanes).
//
// Dates are stored as local calendar dates in 'YYYY-MM-DD' form.
// End dates are inclusive: 2026-11-01 to 2026-11-30 covers all 30 days of November.

const DAY_MS = 24 * 60 * 60 * 1000;
const DATA_VERSION = 2;
const DRAG_THRESHOLD_PX = 4;
const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

// Change history
const HISTORY_LIMIT = 100;      // oldest entries are dropped beyond this
const TOAST_MS = 6000;          // how long the "Undo" message stays up

// Fonts used to measure label widths (must match styles.css)
const FEATURE_LABEL_FONT = '600 12px';
const MILESTONE_LABEL_FONT = '600 11px';
const EPIC_TITLE_FONT = '600 14px';  // .epic-header
const EPIC_EXTRA_FONT = '400 12px';  // .epic-count / .epic-progress
const MILESTONE_LANE_HEIGHT = 22;

// Workstream colors. Epics, Features and Milestones use their workstream's color in both
// views (gray when Unassigned). Red isn't offered: it's reserved for the "Delayed" marker.
// Gray-looking colors aren't offered either, so nothing is mistaken for Unassigned.
// Keys are what get saved; a workstream saved with a key that's no longer here
// (e.g. 'slate') is moved to an unused color on load.
// `dark` is the strong shade in dark mode: light enough to stand out, dark enough for white text.
const WORKSTREAM_COLORS = [
    { key: 'blue', name: 'Blue', hex: '#2196F3', dark: '#1971B6' },
    { key: 'green', name: 'Green', hex: '#4CAF50', dark: '#39833C' },
    { key: 'orange', name: 'Orange', hex: '#EF6C00', dark: '#B35100' },
    { key: 'purple', name: 'Purple', hex: '#9C27B0', dark: '#9C3FB0' },
    { key: 'teal', name: 'Teal', hex: '#208884', dark: '#1C7A76' },
    { key: 'indigo', name: 'Indigo', hex: '#3F51B5', dark: '#5563C4' },
    { key: 'pink', name: 'Pink', hex: '#E91E63', dark: '#C2255C' },
    { key: 'brown', name: 'Brown', hex: '#8B5A2B', dark: '#96632F' }
];
const getColor = key => WORKSTREAM_COLORS.find(c => c.key === key) || WORKSTREAM_COLORS[0];

// Status of Epics and Features. Epic title bars are a softer shade until Completed (with a
// stronger progress fill over the done part); Delayed items get a red outline and a "Delayed" tag. Only Delayed is purely manual; see applyPercentToStatus
// and updateEpicStatus for the automatic rules.
const STATUSES = [
    { key: 'not_started', label: 'Not Started' },
    { key: 'in_progress', label: 'In Progress' },
    { key: 'delayed', label: 'Delayed' },
    { key: 'completed', label: 'Completed' }
];
const STATUS_LABEL = Object.fromEntries(STATUSES.map(s => [s.key, s.label]));
const isStatus = v => Object.prototype.hasOwnProperty.call(STATUS_LABEL, v);
const DELAY_COLOR = 'var(--delay)'; // styles.css
const DELAY_TAG_TEXT = 'Delayed';
const DELAY_TAG_FONT = '700 10px';
// Epic title bar shades in light mode
const EPIC_IN_PROGRESS_LIGHTEN = 0.3; // unfinished part of an In Progress / Delayed title bar
const EPIC_FILL_DARKEN = 0.25;        // finished part, and the border once work has started

// Status a Feature should get when its percent complete changes:
// 100% -> Completed; 1-99% -> In Progress (unless it's marked Delayed);
// 0% -> unchanged, except a Completed one goes back to In Progress.
function applyPercentToStatus(status, pct) {
    if (pct >= 100) return 'completed';
    if (pct > 0) return status === 'delayed' ? 'delayed' : 'in_progress';
    return status === 'completed' ? 'in_progress' : status;
}
const getColorHex = key => getColor(key).hex;
// Name for history text; also covers colors no longer offered (e.g. 'red' in older entries)
const colorName = key => {
    const c = WORKSTREAM_COLORS.find(x => x.key === key);
    return c ? c.name : (key ? key.charAt(0).toUpperCase() + key.slice(1) : 'none');
};
const hexToRgba = (hex, alpha) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
};
// Feature bars: unfinished work is a light tint of the Epic color; completed work is a
// slightly darker shade. Both are needed so bright colors (orange, green) stay as clear as dark ones.
const FEATURE_BAR_LIGHTEN = 0.55;
const FEATURE_PROGRESS_DARKEN = 0.2;
// Lighter version of a color (amount 0-1 mixes toward white)
const lightenHex = (hex, amount) => {
    const n = parseInt(hex.slice(1), 16);
    const mix = c => Math.round(c + (255 - c) * amount);
    return `rgb(${mix((n >> 16) & 255)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
};
// Darker version of a color (amount 0-1 mixes toward black), used for title text and diamonds
const darkenHex = (hex, amount) => {
    const n = parseInt(hex.slice(1), 16);
    const mix = c => Math.round(c * (1 - amount));
    return `rgb(${mix((n >> 16) & 255)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
};

// Mix of two colors (amount 0-1 is how much of `hex` shows over `base`)
const blendHex = (base, hex, amount) => {
    const [a, b] = [base, hex].map(c => parseInt(c.slice(1), 16));
    const mix = shift => Math.round(((a >> shift) & 255) * (1 - amount) + ((b >> shift) & 255) * amount);
    return `rgb(${mix(16)}, ${mix(8)}, ${mix(0)})`;
};

// ---------- Light and dark mode ----------
const THEME_KEY = 'bd-theme';      // shared with the main website, so both pages match
const DARK_SURFACE = '#0E1014';    // --surface in styles.css
const UNASSIGNED_COLOR = '#9E9E9E';
const UNASSIGNED_DARK = '#757575';
const isDarkMode = () => document.documentElement.dataset.theme === 'dark';

// Every shade drawn from one workstream color. Light mode softens colors toward white; dark mode
// softens them toward the dark background. Either way, a stronger color means finished work.
function getShades(hex) {
    if (isDarkMode()) {
        const color = WORKSTREAM_COLORS.find(c => c.hex === hex);
        const strong = color ? color.dark : UNASSIGNED_DARK;
        const soft = blendHex(DARK_SURFACE, hex, 0.25);
        return {
            name: strong,                 // lane names, "+" buttons and color swatches
            lane: hexToRgba(hex, 0.08),
            box: hexToRgba(hex, 0.12),
            done: strong,                 // finished part of an Epic's title bar
            rest: soft,                   // unfinished part
            notStarted: strong,           // outline of a Not Started Epic
            notStartedText: lightenHex(hex, 0.5),
            text: lightenHex(hex, 0.5),   // Feature and Milestone labels, diamonds
            barDone: strong,
            barRest: soft
        };
    }
    return {
        name: hex,
        lane: hexToRgba(hex, 0.07),
        box: hexToRgba(hex, 0.12),
        done: darkenHex(hex, EPIC_FILL_DARKEN),
        rest: lightenHex(hex, EPIC_IN_PROGRESS_LIGHTEN),
        notStarted: lightenHex(hex, EPIC_IN_PROGRESS_LIGHTEN),
        notStartedText: darkenHex(hex, EPIC_FILL_DARKEN),
        text: darkenHex(hex, 0.35),
        barDone: darkenHex(hex, FEATURE_PROGRESS_DARKEN),
        barRest: lightenHex(hex, FEATURE_BAR_LIGHTEN)
    };
}

// Zoom presets: how many days should fill the visible width (null = the whole date range)
const ZOOM_PRESETS = { fit: null };

// Quick date ranges (the "Show" menu). 'custom' = dates typed in and applied.
const RANGE_LABELS = { quarter: 'This Quarter', year: 'This Year', next12: 'Next 12 Months', all: 'All', custom: 'Custom' };
const VIEW_KEY = 'productRoadmapDemo.view'; // saved view settings (range, zoom, collapsed Epics, scroll)

// ---------- Browser storage ----------
// Everything is saved in the visitor's own browser (localStorage). Nothing is sent to a server.
// The key names are specific to this page, because pages on the same site share one storage area.
const DATA_KEY = 'productRoadmapDemo.data';
const HISTORY_KEY = 'productRoadmapDemo.history';

const readStored = key => {
    try {
        return localStorage.getItem(key);
    } catch (e) {
        return null; // storage is blocked in this browser
    }
};

// Returns false if the browser refused, e.g. storage is full or blocked
const writeStored = (key, text) => {
    try {
        localStorage.setItem(key, text);
        return true;
    } catch (e) {
        console.warn('Could not save to this browser.', e);
        return false;
    }
};

const ZOOM_STEP = 1.5;
const MAX_PIXELS_PER_DAY = 80;

// The kinds of items and the array each lives in (all of them are covered by Undo/History)
const ENTITY_TYPES = [
    { type: 'workstream', key: 'workstreams', label: 'Workstream' },
    { type: 'epic', key: 'epics', label: 'Epic' },
    { type: 'feature', key: 'features', label: 'Feature' },
    { type: 'milestone', key: 'milestones', label: 'Milestone' }
];
const TYPE_LABEL = { workstream: 'Workstream', epic: 'Epic', feature: 'Feature', milestone: 'Milestone' };
const TYPE_KEY = { workstream: 'workstreams', epic: 'epics', feature: 'features', milestone: 'milestones' };

// ---------- Workstream Roadmap view ----------
const WS_GUTTER = 44;            // left column holding each lane's vertical name
const WS_LANE_PAD = 12;          // space above/below the Epics in a lane
const WS_ROW_GAP = 12;           // space between rows of Epics in a lane
const WS_LANE_MIN_HEIGHT = 120;  // tall enough for most vertical names (longer ones show "…" and a tooltip)
const SAMPLE_WORKSTREAMS = [
    { title: 'Mobile App', color: 'blue' },
    { title: 'Insights & AI', color: 'green' },
    { title: 'Platform', color: 'teal' },
    { title: 'Integrations', color: 'purple' },
    { title: 'Growth', color: 'orange' }
];

// ---------- Small helpers ----------
const clone = obj => JSON.parse(JSON.stringify(obj));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const signedDays = n => (n === 0 ? 'no change' : `${n > 0 ? '+' : '\u2212'}${plural(Math.abs(n), 'day')}`);

// ---------- Date helpers ----------
const pad = n => String(n).padStart(2, '0');
const formatDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDate = s => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
};
const addDays = (s, n) => {
    const d = parseDate(s);
    d.setDate(d.getDate() + n);
    return formatDate(d);
};
// Rounding absorbs daylight-saving hour shifts
const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / DAY_MS);
// 'YYYY-MM-DD' strings compare correctly as plain strings
const minDate = (a, b) => (a < b ? a : b);
const maxDate = (a, b) => (a > b ? a : b);
const clampDate = (d, lo, hi) => maxDate(lo, minDate(d, hi));
const todayStr = () => formatDate(new Date());
const isDateStr = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const displayDate = s => parseDate(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const dateRangeText = (start, end) => `${displayDate(start)} \u2013 ${displayDate(end)}`;

function normalizeDate(value) {
    if (isDateStr(value)) return value;
    const d = new Date(value);
    if (isNaN(d)) return todayStr();
    // Older saves stored full timestamps (some at UTC midnight); round to the nearest local day
    return formatDate(new Date(d.getTime() + DAY_MS / 2));
}

function currentMonthRange() {
    const now = new Date();
    return {
        start: formatDate(new Date(now.getFullYear(), now.getMonth(), 1)),
        end: formatDate(new Date(now.getFullYear(), now.getMonth() + 1, 0))
    };
}

const $ = id => document.getElementById(id);

class RoadmapApp {
    constructor() {
        this.epics = [];
        this.features = [];
        this.milestones = [];
        this.colors = WORKSTREAM_COLORS.map(c => c.key);
        this.selectedColor = null; // color picked in the Workstream dialog

        // Visible timeline range (inclusive) and horizontal scale
        this.timelineStart = null;
        this.timelineEnd = null;
        this.pixelsPerDay = 3;
        this.fitPixelsPerDay = 3;
        // Zoom: a preset name from ZOOM_PRESETS, or null with a custom scale from the +/- buttons
        this.zoomPreset = 'fit';
        this.customPixelsPerDay = null;
        this.rangeMode = 'all';           // key of RANGE_LABELS
        this.collapsedEpics = new Set();  // ids of Epics showing only their title bar
        this.viewReady = false;           // don't save view settings until startup is done

        this.workstreams = [];
        this.currentView = 'timeline';    // 'timeline' | 'workstream'
        this.viewScroll = {};             // scroll position per view
        this.lastWsLayout = {};           // Epic id -> row within its lane, from the last render

        // Dialog state
        this.dialogMode = null;   // e.g. 'create-epic', 'edit-milestone'
        this.dialogType = null;   // 'epic' | 'feature' | 'milestone'
        this.editingEntity = null;

        // Active drag, or null
        this.dragState = null;

        // Change history: entries before historyPos are applied; the rest have been undone
        this.history = [];
        this.historyPos = 0;
        this.toastTimer = null;

        this.init();
    }

    init() {
        this.loadData();
        this.loadHistory();
        this.loadView();
        this.setupEventListeners();
        this.setupReset();
        this.setupHelp();
        this.setupTheme();
        this.applyViewChrome();
        this.refresh();
        // Reopen where you left off
        this.restoreScroll();
        this.viewReady = true;
        this.updateHistoryControls();
        this.updateSaveStatus();
    }

    refresh() {
        this.updateScale();
        this.renderTimeline();
        this.render();
    }

    // ---------- Data ----------

    // Opens this browser's saved roadmap, or the sample roadmap on a first visit
    loadData() {
        let saved = null;
        try {
            saved = JSON.parse(readStored(DATA_KEY) || 'null');
        } catch (e) {
            console.error('Saved roadmap data is unreadable; starting from the sample.', e);
        }
        if (saved && ['epics', 'features', 'milestones'].every(key => Array.isArray(saved[key]))) {
            this.applyRoadmapData(saved);
        } else {
            this.createSampleData();
        }
    }

    // Puts saved roadmap data in place, upgrading older saves
    applyRoadmapData(data) {
        this.epics = data.epics || [];
        this.features = data.features || [];
        this.milestones = data.milestones || [];

        // Saves from before workstreams existed get the sample workstreams (with no Epics in them)
        if (Array.isArray(data.workstreams)) {
            this.workstreams = data.workstreams;
        } else {
            this.seedWorkstreams();
            this.saveData();
        }

        if ((data.version || 1) < DATA_VERSION) {
            this.migrateData();
            this.saveData();
        }

        // Older saves have no Epic/Feature order; number them as they currently appear
        if (this.epics.some(e => typeof e.order !== 'number')) {
            this.getSortedEpics().forEach((e, i) => { e.order = i; });
            this.saveData();
        }
        if (this.features.some(f => typeof f.order !== 'number')) {
            this.normalizeFeatureOrder();
            this.saveData();
        }

        if (this.upgradeColorsAndStatus() || 'colorIndex' in data) this.saveData(); // colorIndex: old Epic color rotation
    }

    // One-time upgrade for saves from before Status and workstream-only colors:
    // drops the old per-Epic colors, moves red workstreams to another color (red is now
    // reserved for "Delayed"), and gives Epics/Features a status from their progress.
    // Returns true if anything changed.
    upgradeColorsAndStatus() {
        let changed = false;

        this.epics.forEach(e => {
            if ('color' in e) {
                delete e.color;
                changed = true;
            }
        });

        this.workstreams.forEach(ws => {
            if (!WORKSTREAM_COLORS.some(c => c.key === ws.color)) {
                ws.color = null; // so it doesn't count as "used" below
                ws.color = this.nextWorkstreamColor();
                changed = true;
            }
        });

        this.features.forEach(f => {
            if (!isStatus(f.status)) {
                const pct = Number(f.percentComplete) || 0;
                f.status = pct >= 100 ? 'completed' : pct > 0 ? 'in_progress' : 'not_started';
                changed = true;
            }
        });
        this.epics.forEach(e => {
            if (!isStatus(e.status)) {
                e.status = 'not_started';
                this.updateEpicStatus(e.id);
                changed = true;
            }
        });

        return changed;
    }

    // ---------- Status ----------

    // Keeps an Epic's status in step with its Features (run after any Feature change):
    // - every Feature Completed and at 100% -> Epic Completed
    // - a Completed Epic with unfinished Features goes back to In Progress
    // - a Not Started Epic moves to In Progress once any Feature has started
    //   (In Progress, Delayed or Completed)
    // Delayed is never set automatically.
    updateEpicStatus(epicId) {
        const epic = this.getEpic(epicId);
        if (!epic) return;
        const features = this.getEpicFeatures(epicId);
        if (!features.length) return;

        const allDone = features.every(f => f.status === 'completed' && Number(f.percentComplete) >= 100);
        if (allDone) {
            epic.status = 'completed';
        } else if (epic.status === 'completed') {
            epic.status = 'in_progress';
        } else if (epic.status === 'not_started' && features.some(f => f.status !== 'not_started')) {
            epic.status = 'in_progress';
        }
    }

    // The color an Epic (and its Features/Milestones) is drawn in, in both views
    epicColorHex(epic) {
        const ws = this.epicWorkstream(epic);
        return ws ? getColorHex(ws.color) : UNASSIGNED_COLOR;
    }

    // ---------- Workstreams ----------

    seedWorkstreams() {
        this.workstreams = [];
        SAMPLE_WORKSTREAMS.forEach(ws => this.createWorkstream(ws.title, ws.color));
    }

    createWorkstream(title, color = null) {
        const ws = {
            id: this.generateId(),
            title,
            color: color || this.nextWorkstreamColor(),
            order: this.workstreams.reduce((max, w) => Math.max(max, w.order), -1) + 1
        };
        this.workstreams.push(ws);
        return ws;
    }

    // First palette color no workstream uses yet (cycles once all are taken)
    nextWorkstreamColor() {
        const used = new Set(this.workstreams.map(w => w.color));
        const free = this.colors.find(c => !used.has(c));
        return free || this.colors[this.workstreams.length % this.colors.length];
    }

    getSortedWorkstreams() {
        return this.workstreams.slice().sort((a, b) => a.order - b.order);
    }

    getWorkstream(id) {
        return id ? this.workstreams.find(w => w.id === id) : null;
    }

    // The workstream an Epic is in, or null if Unassigned (or its workstream was deleted)
    epicWorkstream(epic) {
        return this.getWorkstream(epic.workstreamId) || null;
    }

    workstreamName(id) {
        const ws = this.getWorkstream(id);
        return ws ? ws.title : 'Unassigned';
    }

    // Epics in top-to-bottom order
    getSortedEpics() {
        const orderOf = e => (typeof e.order === 'number' ? e.order : Infinity);
        return this.epics.slice().sort((a, b) => orderOf(a) - orderOf(b)); // stable
    }

    nextEpicOrder() {
        return this.epics.reduce((max, e) => Math.max(max, typeof e.order === 'number' ? e.order : -1), -1) + 1;
    }

    // Renumbers each Epic's Features 0, 1, 2... keeping their current top-to-bottom order
    normalizeFeatureOrder() {
        this.epics.forEach(epic => {
            this.getEpicFeatures(epic.id).forEach((f, i) => { f.order = i; });
        });
    }

    nextFeatureOrder(epicId) {
        return this.getEpicFeatures(epicId).reduce((max, f) => Math.max(max, typeof f.order === 'number' ? f.order : -1), -1) + 1;
    }

    // One-time upgrade of data saved by the first version:
    // converts timestamps to calendar dates and moves features that the old
    // Epic-drag bug pushed outside their Epic back inside it.
    migrateData() {
        this.epics.forEach(epic => this.normalizeRange(epic));
        this.features.forEach(feature => {
            this.normalizeRange(feature);
            const epic = this.getEpic(feature.epicId);
            if (epic) this.fitFeatureInEpic(feature, epic);
        });
    }

    normalizeRange(entity) {
        entity.startDate = normalizeDate(entity.startDate);
        entity.endDate = normalizeDate(entity.endDate);
        if (entity.endDate < entity.startDate) entity.endDate = entity.startDate;
    }

    // Slides a date range inside the Epic, keeping its length (or fills the Epic if longer)
    fitFeatureInEpic(feature, epic) {
        const duration = daysBetween(feature.startDate, feature.endDate);
        const epicDuration = daysBetween(epic.startDate, epic.endDate);

        if (duration > epicDuration) {
            feature.startDate = epic.startDate;
            feature.endDate = epic.endDate;
            return;
        }

        let start = feature.startDate;
        start = minDate(start, addDays(epic.endDate, -duration));
        start = maxDate(start, epic.startDate);
        feature.startDate = start;
        feature.endDate = addDays(start, duration);
    }

    roadmapData() {
        return {
            version: DATA_VERSION,
            epics: this.epics,
            features: this.features,
            milestones: this.milestones,
            workstreams: this.workstreams
        };
    }

    saveData() {
        this.dataSaved = writeStored(DATA_KEY, JSON.stringify(this.roadmapData()));
        this.updateSaveStatus();
    }

    // Tells the visitor where their changes go, or that they aren't being kept
    updateSaveStatus() {
        const status = $('saveStatus');
        const failed = this.dataSaved === false;
        status.textContent = failed ? 'Changes can\u2019t be saved' : 'Saved in this browser';
        status.title = failed
            ? 'This browser\u2019s storage is full or blocked. You can keep going, but new changes will be lost when you leave.'
            : 'Your changes stay on this device. Nobody else can see them.';
        status.classList.toggle('error', failed);
    }

    // A made-up personal finance app's roadmap. Dates are counted in weeks from the current week, so the
    // sample always looks up to date: 0 is this week, -3 is three weeks ago.
    createSampleData() {
        const today = new Date();
        const monday = addDays(formatDate(today), -((today.getDay() + 6) % 7));
        const weekStart = week => addDays(monday, week * 7);   // Monday
        const weekEnd = week => addDays(monday, week * 7 + 4); // Friday

        this.epics = [];
        this.features = [];
        this.milestones = [];
        this.seedWorkstreams();

        // features: [title, description, first week, last week, percent complete, 'delayed' if late]
        // milestones: [title, description, week (falls on the Friday)]
        const add = ({ workstream, title, description, weeks, delayed = false, features, milestones }) => {
            const ws = this.workstreams.find(w => w.title === workstream);
            const epic = this.createEpic(title, description, weekStart(weeks[0]), weekEnd(weeks[1]),
                ws ? ws.id : null, delayed ? 'delayed' : 'not_started');
            features.forEach(([name, details, from, to, percent, status = 'not_started']) => {
                this.createFeature(name, details, weekStart(from), weekEnd(to), epic.id, percent,
                    applyPercentToStatus(status, percent));
            });
            milestones.forEach(([name, details, week]) => this.createMilestone(name, details, weekEnd(week), epic.id));
            this.updateEpicStatus(epic.id);
        };

        add({
            workstream: 'Mobile App', title: 'Net Worth Dashboard', weeks: [-16, -3],
            description: 'Show everything a person owns and owes in one place.',
            features: [
                ['User interviews', 'Learn how people track their net worth today.', -16, -13, 100],
                ['Assets and debts', 'Group accounts and total them automatically.', -12, -7, 100],
                ['Net worth trend', 'See the change by month and year.', -8, -3, 100]
            ],
            milestones: [
                ['Design approved', 'Final designs signed off.', -12],
                ['Released to everyone', 'Available to all users.', -3]
            ]
        });
        add({
            workstream: 'Insights & AI', title: 'Spending Analysis', weeks: [-11, -1],
            description: 'Help people see where their money goes.',
            features: [
                ['Automatic categories', 'Sort transactions without manual work.', -11, -5, 100],
                ['Monthly comparisons', 'Compare spending by category over time.', -6, -1, 100]
            ],
            milestones: [['Reports live', 'Available on web and mobile.', -1]]
        });
        add({
            workstream: 'Platform', title: 'Security Upgrade', weeks: [-12, 5],
            description: 'Strengthen sign-in and the way financial data is stored.',
            features: [
                ['Security review', 'Find and rank the gaps.', -12, -8, 100],
                ['Passkey sign-in', 'Sign in without a password.', -8, -3, 100],
                ['Encryption update', 'Running late: older records take longer to convert.', -4, 1, 45, 'delayed'],
                ['Retire the old sign-in', 'Move the remaining users and switch it off.', 2, 5, 0]
            ],
            milestones: [
                ['Passkeys live', 'Available to all users.', -3],
                ['All records updated', 'Every record uses the new encryption.', 2]
            ]
        });
        add({
            workstream: 'Integrations', title: 'Account Connections', weeks: [-7, 11], delayed: true,
            description: 'Bring in balances and transactions automatically. Late because of a data provider\u2019s API changes.',
            features: [
                ['Banks and credit cards', 'Daily balances and transactions.', -7, -2, 100],
                ['Investment accounts', 'Waiting on the provider\u2019s updated API.', -4, 2, 35, 'delayed'],
                ['Loans and mortgages', 'Balances, rates and payoff dates.', 2, 6, 0],
                ['Connection alerts', 'Tell people when an account needs attention.', 7, 11, 0]
            ],
            milestones: [
                ['Provider selected', 'Contract signed.', -5],
                ['Beta with 50 users', 'First real-world testing.', 4],
                ['All account types live', 'Available to all users.', 11]
            ]
        });
        add({
            workstream: 'Growth', title: 'Free Trial', weeks: [-5, 6],
            description: 'Let people try the paid plan before they buy.',
            features: [
                ['Trial rules', 'Decide the length and what\u2019s included.', -5, -2, 100],
                ['Upgrade screen', 'Explain the paid plan and its price.', -2, 2, 60],
                ['Launch campaign', 'Email and in-app announcement.', 3, 6, 0]
            ],
            milestones: [
                ['Terms approved', 'Legal review complete.', -2],
                ['Trial opens', 'Available to new users.', 3]
            ]
        });
        add({
            workstream: 'Mobile App', title: 'Flexible Budgeting', weeks: [-2, 15],
            description: 'Budgets that adjust to real life.',
            features: [
                ['Budget setup', 'Suggest a starting budget from past spending.', -2, 4, 40],
                ['Rollover budgets', 'Carry unspent money into next month.', 5, 10, 0],
                ['Shared budgets', 'Plan together as a household.', 9, 15, 0]
            ],
            milestones: [
                ['Prototype tested', 'Feedback from eight users.', -1],
                ['Beta opens', 'Invite-only release.', 10],
                ['Full release', 'Available to all users.', 15]
            ]
        });
        // Small Epics that overlap another one in the same workstream, so its lane shows them stacked
        add({
            workstream: 'Mobile App', title: 'Dark Mode', weeks: [-1, 9],
            description: 'A darker look that\u2019s easier on the eyes at night. Runs alongside Flexible Budgeting.',
            features: [
                ['New colors', 'Update every screen and chart.', -1, 5, 30],
                ['Contrast check', 'Make sure all text is easy to read.', 5, 9, 0]
            ],
            milestones: []
        });
        add({
            workstream: 'Platform', title: 'Faster Loading', weeks: [-4, 6],
            description: 'Open the app and its reports more quickly. Runs alongside the Security Upgrade.',
            features: [
                ['Find slow screens', 'Measure load times on older phones.', -4, -1, 100],
                ['Speed fixes', 'Start with the five slowest screens.', 0, 6, 10]
            ],
            milestones: []
        });
        add({
            workstream: 'Insights & AI', title: 'AI Money Assistant', weeks: [0, 17],
            description: 'Answer everyday money questions in plain language, using the person\u2019s own accounts.',
            features: [
                ['Privacy and safety rules', 'Set what the assistant can see, say and do.', 0, 3, 25],
                ['Ask about spending', 'Answers link to the transactions behind them.', 3, 9, 0],
                ['Monthly AI summary', 'What changed and what to look at.', 8, 13, 0],
                ['Savings suggestions', 'Spot unused subscriptions and rising bills.', 12, 17, 0]
            ],
            milestones: [
                ['Safety review passed', 'Privacy and accuracy checks complete.', 3],
                ['Beta with 100 users', 'Measure accuracy and trust.', 9],
                ['Assistant goes live', 'Available to all users.', 17]
            ]
        });
        add({
            workstream: 'Growth', title: 'Household Plan', weeks: [8, 18],
            description: 'One subscription for couples and families.',
            features: [
                ['Pricing research', 'Test three price points.', 8, 11, 0],
                ['Checkout updates', 'Buy a plan and invite others.', 11, 16, 0],
                ['Upgrade offers', 'Prompt people who already share a budget.', 15, 18, 0]
            ],
            milestones: [
                ['Price approved', 'Leadership sign-off.', 11],
                ['On sale', 'Household plan available to buy.', 16]
            ]
        });
        add({
            workstream: 'Platform', title: 'Multiple Currencies', weeks: [8, 25],
            description: 'Support people with accounts in more than one country.',
            features: [
                ['Exchange rates', 'Daily rates, with history.', 8, 15, 0],
                ['Home currency', 'Show every total in one chosen currency.', 14, 20, 0],
                ['Faster reports', 'Keep reports quick with converted amounts.', 17, 25, 0]
            ],
            milestones: [
                ['Rates verified', 'Checked against a second source.', 15],
                ['Currencies live', 'Available to all users.', 25]
            ]
        });
        add({
            workstream: 'Integrations', title: 'More Data Sources', weeks: [14, 28],
            description: 'Fill in the parts of net worth that banks don\u2019t cover.',
            features: [
                ['Spreadsheet import', 'Bring in history from other tools.', 14, 20, 0],
                ['Home and car values', 'Estimates that update each month.', 19, 24, 0],
                ['Year-end export', 'A summary to use at tax time.', 23, 28, 0]
            ],
            milestones: [
                ['Import live', 'Available to all users.', 20],
                ['Export live', 'Ready for tax season.', 28]
            ]
        });
        // No workstream yet, so it shows as Unassigned
        add({
            workstream: null, title: 'Bill Reminders', weeks: [18, 26],
            description: 'Warn people before a bill is due. Not assigned to a workstream yet.',
            features: [
                ['Find recurring bills', 'Detect them from past transactions.', 18, 23, 0],
                ['Due date alerts', 'Choose how early to be reminded.', 22, 26, 0]
            ],
            milestones: [['Go / no-go decision', 'Decide whether to build it this year.', 18]]
        });

        this.saveData();
    }

    createEpic(title, description, startDate, endDate, workstreamId = null, status = 'not_started') {
        const epic = {
            id: this.generateId(),
            workstreamId,
            title,
            description,
            startDate,
            endDate,
            status,
            order: this.nextEpicOrder() // new Epics go to the bottom
        };
        this.epics.push(epic);
        return epic;
    }

    createFeature(title, description, startDate, endDate, epicId, percentComplete = 0, status = 'not_started') {
        const feature = {
            id: this.generateId(),
            title,
            description,
            startDate,
            endDate,
            epicId,
            percentComplete,
            status,
            order: this.nextFeatureOrder(epicId) // new Features go to the bottom of their Epic
        };
        this.features.push(feature);
        return feature;
    }

    createMilestone(title, description, date, epicId) {
        const milestone = { id: this.generateId(), title, description, date, epicId };
        this.milestones.push(milestone);
        return milestone;
    }

    generateId() {
        return 'id-' + Date.now() + '-' + Math.random().toString(36).slice(2, 11);
    }

    getEpic(id) {
        return this.epics.find(e => e.id === id);
    }

    // An Epic's Features in top-to-bottom order
    getEpicFeatures(epicId) {
        const orderOf = f => (typeof f.order === 'number' ? f.order : Infinity);
        return this.features
            .filter(f => f.epicId === epicId)
            .sort((a, b) => orderOf(a) - orderOf(b)); // stable, so ties keep their saved order
    }

    getEpicMilestones(epicId) {
        return this.milestones.filter(m => m.epicId === epicId);
    }

    findEntity(type, id) {
        return this[TYPE_KEY[type]].find(x => x.id === id);
    }

    // Earliest/latest date used by an Epic's Features and Milestones (null if it has none)
    epicContentRange(epicId) {
        const dates = [];
        this.getEpicFeatures(epicId).forEach(f => dates.push(f.startDate, f.endDate));
        this.getEpicMilestones(epicId).forEach(m => dates.push(m.date));
        if (!dates.length) return null;
        return { start: dates.reduce(minDate), end: dates.reduce(maxDate) };
    }

    entityStart(type, entity) {
        return type === 'milestone' ? entity.date : entity.startDate;
    }

    entityEnd(type, entity) {
        return type === 'milestone' ? entity.date : entity.endDate;
    }

    entityDatesText(type, entity) {
        if (type === 'workstream') return '';
        return type === 'milestone' ? displayDate(entity.date) : dateRangeText(entity.startDate, entity.endDate);
    }

    // ---------- Timeline scale ----------

    // ---------- Saved view (date range, zoom, collapsed Epics, scroll position) ----------
    // View settings aren't roadmap data, so they're kept separately and never appear in Undo/History.

    loadView() {
        let view = {};
        try {
            view = JSON.parse(readStored(VIEW_KEY) || '{}') || {};
        } catch (e) {
            console.error('Saved view settings are unreadable; using defaults.', e);
        }

        // Date range: quick ranges are recalculated each time (e.g. "This Year" rolls over),
        // custom dates are reused as saved. First visit shows everything.
        let mode = RANGE_LABELS[view.rangeMode] ? view.rangeMode : 'all';
        let range;
        if (mode === 'custom') {
            if (isDateStr(view.start) && isDateStr(view.end) && view.start < view.end) {
                range = { start: view.start, end: view.end };
            } else {
                mode = 'all';
            }
        }
        this.rangeMode = mode;
        if (!range) range = this.computeRange(mode);
        this.timelineStart = range.start;
        this.timelineEnd = range.end;
        this.updateRangeControls();

        // Zoom: Fit, or the custom scale from the +/- buttons / Ctrl+wheel
        if (view.zoomPreset === null && view.customPixelsPerDay > 0) {
            this.zoomPreset = null;
            this.customPixelsPerDay = view.customPixelsPerDay;
        } else {
            this.zoomPreset = 'fit';
            this.customPixelsPerDay = null;
        }

        this.collapsedEpics = new Set(Array.isArray(view.collapsed) ? view.collapsed : []);

        // Which tab was open, and where each view was scrolled to
        this.currentView = view.view === 'workstream' ? 'workstream' : 'timeline';
        this.viewScroll = (view.scroll && typeof view.scroll === 'object') ? view.scroll : {};
        if (!view.scroll && (view.scrollLeft || view.scrollTop)) {
            this.viewScroll.timeline = { left: view.scrollLeft || 0, top: view.scrollTop || 0 }; // older saves
        }
        return view;
    }

    saveView() {
        if (!this.viewReady) return;
        const container = $('timelineContainer');
        const epicIds = new Set(this.epics.map(e => e.id));
        writeStored(VIEW_KEY, JSON.stringify({
            rangeMode: this.rangeMode,
            start: this.timelineStart,
            end: this.timelineEnd,
            zoomPreset: this.zoomPreset,
            customPixelsPerDay: this.customPixelsPerDay,
            collapsed: [...this.collapsedEpics].filter(id => epicIds.has(id)),
            view: this.currentView,
            scroll: { ...this.viewScroll, [this.currentView]: { left: container.scrollLeft, top: container.scrollTop } }
        }));
    }

    restoreScroll() {
        const container = $('timelineContainer');
        const pos = this.viewScroll[this.currentView] || { left: 0, top: 0 };
        container.scrollLeft = pos.left || 0;
        container.scrollTop = pos.top || 0;
    }

    // ---------- Switching between the Timeline and Workstream views ----------

    setView(view) {
        if (view === this.currentView) return;
        const container = $('timelineContainer');
        this.viewScroll[this.currentView] = { left: container.scrollLeft, top: container.scrollTop };
        this.currentView = view;
        this.closeWsPicker();
        this.applyViewChrome();
        this.refresh();
        this.restoreScroll();
        this.saveView();
    }

    // Page-level bits that differ per view: active tab, Create menu items, left lane-name column
    applyViewChrome() {
        const ws = this.currentView === 'workstream';
        document.body.classList.toggle('view-workstream', ws);
        document.querySelectorAll('.view-tab').forEach(tab => {
            const active = tab.dataset.view === this.currentView;
            tab.classList.toggle('active', active);
            tab.setAttribute('aria-selected', String(active));
        });
    }

    isWorkstreamView() {
        return this.currentView === 'workstream';
    }

    // Where the timeline's first day starts inside the scroll area (past padding and the lane-name column)
    timelineOriginX() {
        const container = $('timelineContainer');
        return parseFloat(getComputedStyle(container).paddingLeft) + (this.isWorkstreamView() ? WS_GUTTER : 0);
    }

    // Start/end dates for a quick range
    computeRange(mode) {
        const now = new Date();
        const y = now.getFullYear();
        const m = now.getMonth();
        const quarterStart = Math.floor(m / 3) * 3;
        switch (mode) {
            case 'quarter':
                return { start: formatDate(new Date(y, quarterStart, 1)), end: formatDate(new Date(y, quarterStart + 3, 0)) };
            case 'year':
                return { start: `${y}-01-01`, end: `${y}-12-31` };
            case 'next12':
                return { start: formatDate(new Date(y, m, 1)), end: formatDate(new Date(y, m + 12, 0)) };
            case 'all':
            default:
                return this.allItemsRange();
        }
    }

    // Earliest to latest Epic date, widened to whole quarters.
    // (Features and Milestones always sit inside their Epic, so Epics are enough.)
    allItemsRange() {
        if (!this.epics.length) {
            // Nothing entered yet: this quarter plus the next 18 months
            const now = new Date();
            const q = Math.floor(now.getMonth() / 3) * 3;
            return { start: formatDate(new Date(now.getFullYear(), q, 1)), end: formatDate(new Date(now.getFullYear(), q + 18, 0)) };
        }
        const first = parseDate(this.epics.map(e => e.startDate).reduce(minDate));
        const last = parseDate(this.epics.map(e => e.endDate).reduce(maxDate));
        const firstQ = Math.floor(first.getMonth() / 3) * 3;
        const lastQ = Math.floor(last.getMonth() / 3) * 3;
        return {
            start: formatDate(new Date(first.getFullYear(), firstQ, 1)),
            end: formatDate(new Date(last.getFullYear(), lastQ + 3, 0))
        };
    }

    // Switches the visible range and fits it to the screen
    setRange(mode, range = null) {
        const r = range || this.computeRange(mode);
        this.rangeMode = mode;
        this.timelineStart = r.start;
        this.timelineEnd = r.end;
        this.updateRangeControls();
        this.zoomPreset = 'fit';
        this.customPixelsPerDay = null;
        this.refresh();
        const container = $('timelineContainer');
        container.scrollLeft = 0;
        this.saveView();
    }

    // In "All", the range follows the data: grow/shrink it after changes, keeping the view's center date
    refitAllRange() {
        if (this.rangeMode !== 'all') return;
        const r = this.allItemsRange();
        if (r.start === this.timelineStart && r.end === this.timelineEnd) return;

        const container = $('timelineContainer');
        const paddingLeft = this.timelineOriginX();
        const centerDays = (container.scrollLeft + container.clientWidth / 2 - paddingLeft) / this.pixelsPerDay;
        const centerDate = addDays(this.timelineStart, Math.round(centerDays));

        this.timelineStart = r.start;
        this.timelineEnd = r.end;
        this.updateRangeControls();
        this.refresh();
        container.scrollLeft = this.dateToX(centerDate) + paddingLeft - container.clientWidth / 2;
        this.saveView();
    }

    updateRangeControls() {
        $('startDate').value = this.timelineStart;
        $('endDate').value = this.timelineEnd;
        const select = $('rangeSelect');
        select.value = this.rangeMode;
        select.querySelector('option[value="custom"]').hidden = this.rangeMode !== 'custom';
    }

    totalDays() {
        return daysBetween(this.timelineStart, this.timelineEnd) + 1;
    }

    visibleTimelineWidth() {
        const container = $('timelineContainer');
        const style = getComputedStyle(container);
        return container.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) -
            (this.isWorkstreamView() ? WS_GUTTER : 0);
    }

    // Works out pixels-per-day from the zoom setting.
    // "Fit" shows the whole date range; you can't zoom out further than that.
    updateScale() {
        const available = this.visibleTimelineWidth();
        this.fitPixelsPerDay = available / this.totalDays();
        const maxScale = Math.max(MAX_PIXELS_PER_DAY, this.fitPixelsPerDay);

        let scale;
        if (this.zoomPreset) {
            const days = ZOOM_PRESETS[this.zoomPreset];
            scale = days ? available / days : this.fitPixelsPerDay;
        } else {
            scale = this.customPixelsPerDay;
        }

        this.pixelsPerDay = Math.min(maxScale, Math.max(this.fitPixelsPerDay, scale));
        this.updateZoomControls();
    }

    // ---------- Zoom ----------

    // Changes zoom while keeping the date under anchorClientX (or the view's center) in place
    setZoom(preset, customScale = null, anchorClientX = null) {
        const container = $('timelineContainer');
        const paddingLeft = this.timelineOriginX();
        const anchorOffset = anchorClientX === null
            ? container.clientWidth / 2
            : anchorClientX - container.getBoundingClientRect().left;
        const anchorDay = (container.scrollLeft + anchorOffset - paddingLeft) / this.pixelsPerDay;

        this.zoomPreset = preset;
        this.customPixelsPerDay = customScale;
        this.refresh();

        container.scrollLeft = anchorDay * this.pixelsPerDay + paddingLeft - anchorOffset;
        this.saveView();
    }

    zoomBy(factor, anchorClientX = null) {
        const target = this.pixelsPerDay * factor;
        if (target <= this.fitPixelsPerDay * 1.001) {
            this.setZoom('fit', null, anchorClientX);
        } else {
            this.setZoom(null, target, anchorClientX);
        }
    }

    updateZoomControls() {
        document.querySelectorAll('.zoom-preset').forEach(btn =>
            btn.classList.toggle('active', btn.dataset.zoom === this.zoomPreset));
        $('zoomOut').disabled = this.pixelsPerDay <= this.fitPixelsPerDay * 1.001;
        $('zoomIn').disabled = this.pixelsPerDay >= Math.max(MAX_PIXELS_PER_DAY, this.fitPixelsPerDay) * 0.999;
    }

    scrollToToday() {
        const today = todayStr();
        if (today < this.timelineStart || today > this.timelineEnd) {
            alert('Today is outside the selected date range.');
            return;
        }
        const container = $('timelineContainer');
        const paddingLeft = this.timelineOriginX();
        container.scrollLeft = this.dateToX(today) + paddingLeft - container.clientWidth / 2;
    }

    dateToX(dateStr) {
        return daysBetween(this.timelineStart, dateStr) * this.pixelsPerDay;
    }

    spanWidth(startDate, endDate) {
        return (daysBetween(startDate, endDate) + 1) * this.pixelsPerDay;
    }

    // ---------- Timeline header ----------

    renderTimeline() {
        const inner = $('timelineInner');
        inner.style.width = (this.totalDays() * this.pixelsPerDay) + 'px';

        const header = $('timelineHeader');
        header.innerHTML = '';

        const quartersRow = document.createElement('div');
        quartersRow.className = 'header-quarters';
        header.appendChild(quartersRow);

        this.buildQuarters().forEach(quarter => {
            const quarterWidth = quarter.months.reduce((sum, mo) => sum + mo.days, 0) * this.pixelsPerDay;

            const quarterDiv = document.createElement('div');
            quarterDiv.className = 'quarter';
            quarterDiv.style.width = quarterWidth + 'px';

            const labelDiv = document.createElement('div');
            labelDiv.className = 'quarter-label';
            labelDiv.textContent = quarterWidth >= 60 ? `Q${quarter.quarter} ${quarter.year}`
                : quarterWidth >= 24 ? `Q${quarter.quarter}` : '\u00a0';
            quarterDiv.appendChild(labelDiv);

            const monthsDiv = document.createElement('div');
            monthsDiv.className = 'months';
            quarter.months.forEach(mo => {
                const monthWidth = mo.days * this.pixelsPerDay;
                const monthDiv = document.createElement('div');
                monthDiv.className = 'month';
                monthDiv.style.width = monthWidth + 'px';
                monthDiv.textContent = monthWidth >= 24 ? MONTH_NAMES[mo.month] : '\u00a0';
                monthsDiv.appendChild(monthDiv);
            });
            quarterDiv.appendChild(monthsDiv);

            quartersRow.appendChild(quarterDiv);
        });

        // Week row (labelled with each Monday's date) once weeks are wide enough to read
        if (this.pixelsPerDay * 7 >= 36) {
            const weeksRow = document.createElement('div');
            weeksRow.className = 'header-weeks';
            this.buildWeeks().forEach(week => {
                const weekWidth = week.days * this.pixelsPerDay;
                const weekDiv = document.createElement('div');
                weekDiv.className = 'week';
                weekDiv.style.width = weekWidth + 'px';
                weekDiv.textContent = weekWidth >= 20 ? String(parseDate(week.start).getDate()) : '\u00a0';
                weekDiv.title = `Week of ${displayDate(week.start)}`;
                weeksRow.appendChild(weekDiv);
            });
            header.appendChild(weeksRow);
        }

        this.updateCurrentDayIndicator();
    }

    // Splits the range into Monday-to-Sunday weeks (partial weeks at either end)
    buildWeeks() {
        const weeks = [];
        let cursor = this.timelineStart;
        while (cursor <= this.timelineEnd) {
            const dayOfWeek = parseDate(cursor).getDay(); // 0 = Sunday
            const daysUntilNextMonday = ((8 - dayOfWeek) % 7) || 7;
            const weekEnd = minDate(addDays(cursor, daysUntilNextMonday - 1), this.timelineEnd);
            weeks.push({ start: cursor, days: daysBetween(cursor, weekEnd) + 1 });
            cursor = addDays(weekEnd, 1);
        }
        return weeks;
    }

    // Groups the visible days into months and quarters (handles partial months at either end)
    buildQuarters() {
        const quarters = [];
        const end = parseDate(this.timelineEnd);
        const startD = parseDate(this.timelineStart);
        let cursor = new Date(startD.getFullYear(), startD.getMonth(), 1);

        while (cursor <= end) {
            const year = cursor.getFullYear();
            const month = cursor.getMonth();
            const visibleStart = maxDate(formatDate(cursor), this.timelineStart);
            const visibleEnd = minDate(formatDate(new Date(year, month + 1, 0)), this.timelineEnd);
            const days = daysBetween(visibleStart, visibleEnd) + 1;
            const quarter = Math.floor(month / 3) + 1;

            let last = quarters[quarters.length - 1];
            if (!last || last.year !== year || last.quarter !== quarter) {
                last = { year, quarter, months: [] };
                quarters.push(last);
            }
            last.months.push({ month, days });

            cursor = new Date(year, month + 1, 1);
        }

        return quarters;
    }

    updateCurrentDayIndicator() {
        const indicator = $('currentDayIndicator');
        const today = todayStr();

        if (today < this.timelineStart || today > this.timelineEnd) {
            indicator.style.display = 'none';
            return;
        }

        // Center the pin on today's column
        indicator.style.display = 'block';
        indicator.style.left = (this.dateToX(today) + this.pixelsPerDay / 2) + 'px';
    }

    // ---------- Event wiring ----------

    setupEventListeners() {
        $('applyDateRange').addEventListener('click', () => {
            const start = $('startDate').value;
            const end = $('endDate').value;

            if (!start || !end || start >= end) {
                alert('Please select a valid date range (end date must be after start date).');
                return;
            }

            this.setRange('custom', { start, end });
        });

        // Quick ranges apply as soon as one is picked
        $('rangeSelect').addEventListener('change', (e) => {
            if (e.target.value !== 'custom') this.setRange(e.target.value);
        });

        // Collapse / expand every Epic
        $('collapseAll').addEventListener('click', () => this.setAllCollapsed(true));
        $('expandAll').addEventListener('click', () => this.setAllCollapsed(false));

        // Remember the scroll position (saved shortly after scrolling stops)
        let scrollTimer;
        $('timelineContainer').addEventListener('scroll', () => {
            clearTimeout(scrollTimer);
            scrollTimer = setTimeout(() => this.saveView(), 200);
        });

        // Timeline / Workstream tabs
        document.querySelectorAll('.view-tab').forEach(tab =>
            tab.addEventListener('click', () => this.setView(tab.dataset.view)));

        // The "+" picker on a workstream lane closes on outside click, Escape, or scrolling
        document.addEventListener('mousedown', (e) => {
            if (!e.target.closest('#wsPicker') && !e.target.closest('.ws-add-btn')) this.closeWsPicker();
        });
        $('timelineContainer').addEventListener('scroll', () => this.closeWsPicker());

        ['epic', 'feature', 'milestone', 'workstream'].forEach(type => {
            const link = $(`create${TYPE_LABEL[type]}`);
            link.addEventListener('click', (e) => {
                e.preventDefault();
                this.openCreateDialog(type);
            });
        });

        // Dialogs close only from their buttons, so a stray click outside can't lose typed changes
        $('confirmNo').addEventListener('click', () => this.closeConfirmDialog());

        $('entityEpic').addEventListener('change', () => this.handleEpicSelected());
        $('entityPercentComplete').addEventListener('input', () => this.handlePercentInput());

        // Color picker: the circle in the dialog header opens a popover of swatches
        $('colorCurrent').addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggleColorPopover();
        });
        document.addEventListener('click', (e) => {
            if (!e.target.closest('#colorPicker')) this.toggleColorPopover(false);
        });

        document.addEventListener('keydown', (e) => this.handleKeyDown(e));

        // Zoom controls
        document.querySelectorAll('.zoom-preset').forEach(btn =>
            btn.addEventListener('click', () => this.setZoom(btn.dataset.zoom)));
        $('zoomIn').addEventListener('click', () => this.zoomBy(ZOOM_STEP));
        $('zoomOut').addEventListener('click', () => this.zoomBy(1 / ZOOM_STEP));
        $('zoomToday').addEventListener('click', () => this.scrollToToday());

        // Ctrl + mouse wheel zooms around the mouse pointer
        $('timelineContainer').addEventListener('wheel', (e) => {
            if (!e.ctrlKey) return;
            e.preventDefault();
            this.zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX);
        }, { passive: false });

        // Undo / redo / history
        $('undoBtn').addEventListener('click', () => this.undo());
        $('redoBtn').addEventListener('click', () => this.redo());
        $('historyBtn').addEventListener('click', () => this.toggleHistoryPanel());
        $('historyClose').addEventListener('click', () => this.toggleHistoryPanel(false));
        $('historyClear').addEventListener('click', () => this.clearHistory());

        // The undo message stays up while the mouse is over it
        const toast = $('toast');
        toast.addEventListener('mouseenter', () => clearTimeout(this.toastTimer));
        toast.addEventListener('mouseleave', () => {
            this.toastTimer = setTimeout(() => this.hideToast(), TOAST_MS / 2);
        });

        document.addEventListener('mousemove', (e) => this.handleMouseMove(e));
        document.addEventListener('mouseup', () => this.handleMouseUp());

        // Keep the timeline fitted to the window
        let resizeTimer;
        window.addEventListener('resize', () => {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(() => this.refresh(), 100);
        });
    }

    isModalOpen() {
        return ['entityDialog', 'confirmDialog', 'choiceDialog', 'helpDialog'].some(id => $(id).classList.contains('active'));
    }

    handleKeyDown(e) {
        if (e.key === 'Escape') {
            this.toggleColorPopover(false);
            this.closeWsPicker();
            this.closeHelp(); // nothing to lose here, unlike the windows with fields
            return;
        }

        // Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z. Text fields keep their own undo.
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        if (e.target.closest && e.target.closest('input, textarea, select')) return;
        if (this.isModalOpen()) return;

        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) {
            e.preventDefault();
            this.undo();
        } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
            e.preventDefault();
            this.redo();
        }
    }

    // ---------- Dialogs ----------

    // presets.workstreamId: start a new Epic in that workstream (from a lane's "+" menu)
    openCreateDialog(type, presets = {}) {
        if ((type === 'feature' || type === 'milestone') && this.epics.length === 0) {
            alert(`Create an Epic first. Every ${TYPE_LABEL[type]} must belong to an Epic.`);
            return;
        }

        this.dialogMode = `create-${type}`;
        this.editingEntity = null;

        const range = currentMonthRange();
        $('entityTitle').value = '';
        $('entityDescription').value = '';
        $('entityPercentComplete').value = '0';
        $('entityStartDate').value = type === 'milestone' ? todayStr() : range.start;
        $('entityEndDate').value = range.end;

        this.configureDialogFields(type, `Create ${TYPE_LABEL[type]}`);
        $('entityStatus').value = 'not_started'; // everything starts Not Started
        if (type === 'epic') {
            this.populateWorkstreamDropdown(presets.workstreamId || '', false);
        } else if (type === 'workstream') {
            this.renderColorSwatches(this.nextWorkstreamColor());
        } else {
            this.populateEpicDropdown();
            this.updateEpicRangeHint(null);
            if (type === 'feature') this.populateWorkstreamDropdown('', true);
        }

        this.renderDialogFooter(['cancel', 'create']);
        $('entityDialog').classList.add('active');
    }

    openEditDialog(type, entity) {
        this.dialogMode = `edit-${type}`;
        this.editingEntity = entity;

        $('entityTitle').value = entity.title;
        $('entityDescription').value = entity.description || '';
        if (type !== 'workstream') {
            $('entityStartDate').value = this.entityStart(type, entity);
            $('entityEndDate').value = this.entityEnd(type, entity);
        }

        this.configureDialogFields(type, TYPE_LABEL[type]);
        if (type === 'epic' || type === 'feature') {
            $('entityStatus').value = isStatus(entity.status) ? entity.status : 'not_started';
        }
        if (type === 'epic') {
            this.populateWorkstreamDropdown(this.epicWorkstream(entity) ? entity.workstreamId : '', false);
        } else if (type === 'workstream') {
            this.renderColorSwatches(entity.color);
        } else {
            if (type === 'feature') $('entityPercentComplete').value = entity.percentComplete;
            this.populateEpicDropdown();
            $('entityEpic').value = entity.epicId;
            this.updateEpicRangeHint(this.getEpic(entity.epicId));
            if (type === 'feature') this.updateFeatureWorkstreamField();
        }

        this.renderDialogFooter(['delete', 'cancel', 'save']);
        $('entityDialog').classList.add('active');
    }

    configureDialogFields(type, titleText) {
        this.dialogType = type;
        const isWorkstream = type === 'workstream';
        const show = (id, visible, display = 'block') => { $(id).style.display = visible ? display : 'none'; };

        $('dialogTitle').textContent = titleText;
        $('titleLabel').textContent = isWorkstream ? 'Name' : 'Title';
        show('descriptionGroup', !isWorkstream);
        show('epicSelectGroup', type === 'feature' || type === 'milestone');
        show('workstreamGroup', type === 'epic' || type === 'feature');
        show('statusGroup', type === 'epic' || type === 'feature');
        show('percentCompleteGroup', type === 'feature');
        show('startDateGroup', !isWorkstream);
        show('endDateGroup', type === 'epic' || type === 'feature');
        $('startDateLabel').textContent = type === 'milestone' ? 'Date' : 'Beginning Date';
        $('statusHint').textContent = type === 'feature'
            ? 'Changes automatically when you change Percent Complete. Set Delayed by hand.'
            : type === 'epic' ? 'Changes automatically as its Features progress. Set Delayed by hand.' : '';

        // Only workstreams have a color; Epics, Features and Milestones use their workstream's
        show('colorPicker', isWorkstream, 'flex');
        this.toggleColorPopover(false);
    }

    // Feature window: as Percent Complete is typed, update Status to match (see applyPercentToStatus).
    // You can still pick a different status afterwards; whatever Status shows is what's saved.
    handlePercentInput() {
        if (this.dialogType !== 'feature') return;
        const pct = Math.min(100, Math.max(0, parseInt($('entityPercentComplete').value, 10) || 0));
        const select = $('entityStatus');
        select.value = applyPercentToStatus(select.value, pct);
    }

    // Workstream dropdown: editable for Epics; read-only for Features (they follow their Epic)
    populateWorkstreamDropdown(selectedId, readOnly) {
        const select = $('entityWorkstream');
        select.innerHTML = '';
        const unassigned = document.createElement('option');
        unassigned.value = '';
        unassigned.textContent = 'Unassigned';
        select.appendChild(unassigned);
        this.getSortedWorkstreams().forEach(ws => {
            const option = document.createElement('option');
            option.value = ws.id;
            option.textContent = ws.title;
            select.appendChild(option);
        });
        select.value = this.getWorkstream(selectedId) ? selectedId : '';
        select.disabled = readOnly;
        $('workstreamHint').textContent = readOnly ? 'Set on the Epic. Features always follow their Epic\'s workstream.' : '';
    }

    // Feature window: show the selected Epic's workstream (read-only)
    updateFeatureWorkstreamField() {
        const epic = this.getEpic($('entityEpic').value);
        this.populateWorkstreamDropdown(epic && this.epicWorkstream(epic) ? epic.workstreamId : '', true);
    }

    renderColorSwatches(selectedKey) {
        this.selectedColor = selectedKey || this.colors[0];
        const container = $('colorSwatches');
        container.innerHTML = '';

        WORKSTREAM_COLORS.forEach(color => {
            const swatch = document.createElement('button');
            swatch.type = 'button';
            swatch.className = 'color-swatch';
            swatch.dataset.color = color.key;
            swatch.title = color.name;
            swatch.setAttribute('aria-label', color.name);
            swatch.style.backgroundColor = getShades(color.hex).name;
            if (color.key === this.selectedColor) swatch.classList.add('selected');

            swatch.addEventListener('click', (e) => {
                e.stopPropagation();
                this.selectedColor = color.key;
                container.querySelectorAll('.color-swatch').forEach(s =>
                    s.classList.toggle('selected', s.dataset.color === color.key));
                this.updateCurrentColor();
                this.toggleColorPopover(false);
            });

            container.appendChild(swatch);
        });

        this.updateCurrentColor();
        this.toggleColorPopover(false);
    }

    updateCurrentColor() {
        const current = $('colorCurrent');
        const color = getColor(this.selectedColor);
        current.style.backgroundColor = getShades(color.hex).name;
        current.title = `${color.name} (click to change)`;
        current.setAttribute('aria-label', `Color: ${color.name}. Click to change.`);
    }

    // Opens/closes the color popover; pass true/false to force a state
    toggleColorPopover(open) {
        const popover = $('colorPopover');
        const show = open === undefined ? !popover.classList.contains('open') : open;
        popover.classList.toggle('open', show);
        $('colorCurrent').setAttribute('aria-expanded', String(show));
    }

    updateEpicRangeHint(epic) {
        $('epicRangeHint').textContent = epic
            ? `Epic dates: ${dateRangeText(epic.startDate, epic.endDate)}. Dates must fall within this range.`
            : '';
    }

    // When an Epic is picked, move the dates inside that Epic (Features keep their length)
    handleEpicSelected() {
        const epic = this.getEpic($('entityEpic').value);
        this.updateEpicRangeHint(epic);
        if (this.dialogType === 'feature') this.updateFeatureWorkstreamField();
        if (!epic) return;

        const startEl = $('entityStartDate');
        const endEl = $('entityEndDate');

        if (this.dialogType === 'milestone') {
            if (startEl.value) startEl.value = clampDate(startEl.value, epic.startDate, epic.endDate);
            return;
        }

        if (!startEl.value || !endEl.value || endEl.value < startEl.value) return;
        const range = { startDate: startEl.value, endDate: endEl.value };
        this.fitFeatureInEpic(range, epic);
        startEl.value = range.startDate;
        endEl.value = range.endDate;
    }

    populateEpicDropdown() {
        const select = $('entityEpic');
        select.innerHTML = '<option value="">Select an Epic</option>';

        this.getSortedEpics().forEach(epic => {
            const option = document.createElement('option');
            option.value = epic.id;
            option.textContent = epic.title;
            select.appendChild(option);
        });
    }

    renderDialogFooter(buttons) {
        const footer = $('dialogFooter');
        footer.innerHTML = '';

        const config = {
            create: { text: 'Create', className: 'btn-success', handler: () => this.handleCreate() },
            save: { text: 'Save', className: 'btn-primary', handler: () => this.handleSave() },
            cancel: { text: 'Cancel', className: 'btn-cancel', handler: () => this.closeDialog() },
            // Delete sits on its own at the far left, away from Save (see .footer-left)
            delete: { text: 'Delete', className: 'btn-delete footer-left', handler: () => this.handleDelete() }
        };

        buttons.forEach(name => {
            const { text, className, handler } = config[name];
            const button = document.createElement('button');
            button.textContent = text;
            button.className = className;
            button.addEventListener('click', handler);
            footer.appendChild(button);
        });
    }

    // Reads the dialog. Blank dates default to the current month (today for a Milestone),
    // moved inside the selected Epic if needed.
    readForm(type) {
        const startValue = $('entityStartDate').value;
        const endValue = $('entityEndDate').value;
        if (type === 'workstream') {
            return { title: $('entityTitle').value.trim(), color: this.selectedColor || this.nextWorkstreamColor() };
        }

        const form = {
            title: $('entityTitle').value.trim(),
            description: $('entityDescription').value.trim()
        };

        if (type === 'milestone') {
            form.epicId = $('entityEpic').value;
            form.date = startValue || todayStr();
            const epic = this.getEpic(form.epicId);
            if (epic && !startValue) form.date = clampDate(form.date, epic.startDate, epic.endDate);
            return form;
        }

        const range = currentMonthRange();
        form.startDate = startValue || range.start;
        form.endDate = endValue || range.end;

        form.status = isStatus($('entityStatus').value) ? $('entityStatus').value : 'not_started';

        if (type === 'epic') {
            form.workstreamId = $('entityWorkstream').value || null;
        } else {
            const pct = parseInt($('entityPercentComplete').value, 10) || 0;
            form.epicId = $('entityEpic').value;
            form.percentComplete = Math.min(100, Math.max(0, pct));

            const epic = this.getEpic(form.epicId);
            if (epic && (!startValue || !endValue) && form.endDate >= form.startDate) {
                this.fitFeatureInEpic(form, epic);
            }
        }

        return form;
    }

    validateForm(form, type) {
        if (type === 'workstream') return form.title ? null : 'Name is required.';
        if (!form.title) return 'Title is required.';
        if (type !== 'milestone' && form.endDate < form.startDate) {
            return 'Ending date must be on or after the beginning date.';
        }

        if (type !== 'epic') {
            if (!form.epicId) return 'Please select an Epic.';
            const epic = this.getEpic(form.epicId);
            if (!epic) return 'The selected Epic no longer exists. Please choose another.';
            const start = type === 'milestone' ? form.date : form.startDate;
            const end = type === 'milestone' ? form.date : form.endDate;
            if (start < epic.startDate || end > epic.endDate) {
                return `${TYPE_LABEL[type]} dates must fall within the Epic "${epic.title}" ` +
                    `(${dateRangeText(epic.startDate, epic.endDate)}).`;
            }
        }

        // An existing Epic can't be shortened past its own Features and Milestones
        if (type === 'epic' && this.editingEntity) {
            const content = this.epicContentRange(this.editingEntity.id);
            if (content && (form.startDate > content.start || form.endDate < content.end)) {
                return `This Epic's dates must cover all of its Features and Milestones ` +
                    `(${dateRangeText(content.start, content.end)}). Move or shorten those first.`;
            }
        }

        return null;
    }

    handleCreate() {
        const type = this.dialogType;
        const form = this.readForm(type);
        const error = this.validateForm(form, type);
        if (error) {
            alert(error);
            return;
        }

        const before = this.snapshotState();
        let created;
        if (type === 'workstream') {
            created = this.createWorkstream(form.title, form.color);
        } else if (type === 'epic') {
            created = this.createEpic(form.title, form.description, form.startDate, form.endDate, form.workstreamId, form.status);
        } else if (type === 'feature') {
            created = this.createFeature(form.title, form.description, form.startDate, form.endDate,
                form.epicId, form.percentComplete, form.status);
            this.updateEpicStatus(form.epicId); // a new Feature can move its Epic's status
        } else {
            created = this.createMilestone(form.title, form.description, form.date, form.epicId);
        }

        this.closeDialog();
        // A new Feature or Milestone opens its Epic so you can see it
        if (type === 'feature' || type === 'milestone') this.expandEpic(form.epicId, { render: false });
        this.render();
        this.commitChange(before, `Created ${TYPE_LABEL[type]} "${created.title}"`);
    }

    handleSave() {
        const type = this.dialogType;
        const form = this.readForm(type);
        const error = this.validateForm(form, type);
        if (error) {
            alert(error);
            return;
        }

        const before = this.snapshotState();
        // A Feature moved to a different Epic goes to the bottom of that Epic
        if (type === 'feature' && form.epicId !== this.editingEntity.epicId) {
            form.order = this.nextFeatureOrder(form.epicId);
        }
        Object.assign(this.editingEntity, form);
        const title = this.editingEntity.title;
        const previousEpicId = (type === 'feature' || type === 'milestone')
            ? before[TYPE_KEY[type]].find(x => x.id === this.editingEntity.id).epicId : null;
        const movedToEpic = previousEpicId && previousEpicId !== form.epicId ? form.epicId : null;

        // A Feature's status or progress can move its Epic's status (both Epics, if it moved)
        if (type === 'feature') {
            this.updateEpicStatus(form.epicId);
            if (movedToEpic) this.updateEpicStatus(previousEpicId);
        }

        this.closeDialog();
        // Moved to another Epic: open that Epic so the item stays visible
        if (movedToEpic) this.expandEpic(movedToEpic, { render: false });
        this.render();
        this.commitChange(before, `Edited ${TYPE_LABEL[type]} "${title}"`);
    }

    handleDelete() {
        const type = this.dialogType;
        const entity = this.editingEntity;
        const entityName = `${TYPE_LABEL[type]}: ${entity.title}`;

        let note = '';
        let extras = '';
        if (type === 'workstream') {
            // Its Epics aren't deleted; they move to Unassigned. Name them so it's clear what moves.
            const moving = this.getSortedEpics().filter(e => e.workstreamId === entity.id);
            if (moving.length) {
                const shown = moving.slice(0, 8).map(e => `"${e.title}"`).join(', ');
                const more = moving.length > 8 ? ` and ${moving.length - 8} more` : '';
                note = `${plural(moving.length, 'Epic')} will move to Unassigned (not deleted): ${shown}${more}.`;
                extras = ` (${plural(moving.length, 'Epic')} moved to Unassigned)`;
            } else {
                note = 'It has no Epics.';
            }
        } else if (type === 'epic') {
            const parts = [];
            const nFeatures = this.getEpicFeatures(entity.id).length;
            const nMilestones = this.getEpicMilestones(entity.id).length;
            if (nFeatures) parts.push(plural(nFeatures, 'Feature'));
            if (nMilestones) parts.push(plural(nMilestones, 'Milestone'));
            if (parts.length) {
                note = `This also deletes its ${parts.join(' and ')}.`;
                extras = ` with ${parts.join(' and ')}`;
            }
        }

        this.openConfirmDialog(entityName, note, () => {
            const before = this.snapshotState();
            if (type === 'workstream') {
                this.epics.forEach(e => { if (e.workstreamId === entity.id) e.workstreamId = null; });
                this.workstreams = this.workstreams.filter(w => w.id !== entity.id);
            } else if (type === 'epic') {
                // Deleting an epic also deletes its features and milestones
                this.features = this.features.filter(f => f.epicId !== entity.id);
                this.milestones = this.milestones.filter(m => m.epicId !== entity.id);
                this.epics = this.epics.filter(e => e.id !== entity.id);
            } else {
                this[TYPE_KEY[type]] = this[TYPE_KEY[type]].filter(x => x.id !== entity.id);
                // Removing an unfinished Feature can leave its Epic with every Feature done
                if (type === 'feature') this.updateEpicStatus(entity.epicId);
            }

            this.closeConfirmDialog();
            this.closeDialog();
            this.render();
            this.commitChange(before, `Deleted ${TYPE_LABEL[type]} "${entity.title}"${extras}`);
        });
    }

    openConfirmDialog(entityName, note, onConfirm) {
        const message = $('confirmMessage');
        message.textContent = `Are you sure you want to delete "${entityName}"? ${note} You can undo this afterwards.`.replace(/\s+/g, ' ');

        // Replace the button to drop any previous click handler
        const yesBtn = $('confirmYes');
        const newYesBtn = yesBtn.cloneNode(true);
        yesBtn.parentNode.replaceChild(newYesBtn, yesBtn);
        newYesBtn.addEventListener('click', onConfirm);

        $('confirmDialog').classList.add('active');
    }

    closeConfirmDialog() {
        $('confirmDialog').classList.remove('active');
    }

    closeDialog() {
        $('entityDialog').classList.remove('active');
        this.dialogMode = null;
        this.editingEntity = null;
    }

    // ---------- Help ----------
    setupHelp() {
        $('helpBtn').addEventListener('click', () => this.openHelp());
        $('helpClose').addEventListener('click', () => this.closeHelp());
    }

    openHelp() {
        this.closeWsPicker();
        $('helpDialog').classList.add('active');
        document.querySelector('.container').inert = true; // keeps the Tab key inside the window
        $('helpBody').scrollTop = 0;
        $('helpClose').focus();
    }

    closeHelp() {
        if (!$('helpDialog').classList.contains('active')) return;
        $('helpDialog').classList.remove('active');
        document.querySelector('.container').inert = false;
        $('helpBtn').focus();
    }

    // ---------- Light and dark mode ----------
    setupTheme() {
        this.applyTheme(isDarkMode());
        $('themeBtn').addEventListener('click', () => {
            const dark = !isDarkMode();
            writeStored(THEME_KEY, dark ? 'dark' : 'light');
            this.applyTheme(dark);
            this.render();
        });

        // Follow a change made on the main website: in another tab, or before coming Back to this page
        const sync = () => {
            const dark = readStored(THEME_KEY) === 'dark';
            if (dark === isDarkMode()) return;
            this.applyTheme(dark);
            this.render();
        };
        window.addEventListener('storage', (e) => { if (e.key === THEME_KEY) sync(); });
        window.addEventListener('pageshow', (e) => { if (e.persisted) sync(); });
    }

    // Everything outside the roadmap's colors changes through styles.css
    applyTheme(dark) {
        document.documentElement.dataset.theme = dark ? 'dark' : 'light';
        const button = $('themeBtn');
        button.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
        button.setAttribute('aria-label', button.title);

        // The sample title bars in the help window use the same shades as real Epics
        const shades = getShades(WORKSTREAM_COLORS[0].hex);
        const help = $('helpDialog').style;
        help.setProperty('--sample-done', shades.done);
        help.setProperty('--sample-rest', shades.rest);
        help.setProperty('--sample-outline', shades.notStarted);
        help.setProperty('--sample-text', shades.notStartedText);
    }

    // ---------- Reset demo ----------
    setupReset() {
        $('resetDemo').addEventListener('click', () => this.openChoiceDialog({
            title: 'Reset the demo?',
            message: 'This brings back the sample roadmap and clears your changes and history. It can\u2019t be undone.',
            buttons: [
                { text: 'Cancel', className: 'btn-cancel' },
                { text: 'Reset', className: 'btn-primary', handler: () => this.resetDemo() }
            ]
        }));
    }

    resetDemo() {
        this.closeWsPicker();
        this.createSampleData();
        this.resetHistory();
        writeStored(VIEW_KEY, '{}');
        this.loadView(); // back to the default view settings
        this.applyViewChrome();
        this.refresh();
        this.restoreScroll();
        this.saveView();
        this.updateHistoryControls();
        this.renderHistoryPanel();
        this.showToast('The sample roadmap is back.');
    }

    openChoiceDialog({ title, message, buttons }) {
        $('choiceTitle').textContent = title;
        $('choiceMessage').textContent = message;
        const footer = $('choiceFooter');
        footer.innerHTML = '';
        buttons.forEach(({ text, className, handler }) => {
            const button = document.createElement('button');
            button.textContent = text;
            button.className = className;
            button.addEventListener('click', () => {
                this.closeChoiceDialog();
                if (handler) handler();
            });
            footer.appendChild(button);
        });
        this.choiceOpen = true;
        $('choiceDialog').classList.add('active');
    }

    closeChoiceDialog() {
        this.choiceOpen = false;
        $('choiceDialog').classList.remove('active');
    }

    // ---------- Change history (undo / redo / revert) ----------
    // Each entry stores the before/after copy of every item it changed, so it
    // can be undone, redone, or reverted later from the history panel.

    loadHistory() {
        try {
            const saved = JSON.parse(readStored(HISTORY_KEY) || 'null');
            if (saved && Array.isArray(saved.entries)) {
                this.history = saved.entries;
                this.historyPos = Math.min(Math.max(saved.pos | 0, 0), this.history.length);
            }
        } catch (e) {
            console.error('Saved change history is unreadable; starting a new one.', e);
        }
    }

    saveHistory() {
        writeStored(HISTORY_KEY, JSON.stringify({ entries: this.history, pos: this.historyPos }));
    }

    snapshotState() {
        return {
            workstreams: clone(this.workstreams),
            epics: clone(this.epics),
            features: clone(this.features),
            milestones: clone(this.milestones)
        };
    }

    // Lists every item that differs between a snapshot and the current state
    diffState(before) {
        const changes = [];
        ENTITY_TYPES.forEach(({ type, key }) => {
            const oldList = before[key];
            const newList = this[key];
            const oldMap = new Map(oldList.map((x, i) => [x.id, { x, i }]));
            const newMap = new Map(newList.map((x, i) => [x.id, { x, i }]));
            const ids = [...oldList.map(x => x.id), ...newList.filter(x => !oldMap.has(x.id)).map(x => x.id)];

            ids.forEach(id => {
                const o = oldMap.get(id);
                const n = newMap.get(id);
                if (o && n && JSON.stringify(o.x) === JSON.stringify(n.x)) return;
                changes.push({
                    type,
                    id,
                    before: o ? clone(o.x) : null,
                    after: n ? clone(n.x) : null,
                    beforeIndex: o ? o.i : null,
                    afterIndex: n ? n.i : null
                });
            });
        });
        return changes;
    }

    // Records what changed since `before`, saves, and offers Undo. Returns the entry (or null).
    commitChange(before, description, { toast = true } = {}) {
        const changes = this.diffState(before);
        if (!changes.length) {
            this.saveData();
            return null;
        }

        const entry = { id: this.generateId(), time: new Date().toISOString(), description, changes };

        this.history.splice(this.historyPos); // a new change discards anything undone
        this.history.push(entry);
        if (this.history.length > HISTORY_LIMIT) this.history.splice(0, this.history.length - HISTORY_LIMIT);
        this.historyPos = this.history.length;

        this.saveData();
        this.saveHistory();
        this.updateHistoryControls();
        this.renderHistoryPanel();
        this.refitAllRange();
        if (toast) this.showToast(description, 'Undo', () => this.undo());
        return entry;
    }

    // direction 'back' restores each item's "before" copy; 'forward' restores "after"
    applyChanges(changes, direction) {
        const back = direction === 'back';
        changes.forEach(c => {
            const key = TYPE_KEY[c.type];
            const target = back ? c.before : c.after;
            const index = back ? c.beforeIndex : c.afterIndex;
            const list = this[key];
            const i = list.findIndex(x => x.id === c.id);

            if (!target) {
                if (i >= 0) list.splice(i, 1);
            } else if (i >= 0) {
                // Update in place so anything holding this item keeps seeing current values
                const item = list[i];
                Object.keys(item).forEach(k => delete item[k]);
                Object.assign(item, clone(target));
            } else {
                list.splice(Math.min(index === null ? list.length : index, list.length), 0, clone(target));
            }
        });
    }

    undo() {
        if (this.dragState || this.historyPos === 0) return;
        const entry = this.history[this.historyPos - 1];
        this.applyChanges(entry.changes, 'back');
        this.historyPos--;
        this.afterHistoryMove(entry);
        this.showToast(`Undone: ${entry.description}`, 'Redo', () => this.redo());
    }

    redo() {
        if (this.dragState || this.historyPos >= this.history.length) return;
        const entry = this.history[this.historyPos];
        this.applyChanges(entry.changes, 'forward');
        this.historyPos++;
        this.afterHistoryMove(entry);
        this.showToast(`Redone: ${entry.description}`, 'Undo', () => this.undo());
    }

    afterHistoryMove(entry) {
        this.saveData();
        this.saveHistory();
        this.render();
        this.refitAllRange();
        this.updateHistoryControls();
        this.renderHistoryPanel();
        this.showEntryItem(entry, { quiet: true });
    }

    // Restores the items in one history entry to how they were before it.
    // The revert is itself a new entry, so it can be undone.
    revertEntry(index) {
        const entry = this.history[index];
        if (!entry || index >= this.historyPos) return;

        const changedSince = entry.changes.some(c =>
            JSON.stringify(this.findEntity(c.type, c.id) || null) !== JSON.stringify(c.after));
        if (changedSince && !confirm('Some of these items have changed since this entry. ' +
            'Restore them to how they were before it anyway? (You can undo this.)')) {
            return;
        }

        const before = this.snapshotState();
        this.applyChanges(entry.changes, 'back');
        this.enforceConstraints();
        this.render();
        const revert = this.commitChange(before, `Reverted: ${entry.description}`);
        if (revert) this.showEntryItem(revert, { quiet: true });
    }

    // After a revert: drop items whose Epic is gone and keep everything inside its Epic
    enforceConstraints() {
        // Epics whose workstream is gone go back to Unassigned
        const wsIds = new Set(this.workstreams.map(w => w.id));
        this.epics.forEach(e => { if (e.workstreamId && !wsIds.has(e.workstreamId)) e.workstreamId = null; });

        const epicIds = new Set(this.epics.map(e => e.id));
        this.features = this.features.filter(f => epicIds.has(f.epicId));
        this.milestones = this.milestones.filter(m => epicIds.has(m.epicId));

        this.features.forEach(f => {
            const epic = this.getEpic(f.epicId);
            if (f.startDate < epic.startDate || f.endDate > epic.endDate) this.fitFeatureInEpic(f, epic);
        });
        this.milestones.forEach(m => {
            const epic = this.getEpic(m.epicId);
            m.date = clampDate(m.date, epic.startDate, epic.endDate);
        });
    }

    resetHistory() {
        this.history = [];
        this.historyPos = 0;
        this.saveHistory();
    }

    clearHistory() {
        if (!this.history.length) return;
        if (!confirm('Clear the change history? Your roadmap stays as it is, but you won\'t be able to undo earlier changes.')) return;
        this.history = [];
        this.historyPos = 0;
        this.saveHistory();
        this.updateHistoryControls();
        this.renderHistoryPanel();
    }

    updateHistoryControls() {
        const undoBtn = $('undoBtn');
        const redoBtn = $('redoBtn');
        const canUndo = this.historyPos > 0;
        const canRedo = this.historyPos < this.history.length;
        undoBtn.disabled = !canUndo;
        redoBtn.disabled = !canRedo;
        undoBtn.title = canUndo ? `Undo: ${this.history[this.historyPos - 1].description} (Ctrl+Z)` : 'Nothing to undo';
        redoBtn.title = canRedo ? `Redo: ${this.history[this.historyPos].description} (Ctrl+Y)` : 'Nothing to redo';
    }

    // ---------- Toast (the short "what changed + Undo" message) ----------

    showToast(message, actionLabel = null, action = null) {
        $('toastMessage').textContent = message;
        const btn = $('toastAction');
        btn.hidden = !action;
        btn.textContent = actionLabel || '';
        btn.onclick = () => {
            this.hideToast();
            if (action) action();
        };

        $('toast').classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => this.hideToast(), TOAST_MS);
    }

    hideToast() {
        clearTimeout(this.toastTimer);
        $('toast').classList.remove('show');
    }

    // ---------- History panel ----------

    toggleHistoryPanel(open) {
        const panel = $('historyPanel');
        const show = open === undefined ? !panel.classList.contains('open') : open;
        panel.classList.toggle('open', show);
        $('historyBtn').classList.toggle('active', show);
        if (show) this.renderHistoryPanel();
    }

    renderHistoryPanel() {
        if (!$('historyPanel').classList.contains('open')) return;
        const list = $('historyList');
        list.innerHTML = '';

        if (!this.history.length) {
            const empty = document.createElement('div');
            empty.className = 'history-empty';
            empty.textContent = 'No changes yet. Moves, resizes, edits, and deletions will show up here.';
            list.appendChild(empty);
            return;
        }

        for (let i = this.history.length - 1; i >= 0; i--) {
            list.appendChild(this.createHistoryEntry(this.history[i], i));
        }
    }

    createHistoryEntry(entry, index) {
        const undone = index >= this.historyPos;
        const item = document.createElement('div');
        item.className = 'history-entry' + (undone ? ' undone' : '');

        const meta = document.createElement('div');
        meta.className = 'history-meta';
        meta.textContent = new Date(entry.time).toLocaleString('en-US',
            { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + (undone ? ' \u00b7 Undone' : '');
        item.appendChild(meta);

        const desc = document.createElement('div');
        desc.className = 'history-desc';
        desc.textContent = entry.description;
        item.appendChild(desc);

        const details = document.createElement('ul');
        details.className = 'history-details';
        const maxLines = 5;
        entry.changes.slice(0, maxLines).forEach(c => {
            const li = document.createElement('li');
            li.textContent = this.describeEntityChange(c, entry);
            details.appendChild(li);
        });
        if (entry.changes.length > maxLines) {
            const li = document.createElement('li');
            li.textContent = `\u2026and ${entry.changes.length - maxLines} more`;
            details.appendChild(li);
        }
        item.appendChild(details);

        const actions = document.createElement('div');
        actions.className = 'history-actions';

        const showBtn = document.createElement('button');
        showBtn.textContent = 'Show';
        showBtn.title = 'Scroll to this item on the roadmap';
        showBtn.addEventListener('click', () => this.showEntryItem(entry));
        actions.appendChild(showBtn);

        if (!undone) {
            const revertBtn = document.createElement('button');
            revertBtn.textContent = 'Revert';
            revertBtn.title = 'Put these items back the way they were before this change';
            revertBtn.addEventListener('click', () => this.revertEntry(index));
            actions.appendChild(revertBtn);
        }
        item.appendChild(actions);

        return item;
    }

    // One line per changed item, e.g. 'Feature "Cart": Dec 1 – Jan 31 → Dec 15 – Feb 14'
    // A workstream's name for history text, even if it has since been deleted
    historyWorkstreamName(id, entry) {
        if (!id) return 'Unassigned';
        const ws = this.getWorkstream(id);
        if (ws) return ws.title;
        const copy = entry && entry.changes.find(ch => ch.type === 'workstream' && ch.id === id);
        return copy ? (copy.before || copy.after).title : '(deleted workstream)';
    }

    describeEntityChange(c, entry = null) {
        const current = c.after || c.before;
        const head = `${TYPE_LABEL[c.type]} "${current.title}"`;

        if (c.type === 'workstream') {
            if (!c.before) return `${head}: created`;
            if (!c.after) return `${head}: deleted`;
            const parts = [];
            if (c.before.title !== c.after.title) parts.push(`renamed from "${c.before.title}"`);
            if (c.before.color !== c.after.color) {
                parts.push(`color ${colorName(c.before.color)} \u2192 ${colorName(c.after.color)}`);
            }
            if (c.before.order !== c.after.order) parts.push('reordered');
            return `${head}: ${parts.join('; ') || 'updated'}`;
        }

        if (!c.before) return `${head}: created (${this.entityDatesText(c.type, c.after)})`;
        if (!c.after) return `${head}: deleted (was ${this.entityDatesText(c.type, c.before)})`;

        const parts = [];
        const beforeDates = this.entityDatesText(c.type, c.before);
        const afterDates = this.entityDatesText(c.type, c.after);
        if (beforeDates !== afterDates) parts.push(`${beforeDates} \u2192 ${afterDates}`);
        if (c.before.title !== c.after.title) parts.push(`renamed from "${c.before.title}"`);
        if (c.type === 'feature' && c.before.percentComplete !== c.after.percentComplete) {
            parts.push(`${c.before.percentComplete}% \u2192 ${c.after.percentComplete}% complete`);
        }
        if ((c.type === 'epic' || c.type === 'feature') && c.before.status !== c.after.status && isStatus(c.after.status)) {
            parts.push(isStatus(c.before.status)
                ? `status ${STATUS_LABEL[c.before.status]} \u2192 ${STATUS_LABEL[c.after.status]}`
                : `status set to ${STATUS_LABEL[c.after.status]}`);
        }
        if (c.type === 'epic' && c.before.order !== c.after.order) parts.push('reordered');
        if (c.type === 'epic' && (c.before.workstreamId || null) !== (c.after.workstreamId || null)) {
            const name = id => this.historyWorkstreamName(id, entry);
            parts.push(`workstream ${name(c.before.workstreamId)} \u2192 ${name(c.after.workstreamId)}`);
        }

        if (c.type !== 'epic' && c.before.epicId !== c.after.epicId) {
            const epic = this.getEpic(c.after.epicId);
            parts.push(`moved to Epic "${epic ? epic.title : '(deleted)'}"`);
        }
        if ((c.before.description || '') !== (c.after.description || '')) parts.push('description edited');
        if (c.type === 'feature' && c.before.order !== c.after.order && c.before.epicId === c.after.epicId) {
            parts.push('reordered');
        }

        return `${head}: ${parts.join('; ') || 'updated'}`;
    }

    // Scrolls to and highlights the first item in an entry that still exists
    showEntryItem(entry, { quiet = false } = {}) {
        const change = entry.changes.find(c => this.findEntity(c.type, c.id));
        if (!change) {
            if (!quiet) alert('That item no longer exists.');
            return;
        }
        this.showEntity(change.type, change.id, { quiet });
    }

    showEntity(type, id, { quiet = false } = {}) {
        const entity = this.findEntity(type, id);
        if (!entity) return;

        // Workstreams only exist on the Workstream view
        if (type === 'workstream') {
            this.setView('workstream');
            const lane = this.findEntityElement('workstream', id);
            if (!lane) return;
            lane.scrollIntoView({ block: 'center', inline: 'nearest' });
            lane.classList.remove('flash');
            void lane.offsetWidth;
            lane.classList.add('flash');
            setTimeout(() => lane.classList.remove('flash'), 2000);
            return;
        }

        const epic = type === 'epic' ? entity : this.getEpic(entity.epicId);
        // Open a collapsed Epic so its Feature or Milestone can be shown
        if (type !== 'epic' && epic) this.expandEpic(epic.id);
        const start = this.entityStart(type, entity);
        const end = this.entityEnd(type, entity);
        if (!epic || end < this.timelineStart || start > this.timelineEnd ||
            epic.endDate < this.timelineStart || epic.startDate > this.timelineEnd) {
            if (!quiet) alert('This item is outside the selected date range. Change the Date Range to see it.');
            return;
        }

        const el = this.findEntityElement(type, id);
        if (!el) return;
        const target = type === 'milestone' ? el.querySelector('.milestone-diamond') : el;
        target.scrollIntoView({ block: 'center', inline: type === 'epic' ? 'nearest' : 'center' });
        el.classList.remove('flash');
        void el.offsetWidth; // restart the animation
        el.classList.add('flash');
        setTimeout(() => el.classList.remove('flash'), 2000);
    }

    findEntityElement(type, id) {
        const attr = {
            workstream: 'data-workstream-id', epic: 'data-epic-id', feature: 'data-feature-id', milestone: 'data-milestone-id'
        }[type];
        return document.querySelector(`[${attr}="${id}"]`);
    }

    // ---------- Rendering ----------

    render() {
        const content = $('roadmapContent');
        const ws = this.isWorkstreamView();
        // The lanes measure Epic heights while they're being built. Measuring a
        // half-built page shrinks it for a moment, which would snap the scroll
        // position to the top, so hold the old height (and scroll spot) until done.
        const container = $('timelineContainer');
        const { scrollTop, scrollLeft } = container;
        if (ws) content.style.minHeight = content.offsetHeight + 'px';
        content.innerHTML = '';
        this.updateCollapseControls();

        content.classList.toggle('ws-mode', ws);
        if (ws) {
            this.renderWorkstreams(content);
            content.style.minHeight = '';
            container.scrollTop = scrollTop;
            container.scrollLeft = scrollLeft;
            return;
        }

        const visibleEpics = this.getVisibleEpics();

        if (visibleEpics.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'empty-state';
            empty.textContent = this.epics.length === 0
                ? 'No epics yet. Use Create > Epic to add one.'
                : 'No epics fall within the selected date range.';
            content.appendChild(empty);
            return;
        }

        // Each epic is a block element, so they stack vertically in order
        visibleEpics.forEach(epic => content.appendChild(this.createEpicElement(epic)));
    }

    // ---------- Collapse / expand Epics (view only, not part of Undo/History) ----------

    isCollapsed(epicId) {
        return this.collapsedEpics.has(epicId);
    }

    toggleEpicCollapsed(epicId) {
        if (this.isCollapsed(epicId)) this.collapsedEpics.delete(epicId);
        else this.collapsedEpics.add(epicId);
        this.render();
        this.saveView();
    }

    expandEpic(epicId, { render = true } = {}) {
        if (!this.isCollapsed(epicId)) return;
        this.collapsedEpics.delete(epicId);
        if (render) this.render();
        this.saveView();
    }

    setAllCollapsed(collapsed) {
        this.collapsedEpics = collapsed ? new Set(this.epics.map(e => e.id)) : new Set();
        this.render();
        this.saveView();
    }

    updateCollapseControls() {
        const total = this.epics.length;
        const collapsed = this.epics.filter(e => this.isCollapsed(e.id)).length;
        $('collapseAll').disabled = total === 0 || collapsed === total;
        $('expandAll').disabled = collapsed === 0;
    }

    // ---------- Workstream Roadmap rendering ----------
    // One lane per workstream (in workstream order) plus a gray Unassigned lane at the bottom.
    // Inside a lane, Epics are placed by start date into the first row they fit, so
    // Epics that overlap in time split onto separate rows. Timeline priority order isn't used.

    renderWorkstreams(content) {
        const lanes = this.getSortedWorkstreams().map(ws => ({
            id: ws.id, ws, title: ws.title, colorHex: getColorHex(ws.color)
        }));
        lanes.push({ id: '', ws: null, title: 'Unassigned', colorHex: UNASSIGNED_COLOR });

        const byLane = new Map(lanes.map(lane => [lane.id, []]));
        this.getVisibleEpics().forEach(epic => {
            const laneId = this.epicWorkstream(epic) ? epic.workstreamId : '';
            byLane.get(laneId).push(epic);
        });

        // While dragging, keep every Epic in the row it started in so nothing jumps;
        // the lane is re-sorted when the drag ends
        const frozen = this.dragState && this.dragState.wsLayout;
        const layout = {};
        lanes.forEach(lane => {
            const laneEl = this.createLaneElement(lane);
            content.appendChild(laneEl);
            this.fillLane(laneEl, lane, byLane.get(lane.id), frozen, layout);
        });
        this.lastWsLayout = layout;
    }

    createLaneElement(lane) {
        const laneEl = document.createElement('div');
        laneEl.className = 'ws-lane' + (lane.ws ? '' : ' ws-unassigned');
        laneEl.dataset.workstreamId = lane.id;
        const shades = getShades(lane.colorHex);
        laneEl.style.backgroundColor = shades.lane;
        laneEl.style.setProperty('--lane-tint', shades.lane); // .ws-lane-label::after
        laneEl.style.setProperty('--lane-color', shades.name);
        if (lane.ws && this.isBeingDragged(lane.id)) laneEl.classList.add('reordering');

        // Vertical name on the left; stays in view when scrolled sideways
        const label = document.createElement('div');
        label.className = 'ws-lane-label';
        label.style.backgroundColor = shades.name;
        const text = document.createElement('span');
        text.textContent = lane.title;
        label.appendChild(text);
        if (lane.ws) {
            label.title = `${lane.title}\nDouble-click to edit. Drag up/down to reorder workstreams.`;
            label.addEventListener('mousedown', (e) => this.startDragWorkstream(e, lane.ws));
            label.addEventListener('dblclick', () => this.openEditDialog('workstream', lane.ws));
        } else {
            label.title = 'Epics not in any workstream. Drag an Epic here to unassign it.';
        }
        laneEl.appendChild(label);

        const body = document.createElement('div');
        body.className = 'ws-lane-body';
        laneEl.appendChild(body);

        // White "+" at the far right: add existing Epics (or a new one) to this workstream
        if (lane.ws) {
            const addCol = document.createElement('div');
            addCol.className = 'ws-add-col';
            const add = document.createElement('button');
            add.type = 'button';
            add.className = 'ws-add-btn';
            add.textContent = '+';
            add.title = `Add Epics to ${lane.title}`;
            add.setAttribute('aria-label', `Add Epics to ${lane.title}`);
            add.style.backgroundColor = shades.name;
            add.addEventListener('mousedown', (e) => e.stopPropagation());
            add.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleWsPicker(lane.ws, add);
            });
            addCol.appendChild(add);
            laneEl.appendChild(addCol);
        }
        return laneEl;
    }

    fillLane(laneEl, lane, epics, frozen, layout) {
        const body = laneEl.querySelector('.ws-lane-body');
        if (!epics.length) {
            const empty = document.createElement('div');
            empty.className = 'ws-empty';
            empty.textContent = lane.ws
                ? 'No Epics yet. Click + to add one, or drag an Epic here.'
                : 'Every Epic is in a workstream.';
            body.appendChild(empty);
            body.style.height = WS_LANE_MIN_HEIGHT + 'px';
            return;
        }

        // Draw the Epics first so their heights can be measured
        const placed = epics.map(epic => {
            const el = this.createEpicElement(epic, lane.colorHex);
            el.style.position = 'absolute';
            el.style.marginLeft = '0';
            el.style.left = this.dateToX(epic.startDate) + 'px';
            body.appendChild(el);
            return { epic, el, height: el.offsetHeight };
        });

        // Rows: earliest start first; ties go to whichever Epic was created first.
        // Two Epics share a row only with at least a full day between them.
        const created = new Map(this.epics.map((e, i) => [e.id, i]));
        const sorted = placed.slice().sort((a, b) =>
            (a.epic.startDate < b.epic.startDate ? -1 : a.epic.startDate > b.epic.startDate ? 1 : 0) ||
            (a.epic.endDate < b.epic.endDate ? -1 : a.epic.endDate > b.epic.endDate ? 1 : 0) ||
            created.get(a.epic.id) - created.get(b.epic.id));
        const rowEnds = [];
        sorted.forEach(p => {
            let row = frozen && frozen[p.epic.id] !== undefined ? frozen[p.epic.id] : -1;
            if (row === -1) {
                row = rowEnds.findIndex(end => daysBetween(end, p.epic.startDate) >= 2);
                if (row === -1) row = rowEnds.length;
            }
            rowEnds[row] = rowEnds[row] ? maxDate(rowEnds[row], p.epic.endDate) : p.epic.endDate;
            p.row = row;
            layout[p.epic.id] = row;
        });

        // Row heights = tallest Epic in each row
        const rowCount = rowEnds.length;
        const rowHeights = new Array(rowCount).fill(0);
        placed.forEach(p => { rowHeights[p.row] = Math.max(rowHeights[p.row], p.height); });
        const rowTops = [];
        let y = WS_LANE_PAD;
        for (let r = 0; r < rowCount; r++) {
            rowTops[r] = y;
            y += (rowHeights[r] || 0) + WS_ROW_GAP;
        }
        placed.forEach(p => { p.el.style.top = rowTops[p.row] + 'px'; });
        body.style.height = Math.max(WS_LANE_MIN_HEIGHT, y - WS_ROW_GAP + WS_LANE_PAD) + 'px';
    }

    // ---------- "+" picker: add existing Epics to a workstream ----------

    toggleWsPicker(ws, anchor) {
        const picker = $('wsPicker');
        if (picker.classList.contains('open') && picker.dataset.workstreamId === ws.id) {
            this.closeWsPicker();
            return;
        }
        picker.dataset.workstreamId = ws.id;
        $('wsPickerTitle').textContent = `Add Epics to "${ws.title}"`;

        const list = $('wsPickerList');
        list.innerHTML = '';
        const candidates = this.getSortedEpics().filter(e => e.workstreamId !== ws.id);
        if (!candidates.length) {
            const none = document.createElement('div');
            none.className = 'ws-picker-empty';
            none.textContent = this.epics.length ? 'Every Epic is already in this workstream.' : 'No Epics yet.';
            list.appendChild(none);
        }
        candidates.forEach(epic => {
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'ws-picker-item';
            const name = document.createElement('span');
            name.className = 'ws-picker-name';
            name.textContent = epic.title;
            const where = document.createElement('span');
            where.className = 'ws-picker-where';
            where.textContent = `${this.workstreamName(this.epicWorkstream(epic) ? epic.workstreamId : null)} \u00b7 ${dateRangeText(epic.startDate, epic.endDate)}`;
            item.appendChild(name);
            item.appendChild(where);
            item.addEventListener('click', () => {
                this.closeWsPicker();
                this.assignEpicToWorkstream(epic, ws.id);
            });
            list.appendChild(item);
        });

        $('wsPickerNew').onclick = () => {
            this.closeWsPicker();
            this.openCreateDialog('epic', { workstreamId: ws.id });
        };

        // Open beside the "+" (flipping above it if there's no room below)
        picker.classList.add('open');
        const r = anchor.getBoundingClientRect();
        const pw = picker.offsetWidth;
        const ph = picker.offsetHeight;
        const left = Math.max(8, Math.min(r.right - pw, window.innerWidth - pw - 8));
        const below = r.bottom + 6;
        picker.style.left = left + 'px';
        picker.style.top = (below + ph > window.innerHeight - 8 ? Math.max(8, r.top - ph - 6) : below) + 'px';
    }

    closeWsPicker() {
        const picker = $('wsPicker');
        if (picker) picker.classList.remove('open');
    }

    assignEpicToWorkstream(epic, workstreamId) {
        const before = this.snapshotState();
        epic.workstreamId = workstreamId || null;
        this.render();
        this.commitChange(before, workstreamId
            ? `Added Epic "${epic.title}" to workstream "${this.workstreamName(workstreamId)}"`
            : `Moved Epic "${epic.title}" to Unassigned`);
    }

    // Epics overlapping the selected date range, top to bottom
    getVisibleEpics() {
        return this.getSortedEpics().filter(epic =>
            epic.endDate >= this.timelineStart && epic.startDate <= this.timelineEnd);
    }

    isBeingDragged(id) {
        return this.dragState && this.dragState.moved && this.dragState.entity.id === id;
    }

    // Drawn in its workstream's color (gray if Unassigned) in both views.
    // Features and Milestones inside follow the same color.
    createEpicElement(epic, colorHex = this.epicColorHex(epic)) {
        const container = document.createElement('div');
        container.className = 'epic-container';
        const status = isStatus(epic.status) ? epic.status : 'not_started';
        if (status === 'delayed') container.classList.add('delayed');
        if (status === 'not_started') container.classList.add('not-started');
        if (this.isBeingDragged(epic.id)) {
            container.classList.add('dragging');
            if (this.dragState.axis === 'y') container.classList.add('reordering');
        }
        container.dataset.epicId = epic.id;
        // Light tint for the box. Two shades of the workstream color:
        //   medium - Not Started border, and the unfinished part of In Progress / Delayed title bars
        //   fill   - the finished part of the progress bar; the border of In Progress, Delayed and
        //            Completed Epics; a Completed Epic's whole title bar; Not Started title text
        const shades = getShades(colorHex);
        // Delayed: the red replaces the border itself
        container.style.borderColor = status === 'delayed' ? DELAY_COLOR
            : status === 'not_started' ? shades.notStarted : shades.done;
        container.style.backgroundColor = shades.box;
        container.style.marginLeft = this.dateToX(epic.startDate) + 'px';
        container.style.width = this.spanWidth(epic.startDate, epic.endDate) + 'px';

        const epicFeatures = this.getEpicFeatures(epic.id);
        const epicProgress = epicFeatures.length > 0
            ? Math.round(epicFeatures.reduce((sum, f) => sum + (Number(f.percentComplete) || 0), 0) / epicFeatures.length)
            : 0;

        // Header (drag handle for the whole epic)
        const header = document.createElement('div');
        header.className = 'epic-header';
        // Not Started = background-colored title bar with colored text (an "outlined", empty look).
        // In Progress / Delayed = softer shade with the progress fill over the part that's done.
        // Completed = the fill color all the way across (matching its border).
        if (status === 'completed') {
            header.style.backgroundColor = shades.done;
        } else if (status === 'not_started') {
            header.style.backgroundColor = 'var(--surface)';
            header.style.color = shades.notStartedText;
            header.classList.add('outlined');
        } else {
            header.style.backgroundColor = shades.rest;
            header.classList.add('light');
        }
        // Tooltip: title/dates/status, then anything hidden from the bar (added below), then drag tips
        const tooltipTop = `${epic.title} (${dateRangeText(epic.startDate, epic.endDate)}) \u00b7 ${STATUS_LABEL[status]}`;
        const tooltipTips = this.isWorkstreamView()
            ? 'Drag left/right to change dates, up/down to move to another workstream'
            : 'Drag left/right to change dates, up/down to reorder';

        const collapsed = this.isCollapsed(epic.id);
        if (collapsed) container.classList.add('collapsed');

        // The title bar shows overall progress as a stronger fill (collapsed or expanded)
        const fill = document.createElement('div');
        fill.className = 'epic-header-progress';
        fill.style.width = epicProgress + '%';
        fill.style.backgroundColor = shades.done;
        header.appendChild(fill);

        // ▾ / ▸ button to show or hide the Features
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'epic-toggle';
        toggle.textContent = collapsed ? '\u25B6' : '\u25BC'; // ▶ collapsed, ▼ expanded
        toggle.title = collapsed ? 'Expand (show Features)' : 'Collapse (hide Features)';
        toggle.setAttribute('aria-expanded', String(!collapsed));
        toggle.setAttribute('aria-label', `${collapsed ? 'Expand' : 'Collapse'} ${epic.title}`);
        toggle.addEventListener('mousedown', (e) => e.stopPropagation()); // not a drag
        toggle.addEventListener('dblclick', (e) => e.stopPropagation()); // not an edit
        toggle.addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggleEpicCollapsed(epic.id);
        });
        header.appendChild(toggle);

        const titleSpan = document.createElement('span');
        titleSpan.className = 'epic-title';
        titleSpan.textContent = epic.title;
        header.appendChild(titleSpan);

        if (status === 'delayed') header.appendChild(this.createDelayTag());

        // The title gets priority over the extras on the right: the Feature count shows only
        // if the whole title fits with it, and the percent only if the whole title fits with
        // that (the progress fill still shows it). Hidden details move to the hover tooltip.
        const countText = epicFeatures.length ? plural(epicFeatures.length, 'Feature') : 'No Features';
        const progressText = `${epicProgress}%`;
        const fit = this.fitEpicHeader(epic, status, collapsed ? countText : null, progressText);
        if (fit.compact) header.classList.add('compact');
        const hidden = [];
        if (collapsed && fit.showCount) {
            const count = document.createElement('span');
            count.className = 'epic-count';
            count.textContent = countText;
            header.appendChild(count);
        } else if (collapsed) {
            hidden.push(countText);
        }

        if (fit.showProgress) {
            const progressSpan = document.createElement('span');
            progressSpan.className = 'epic-progress';
            progressSpan.textContent = progressText;
            header.appendChild(progressSpan);
        } else {
            hidden.push(`${progressText} complete`);
        }
        header.title = [tooltipTop, hidden.join(' \u00b7 '), tooltipTips].filter(Boolean).join('\n');

        header.addEventListener('mousedown', (e) => this.startDragEpic(e, epic));
        header.addEventListener('dblclick', () => this.openEditDialog('epic', epic));
        container.appendChild(header);

        // Edge handles for changing the epic's start/end dates
        const leftHandle = document.createElement('div');
        leftHandle.className = 'resize-handle resize-handle-left';
        leftHandle.title = 'Drag to change start date';
        leftHandle.addEventListener('mousedown', (e) => this.startResizeEpic(e, epic, 'left'));
        container.appendChild(leftHandle);

        const rightHandle = document.createElement('div');
        rightHandle.className = 'resize-handle resize-handle-right';
        rightHandle.title = 'Drag to change end date';
        rightHandle.addEventListener('mousedown', (e) => this.startResizeEpic(e, epic, 'right'));
        container.appendChild(rightHandle);

        // Collapsed: just the title bar (Features and Milestones are hidden)
        if (collapsed) return container;

        // Body: milestones along the top, then one row per feature
        const body = document.createElement('div');
        body.className = 'epic-body';
        this.renderMilestones(epic, body, colorHex);
        epicFeatures.forEach(feature => body.appendChild(this.createFeatureRow(feature, epic, colorHex)));
        container.appendChild(body);

        return container;
    }

    // Pixel width of a label in the given font (matches styles.css)
    // Decides which extras fit beside the title in an Epic's title bar.
    // Sizes match .epic-header / .epic-toggle in styles.css.
    fitEpicHeader(epic, status, countText, progressText) {
        const BORDERS = 4, PADDING = 28, TOGGLE = 16, GAP = 8;
        const inner = this.spanWidth(epic.startDate, epic.endDate) - BORDERS - PADDING;
        const titleWidth = Math.ceil(this.measureText(epic.title, EPIC_TITLE_FONT));
        const delayWidth = status === 'delayed' ? this.delayTagWidth() - 4 + GAP : 0;
        const extraWidth = text => Math.ceil(this.measureText(text, EPIC_EXTRA_FONT)) + GAP;
        const progressWidth = extraWidth(progressText);

        // Room for the title once the toggle and Delayed tag are placed
        const titleRoom = inner - TOGGLE - GAP - delayWidth - 2; // 2px slack for rounding
        const showProgress = titleWidth + progressWidth <= titleRoom;
        const showCount = showProgress && !!countText && titleWidth + progressWidth + extraWidth(countText) <= titleRoom;
        // When even the title alone is cut off, trim the side padding (.epic-header.compact) for a bit more room
        return { showCount, showProgress, compact: titleWidth > titleRoom };
    }

    measureText(text, font) {
        if (!this.measureCtx) this.measureCtx = document.createElement('canvas').getContext('2d');
        this.measureCtx.font = `${font} ${getComputedStyle(document.body).fontFamily}`;
        return this.measureCtx.measureText(text).width;
    }

    // Diamonds across the top of the Epic. Labels sit beside the diamond; milestones
    // whose labels would overlap are placed on extra lanes below.
    renderMilestones(epic, body, colorHex = this.epicColorHex(epic)) {
        const milestones = this.getEpicMilestones(epic.id)
            .slice()
            .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
        if (!milestones.length) return;

        const labelColor = getShades(colorHex).text;
        const epicX = this.dateToX(epic.startDate);
        const epicWidth = this.spanWidth(epic.startDate, epic.endDate);
        const edgePadding = 8;
        const labelGap = 10;    // diamond center to label
        const bodyPaddingTop = 12;

        const strip = document.createElement('div');
        strip.className = 'milestone-strip';
        const laneEnds = [];
        const guides = [];

        milestones.forEach(m => {
            const x = this.dateToX(m.date) - epicX + this.pixelsPerDay / 2;
            const textWidth = Math.ceil(this.measureText(m.title, MILESTONE_LABEL_FONT)) + 1;
            const spaceRight = epicWidth - (x + labelGap) - edgePadding;
            const spaceLeft = x - labelGap - edgePadding;
            const labelOnLeft = textWidth > spaceRight && spaceLeft > spaceRight;
            const labelWidth = Math.max(0, Math.min(textWidth, labelOnLeft ? spaceLeft : spaceRight));
            const extentStart = labelOnLeft ? x - labelGap - labelWidth : x - 7;
            const extentEnd = labelOnLeft ? x + 7 : x + labelGap + labelWidth;

            let lane = laneEnds.findIndex(end => end + 10 <= extentStart);
            if (lane === -1) {
                lane = laneEnds.length;
                laneEnds.push(extentEnd);
            } else {
                laneEnds[lane] = extentEnd;
            }

            const tooltip = `Milestone: ${m.title} (${displayDate(m.date)})`;
            const marker = document.createElement('div');
            marker.className = 'milestone';
            if (this.isBeingDragged(m.id)) marker.classList.add('dragging');
            marker.dataset.milestoneId = m.id;
            marker.style.left = x + 'px';
            marker.style.top = (lane * MILESTONE_LANE_HEIGHT) + 'px';

            const diamond = document.createElement('div');
            diamond.className = 'milestone-diamond';
            diamond.style.backgroundColor = labelColor;
            diamond.title = tooltip;
            marker.appendChild(diamond);

            const label = document.createElement('div');
            label.className = 'milestone-label';
            label.textContent = m.title;
            label.title = tooltip;
            label.style.color = labelColor;
            label.style.maxWidth = labelWidth + 'px';
            if (labelOnLeft) {
                label.style.right = labelGap + 'px';
                label.style.textAlign = 'right';
            } else {
                label.style.left = labelGap + 'px';
            }
            marker.appendChild(label);

            marker.addEventListener('mousedown', (e) => this.startDragMilestone(e, m, epic));
            marker.addEventListener('dblclick', (e) => {
                e.stopPropagation();
                this.openEditDialog('milestone', m);
            });
            strip.appendChild(marker);

            // Faint dotted line from the diamond down through this Epic only
            const guide = document.createElement('div');
            guide.className = 'milestone-guide';
            guide.style.left = x + 'px';
            guide.style.top = (bodyPaddingTop + lane * MILESTONE_LANE_HEIGHT + 17) + 'px';
            guide.style.borderLeftColor = hexToRgba(colorHex, 0.55);
            guides.push(guide);
        });

        strip.style.height = (laneEnds.length * MILESTONE_LANE_HEIGHT) + 'px';
        guides.forEach(g => body.appendChild(g)); // drawn behind the feature bars
        body.appendChild(strip);
    }

    // One Feature row: the title sits above the bar so long names stay readable
    // White "Delayed" badge with red text; the shape and wording mark it as a status,
    // never a workstream color
    createDelayTag() {
        const tag = document.createElement('span');
        tag.className = 'delay-tag';
        tag.textContent = DELAY_TAG_TEXT;
        return tag;
    }

    delayTagWidth() {
        // text + padding (12) + border (2) + gap before it (4); matches .delay-tag in styles.css
        return Math.ceil(this.measureText(DELAY_TAG_TEXT, DELAY_TAG_FONT)) + 18;
    }

    createFeatureRow(feature, epic, colorHex = this.epicColorHex(epic)) {
        const dragging = this.isBeingDragged(feature.id);
        const status = isStatus(feature.status) ? feature.status : 'not_started';
        const delayed = status === 'delayed';
        const tooltip = `${feature.title} (${dateRangeText(feature.startDate, feature.endDate)}) - ` +
            `${feature.percentComplete}% \u00b7 ${STATUS_LABEL[status]}\n` +
            'Drag left/right to change dates, up/down to reorder';

        // Positions are relative to the Epic's left edge
        const offset = this.dateToX(feature.startDate) - this.dateToX(epic.startDate);
        const width = this.spanWidth(feature.startDate, feature.endDate);
        const epicWidth = this.spanWidth(epic.startDate, epic.endDate);

        const row = document.createElement('div');
        row.className = 'feature-row';
        row.dataset.rowFeatureId = feature.id;
        if (dragging && this.dragState.axis === 'y') row.classList.add('reordering');

        // Title: starts at the bar's left edge and may run past the bar's end.
        // If there's little room before the Epic's right edge, it ends at the
        // bar's right edge instead and extends to the left.
        const shades = getShades(colorHex);
        const label = document.createElement('div');
        label.className = 'feature-label';
        if (dragging) label.classList.add('dragging');
        label.appendChild(document.createTextNode(feature.title));
        if (delayed) label.appendChild(this.createDelayTag()); // tag sits just after the title
        label.title = tooltip;
        label.style.color = shades.text;

        const edgePadding = 8;
        const labelLeft = Math.max(offset, edgePadding);
        const labelRight = Math.max(epicWidth - offset - width, edgePadding);
        const spaceRight = epicWidth - labelLeft - edgePadding;
        const spaceLeft = epicWidth - labelRight - edgePadding;
        const textWidth = this.measureText(feature.title, FEATURE_LABEL_FONT) + (delayed ? this.delayTagWidth() : 0);
        if (textWidth <= spaceRight || spaceRight >= spaceLeft) {
            label.style.left = labelLeft + 'px';
            label.style.maxWidth = Math.max(spaceRight, 0) + 'px';
        } else {
            label.style.right = labelRight + 'px';
            label.style.maxWidth = Math.max(spaceLeft, 0) + 'px';
            label.style.textAlign = 'right';
        }
        row.appendChild(label);

        // Bar: length = duration, darker fill = percent complete
        const bar = document.createElement('div');
        bar.className = 'feature-bar';
        if (dragging) bar.classList.add('dragging');
        if (delayed) bar.classList.add('delayed');
        bar.dataset.featureId = feature.id;
        bar.title = tooltip;
        // Features always take their Epic's (workstream's) color: a soft shade for the work remaining,
        // a stronger one for the completed part, and a thin outline in that shade
        bar.style.setProperty('--bar-color', shades.barDone);
        bar.style.backgroundColor = shades.barRest;
        bar.style.left = offset + 'px';
        bar.style.width = width + 'px';

        const progress = document.createElement('div');
        progress.className = 'feature-progress';
        progress.style.width = feature.percentComplete + '%';
        progress.style.backgroundColor = shades.barDone;
        bar.appendChild(progress);

        // Edge handles to change start/end. Very short bars only get the end handle.
        const sides = width >= 24 ? ['left', 'right'] : ['right'];
        sides.forEach(side => {
            const handle = document.createElement('div');
            handle.className = `feature-resize feature-resize-${side}`;
            handle.title = side === 'left' ? 'Drag to change start date' : 'Drag to change end date';
            handle.addEventListener('mousedown', (e) => this.startResizeFeature(e, feature, epic, side));
            bar.appendChild(handle);
        });
        row.appendChild(bar);

        // The title and the bar both drag and double-click like the Feature itself
        [label, bar].forEach(el => {
            el.addEventListener('mousedown', (e) => this.startDragFeature(e, feature, epic));
            el.addEventListener('dblclick', (e) => {
                e.stopPropagation();
                this.openEditDialog('feature', feature);
            });
        });

        return row;
    }

    // ---------- Drag & drop ----------
    // Every drag records the original dates at mousedown and applies the total
    // day offset to those originals, so movement never compounds.

    beginDrag(e, type, entity, extra = {}) {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();

        this.dragState = {
            type,
            entity,
            startX: e.clientX,
            startY: e.clientY,
            axis: 'x',
            moved: false,
            lastDelta: null,
            origStart: entity.startDate !== undefined ? entity.startDate : entity.date,
            origEnd: entity.endDate !== undefined ? entity.endDate : entity.date,
            snapshot: this.snapshotState(), // for the change history
            tooltip: '',
            view: this.currentView,
            // Workstream view: keep each Epic in its current row until the drag ends
            wsLayout: this.isWorkstreamView() ? { ...this.lastWsLayout } : null,
            ...extra
        };
        this.closeWsPicker();
    }

    // Workstream view: drag a lane's name up/down to reorder workstreams
    startDragWorkstream(e, ws) {
        const lane = e.currentTarget.closest('.ws-lane');
        this.beginDrag(e, 'workstream', ws, {
            grabOffsetTop: e.clientY - lane.getBoundingClientRect().top,
            origPosition: this.getSortedWorkstreams().indexOf(ws)
        });
    }

    startDragEpic(e, epic) {
        this.beginDrag(e, 'epic', epic, {
            featureSnapshots: this.getEpicFeatures(epic.id).map(f => ({
                feature: f,
                start: f.startDate,
                end: f.endDate
            })),
            milestoneSnapshots: this.getEpicMilestones(epic.id).map(m => ({ milestone: m, date: m.date })),
            // For reordering: where in the Epic box it was grabbed, and its starting position
            grabOffsetTop: e.clientY - e.currentTarget.closest('.epic-container').getBoundingClientRect().top,
            origPosition: this.getSortedEpics().indexOf(epic)
        });
    }

    startResizeEpic(e, epic, side) {
        this.beginDrag(e, 'epic-resize', epic, { side });
    }

    startDragFeature(e, feature, epic) {
        // How far below its row's middle the Feature was grabbed, so reordering tracks
        // the row itself rather than the pointer (the bar sits in the lower half of the row)
        const row = e.currentTarget.closest('.feature-row');
        const rect = row ? row.getBoundingClientRect() : null;
        this.beginDrag(e, 'feature', feature, {
            epic,
            origPosition: this.getEpicFeatures(epic.id).indexOf(feature),
            grabOffsetY: rect ? e.clientY - (rect.top + rect.height / 2) : 0
        });
    }

    startResizeFeature(e, feature, epic, side) {
        this.beginDrag(e, 'feature-resize', feature, { epic, side });
    }

    startDragMilestone(e, milestone, epic) {
        this.beginDrag(e, 'milestone', milestone, { epic });
    }

    handleMouseMove(e) {
        const ds = this.dragState;
        if (!ds) return;

        const deltaX = e.clientX - ds.startX;
        const deltaY = e.clientY - ds.startY;

        ds.lastX = e.clientX;
        ds.lastY = e.clientY;

        // Small movements are treated as clicks so double-click still works.
        // For an Epic or Feature, the first movement decides the direction for the whole drag:
        // sideways changes dates, up/down reorders. That way reordering can't shift dates.
        if (!ds.moved) {
            const verticalOnly = ds.type === 'workstream'; // lanes only move up/down
            const canReorder = ds.type === 'feature' || ds.type === 'epic' || verticalOnly;
            const distance = canReorder ? Math.max(Math.abs(deltaX), Math.abs(deltaY)) : Math.abs(deltaX);
            if (distance < DRAG_THRESHOLD_PX) return;
            ds.moved = true;
            ds.axis = verticalOnly || (canReorder && Math.abs(deltaY) > Math.abs(deltaX)) ? 'y' : 'x';
            document.body.classList.add('is-dragging');
            if (ds.axis === 'y') document.body.classList.add('is-reordering');
            this.hideToast();
            if (this.isLaneMove(ds)) {
                // Workstream view: the Epic follows the pointer and the lane under it is highlighted
                ds.element = this.findEntityElement('epic', ds.entity.id);
                ds.element.classList.add('ws-moving');
                ds.startScrollTop = $('timelineContainer').scrollTop;
                ds.targetLane = ds.entity.workstreamId && this.getWorkstream(ds.entity.workstreamId) ? ds.entity.workstreamId : '';
            } else if (ds.axis === 'y') {
                this.render(); // show the row as picked up
            }
        }

        if (ds.axis === 'y') {
            this.applyReorder();
            this.startAutoScroll();
            return;
        }

        const deltaDays = Math.round(deltaX / this.pixelsPerDay);
        if (deltaDays !== ds.lastDelta) {
            ds.lastDelta = deltaDays;
            const handlers = {
                'epic': () => this.dragEpic(deltaDays),
                'epic-resize': () => this.resizeEpic(deltaDays),
                'feature': () => this.dragFeature(deltaDays),
                'feature-resize': () => this.resizeFeature(deltaDays),
                'milestone': () => this.dragMilestone(deltaDays)
            };
            ds.tooltip = handlers[ds.type]();
            this.render();
        }

        this.updateDragTooltip(e.clientX, e.clientY, ds.tooltip);
    }

    updateDragTooltip(x, y, text) {
        const tip = $('dragTooltip');
        if (!text) {
            tip.style.display = 'none';
            return;
        }
        tip.textContent = text;
        tip.style.display = 'block';
        // Keep it on screen near the pointer
        const width = tip.offsetWidth;
        const left = Math.min(x + 16, window.innerWidth - width - 8);
        tip.style.left = Math.max(8, left) + 'px';
        tip.style.top = (y + 20) + 'px';
    }

    // Each drag step below updates the item and returns the tooltip text.

    // Moves the epic and shifts every feature and milestone by the same number of days
    dragEpic(deltaDays) {
        const ds = this.dragState;
        ds.entity.startDate = addDays(ds.origStart, deltaDays);
        ds.entity.endDate = addDays(ds.origEnd, deltaDays);

        ds.featureSnapshots.forEach(snap => {
            snap.feature.startDate = addDays(snap.start, deltaDays);
            snap.feature.endDate = addDays(snap.end, deltaDays);
        });
        ds.milestoneSnapshots.forEach(snap => {
            snap.milestone.date = addDays(snap.date, deltaDays);
        });

        const carried = this.carriedItemsText(ds);
        return `${dateRangeText(ds.entity.startDate, ds.entity.endDate)} (${signedDays(deltaDays)})` +
            (carried ? ` \u00b7 with ${carried}` : '');
    }

    carriedItemsText(ds) {
        const parts = [];
        if (ds.featureSnapshots.length) parts.push(plural(ds.featureSnapshots.length, 'Feature'));
        if (ds.milestoneSnapshots.length) parts.push(plural(ds.milestoneSnapshots.length, 'Milestone'));
        return parts.join(', ');
    }

    // Changes one edge of the epic; stops at the outermost feature/milestone on that side
    resizeEpic(deltaDays) {
        const ds = this.dragState;
        const epic = ds.entity;
        const content = this.epicContentRange(epic.id);

        if (ds.side === 'left') {
            const requested = addDays(ds.origStart, deltaDays);
            const limit = content ? content.start : epic.endDate;
            epic.startDate = minDate(requested, limit);
            const stopped = epic.startDate !== requested;
            return `Start: ${displayDate(epic.startDate)} (${signedDays(daysBetween(ds.origStart, epic.startDate))})` +
                (stopped ? (content ? ' \u00b7 stopped by its first item' : ' \u00b7 can\'t pass the end date') : '');
        }

        const requested = addDays(ds.origEnd, deltaDays);
        const limit = content ? content.end : epic.startDate;
        epic.endDate = maxDate(requested, limit);
        const stopped = epic.endDate !== requested;
        return `End: ${displayDate(epic.endDate)} (${signedDays(daysBetween(ds.origEnd, epic.endDate))})` +
            (stopped ? (content ? ' \u00b7 stopped by its last item' : ' \u00b7 can\'t pass the start date') : '');
    }

    // Moves a feature, keeping its length and stopping at the epic's edges
    dragFeature(deltaDays) {
        const ds = this.dragState;
        const epic = ds.epic;
        const duration = daysBetween(ds.origStart, ds.origEnd);

        const requested = addDays(ds.origStart, deltaDays);
        let newStart = minDate(requested, addDays(epic.endDate, -duration));
        newStart = maxDate(newStart, epic.startDate);

        ds.entity.startDate = newStart;
        ds.entity.endDate = addDays(newStart, duration);

        return `${dateRangeText(ds.entity.startDate, ds.entity.endDate)} (${signedDays(daysBetween(ds.origStart, newStart))})` +
            (newStart !== requested ? ' \u00b7 limited by Epic dates' : '');
    }

    // Up/down drag of an Epic on the Workstream view = move it to another workstream
    isLaneMove(ds) {
        return ds.type === 'epic' && ds.axis === 'y' && ds.view === 'workstream';
    }

    applyReorder() {
        const ds = this.dragState;
        if (this.isLaneMove(ds)) ds.tooltip = this.moveEpicAcrossLanes(ds.lastY);
        else if (ds.type === 'workstream') ds.tooltip = this.reorderWorkstream(ds.lastY);
        else if (ds.type === 'epic') ds.tooltip = this.reorderEpic(ds.lastY);
        else ds.tooltip = this.reorderFeature(ds.lastY);
        this.updateDragTooltip(ds.lastX, ds.lastY, ds.tooltip);
    }

    // The Epic follows the pointer; the lane under the pointer is the drop target.
    // Nothing changes until the drop.
    moveEpicAcrossLanes(pointerY) {
        const ds = this.dragState;
        const scrolled = $('timelineContainer').scrollTop - ds.startScrollTop;
        if (ds.element) ds.element.style.transform = `translateY(${pointerY - ds.startY + scrolled}px)`;

        const lanes = [...document.querySelectorAll('.ws-lane')];
        let target = lanes[lanes.length - 1];
        for (const lane of lanes) {
            if (pointerY < lane.getBoundingClientRect().bottom) {
                target = lane;
                break;
            }
        }
        lanes.forEach(lane => lane.classList.toggle('drop-target', lane === target));
        ds.targetLane = target.dataset.workstreamId;

        const current = this.epicWorkstream(ds.entity) ? ds.entity.workstreamId : '';
        return ds.targetLane === current
            ? `Stays in ${this.workstreamName(current)}`
            : `Move to ${this.workstreamName(ds.targetLane)}`;
    }

    // Lane order: snaps the dragged lane to the nearest slot among the workstreams
    // (Unassigned always stays at the bottom)
    reorderWorkstream(pointerY) {
        const ds = this.dragState;
        const sorted = this.getSortedWorkstreams();
        const others = sorted.filter(w => w !== ds.entity);
        const label = () => {
            const now = this.getSortedWorkstreams().indexOf(ds.entity);
            return `Position ${now + 1} of ${sorted.length}` +
                (now === ds.origPosition ? ' (unchanged)' : ` (was ${ds.origPosition + 1})`);
        };
        if (!others.length) return 'Only workstream';

        const content = $('roadmapContent');
        const listTop = content.getBoundingClientRect().top + parseFloat(getComputedStyle(content).paddingTop);
        const slots = [0];
        others.forEach(ws => {
            const el = this.findEntityElement('workstream', ws.id);
            const height = el ? el.getBoundingClientRect().height + parseFloat(getComputedStyle(el).marginBottom) : 0;
            slots.push(slots[slots.length - 1] + height);
        });
        const heldTop = pointerY - ds.grabOffsetTop - listTop;
        let target = 0;
        slots.forEach((y, k) => {
            if (Math.abs(heldTop - y) < Math.abs(heldTop - slots[target])) target = k;
        });

        if (target !== sorted.indexOf(ds.entity)) {
            others.splice(target, 0, ds.entity);
            others.forEach((w, i) => { w.order = i; });
            this.render();
        }
        return label();
    }

    // While reordering, holding the pointer near the top or bottom edge scrolls the roadmap
    startAutoScroll() {
        if (this.autoScrollTimer) return;
        const step = () => {
            const ds = this.dragState;
            if (!ds || ds.axis !== 'y') {
                this.stopAutoScroll();
                return;
            }
            const container = $('timelineContainer');
            const rect = container.getBoundingClientRect();
            const top = Math.max(rect.top, $('timelineHeader').getBoundingClientRect().bottom); // below the sticky date bar
            const edge = 50;
            let dy = 0;
            if (ds.lastY < top + edge) dy = -Math.min(20, Math.ceil((top + edge - ds.lastY) / 4));
            else if (ds.lastY > rect.bottom - edge) dy = Math.min(20, Math.ceil((ds.lastY - (rect.bottom - edge)) / 4));

            if (dy) {
                const before = container.scrollTop;
                container.scrollTop += dy;
                if (container.scrollTop !== before) this.applyReorder();
            }
        };
        this.autoScrollTimer = setInterval(step, 16); // ~60 times a second
    }

    stopAutoScroll() {
        clearInterval(this.autoScrollTimer);
        this.autoScrollTimer = null;
    }

    // Moves the dragged Epic up/down among the Epics on screen.
    // Epics differ in height, so it snaps to whichever slot is nearest to where
    // the Epic is being held. Epics hidden by the date range keep their place.
    reorderEpic(pointerY) {
        const ds = this.dragState;
        const sorted = this.getSortedEpics();
        const total = sorted.length;
        const visible = this.getVisibleEpics();
        const others = visible.filter(e => e !== ds.entity);
        const label = () => {
            const now = this.getSortedEpics().indexOf(ds.entity);
            return `Position ${now + 1} of ${total}` +
                (now === ds.origPosition ? ' (unchanged)' : ` (was ${ds.origPosition + 1})`);
        };
        if (!others.length) return total < 2 ? 'Only Epic on the roadmap' : label();

        // Slot k = where the Epic's top would sit if placed before others[k]
        const content = $('roadmapContent');
        const listTop = content.getBoundingClientRect().top + parseFloat(getComputedStyle(content).paddingTop);
        const slots = [0];
        others.forEach(epic => {
            const el = this.findEntityElement('epic', epic.id);
            const height = el ? el.getBoundingClientRect().height + parseFloat(getComputedStyle(el).marginBottom) : 0;
            slots.push(slots[slots.length - 1] + height);
        });
        const heldTop = pointerY - ds.grabOffsetTop - listTop;
        let target = 0;
        slots.forEach((y, k) => {
            if (Math.abs(heldTop - y) < Math.abs(heldTop - slots[target])) target = k;
        });

        if (target !== visible.indexOf(ds.entity)) {
            const rest = sorted.filter(e => e !== ds.entity);
            const insertAt = target < others.length
                ? rest.indexOf(others[target])                 // just above that Epic
                : rest.indexOf(others[others.length - 1]) + 1; // just below the last one on screen
            rest.splice(insertAt, 0, ds.entity);
            rest.forEach((e, i) => { e.order = i; });
            this.render();
        }

        return label();
    }

    // Moves the dragged Feature up/down among its Epic's Features (never into another Epic).
    // The new position is however many other rows have their middle above the dragged row's middle.
    reorderFeature(pointerY) {
        const ds = this.dragState;
        const clientY = pointerY - ds.grabOffsetY;
        const siblings = this.getEpicFeatures(ds.epic.id);
        const total = siblings.length;
        if (total < 2) return 'Only Feature in this Epic';

        const epicEl = this.findEntityElement('epic', ds.epic.id);
        if (!epicEl) return ds.tooltip;
        const otherRows = [...epicEl.querySelectorAll('.feature-row')]
            .filter(row => row.dataset.rowFeatureId !== ds.entity.id);
        const target = otherRows.filter(row => {
            const r = row.getBoundingClientRect();
            return r.top + r.height / 2 < clientY;
        }).length;

        const current = siblings.indexOf(ds.entity);
        if (target !== current) {
            siblings.splice(current, 1);
            siblings.splice(target, 0, ds.entity);
            siblings.forEach((f, i) => { f.order = i; });
            this.render();
        }

        return `Position ${target + 1} of ${total}` +
            (target === ds.origPosition ? ' (unchanged)' : ` (was ${ds.origPosition + 1})`);
    }

    // Changes one end of a feature: stays inside the epic and at least 1 day long
    resizeFeature(deltaDays) {
        const ds = this.dragState;
        const epic = ds.epic;
        const f = ds.entity;
        let note = '';

        if (ds.side === 'left') {
            const requested = addDays(ds.origStart, deltaDays);
            f.startDate = clampDate(requested, epic.startDate, ds.origEnd);
            if (f.startDate !== requested) note = requested < epic.startDate ? ' \u00b7 limited by Epic dates' : ' \u00b7 minimum 1 day';
        } else {
            const requested = addDays(ds.origEnd, deltaDays);
            f.endDate = clampDate(requested, ds.origStart, epic.endDate);
            if (f.endDate !== requested) note = requested > epic.endDate ? ' \u00b7 limited by Epic dates' : ' \u00b7 minimum 1 day';
        }

        const length = plural(daysBetween(f.startDate, f.endDate) + 1, 'day');
        const edge = ds.side === 'left'
            ? `Start: ${displayDate(f.startDate)} (${signedDays(daysBetween(ds.origStart, f.startDate))})`
            : `End: ${displayDate(f.endDate)} (${signedDays(daysBetween(ds.origEnd, f.endDate))})`;
        return `${edge} \u00b7 ${length} long${note}`;
    }

    // Moves a milestone within its epic
    dragMilestone(deltaDays) {
        const ds = this.dragState;
        const epic = ds.epic;
        const requested = addDays(ds.origStart, deltaDays);
        ds.entity.date = clampDate(requested, epic.startDate, epic.endDate);
        return `${displayDate(ds.entity.date)} (${signedDays(daysBetween(ds.origStart, ds.entity.date))})` +
            (ds.entity.date !== requested ? ' \u00b7 limited by Epic dates' : '');
    }

    // Plain-English summary of a finished drag for the toast and history
    describeDrag(ds) {
        const e = ds.entity;
        const name = `"${e.title}"`;
        switch (ds.type) {
            case 'workstream': {
                const now = this.getSortedWorkstreams().indexOf(e);
                return `Reordered Workstream ${name}: position ${ds.origPosition + 1} \u2192 ${now + 1}`;
            }
            case 'epic': {
                if (this.isLaneMove(ds)) {
                    return e.workstreamId
                        ? `Moved Epic ${name} to workstream "${this.workstreamName(e.workstreamId)}"`
                        : `Moved Epic ${name} to Unassigned`;
                }
                if (ds.axis === 'y') {
                    const now = this.getSortedEpics().indexOf(e);
                    return `Reordered Epic ${name}: position ${ds.origPosition + 1} \u2192 ${now + 1}`;
                }
                const carried = this.carriedItemsText(ds);
                return `Moved Epic ${name} ${signedDays(daysBetween(ds.origStart, e.startDate))}` +
                    (carried ? ` with ${carried}` : '');
            }
            case 'epic-resize':
            case 'feature-resize': {
                const label = TYPE_LABEL[ds.type === 'epic-resize' ? 'epic' : 'feature'];
                return ds.side === 'left'
                    ? `Changed ${label} ${name} start to ${displayDate(e.startDate)} (${signedDays(daysBetween(ds.origStart, e.startDate))})`
                    : `Changed ${label} ${name} end to ${displayDate(e.endDate)} (${signedDays(daysBetween(ds.origEnd, e.endDate))})`;
            }
            case 'feature':
                if (ds.axis === 'y') {
                    const now = this.getEpicFeatures(ds.epic.id).indexOf(e);
                    return `Reordered Feature ${name} in Epic "${ds.epic.title}": position ${ds.origPosition + 1} \u2192 ${now + 1}`;
                }
                return `Moved Feature ${name} ${signedDays(daysBetween(ds.origStart, e.startDate))}`;
            case 'milestone':
                return `Moved Milestone ${name} to ${displayDate(e.date)} (${signedDays(daysBetween(ds.origStart, e.date))})`;
            default:
                return 'Changed roadmap';
        }
    }

    handleMouseUp() {
        const ds = this.dragState;
        if (!ds) return;

        this.dragState = null;
        this.stopAutoScroll();
        document.body.classList.remove('is-dragging', 'is-reordering');
        this.updateDragTooltip(0, 0, '');

        if (ds.moved && this.isLaneMove(ds)) {
            // Workstream view: drop the Epic into the highlighted lane (its color updates on render)
            const current = this.epicWorkstream(ds.entity) ? ds.entity.workstreamId : '';
            if (ds.targetLane !== undefined && ds.targetLane !== current) {
                ds.entity.workstreamId = ds.targetLane || null;
            }
        } else if (ds.moved && ds.axis === 'y') {
            // Dropped back where it started: put the saved order numbers back exactly,
            // so no change gets recorded
            const key = ds.type === 'epic' ? 'epics' : ds.type === 'workstream' ? 'workstreams' : 'features';
            const position = ds.type === 'epic' ? this.getSortedEpics().indexOf(ds.entity)
                : ds.type === 'workstream' ? this.getSortedWorkstreams().indexOf(ds.entity)
                    : this.getEpicFeatures(ds.epic.id).indexOf(ds.entity);
            if (position === ds.origPosition) {
                const savedOrder = new Map(ds.snapshot[key].map(x => [x.id, x.order]));
                this[key].forEach(x => { if (savedOrder.has(x.id)) x.order = savedOrder.get(x.id); });
            }
        }

        if (ds.moved) {
            this.render();
            this.commitChange(ds.snapshot, this.describeDrag(ds));
        }
    }
}

document.addEventListener('DOMContentLoaded', () => {
    new RoadmapApp();
});
