import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	analyzeNoteForQueue,
	applyBatchUndoStep,
	buildStatusTransitionUpdates,
	clampProgress,
	clampWpm,
	computeReadingStats,
	countReadableWords,
	estimateReadingMinutes,
	estimateRemainingMinutes,
	exportReadingLogCsv,
	exportReadingLogMarkdown,
	extractQueueMetadata,
	filterAndSortQueue,
	filterFolderCandidatePaths,
	generateReadingQueueBase,
	normalizeBatchFolderPath,
	normalizePriority,
	normalizeStatus,
	upsertReadingFrontmatter,
	type FrontmatterUpdates,
	type QueueItem,
} from '../src/queue-core';
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/settings';

interface VectorCase {
	name: string;
	args: [string, FrontmatterUpdates];
	expected: string;
}

describe('countReadableWords and reading time math', () => {
	it('skips frontmatter, fenced code blocks, inline code, HTML comments, images, and Obsidian embeds', () => {
		const md = [
			'---',
			'title: Ignored Frontmatter Words',
			'reading_status: to-read',
			'---',
			'',
			'# Heading One',
			'',
			'<!-- hidden comment words -->',
			'Read [this guide](https://example.org/long/url) and [[Target Note|alias label]].',
			'Inline `const ignored = 123;` should not count.',
			'![diagram alt text](assets/fig1.png)',
			'![[embedded-chart.png]]',
			'',
			'```ts',
			'function ignoredCodeBlock(a: number) { return a + 1; }',
			'```',
			'',
			'~~~bash',
			'echo "also ignored"',
			'~~~',
			'',
			'Final sentence with five words.',
		].join('\n');

		// Heading(1) One(2) Read(3) this(4) guide(5) and(6) alias(7) label(8)
		// Inline(9) should(10) not(11) count(12) Final(13) sentence(14) with(15) five(16) words(17)
		expect(countReadableWords(md)).toBe(17);
	});

	it('handles empty notes and configurable WPM', () => {
		expect(countReadableWords('')).toBe(0);
		expect(estimateReadingMinutes(0, 220)).toBe(0);
		expect(estimateReadingMinutes(1, 220)).toBe(1);
		expect(estimateReadingMinutes(440, 220)).toBe(2);
		expect(estimateReadingMinutes(441, 220)).toBe(3);
		expect(estimateReadingMinutes(600, 300)).toBe(2);
		expect(clampWpm(10)).toBe(60);
		expect(clampWpm(5000)).toBe(1200);
		expect(clampWpm(Number.NaN)).toBe(220);
	});

	it('computes remaining reading minutes from progress percentage', () => {
		expect(estimateRemainingMinutes(2200, 0, 220)).toBe(10);
		expect(estimateRemainingMinutes(2200, 50, 220)).toBe(5);
		expect(estimateRemainingMinutes(2200, 100, 220)).toBe(0);
		expect(estimateRemainingMinutes(2200, 99, 220)).toBe(1);
		expect(clampProgress(-5)).toBe(0);
		expect(clampProgress(150)).toBe(100);
	});
});

describe('extractQueueMetadata and analyzeNoteForQueue', () => {
	it('extracts reading_status, priority, progress, finished_date, author, and YAML tags', () => {
		const md = [
			'---',
			'reading_status: reading # active',
			'reading_priority: high',
			'reading_progress: 65%',
			'author: "Ada Lovelace"',
			'tags:',
			'  - research',
			'  - computing',
			'---',
			'',
			'Body content with enough words to measure.',
		].join('\n');

		const meta = extractQueueMetadata(md);
		expect(meta.status).toBe('reading');
		expect(meta.priority).toBe('high');
		expect(meta.progress).toBe(65);
		expect(meta.author).toBe('Ada Lovelace');
		expect(meta.tags).toEqual(['computing', 'research']);
		expect(meta.hasQueueTag).toBe(false);
	});

	it('includes notes queued via frontmatter tags array, zero-indented YAML list, or custom queueTag', () => {
		const yamlArrayNote = '---\ntags: [to-read, research]\n---\n\nShort summary.';
		const fromArray = analyzeNoteForQueue('Inbox/Array.md', 'Array', yamlArrayNote, 100, 220);
		expect(fromArray?.status).toBe('to-read');

		const zeroIndentNote = '---\ntags:\n- read-later\n- essays\n---\n\nEssay body.';
		const fromCustom = analyzeNoteForQueue('Inbox/Essay.md', 'Essay', zeroIndentNote, 100, 220, '#read-later');
		expect(fromCustom?.status).toBe('to-read');
		expect(fromCustom?.tags).toEqual(['essays', 'read-later']);
	});

	it('includes notes with inline #to-read tag but ignores tags inside code blocks and HTML comments', () => {
		const tagged = '# Clipping\n\nInteresting paper #to-read #systems\n';
		const item = analyzeNoteForQueue('Inbox/Paper.md', 'Paper', tagged, 100, 200);
		expect(item).not.toBeNull();
		expect(item?.status).toBe('to-read');
		expect(item?.folder).toBe('Inbox');
		expect(item?.tags).toContain('to-read');

		const ignored = '# Code Sample\n\n<!-- #to-read -->\n\n```\n#to-read\n```\n\n`#to-read` inline.\n';
		expect(analyzeNoteForQueue('Notes/Code.md', 'Code', ignored, 100, 200)).toBeNull();
	});

	it('normalizes status and priority aliases', () => {
		expect(normalizeStatus('in_progress')).toBe('reading');
		expect(normalizeStatus('finished')).toBe('done');
		expect(normalizeStatus('unread')).toBe('to-read');
		expect(normalizeStatus('unknown')).toBeNull();
		expect(normalizePriority('P1')).toBe('high');
		expect(normalizePriority('normal')).toBe('medium');
		expect(normalizePriority('3')).toBe('low');
	});
});

describe('filterAndSortQueue', () => {
	const baseItems: QueueItem[] = [
		{
			path: 'Research/Long Paper.md',
			title: 'Long Paper',
			folder: 'Research',
			status: 'to-read',
			priority: 'high',
			progress: 0,
			finishedDate: null,
			author: 'E. Dijkstra',
			source: '',
			tags: ['systems', 'to-read'],
			wordCount: 6600,
			readingMinutes: 30,
			remainingMinutes: 30,
			mtime: 100,
		},
		{
			path: 'Articles/Quick Essay.md',
			title: 'Quick Essay',
			folder: 'Articles',
			status: 'reading',
			priority: 'low',
			progress: 50,
			finishedDate: null,
			author: 'A. Turing',
			source: '',
			tags: ['ai'],
			wordCount: 2200,
			readingMinutes: 10,
			remainingMinutes: 5,
			mtime: 300,
		},
		{
			path: 'Archive/Finished Book.md',
			title: 'Finished Book',
			folder: 'Archive',
			status: 'done',
			priority: 'medium',
			progress: 100,
			finishedDate: '2026-11-27',
			author: 'D. Knuth',
			source: '',
			tags: ['algorithms'],
			wordCount: 4400,
			readingMinutes: 20,
			remainingMinutes: 0,
			mtime: 200,
		},
	];

	it('filters by status, search query, and time budget', () => {
		expect(
			filterAndSortQueue(baseItems, { status: 'to-read', search: '', sort: 'priority', maxMinutes: 0 }).map(
				(i) => i.title,
			),
		).toEqual(['Long Paper']);

		expect(
			filterAndSortQueue(baseItems, { status: 'all', search: 'turing', sort: 'priority', maxMinutes: 0 }).map(
				(i) => i.title,
			),
		).toEqual(['Quick Essay']);

		expect(
			filterAndSortQueue(baseItems, { status: 'all', search: '', sort: 'priority', maxMinutes: 10 }).map(
				(i) => i.title,
			),
		).toEqual(['Quick Essay']);

		expect(
			filterAndSortQueue(baseItems, { status: 'all', search: '', sort: 'shortest', maxMinutes: 30 }).map(
				(i) => i.title,
			),
		).toEqual(['Quick Essay', 'Long Paper']);
	});

	it('sorts high > medium > low > unset within the same status', () => {
		const sameStatus: QueueItem[] = [
			{ ...baseItems[0]!, title: 'Unset Note', priority: null, remainingMinutes: 5 },
			{ ...baseItems[0]!, title: 'Low Note', priority: 'low', remainingMinutes: 5 },
			{ ...baseItems[0]!, title: 'Medium Note', priority: 'medium', remainingMinutes: 5 },
			{ ...baseItems[0]!, title: 'High Note', priority: 'high', remainingMinutes: 5 },
		];
		expect(
			filterAndSortQueue(sameStatus, { status: 'to-read', search: '', sort: 'priority', maxMinutes: 0 }).map(
				(i) => i.title,
			),
		).toEqual(['High Note', 'Medium Note', 'Low Note', 'Unset Note']);
	});

	it('sorts by priority, longest, recent, and title', () => {
		expect(
			filterAndSortQueue(baseItems, { status: 'all', search: '', sort: 'priority', maxMinutes: 0 }).map(
				(i) => i.title,
			),
		).toEqual(['Quick Essay', 'Long Paper', 'Finished Book']);

		expect(
			filterAndSortQueue(baseItems, { status: 'all', search: '', sort: 'longest', maxMinutes: 0 }).map(
				(i) => i.title,
			),
		).toEqual(['Long Paper', 'Quick Essay', 'Finished Book']);

		expect(
			filterAndSortQueue(baseItems, { status: 'all', search: '', sort: 'recent', maxMinutes: 0 }).map(
				(i) => i.title,
			),
		).toEqual(['Quick Essay', 'Finished Book', 'Long Paper']);

		expect(
			filterAndSortQueue(baseItems, { status: 'all', search: '', sort: 'title', maxMinutes: 0 }).map(
				(i) => i.title,
			),
		).toEqual(['Finished Book', 'Long Paper', 'Quick Essay']);
	});
});

describe('computeReadingStats', () => {
	function doneItem(date: string, words: number): QueueItem {
		return {
			path: `Notes/${date}-${words}.md`,
			title: `Note ${date}`,
			folder: 'Notes',
			status: 'done',
			priority: null,
			progress: 100,
			finishedDate: date,
			author: '',
			source: '',
			tags: [],
			wordCount: words,
			readingMinutes: estimateReadingMinutes(words, 220),
			remainingMinutes: 0,
			mtime: 0,
		};
	}

	it('computes weekly/monthly counts and current/longest daily streaks', () => {
		const items: QueueItem[] = [
			doneItem('2026-11-27', 1100),
			doneItem('2026-11-27', 1100),
			doneItem('2026-11-26', 2200),
			doneItem('2026-11-25', 880),
			doneItem('2026-11-10', 440),
			doneItem('2026-11-09', 440),
			doneItem('2026-11-08', 440),
			doneItem('2026-11-07', 440),
			doneItem('2026-10-01', 660),
		];

		const stats = computeReadingStats(items, '2026-11-27');
		expect(stats.finishedThisWeek).toBe(4);
		expect(stats.finishedThisMonth).toBe(8);
		expect(stats.totalFinished).toBe(9);
		expect(stats.totalWordsFinished).toBe(7700);
		expect(stats.currentStreakDays).toBe(3);
		expect(stats.longestStreakDays).toBe(4);
	});

	it('resets current streak to 0 when last completion is older than yesterday', () => {
		const items = [doneItem('2026-11-24', 500), doneItem('2026-11-23', 500)];
		const stats = computeReadingStats(items, '2026-11-27');
		expect(stats.currentStreakDays).toBe(0);
		expect(stats.longestStreakDays).toBe(2);
	});
});

describe('status transitions and batch folder add with safe undo', () => {
	it('clears finished_date and resets 100% progress when moving a done note back to reading', () => {
		const doneNote = [
			'---',
			'title: Finished Essay',
			'reading_status: done',
			'reading_progress: 100',
			'finished_date: 2026-11-20',
			'---',
			'',
			'Body text.',
		].join('\n');

		const updates = buildStatusTransitionUpdates(doneNote, 'reading', '2026-11-27');
		const next = upsertReadingFrontmatter(doneNote, updates);
		expect(next).toContain('reading_status: reading');
		expect(next).toContain('reading_progress: 0');
		expect(next).not.toContain('finished_date');
	});

	it('matches YAML keys case-insensitively when upserting', () => {
		const note = '---\nReading_Status: to-read\n---\nBody.';
		const updated = upsertReadingFrontmatter(note, { reading_status: 'done' });
		expect(updated).toBe('---\nreading_status: done\n---\nBody.');
	});

	it('filters candidate paths for vault root, folders, and subfolder toggle', () => {
		const paths = ['Root.md', 'Research/A.md', 'Research/Sub/B.md', 'Articles/C.md'];
		expect(normalizeBatchFolderPath('/')).toBe('');
		expect(filterFolderCandidatePaths(paths, '/', false)).toEqual(['Root.md']);
		expect(filterFolderCandidatePaths(paths, '', true)).toEqual([
			'Articles/C.md',
			'Research/A.md',
			'Research/Sub/B.md',
			'Root.md',
		]);
		expect(filterFolderCandidatePaths(paths, 'Research', false)).toEqual(['Research/A.md']);
		expect(filterFolderCandidatePaths(paths, 'Research', true)).toEqual([
			'Research/A.md',
			'Research/Sub/B.md',
		]);
	});

	it('restores unmodified batch notes on undo and skips notes edited after the batch', () => {
		const before = '# Paper\n\nOriginal text.\n';
		const after = upsertReadingFrontmatter(before, { reading_status: 'to-read' });
		const entry = { path: 'Research/Paper.md', previousContent: before, afterContent: after };

		const cleanUndo = applyBatchUndoStep(after, entry);
		expect(cleanUndo.restored).toBe(true);
		expect(cleanUndo.content).toBe(before);

		const editedAfterBatch = `${after}\nMy new reading notes.\n`;
		const conflictUndo = applyBatchUndoStep(editedAfterBatch, entry);
		expect(conflictUndo.restored).toBe(false);
		expect(conflictUndo.content).toBe(editedAfterBatch);
	});
});

const GOLDEN_CASES: VectorCase[] = [
	{
		name: 'adds frontmatter to plain note without frontmatter',
		args: ['# Research Paper\n\nSome body text here.', { reading_status: 'to-read' }],
		expected: '---\nreading_status: to-read\n---\n# Research Paper\n\nSome body text here.',
	},
	{
		name: 'updates reading_status and adds finished_date while preserving comments',
		args: [
			'---\n# Paper metadata\ntitle: Distributed Consensus\nreading_status: reading # active\nauthor: L. Lamport\n---\n\nBody text.',
			{ reading_status: 'done', finished_date: '2026-11-27' },
		],
		expected:
			'---\n# Paper metadata\ntitle: Distributed Consensus\nreading_status: done\nauthor: L. Lamport\nfinished_date: 2026-11-27\n---\n\nBody text.',
	},
	{
		name: 'preserves CRLF line endings when updating status and progress',
		args: [
			'---\r\ntitle: Field Guide\r\nreading_status: to-read\r\n---\r\n\r\nChapter 1.\r\n',
			{ reading_status: 'reading', reading_progress: 40 },
		],
		expected:
			'---\r\ntitle: Field Guide\r\nreading_status: reading\r\nreading_progress: 40\r\n---\r\n\r\nChapter 1.\r\n',
	},
	{
		name: 'clears finished_date when requeuing a completed note',
		args: [
			'---\ntitle: Notes\nreading_status: done\nfinished_date: 2026-11-20\nreading_progress: 100\n---\n\nSummary.',
			{ reading_status: 'to-read', reading_progress: 0, finished_date: null },
		],
		expected: '---\ntitle: Notes\nreading_status: to-read\nreading_progress: 0\n---\n\nSummary.',
	},
	{
		name: 'does not confuse horizontal rule in body with frontmatter',
		args: ['# Essay\n\nIntro paragraph.\n\n---\n\nSecond section.', { reading_status: 'to-read' }],
		expected: '---\nreading_status: to-read\n---\n# Essay\n\nIntro paragraph.\n\n---\n\nSecond section.',
	},
	{
		name: 'handles empty note cleanly',
		args: ['', { reading_status: 'to-read' }],
		expected: '---\nreading_status: to-read\n---\n',
	},
];

describe('upsertReadingFrontmatter golden vectors', () => {
	const vectorPath = resolve(__dirname, '../../../packages/spec/vectors/vault-reading-queue.json');
	const cases: VectorCase[] = existsSync(vectorPath)
		? (JSON.parse(readFileSync(vectorPath, 'utf8')) as { cases: VectorCase[] }).cases
		: GOLDEN_CASES;

	for (const tc of cases) {
		it(tc.name, () => {
			expect(upsertReadingFrontmatter(tc.args[0], tc.args[1])).toBe(tc.expected);
		});
	}
});

describe('Bases generator and Markdown/CSV export', () => {
	it('generates valid Obsidian Bases YAML with optional folder filter', () => {
		const globalBase = generateReadingQueueBase();
		expect(globalBase).toContain("!reading_status.isEmpty()");
		expect(globalBase).toContain('type: table');
		expect(globalBase).toContain('type: cards');

		const folderBase = generateReadingQueueBase({ folder: 'Research/Papers', viewName: 'Papers' });
		expect(folderBase).toContain('file.inFolder("Research/Papers")');
		expect(folderBase).toContain('name: Papers');
	});

	it('exports Markdown table and RFC-4180 CSV with proper escaping', () => {
		const items: QueueItem[] = [
			{
				path: 'Notes/Paper, Vol "2".md',
				title: 'Paper, Vol "2" | Draft',
				folder: 'Notes',
				status: 'done',
				priority: 'high',
				progress: 100,
				finishedDate: '2026-11-27',
				author: 'Doe, Jane',
				source: '',
				tags: ['ml', 'systems'],
				wordCount: 1500,
				readingMinutes: 7,
				remainingMinutes: 0,
				mtime: 10,
			},
		];

		const md = exportReadingLogMarkdown(items, '2026-11-27');
		expect(md).toContain('# Reading Log');
		expect(md).toContain('Paper, Vol "2" \\| Draft');
		expect(md).toContain('| done | high | 100% | 1500 | 7 | 2026-11-27 |');

		const csv = exportReadingLogCsv(items);
		expect(csv).toContain('"Paper, Vol ""2"" | Draft"');
		expect(csv).toContain('"Doe, Jane"');
		expect(csv).toContain('ml;systems');
		expect(csv.includes('\r\n')).toBe(true);
	});
});

describe('normalizeSettings', () => {
	it('sanitizes invalid values and fills defaults', () => {
		expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
		expect(
			normalizeSettings({
				wordsPerMinute: 20,
				queueTag: '  ###ReadingList  ',
				defaultSort: 'invalid' as never,
				showStatsSummary: false,
				exportFolder: '  /My/Queue/ ',
			}),
		).toEqual({
			wordsPerMinute: 60,
			queueTag: '#readinglist',
			defaultSort: 'priority',
			showStatsSummary: false,
			exportFolder: 'My/Queue',
		});
	});
});
