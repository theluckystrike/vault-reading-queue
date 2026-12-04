import { Notice, Plugin, TAbstractFile, TFile, TFolder } from 'obsidian';
import type { SponsorsManager } from './license/index';
import { createGitHubSponsors, guardSponsorsPro } from './license/github-obsidian';
import { AddFolderModal, type BatchUndoRecord } from './batch-modal';
import { bindPro, isPro, openWhatProModal, proNotice, resetPro, SPONSORS } from './pro';
import {
	analyzeNoteForQueue,
	applyBatchUndoStep,
	buildStatusTransitionUpdates,
	exportReadingLogCsv,
	exportReadingLogMarkdown,
	formatIsoDate,
	generateReadingQueueBase,
	upsertReadingFrontmatter,
	type QueueItem,
} from './queue-core';
import {
	DEFAULT_SETTINGS,
	normalizeFolderPath,
	normalizeSettings,
	VaultReadingQueueSettingTab,
	type VaultReadingQueueSettings,
} from './settings';
import { ReadingQueueView, VIEW_TYPE_READING_QUEUE } from './view';

interface CachedScanEntry {
	mtime: number;
	wpm: number;
	queueTag: string;
	item: QueueItem | null;
}

export default class VaultReadingQueuePlugin extends Plugin {
	settings: VaultReadingQueueSettings = { ...DEFAULT_SETTINGS };
	pro: SponsorsManager | null = null;
	private lastBatchUndo: BatchUndoRecord | null = null;
	private refreshTimer: number | null = null;
	private scanCache = new Map<string, CachedScanEntry>();

	async onload(): Promise<void> {
		await this.loadSettings();
		this.pro = createGitHubSponsors(this.app, this.manifest.id, SPONSORS, this);
		bindPro(this.pro);
		this.pro.init();

		this.registerView(VIEW_TYPE_READING_QUEUE, (leaf) => new ReadingQueueView(leaf, this));
		this.addSettingTab(new VaultReadingQueueSettingTab(this.app, this));

		this.addRibbonIcon('book-open', 'Open reading queue', () => {
			void this.activateView();
		});

		this.addCommand({
			id: 'open-reading-queue',
			name: 'Open reading queue',
			callback: () => {
				void this.activateView();
			},
		});

		this.addCommand({
			id: 'add-current-note',
			name: 'Add current note to reading queue',
			callback: () => {
				void this.addActiveNoteToQueue();
			},
		});

		this.addCommand({
			id: 'mark-current-done',
			name: 'Mark current note as done',
			callback: () => {
				void this.markActiveNoteDone();
			},
		});

		this.addCommand({
			id: 'add-folder-to-queue',
			name: 'Add folder to reading queue (Pro)',
			callback: this.pro
				? guardSponsorsPro(this.pro, () => this.openAddFolderModal())
				: () => proNotice(this.app, 'Batch folder queuing with undo is a Pro feature.'),
		});

		this.addCommand({
			id: 'undo-last-batch',
			name: 'Undo last folder batch add (Pro)',
			callback: this.pro
				? guardSponsorsPro(this.pro, () => this.undoLastBatch())
				: () => proNotice(this.app, 'Batch folder undo is a Pro feature.'),
		});

		this.addCommand({
			id: 'generate-reading-base',
			name: 'Generate reading queue base (Pro)',
			callback: this.pro
				? guardSponsorsPro(this.pro, () => this.createReadingQueueBase())
				: () => proNotice(this.app, 'Reading queue Bases generator is a Pro feature.'),
		});

		this.addCommand({
			id: 'export-reading-log-md',
			name: 'Export reading log as Markdown (Pro)',
			callback: this.pro
				? guardSponsorsPro(this.pro, () => this.exportReadingLog('markdown'))
				: () => proNotice(this.app, 'Markdown reading log export is a Pro feature.'),
		});

		this.addCommand({
			id: 'export-reading-log-csv',
			name: 'Export reading log as CSV (Pro)',
			callback: this.pro
				? guardSponsorsPro(this.pro, () => this.exportReadingLog('csv'))
				: () => proNotice(this.app, 'CSV reading log export is a Pro feature.'),
		});

		this.addCommand({
			id: 'what-pro-adds',
			name: 'Show what Pro adds',
			callback: () => {
				openWhatProModal(this.app);
			},
		});

		this.registerEvent(
			this.app.workspace.on('file-menu', (menu, file) => {
				if (file instanceof TFile && file.extension === 'md') {
					menu.addItem((item) => {
						item
							.setTitle('Add to reading queue')
							.setIcon('book-open')
							.onClick(() => {
								void this.addFileToQueue(file);
							});
					});
				} else if (file instanceof TFolder) {
					menu.addItem((item) => {
						item
							.setTitle('Add folder to reading queue (Pro)')
							.setIcon('folder-plus')
							.onClick(() => {
								if (!isPro()) {
									proNotice(this.app, 'Batch folder queuing with undo is a Pro feature.');
									return;
								}
								this.openAddFolderModal(file.isRoot() ? '' : file.path);
							});
					});
				}
			}),
		);

		const isMarkdownFile = (file: TAbstractFile): file is TFile =>
			file instanceof TFile && file.extension === 'md';

		const scheduleRefresh = (): void => {
			if (this.refreshTimer !== null) {
				window.clearTimeout(this.refreshTimer);
			}
			this.refreshTimer = window.setTimeout(() => {
				this.refreshTimer = null;
				this.refreshViews();
			}, 300);
		};

		this.registerEvent(
			this.app.vault.on('modify', (file) => {
				if (!isMarkdownFile(file)) return;
				this.scanCache.delete(file.path);
				scheduleRefresh();
			}),
		);
		this.registerEvent(
			this.app.vault.on('delete', (file) => {
				if (!isMarkdownFile(file)) return;
				this.scanCache.delete(file.path);
				scheduleRefresh();
			}),
		);
		this.registerEvent(
			this.app.vault.on('rename', (file, oldPath) => {
				const hadOld = this.scanCache.delete(oldPath);
				if (isMarkdownFile(file)) {
					this.scanCache.delete(file.path);
					scheduleRefresh();
				} else if (hadOld) {
					scheduleRefresh();
				}
			}),
		);

		this.app.workspace.onLayoutReady(() => {
			void this.pro?.refresh();
			this.registerEvent(
				this.app.vault.on('create', (file) => {
					if (!isMarkdownFile(file)) return;
					this.scanCache.delete(file.path);
					scheduleRefresh();
				}),
			);
		});
	}

	onunload(): void {
		if (this.refreshTimer !== null) {
			window.clearTimeout(this.refreshTimer);
			this.refreshTimer = null;
		}
		resetPro();
		this.pro = null;
		this.lastBatchUndo = null;
		this.scanCache.clear();
	}

	async loadSettings(): Promise<void> {
		this.settings = normalizeSettings((await this.loadData()) as Partial<VaultReadingQueueSettings> | null);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	clearScanCache(): void {
		this.scanCache.clear();
	}

	invalidatePathCache(path: string): void {
		this.scanCache.delete(path);
	}

	getLastBatchUndo(): BatchUndoRecord | null {
		return this.lastBatchUndo;
	}

	setLastBatchUndo(record: BatchUndoRecord | null): void {
		this.lastBatchUndo = record;
	}

	openAddFolderModal(initialFolderPath?: string): void {
		new AddFolderModal(this.app, this, initialFolderPath).open();
	}

	async activateView(): Promise<void> {
		const { workspace } = this.app;
		let leaf = workspace.getLeavesOfType(VIEW_TYPE_READING_QUEUE)[0];
		if (!leaf) {
			const rightLeaf = workspace.getRightLeaf(false);
			if (!rightLeaf) return;
			leaf = rightLeaf;
			await leaf.setViewState({ type: VIEW_TYPE_READING_QUEUE, active: true });
		}
		await workspace.revealLeaf(leaf);
		this.refreshViews();
	}

	refreshViews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_READING_QUEUE)) {
			if (leaf.view instanceof ReadingQueueView) {
				void leaf.view.refresh();
			}
		}
	}

	async addActiveNoteToQueue(): Promise<void> {
		const file = this.app.workspace.getActiveFile();
		if (!file || file.extension !== 'md') {
			new Notice('Open a Markdown note to add it to the reading queue.');
			return;
		}
		await this.addFileToQueue(file);
	}

	async addFileToQueue(file: TFile): Promise<void> {
		const todayIso = formatIsoDate(new Date());
		await this.app.vault.process(file, (content) =>
			upsertReadingFrontmatter(content, buildStatusTransitionUpdates(content, 'to-read', todayIso)),
		);
		this.scanCache.delete(file.path);
		this.refreshViews();
		new Notice(`Added "${file.basename}" to reading queue.`);
	}

	async markActiveNoteDone(): Promise<void> {
		const file = this.app.workspace.getActiveFile();
		if (!file || file.extension !== 'md') {
			new Notice('Open a Markdown note to mark it as done.');
			return;
		}
		const todayIso = formatIsoDate(new Date());
		await this.app.vault.process(file, (content) =>
			upsertReadingFrontmatter(content, buildStatusTransitionUpdates(content, 'done', todayIso)),
		);
		this.scanCache.delete(file.path);
		this.refreshViews();
		new Notice(`Marked "${file.basename}" as done.`);
	}

	async undoLastBatch(): Promise<void> {
		const record = this.lastBatchUndo;
		if (!record || record.entries.length === 0) {
			new Notice('No recent folder batch add to undo.');
			return;
		}
		this.lastBatchUndo = null;
		let restored = 0;
		let skippedModified = 0;
		for (const entry of record.entries) {
			const file = this.app.vault.getAbstractFileByPath(entry.path);
			if (!(file instanceof TFile)) continue;
			let didRestore = false;
			try {
				await this.app.vault.process(file, (current) => {
					const step = applyBatchUndoStep(current, entry);
					didRestore = step.restored;
					return step.content;
				});
			} catch {
				skippedModified++;
				continue;
			}
			if (didRestore) {
				this.scanCache.delete(entry.path);
				restored++;
			} else {
				skippedModified++;
			}
		}
		this.refreshViews();
		if (skippedModified > 0) {
			new Notice(
				`Undid batch add: restored ${restored} note(s), skipped ${skippedModified} modified note(s) to preserve your edits.`,
			);
		} else {
			new Notice(`Undid batch add: restored ${restored} note(s).`);
		}
	}

	async collectQueueItems(): Promise<QueueItem[]> {
		const wpm = this.settings.wordsPerMinute;
		const queueTag = this.settings.queueTag;
		const files = this.app.vault.getMarkdownFiles();
		const activePaths = new Set<string>();
		const items: QueueItem[] = [];

		for (const file of files) {
			activePaths.add(file.path);
			const cached = this.scanCache.get(file.path);
			if (
				cached &&
				cached.mtime === file.stat.mtime &&
				cached.wpm === wpm &&
				cached.queueTag === queueTag
			) {
				if (cached.item) items.push(cached.item);
				continue;
			}
			try {
				const content = await this.app.vault.cachedRead(file);
				const item = analyzeNoteForQueue(file.path, file.basename, content, file.stat.mtime, wpm, queueTag);
				this.scanCache.set(file.path, { mtime: file.stat.mtime, wpm, queueTag, item });
				if (item) items.push(item);
			} catch {
				// Skip unreadable files
			}
		}

		for (const path of this.scanCache.keys()) {
			if (!activePaths.has(path)) {
				this.scanCache.delete(path);
			}
		}

		return items;
	}

	async createReadingQueueBase(): Promise<void> {
		const folder = normalizeFolderPath(this.settings.exportFolder) || 'Reading';
		await this.ensureFolder(folder);
		const basePath = `${folder}/Reading Queue.base`;
		const content = generateReadingQueueBase({ viewName: 'Reading Queue' });
		await this.writeOrUpdateFile(basePath, content);
		new Notice(`Saved ${basePath}.`);
	}

	async exportReadingLog(format: 'markdown' | 'csv'): Promise<void> {
		const folder = normalizeFolderPath(this.settings.exportFolder) || 'Reading';
		await this.ensureFolder(folder);
		const items = await this.collectQueueItems();
		const todayIso = formatIsoDate(new Date());
		if (format === 'csv') {
			const csvPath = `${folder}/reading-log.csv`;
			await this.writeOrUpdateFile(csvPath, exportReadingLogCsv(items));
			new Notice(`Exported ${items.length} item(s) to ${csvPath}.`);
			return;
		}
		const mdPath = `${folder}/Reading Log.md`;
		await this.writeOrUpdateFile(mdPath, exportReadingLogMarkdown(items, todayIso));
		new Notice(`Exported ${items.length} item(s) to ${mdPath}.`);
	}

	private async ensureFolder(folderPath: string): Promise<void> {
		const parts = folderPath.split('/').filter(Boolean);
		let current = '';
		for (const part of parts) {
			current = current ? `${current}/${part}` : part;
			if (!this.app.vault.getAbstractFileByPath(current)) {
				await this.app.vault.createFolder(current);
			}
		}
	}

	private async writeOrUpdateFile(path: string, content: string): Promise<void> {
		const existing = this.app.vault.getAbstractFileByPath(path);
		if (existing instanceof TFile) {
			await this.app.vault.process(existing, () => content);
		} else {
			await this.app.vault.create(path, content);
		}
	}
}

export const NOTEMODS_TIER2_META = { cutoff: '2026-12-04T00:00:00Z', oneTimeTier: 690565, monthlyTier: 690564, oneTimeUsd: 29, monthlyUsd: 9 };
