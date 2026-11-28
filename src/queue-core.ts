export type ReadingStatus = 'to-read' | 'reading' | 'done';
export type ReadingPriority = 'high' | 'medium' | 'low';
export type SortMode = 'priority' | 'shortest' | 'longest' | 'recent' | 'title';
export type TimeBudgetMinutes = 0 | 10 | 30 | 60;

export interface ExtractedQueueMeta {
	status: ReadingStatus | null;
	priority: ReadingPriority | null;
	progress: number;
	finishedDate: string | null;
	author: string;
	source: string;
	tags: string[];
	hasQueueTag: boolean;
}

export interface QueueItem {
	path: string;
	title: string;
	folder: string;
	status: ReadingStatus;
	priority: ReadingPriority | null;
	progress: number;
	finishedDate: string | null;
	author: string;
	source: string;
	tags: string[];
	wordCount: number;
	readingMinutes: number;
	remainingMinutes: number;
	mtime: number;
}

export interface QueueFilterOptions {
	status: 'all' | ReadingStatus;
	search: string;
	sort: SortMode;
	maxMinutes: TimeBudgetMinutes;
}

export interface ReadingStats {
	finishedThisWeek: number;
	finishedThisMonth: number;
	totalFinished: number;
	totalWordsFinished: number;
	totalMinutesFinished: number;
	currentStreakDays: number;
	longestStreakDays: number;
}

export interface FrontmatterUpdates {
	reading_status?: ReadingStatus;
	reading_progress?: number;
	finished_date?: string | null;
	reading_priority?: ReadingPriority | null;
}

export interface BatchUndoEntry {
	path: string;
	previousContent: string;
	afterContent: string;
}

export interface BatchUndoStepResult {
	restored: boolean;
	content: string;
}

const DEFAULT_WPM = 220;
const MIN_WPM = 60;
const MAX_WPM = 1200;

/** Clamps words per minute to a sensible range. */
export function clampWpm(wpm: number): number {
	if (!Number.isFinite(wpm)) return DEFAULT_WPM;
	return Math.min(MAX_WPM, Math.max(MIN_WPM, Math.round(wpm)));
}

/** Clamps reading progress percentage to 0..100. */
export function clampProgress(progress: number): number {
	if (!Number.isFinite(progress)) return 0;
	return Math.min(100, Math.max(0, Math.round(progress)));
}

/** Normalizes a queue tag so it has no leading hash and is lowercase. */
export function normalizeQueueTag(tag: string): string {
	const cleaned = tag.trim().replace(/^#+/, '').toLowerCase();
	return cleaned || 'to-read';
}

/** Normalizes a vault folder path, mapping vault root ("/" or "") to "". */
export function normalizeBatchFolderPath(raw: string): string {
	const cleaned = raw
		.trim()
		.replace(/\\/g, '/')
		.replace(/^\/+|\/+$/g, '');
	return cleaned;
}

/** Filters Markdown note paths belonging to a selected folder (supports vault root "" or "/"). */
export function filterFolderCandidatePaths(
	allMarkdownPaths: readonly string[],
	folderPath: string,
	recursive: boolean,
): string[] {
	const normalized = normalizeBatchFolderPath(folderPath);
	const prefix = normalized ? `${normalized}/` : '';
	return allMarkdownPaths
		.filter((path) => {
			if (!prefix) {
				return recursive ? true : !path.includes('/');
			}
			if (!path.startsWith(prefix)) return false;
			if (recursive) return true;
			const rest = path.slice(prefix.length);
			return !rest.includes('/');
		})
		.sort((a, b) => a.localeCompare(b));
}

/**
 * Safely reverts one batch-added note only if its current content still matches afterContent.
 * Preserves post-batch user edits instead of overwriting them.
 */
export function applyBatchUndoStep(currentContent: string, entry: BatchUndoEntry): BatchUndoStepResult {
	if (currentContent === entry.afterContent) {
		return { restored: true, content: entry.previousContent };
	}
	return { restored: false, content: currentContent };
}

/** Formats a Date as YYYY-MM-DD in local time. */
export function formatIsoDate(date: Date): string {
	const y = date.getFullYear();
	const m = String(date.getMonth() + 1).padStart(2, '0');
	const d = String(date.getDate()).padStart(2, '0');
	return `${y}-${m}-${d}`;
}

/** Normalizes status aliases into canonical ReadingStatus. */
export function normalizeStatus(raw: string | null | undefined): ReadingStatus | null {
	if (!raw) return null;
	const value = stripYamlQuotes(raw).trim().toLowerCase().replace(/[_\s]+/g, '-');
	if (value === 'to-read' || value === 'unread' || value === 'queued' || value === 'queue') {
		return 'to-read';
	}
	if (value === 'reading' || value === 'in-progress' || value === 'started') {
		return 'reading';
	}
	if (value === 'done' || value === 'finished' || value === 'read' || value === 'completed') {
		return 'done';
	}
	return null;
}

/** Normalizes priority aliases into canonical ReadingPriority. */
export function normalizePriority(raw: string | null | undefined): ReadingPriority | null {
	if (!raw) return null;
	const value = stripYamlQuotes(raw).trim().toLowerCase();
	if (value === 'high' || value === '1' || value === 'p1' || value === 'urgent') return 'high';
	if (value === 'medium' || value === 'med' || value === 'normal' || value === '2' || value === 'p2') return 'medium';
	if (value === 'low' || value === '3' || value === 'p3') return 'low';
	return null;
}

function stripYamlQuotes(value: string): string {
	const trimmed = value.trim();
	if (
		(trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
		(trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
	) {
		return trimmed.slice(1, -1);
	}
	return trimmed;
}

function stripInlineYamlComment(value: string): string {
	let inSingle = false;
	let inDouble = false;
	for (let i = 0; i < value.length; i++) {
		const ch = value[i];
		if (ch === "'" && !inDouble) {
			inSingle = !inSingle;
		} else if (ch === '"' && !inSingle && value[i - 1] !== '\\') {
			inDouble = !inDouble;
		} else if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(value[i - 1] ?? ''))) {
			return value.slice(0, i).trimEnd();
		}
	}
	return value.trimEnd();
}

interface ParsedFrontmatter {
	hasFrontmatter: boolean;
	eol: '\r\n' | '\n';
	bom: string;
	yamlLines: string[];
	body: string;
}

function detectEol(content: string): '\r\n' | '\n' {
	return content.includes('\r\n') ? '\r\n' : '\n';
}

function splitFrontmatter(content: string): ParsedFrontmatter {
	const bom = content.startsWith('\uFEFF') ? '\uFEFF' : '';
	const raw = bom ? content.slice(1) : content;
	const eol = detectEol(raw);
	const lines = raw.split(/\r?\n/);

	if (lines.length >= 2 && lines[0]?.trim() === '---') {
		for (let i = 1; i < lines.length; i++) {
			const line = lines[i]?.trim();
			if (line === '---' || line === '...') {
				return {
					hasFrontmatter: true,
					eol,
					bom,
					yamlLines: lines.slice(1, i),
					body: lines.slice(i + 1).join(eol),
				};
			}
		}
	}

	return {
		hasFrontmatter: false,
		eol,
		bom,
		yamlLines: [],
		body: raw,
	};
}

/** Strips fenced code blocks from Markdown text while keeping non-code lines. */
function stripFencedCodeBlocks(text: string): string {
	const lines = text.split(/\r?\n/);
	const out: string[] = [];
	let fenceChar: string | null = null;
	let fenceLen = 0;

	for (const line of lines) {
		const match = line.match(/^\s*(`{3,}|~{3,})/);
		if (match) {
			const marker = match[1] ?? '';
			const ch = marker[0] ?? '';
			if (!fenceChar) {
				fenceChar = ch;
				fenceLen = marker.length;
				continue;
			}
			if (ch === fenceChar && marker.length >= fenceLen && line.trim().replaceAll(ch, '') === '') {
				fenceChar = null;
				fenceLen = 0;
				continue;
			}
		}
		if (!fenceChar) {
			out.push(line);
		}
	}

	return out.join('\n');
}

/** Counts readable words in Markdown, skipping YAML frontmatter, code blocks, inline code, HTML comments, and embeds. */
export function countReadableWords(markdown: string): number {
	const { body } = splitFrontmatter(markdown);
	let text = stripFencedCodeBlocks(body);
	// Strip HTML comments
	text = text.replace(/<!--[\s\S]*?-->/g, ' ');
	// Strip inline code spans
	text = text.replace(/`+[^`]*`+/g, ' ');
	// Strip Markdown images ![alt](url) and Obsidian embeds ![[file]]
	text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ');
	text = text.replace(/!\[\[[^\]]*\]\]/g, ' ');
	// Keep visible text of Markdown links [label](url)
	text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
	// Keep visible text of wikilinks [[target|alias]] or [[target]]
	text = text.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2');
	text = text.replace(/\[\[([^\]]+)\]\]/g, '$1');
	// Strip HTML tags
	text = text.replace(/<[^>]+>/g, ' ');
	// Strip standalone URLs
	text = text.replace(/https?:\/\/\S+/g, ' ');
	// Strip Markdown syntax punctuation
	text = text.replace(/[#*_~>|]/g, ' ');

	const matches = text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu);
	return matches ? matches.length : 0;
}

/** Computes estimated reading time in whole minutes (minimum 1 for non-empty text). */
export function estimateReadingMinutes(wordCount: number, wpm: number): number {
	if (wordCount <= 0) return 0;
	return Math.max(1, Math.ceil(wordCount / clampWpm(wpm)));
}

/** Computes remaining reading minutes taking reading_progress (0..100) into account. */
export function estimateRemainingMinutes(wordCount: number, progress: number, wpm: number): number {
	const clamped = clampProgress(progress);
	if (wordCount <= 0 || clamped >= 100) return 0;
	const remainingWords = Math.round(wordCount * ((100 - clamped) / 100));
	if (remainingWords <= 0) return 0;
	return Math.max(1, Math.ceil(remainingWords / clampWpm(wpm)));
}

/** Extracts reading queue metadata from YAML frontmatter and inline body tags. */
export function extractQueueMetadata(content: string, queueTag = 'to-read'): ExtractedQueueMeta {
	const targetTag = normalizeQueueTag(queueTag);
	const { hasFrontmatter, yamlLines, body } = splitFrontmatter(content);

	let status: ReadingStatus | null = null;
	let priority: ReadingPriority | null = null;
	let progress = 0;
	let finishedDate: string | null = null;
	let author = '';
	let source = '';
	const tagSet = new Set<string>();

	if (hasFrontmatter) {
		let inTagsList = false;
		for (const rawLine of yamlLines) {
			const trimmed = rawLine.trim();
			if (!trimmed || trimmed.startsWith('#')) {
				continue;
			}
			if (inTagsList) {
				const listMatch = rawLine.match(/^\s*-\s+(.+)$/);
				if (listMatch) {
					const tagVal = stripYamlQuotes(stripInlineYamlComment(listMatch[1] ?? '')).replace(/^#+/, '').trim();
					if (tagVal) tagSet.add(tagVal.toLowerCase());
					continue;
				}
				if (!/^\s+/.test(rawLine)) {
					inTagsList = false;
				}
			}

			const kvMatch = rawLine.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
			if (!kvMatch) continue;
			const key = (kvMatch[1] ?? '').toLowerCase();
			const rawVal = stripInlineYamlComment(kvMatch[2] ?? '').trim();

			if (key === 'reading_status') {
				status = normalizeStatus(rawVal);
			} else if (key === 'reading_priority' || key === 'priority') {
				if (!priority || key === 'reading_priority') {
					priority = normalizePriority(rawVal);
				}
			} else if (key === 'reading_progress') {
				const parsed = Number.parseFloat(stripYamlQuotes(rawVal).replace(/%$/, ''));
				if (Number.isFinite(parsed)) {
					progress = clampProgress(parsed);
				}
			} else if (key === 'finished_date') {
				const cleaned = stripYamlQuotes(rawVal).trim();
				if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) {
					finishedDate = cleaned;
				}
			} else if (key === 'author') {
				author = stripYamlQuotes(rawVal).trim();
			} else if (key === 'source' || key === 'url') {
				if (!source || key === 'source') {
					source = stripYamlQuotes(rawVal).trim();
				}
			} else if (key === 'tags' || key === 'tag') {
				if (!rawVal) {
					inTagsList = true;
				} else if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
					const inner = rawVal.slice(1, -1);
					for (const part of inner.split(',')) {
						const tagVal = stripYamlQuotes(part).replace(/^#+/, '').trim();
						if (tagVal) tagSet.add(tagVal.toLowerCase());
					}
				} else {
					for (const part of rawVal.split(/[,\s]+/)) {
						const tagVal = stripYamlQuotes(part).replace(/^#+/, '').trim();
						if (tagVal) tagSet.add(tagVal.toLowerCase());
					}
				}
			}
		}
	}

	// Scan inline tags outside code blocks, HTML comments, and inline code
	const bodyNoCode = stripFencedCodeBlocks(body)
		.replace(/<!--[\s\S]*?-->/g, ' ')
		.replace(/`+[^`]*`+/g, ' ');
	const inlineTagRegex = /(?:^|[\s([{"'])#([A-Za-z0-9][A-Za-z0-9_/-]*)/g;
	let match: RegExpExecArray | null;
	while ((match = inlineTagRegex.exec(bodyNoCode)) !== null) {
		const found = (match[1] ?? '').toLowerCase();
		if (found) tagSet.add(found);
	}

	const hasQueueTag = tagSet.has(targetTag);
	if (status === 'done' && progress === 0) {
		progress = 100;
	}

	return {
		status,
		priority,
		progress,
		finishedDate,
		author,
		source,
		tags: [...tagSet].sort(),
		hasQueueTag,
	};
}

/** Analyzes a single Markdown note and returns a QueueItem if it belongs to the reading queue. */
export function analyzeNoteForQueue(
	path: string,
	title: string,
	content: string,
	mtime: number,
	wpm: number,
	queueTag = 'to-read',
): QueueItem | null {
	const meta = extractQueueMetadata(content, queueTag);
	const effectiveStatus: ReadingStatus | null = meta.status ?? (meta.hasQueueTag ? 'to-read' : null);
	if (!effectiveStatus) return null;

	const wordCount = countReadableWords(content);
	const readingMinutes = estimateReadingMinutes(wordCount, wpm);
	const progress = effectiveStatus === 'done' ? 100 : meta.progress;
	const remainingMinutes =
		effectiveStatus === 'done' ? 0 : estimateRemainingMinutes(wordCount, progress, wpm);
	const slashIdx = path.lastIndexOf('/');
	const folder = slashIdx > 0 ? path.slice(0, slashIdx) : '';

	return {
		path,
		title,
		folder,
		status: effectiveStatus,
		priority: meta.priority,
		progress,
		finishedDate: meta.finishedDate,
		author: meta.author,
		source: meta.source,
		tags: meta.tags,
		wordCount,
		readingMinutes,
		remainingMinutes,
		mtime,
	};
}

const PRIORITY_RANK: Record<ReadingPriority, number> = {
	high: 0,
	medium: 1,
	low: 2,
};

const STATUS_RANK: Record<ReadingStatus, number> = {
	reading: 0,
	'to-read': 1,
	done: 2,
};

/** Filters and sorts reading queue items. */
export function filterAndSortQueue(items: readonly QueueItem[], opts: QueueFilterOptions): QueueItem[] {
	const query = opts.search.trim().toLowerCase();

	const filtered = items.filter((item) => {
		if (opts.status !== 'all' && item.status !== opts.status) {
			return false;
		}
		if (opts.maxMinutes > 0) {
			if (item.status === 'done') return false;
			if (item.remainingMinutes > opts.maxMinutes) return false;
		}
		if (query) {
			const haystack = [
				item.title,
				item.path,
				item.folder,
				item.author,
				item.source,
				...item.tags,
			]
				.join(' ')
				.toLowerCase();
			if (!haystack.includes(query)) return false;
		}
		return true;
	});

	return filtered.sort((a, b) => {
		if (opts.sort === 'priority') {
			const statusDiff = STATUS_RANK[a.status] - STATUS_RANK[b.status];
			if (statusDiff !== 0) return statusDiff;
			const prioA = a.priority ? PRIORITY_RANK[a.priority] : 3;
			const prioB = b.priority ? PRIORITY_RANK[b.priority] : 3;
			if (prioA !== prioB) return prioA - prioB;
			if (a.remainingMinutes !== b.remainingMinutes) return a.remainingMinutes - b.remainingMinutes;
			return a.title.localeCompare(b.title);
		}
		if (opts.sort === 'shortest') {
			if (a.remainingMinutes !== b.remainingMinutes) return a.remainingMinutes - b.remainingMinutes;
			return a.wordCount - b.wordCount || a.title.localeCompare(b.title);
		}
		if (opts.sort === 'longest') {
			if (a.remainingMinutes !== b.remainingMinutes) return b.remainingMinutes - a.remainingMinutes;
			return b.wordCount - a.wordCount || a.title.localeCompare(b.title);
		}
		if (opts.sort === 'recent') {
			return b.mtime - a.mtime || a.title.localeCompare(b.title);
		}
		return a.title.localeCompare(b.title);
	});
}

function parseIsoDateUtc(iso: string): number | null {
	const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
	if (!m) return null;
	const y = Number(m[1]);
	const mo = Number(m[2]) - 1;
	const d = Number(m[3]);
	const ms = Date.UTC(y, mo, d);
	const dt = new Date(ms);
	if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo || dt.getUTCDate() !== d) {
		return null;
	}
	return ms;
}

const DAY_MS = 86_400_000;

/** Computes weekly/monthly reading totals and daily completion streaks from finished_date. */
export function computeReadingStats(items: readonly QueueItem[], todayIso: string): ReadingStats {
	const todayMs = parseIsoDateUtc(todayIso) ?? parseIsoDateUtc(formatIsoDate(new Date())) ?? 0;
	const weekStartMs = todayMs - 6 * DAY_MS;
	const monthStartMs = todayMs - 29 * DAY_MS;

	let finishedThisWeek = 0;
	let finishedThisMonth = 0;
	let totalFinished = 0;
	let totalWordsFinished = 0;
	let totalMinutesFinished = 0;
	const daySet = new Set<number>();

	for (const item of items) {
		if (item.status !== 'done') continue;
		totalFinished++;
		totalWordsFinished += item.wordCount;
		totalMinutesFinished += item.readingMinutes;

		if (item.finishedDate) {
			const ms = parseIsoDateUtc(item.finishedDate);
			if (ms !== null && ms <= todayMs) {
				daySet.add(ms);
				if (ms >= weekStartMs) finishedThisWeek++;
				if (ms >= monthStartMs) finishedThisMonth++;
			}
		}
	}

	const sortedDays = [...daySet].sort((a, b) => a - b);
	let longestStreakDays = 0;
	let run = 0;
	let prev: number | null = null;
	for (const day of sortedDays) {
		if (prev !== null && day - prev === DAY_MS) {
			run++;
		} else {
			run = 1;
		}
		if (run > longestStreakDays) longestStreakDays = run;
		prev = day;
	}

	let currentStreakDays = 0;
	if (sortedDays.length > 0) {
		const latest = sortedDays[sortedDays.length - 1] ?? 0;
		// Streak is active if completed today or yesterday
		if (latest === todayMs || latest === todayMs - DAY_MS) {
			let cursor = latest;
			while (daySet.has(cursor)) {
				currentStreakDays++;
				cursor -= DAY_MS;
			}
		}
	}

	return {
		finishedThisWeek,
		finishedThisMonth,
		totalFinished,
		totalWordsFinished,
		totalMinutesFinished,
		currentStreakDays,
		longestStreakDays,
	};
}

/**
 * Computes the frontmatter updates needed when transitioning a note to nextStatus,
 * ensuring moving out of `done` clears finished_date and resets 100% progress.
 */
export function buildStatusTransitionUpdates(
	content: string,
	nextStatus: ReadingStatus,
	todayIso: string,
): FrontmatterUpdates {
	if (nextStatus === 'done') {
		return {
			reading_status: 'done',
			reading_progress: 100,
			finished_date: todayIso,
		};
	}
	if (nextStatus === 'to-read') {
		return {
			reading_status: 'to-read',
			reading_progress: 0,
			finished_date: null,
		};
	}
	const meta = extractQueueMetadata(content);
	const updates: FrontmatterUpdates = {
		reading_status: 'reading',
		finished_date: null,
	};
	if (meta.status === 'done' || meta.progress >= 100) {
		updates.reading_progress = 0;
	}
	return updates;
}

/**
 * Atomically updates reading queue YAML properties while preserving existing keys,
 * YAML comments, and CRLF or LF line endings.
 */
export function upsertReadingFrontmatter(content: string, updates: FrontmatterUpdates): string {
	const { hasFrontmatter, eol, bom, yamlLines, body } = splitFrontmatter(content);
	const entries: Array<[string, string | null]> = [];

	if (updates.reading_status !== undefined) {
		entries.push(['reading_status', updates.reading_status]);
	}
	if (updates.reading_progress !== undefined) {
		entries.push(['reading_progress', String(clampProgress(updates.reading_progress))]);
	}
	if (updates.reading_priority !== undefined) {
		entries.push(['reading_priority', updates.reading_priority]);
	}
	if (updates.finished_date !== undefined) {
		entries.push(['finished_date', updates.finished_date]);
	}

	if (entries.length === 0) return content;

	if (!hasFrontmatter) {
		const newYaml = entries
			.filter(([, value]) => value !== null)
			.map(([key, value]) => `${key}: ${value}`);
		if (newYaml.length === 0) return content;
		return `${bom}---${eol}${newYaml.join(eol)}${eol}---${eol}${body}`;
	}

	const nextLines = [...yamlLines];
	for (const [key, value] of entries) {
		const keyPattern = new RegExp(`^${key}\\s*:`, 'i');
		const idx = nextLines.findIndex((line) => keyPattern.test(line));
		if (value === null) {
			if (idx !== -1) {
				nextLines.splice(idx, 1);
			}
		} else if (idx !== -1) {
			nextLines[idx] = `${key}: ${value}`;
		} else {
			nextLines.push(`${key}: ${value}`);
		}
	}

	const yamlBlock = nextLines.length > 0 ? `${nextLines.join(eol)}${eol}` : '';
	return `${bom}---${eol}${yamlBlock}---${eol}${body}`;
}

/** Generates an Obsidian Bases (.base) file for tracking the vault reading queue. */
export function generateReadingQueueBase(options?: { folder?: string; viewName?: string }): string {
	const folder = options?.folder?.trim().replace(/^\/+|\/+$/g, '') ?? '';
	const viewName = options?.viewName?.trim() || 'Reading Queue';
	const filterLines = [
		'filters:',
		'  and:',
		'    - \'!reading_status.isEmpty()\'',
	];
	if (folder) {
		const escaped = folder.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
		filterLines.push(`    - 'file.inFolder("${escaped}")'`);
	}

	return [
		...filterLines,
		'properties:',
		'  reading_status:',
		'    displayName: Status',
		'  reading_priority:',
		'    displayName: Priority',
		'  reading_progress:',
		'    displayName: Progress %',
		'  finished_date:',
		'    displayName: Finished',
		'views:',
		'  - type: table',
		`    name: ${viewName}`,
		'    order:',
		'      - file.name',
		'      - reading_status',
		'      - reading_priority',
		'      - reading_progress',
		'      - finished_date',
		'  - type: cards',
		'    name: Active reading',
		'    filters:',
		'      and:',
		'        - \'reading_status != "done"\'',
		'    order:',
		'      - file.name',
		'      - reading_status',
		'      - reading_priority',
		'      - reading_progress',
		'',
	].join('\n');
}

function escapeMarkdownCell(value: string): string {
	return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/** Exports queue items as a Markdown reading log with summary stats and a table. */
export function exportReadingLogMarkdown(items: readonly QueueItem[], generatedDate: string): string {
	const stats = computeReadingStats(items, generatedDate);
	const lines: string[] = [
		'---',
		`generated_date: ${generatedDate}`,
		'reading_log: true',
		'---',
		'',
		'# Reading Log',
		'',
		`Generated on ${generatedDate}. Total items: ${items.length}. Completed: ${stats.totalFinished} (${stats.totalWordsFinished.toLocaleString('en-US')} words, ${stats.totalMinutesFinished} min). Current streak: ${stats.currentStreakDays} day(s).`,
		'',
		'| Note | Status | Priority | Progress | Words | Est. min | Finished |',
		'| --- | --- | --- | --- | ---: | ---: | --- |',
	];

	for (const item of items) {
		const link = `[[${item.path.replace(/\.md$/i, '')}\\|${escapeMarkdownCell(item.title)}]]`;
		lines.push(
			`| ${link} | ${item.status} | ${item.priority ?? '-'} | ${item.progress}% | ${item.wordCount} | ${item.readingMinutes} | ${item.finishedDate ?? '-'} |`,
		);
	}

	lines.push('');
	return lines.join('\n');
}

function escapeCsvField(value: string): string {
	if (/[",\r\n]/.test(value)) {
		return `"${value.replace(/"/g, '""')}"`;
	}
	return value;
}

/** Exports queue items as an RFC-4180 CSV reading log. */
export function exportReadingLogCsv(items: readonly QueueItem[]): string {
	const header = 'title,path,status,priority,progress,word_count,reading_minutes,remaining_minutes,finished_date,author,tags';
	const rows = items.map((item) =>
		[
			item.title,
			item.path,
			item.status,
			item.priority ?? '',
			String(item.progress),
			String(item.wordCount),
			String(item.readingMinutes),
			String(item.remainingMinutes),
			item.finishedDate ?? '',
			item.author,
			item.tags.join(';'),
		]
			.map(escapeCsvField)
			.join(','),
	);
	return [header, ...rows, ''].join('\r\n');
}
