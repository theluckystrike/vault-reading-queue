// Pro through GitHub Sponsors (packages/license, github.ts). product.yaml pro: holds the same values; fx check compares them.
// Every Pro check in the plugin calls isPro(); views redraw through onProChange(). main.ts binds the manager in onload.
import type { App } from 'obsidian';
import type { SponsorsConfig, SponsorsManager } from './license/index';
import {
	demoText,
	showProNoticeWithWhatPro,
	showWhatProAdds,
	type WhatProConfig,
	type WhatProDemoFeature,
} from './license/github-obsidian';
import {
	exportReadingLogCsv,
	exportReadingLogMarkdown,
	generateReadingQueueBase,
	type QueueItem,
} from './queue-core';

export const PLUGIN_ID = 'vault-reading-queue';

export const SPONSORS: SponsorsConfig = {
	// Public client id of the seller's OAuth App (device flow on, no client secret anywhere).
	clientId: 'Ov23lic5UPGPZqhBlBGg',
	sponsorLogin: 'theluckystrike',
	minMonthlyUsd: 5,
	oneTimeUsd: 15,
	// 0 = a one-time sponsorship turns Pro on for life.
	oneTimeMonths: 0,
	// Read-only profile access: the sponsorship tier fields need it. No repository or write access.
	scope: 'read:user',
};

export const PRO_UI = {
	proSummary:
		'Pro adds reading progress tracking with time-budget filters, weekly and monthly reading stats with completion streaks, an Obsidian Bases reading queue generator, Markdown and CSV reading log export, and batch folder queuing with one-click undo.',
	priceText: 'Sponsor $5 a month, or $15 once. When you have paid $15 in total, Pro stays on.',
};

const SAMPLE_ITEMS: QueueItem[] = [
	{
		path: 'Research/Distributed Consensus Notes.md',
		title: 'Distributed Consensus Notes',
		folder: 'Research',
		status: 'reading',
		priority: 'high',
		progress: 50,
		finishedDate: null,
		author: 'L. Lamport',
		source: '',
		tags: ['distributed-systems', 'to-read'],
		wordCount: 3520,
		readingMinutes: 16,
		remainingMinutes: 8,
		mtime: 1700000000000,
	},
	{
		path: 'Articles/Calm Software Design.md',
		title: 'Calm Software Design',
		folder: 'Articles',
		status: 'done',
		priority: 'medium',
		progress: 100,
		finishedDate: '2026-11-27',
		author: 'A. Chen',
		source: '',
		tags: ['design'],
		wordCount: 1980,
		readingMinutes: 9,
		remainingMinutes: 0,
		mtime: 1700000001000,
	},
];

export const WHAT_PRO_FEATURES: WhatProDemoFeature[] = [
	{
		id: 'progress-time-budget',
		line: 'Track reading progress percentages and filter your queue by time budget (Fits in 10 min, 30 min, or 60 min).',
		gate: { file: 'src/view.ts', text: 'if (!isPro())' },
		demo: (el) => {
			demoText(
				el,
				'Sample time-budget filter (Fits in 10 min):',
				[
					'Distributed Consensus Notes  [reading · 50% · 8 min left]',
					'Local-First Sync Primer      [to-read ·  0% · 6 min left]',
					'',
					'Excluded: Deep Dive Into B-Trees (34 min left)',
				].join('\n'),
			);
		},
	},
	{
		id: 'reading-stats-streaks',
		line: 'View weekly and monthly reading totals, words read, and your current and longest daily completion streaks.',
		gate: { file: 'src/view.ts', text: 'isPro() && this.plugin.settings.showStatsSummary' },
		demo: (el) => {
			demoText(
				el,
				'Sample weekly and monthly reading stats:',
				[
					'This week: 4 finished · This month: 14 finished',
					'Words read: 38,400 · Total time: 175 min',
					'Current streak: 5 days · Longest streak: 12 days',
				].join('\n'),
			);
		},
	},
	{
		id: 'reading-queue-base',
		line: 'Generate an Obsidian Bases (.base) Reading Queue file with table and active-reading card views.',
		gate: { file: 'src/main.ts', text: 'guardSponsorsPro(this.pro' },
		demo: (el) => {
			demoText(
				el,
				'Sample Reading Queue.base:',
				generateReadingQueueBase({ viewName: 'Reading Queue' }).trim(),
			);
		},
	},
	{
		id: 'reading-log-export',
		line: 'Export your reading queue and completion history as a Markdown table note or an RFC-4180 CSV file.',
		gate: { file: 'src/main.ts', text: 'exportReadingLog(' },
		demo: (el) => {
			demoText(
				el,
				'Sample Markdown & CSV export:',
				[
					exportReadingLogMarkdown(SAMPLE_ITEMS, '2026-11-27').trim(),
					'',
					'CSV preview:',
					exportReadingLogCsv(SAMPLE_ITEMS).trim(),
				].join('\n'),
			);
		},
	},
	{
		id: 'batch-folder-undo',
		line: 'Add an entire folder of Markdown notes to your reading queue in one step with 1-click Undo.',
		gate: { file: 'src/batch-modal.ts', text: 'if (!isPro())' },
		demo: (el) => {
			demoText(
				el,
				'Sample batch folder add + 1-click Undo:',
				[
					'Folder: Research/Papers (6 notes)',
					'  + 4 notes updated with reading_status: to-read',
					'  · 2 notes skipped (already in queue)',
					'Undo available: restores exact prior frontmatter & line endings.',
				].join('\n'),
			);
		},
	},
];

export const WHAT_PRO_CONFIG: WhatProConfig = {
	pluginId: PLUGIN_ID,
	pluginName: 'Vault Reading Queue',
	features: WHAT_PRO_FEATURES,
	priceText: PRO_UI.priceText,
};

let manager: SponsorsManager | null = null;
let unbind: (() => void) | null = null;
const listeners = new Set<() => void>();

/** Returns true when Pro is active for this vault. */
export function isPro(): boolean {
	return manager?.isPro() ?? false;
}

/** Subscribes to Pro state changes; returns an unsubscribe callback. */
export function onProChange(cb: () => void): () => void {
	listeners.add(cb);
	return () => {
		listeners.delete(cb);
	};
}

/** Connects the plugin's GitHub Sponsors manager. */
export function bindPro(pro: SponsorsManager): void {
	unbind?.();
	manager = pro;
	unbind = pro.onChange(() => {
		for (const cb of [...listeners]) cb();
	});
}

/** Disconnects the manager and removes all listeners (plugin unload). */
export function resetPro(): void {
	unbind?.();
	unbind = null;
	manager = null;
	listeners.clear();
}

/** Opens the interactive "What Pro adds" modal with sample demos. */
export function openWhatProModal(app: App): void {
	showWhatProAdds(app, manager, WHAT_PRO_CONFIG, SPONSORS);
}

/** Shows the shared Pro notice with a link to open the "What Pro adds" modal. */
export function proNotice(app: App, lead: string): void {
	showProNoticeWithWhatPro(manager, lead, () => openWhatProModal(app));
}
