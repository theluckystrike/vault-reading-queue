import { ItemView, Notice, TFile, type WorkspaceLeaf } from 'obsidian';
import { isPro, onProChange, proNotice } from './pro';
import {
	buildStatusTransitionUpdates,
	computeReadingStats,
	extractQueueMetadata,
	filterAndSortQueue,
	formatIsoDate,
	upsertReadingFrontmatter,
	type QueueItem,
	type ReadingStatus,
	type SortMode,
	type TimeBudgetMinutes,
} from './queue-core';
import type VaultReadingQueuePlugin from './main';

export const VIEW_TYPE_READING_QUEUE = 'vault-reading-queue-view';

const STATUS_TABS: Array<{ id: 'all' | ReadingStatus; label: string }> = [
	{ id: 'all', label: 'All' },
	{ id: 'to-read', label: 'To read' },
	{ id: 'reading', label: 'Reading' },
	{ id: 'done', label: 'Done' },
];

const TIME_BUDGETS: Array<{ value: TimeBudgetMinutes; label: string }> = [
	{ value: 0, label: 'Any time' },
	{ value: 10, label: 'Fits in 10 min' },
	{ value: 30, label: 'Fits in 30 min' },
	{ value: 60, label: 'Fits in 60 min' },
];

export class ReadingQueueView extends ItemView {
	private readonly plugin: VaultReadingQueuePlugin;
	private statusFilter: 'all' | ReadingStatus = 'all';
	private searchQuery = '';
	private sortMode: SortMode;
	private maxMinutes: TimeBudgetMinutes = 0;
	private allItems: QueueItem[] = [];
	private renderNonce = 0;
	private unsubPro: (() => void) | null = null;
	private searchInputEl: HTMLInputElement | null = null;
	private bodyEl: HTMLElement | null = null;

	constructor(leaf: WorkspaceLeaf, plugin: VaultReadingQueuePlugin) {
		super(leaf);
		this.plugin = plugin;
		this.sortMode = plugin.settings.defaultSort;
	}

	getViewType(): string {
		return VIEW_TYPE_READING_QUEUE;
	}

	getDisplayText(): string {
		return 'Reading queue';
	}

	getIcon(): string {
		return 'book-open';
	}

	async onOpen(): Promise<void> {
		this.sortMode = this.plugin.settings.defaultSort;
		this.unsubPro = onProChange(() => {
			if (!isPro()) {
				this.maxMinutes = 0;
			}
			this.renderBody();
		});
		this.buildShell();
		await this.refresh();
	}

	async onClose(): Promise<void> {
		this.renderNonce++;
		this.unsubPro?.();
		this.unsubPro = null;
		this.searchInputEl = null;
		this.bodyEl = null;
		this.contentEl.empty();
	}

	/** Re-scans vault Markdown notes (using per-file mtime cache) and re-renders the queue. */
	async refresh(): Promise<void> {
		const nonce = ++this.renderNonce;
		const items = await this.plugin.collectQueueItems();
		if (nonce !== this.renderNonce || !this.bodyEl) return;
		this.allItems = items;
		this.renderBody();
	}

	private buildShell(): void {
		const root = this.contentEl;
		root.empty();
		root.addClass('vrq-view');

		const header = root.createDiv({ cls: 'vrq-header' });
		const titleGroup = header.createDiv({ cls: 'vrq-title-group' });
		titleGroup.createEl('h3', { text: 'Vault reading queue', cls: 'vrq-title' });

		const headerActions = header.createDiv({ cls: 'vrq-header-actions' });

		const refreshBtn = headerActions.createEl('button', {
			text: 'Refresh',
			cls: 'vrq-btn',
			attr: { 'aria-label': 'Refresh reading queue' },
		});
		refreshBtn.addEventListener('click', () => {
			this.plugin.clearScanCache();
			void this.refresh();
		});

		const addFolderBtn = headerActions.createEl('button', {
			text: 'Add folder',
			cls: 'vrq-btn',
			attr: { 'aria-label': 'Add folder to reading queue (Pro)' },
		});
		addFolderBtn.addEventListener('click', () => {
			if (!isPro()) {
				proNotice(this.app, 'Batch folder queuing with undo is a Pro feature.');
				return;
			}
			this.plugin.openAddFolderModal();
		});

		const exportBtn = headerActions.createEl('button', {
			text: 'Export log',
			cls: 'vrq-btn',
			attr: { 'aria-label': 'Export reading log as Markdown (Pro)' },
		});
		exportBtn.addEventListener('click', () => {
			if (!isPro()) {
				proNotice(this.app, 'Markdown and CSV reading log export is a Pro feature.');
				return;
			}
			void this.plugin.exportReadingLog('markdown');
		});

		const controls = root.createDiv({ cls: 'vrq-controls' });
		this.searchInputEl = controls.createEl('input', {
			type: 'search',
			placeholder: 'Search title, folder, author, or tag...',
			cls: 'vrq-search-input',
		});
		this.searchInputEl.value = this.searchQuery;
		this.searchInputEl.addEventListener('input', () => {
			this.searchQuery = this.searchInputEl?.value ?? '';
			this.renderBody();
		});

		const sortSelect = controls.createEl('select', {
			cls: 'vrq-sort-select dropdown',
			attr: { 'aria-label': 'Sort reading queue' },
		});
		const sortOptions: Array<[SortMode, string]> = [
			['priority', 'Priority'],
			['shortest', 'Shortest first'],
			['longest', 'Longest first'],
			['recent', 'Recently modified'],
			['title', 'Title (A to Z)'],
		];
		for (const [val, label] of sortOptions) {
			const opt = sortSelect.createEl('option', { value: val, text: label });
			if (val === this.sortMode) opt.selected = true;
		}
		sortSelect.addEventListener('change', () => {
			this.sortMode = sortSelect.value as SortMode;
			this.renderBody();
		});

		this.bodyEl = root.createDiv({ cls: 'vrq-body' });
	}

	private renderBody(): void {
		const body = this.bodyEl;
		if (!body) return;
		body.empty();

		// Pro undo banner if a batch add is undoable
		const undoRecord = this.plugin.getLastBatchUndo();
		if (isPro() && undoRecord && undoRecord.entries.length > 0) {
			const undoBar = body.createDiv({ cls: 'vrq-undo-bar' });
			undoBar.createSpan({
				text: `Last batch added ${undoRecord.entries.length} note(s) from "${undoRecord.folderPath}".`,
			});
			const undoBtn = undoBar.createEl('button', { text: 'Undo batch', cls: 'vrq-btn mod-warning' });
			undoBtn.addEventListener('click', () => {
				void this.plugin.undoLastBatch();
			});
		}

		// Pro reading stats summary
		if (isPro() && this.plugin.settings.showStatsSummary) {
			const todayIso = formatIsoDate(new Date());
			const stats = computeReadingStats(this.allItems, todayIso);
			const statsEl = body.createDiv({ cls: 'vrq-stats-card' });
			this.renderStatCell(statsEl, String(stats.finishedThisWeek), 'This week');
			this.renderStatCell(statsEl, String(stats.finishedThisMonth), 'This month');
			this.renderStatCell(
				statsEl,
				`${stats.currentStreakDays}d`,
				`Streak (best ${stats.longestStreakDays}d)`,
			);
			this.renderStatCell(statsEl, stats.totalWordsFinished.toLocaleString('en-US'), 'Words read');
		}

		// Status filter tabs with counts
		const counts: Record<'all' | ReadingStatus, number> = {
			all: this.allItems.length,
			'to-read': 0,
			reading: 0,
			done: 0,
		};
		for (const item of this.allItems) {
			counts[item.status]++;
		}

		const tabsEl = body.createDiv({ cls: 'vrq-tabs' });
		for (const tab of STATUS_TABS) {
			const btn = tabsEl.createEl('button', {
				cls: `vrq-tab${this.statusFilter === tab.id ? ' is-active' : ''}`,
				text: `${tab.label} (${counts[tab.id]})`,
			});
			btn.dataset.status = tab.id;
			btn.addEventListener('click', () => {
				this.statusFilter = tab.id;
				this.renderBody();
			});
		}

		// Time-budget filter pills (Pro)
		const budgetEl = body.createDiv({ cls: 'vrq-budget-row' });
		for (const budget of TIME_BUDGETS) {
			const active = this.maxMinutes === budget.value;
			const label = budget.value > 0 && !isPro() ? `${budget.label} (Pro)` : budget.label;
			const pill = budgetEl.createEl('button', {
				cls: `vrq-budget-pill${active ? ' is-active' : ''}`,
				text: label,
			});
			pill.dataset.budget = String(budget.value);
			pill.addEventListener('click', () => {
				if (budget.value > 0 && !isPro()) {
					proNotice(this.app, 'Time-budget filters and reading progress tracking are Pro features.');
					return;
				}
				this.maxMinutes = budget.value;
				this.renderBody();
			});
		}

		const visible = filterAndSortQueue(this.allItems, {
			status: this.statusFilter,
			search: this.searchQuery,
			sort: this.sortMode,
			maxMinutes: isPro() ? this.maxMinutes : 0,
		});

		if (visible.length === 0) {
			const empty = body.createDiv({ cls: 'vrq-empty' });
			empty.createEl('p', {
				text:
					this.allItems.length === 0
						? `No notes in your reading queue yet. Add reading_status: to-read in frontmatter or tag a note with ${this.plugin.settings.queueTag}.`
						: 'No reading queue items match the current filter.',
			});
			return;
		}

		const listEl = body.createDiv({ cls: 'vrq-list' });
		for (const item of visible) {
			this.renderQueueCard(listEl, item);
		}
	}

	private renderStatCell(parent: HTMLElement, value: string, label: string): void {
		const cell = parent.createDiv({ cls: 'vrq-stat-cell' });
		cell.createDiv({ text: value, cls: 'vrq-stat-value' });
		cell.createDiv({ text: label, cls: 'vrq-stat-label' });
	}

	private renderQueueCard(parent: HTMLElement, item: QueueItem): void {
		const card = parent.createDiv({ cls: `vrq-card vrq-status-${item.status}` });
		card.dataset.path = item.path;

		const topRow = card.createDiv({ cls: 'vrq-card-top' });
		const titleBtn = topRow.createEl('button', {
			text: item.title,
			cls: 'vrq-card-title',
		});
		titleBtn.addEventListener('click', () => {
			void this.openNote(item.path);
		});

		const badges = topRow.createDiv({ cls: 'vrq-badges' });
		badges.createSpan({ text: item.status, cls: `vrq-badge vrq-badge-${item.status}` });
		if (item.priority) {
			badges.createSpan({ text: item.priority, cls: `vrq-badge vrq-prio-${item.priority}` });
		}

		const metaRow = card.createDiv({ cls: 'vrq-card-meta' });
		const timeLabel =
			item.status === 'done'
				? `${item.wordCount.toLocaleString('en-US')} words · ${item.readingMinutes} min`
				: item.progress > 0
					? `${item.wordCount.toLocaleString('en-US')} words · ${item.remainingMinutes} min left (${item.progress}%)`
					: `${item.wordCount.toLocaleString('en-US')} words · ${item.readingMinutes} min`;
		metaRow.createSpan({ text: timeLabel });
		if (item.folder) {
			metaRow.createSpan({ text: item.folder, cls: 'vrq-folder-chip' });
		}
		if (item.finishedDate && item.status === 'done') {
			metaRow.createSpan({ text: `Finished ${item.finishedDate}`, cls: 'vrq-finished-chip' });
		}

		// Pro progress bar and quick step
		if (isPro() && item.status !== 'done') {
			const progRow = card.createDiv({ cls: 'vrq-progress-row' });
			const track = progRow.createDiv({ cls: 'vrq-progress-track' });
			const fill = track.createDiv({ cls: 'vrq-progress-fill' });
			fill.style.width = `${item.progress}%`;

			const stepBtn = progRow.createEl('button', {
				text: '+25%',
				cls: 'vrq-btn-mini',
				attr: { 'aria-label': `Increase reading progress for ${item.title}` },
			});
			stepBtn.addEventListener('click', () => {
				stepBtn.disabled = true;
				void this.stepProgress(item.path, 25).finally(() => {
					stepBtn.disabled = false;
				});
			});
		}

		const actionRow = card.createDiv({ cls: 'vrq-card-actions' });
		if (item.status !== 'reading') {
			const readingBtn = actionRow.createEl('button', {
				text: 'Mark reading',
				cls: 'vrq-btn-mini',
			});
			readingBtn.addEventListener('click', () => {
				void this.updateStatus(item.path, 'reading');
			});
		}
		if (item.status !== 'done') {
			const doneBtn = actionRow.createEl('button', {
				text: 'Mark done',
				cls: 'vrq-btn-mini mod-cta',
			});
			doneBtn.addEventListener('click', () => {
				void this.updateStatus(item.path, 'done');
			});
		} else {
			const requeueBtn = actionRow.createEl('button', {
				text: 'Requeue',
				cls: 'vrq-btn-mini',
			});
			requeueBtn.addEventListener('click', () => {
				void this.updateStatus(item.path, 'to-read');
			});
		}
	}

	private async openNote(path: string): Promise<void> {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) {
			new Notice('Note no longer exists in the vault.');
			return;
		}
		await this.app.workspace.getLeaf(false).openFile(file);
	}

	private async updateStatus(path: string, nextStatus: ReadingStatus): Promise<void> {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return;
		const todayIso = formatIsoDate(new Date());

		await this.app.vault.process(file, (content) => {
			const updates = buildStatusTransitionUpdates(content, nextStatus, todayIso);
			return upsertReadingFrontmatter(content, updates);
		});

		this.plugin.invalidatePathCache(path);
		await this.refresh();
	}

	private async stepProgress(path: string, delta: number): Promise<void> {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return;
		const todayIso = formatIsoDate(new Date());

		await this.app.vault.process(file, (content) => {
			const currentProgress = extractQueueMetadata(content, this.plugin.settings.queueTag).progress;
			const nextProgress = Math.min(100, currentProgress + delta);
			if (nextProgress >= 100) {
				return upsertReadingFrontmatter(content, {
					reading_status: 'done',
					reading_progress: 100,
					finished_date: todayIso,
				});
			}
			return upsertReadingFrontmatter(content, {
				reading_status: 'reading',
				reading_progress: nextProgress,
				finished_date: null,
			});
		});

		this.plugin.invalidatePathCache(path);
		await this.refresh();
	}
}
