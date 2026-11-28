import { Modal, Notice, Setting, TFile, TFolder, type App } from 'obsidian';
import { isPro, proNotice } from './pro';
import {
	extractQueueMetadata,
	filterFolderCandidatePaths,
	normalizeBatchFolderPath,
	upsertReadingFrontmatter,
	type BatchUndoEntry,
} from './queue-core';
import type VaultReadingQueuePlugin from './main';

export interface BatchUndoRecord {
	folderPath: string;
	entries: BatchUndoEntry[];
	timestamp: number;
}

/** Modal that batch-adds all unqueued Markdown notes in a folder to the reading queue (Pro). */
export class AddFolderModal extends Modal {
	private readonly plugin: VaultReadingQueuePlugin;
	private selectedFolderPath: string;
	private readonly hasInitialSelection: boolean;
	private includeSubfolders = true;

	constructor(app: App, plugin: VaultReadingQueuePlugin, initialFolderPath?: string) {
		super(app);
		this.plugin = plugin;
		this.hasInitialSelection = initialFolderPath !== undefined;
		this.selectedFolderPath = normalizeBatchFolderPath(initialFolderPath ?? '');
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass('vrq-batch-modal');
		this.setTitle('Add folder to reading queue');

		if (!isPro()) {
			contentEl.createEl('p', {
				text: 'Batch folder queuing with one-click undo is a Pro feature.',
				cls: 'vrq-muted',
			});
			const btnRow = contentEl.createDiv({ cls: 'vrq-modal-actions' });
			const learnBtn = btnRow.createEl('button', { text: 'See what Pro adds', cls: 'mod-cta' });
			learnBtn.addEventListener('click', () => {
				this.close();
				proNotice(this.app, 'Batch folder queuing with undo is a Pro feature.');
			});
			return;
		}

		const folders = this.listFolders();
		if (!this.hasInitialSelection && !this.selectedFolderPath && folders.length > 0) {
			this.selectedFolderPath = folders[0] ?? '';
		}

		const previewEl = contentEl.createEl('p', { cls: 'vrq-batch-preview' });
		const updatePreview = (): void => {
			const files = this.getCandidateFiles(this.selectedFolderPath, this.includeSubfolders);
			previewEl.setText(
				`${files.length} Markdown note(s) in "${this.selectedFolderPath || '/'}" will be checked. Unqueued notes will be set to to-read.`,
			);
		};

		new Setting(contentEl)
			.setName('Folder')
			.setDesc('Choose a folder whose Markdown notes should be added to the queue.')
			.addDropdown((dd) => {
				dd.addOption('', '/ (vault root)');
				for (const folder of folders) {
					dd.addOption(folder, folder);
				}
				dd.setValue(this.selectedFolderPath);
				dd.onChange((val) => {
					this.selectedFolderPath = normalizeBatchFolderPath(val);
					updatePreview();
				});
			});

		new Setting(contentEl)
			.setName('Include subfolders')
			.setDesc('Also include Markdown notes inside nested subfolders.')
			.addToggle((toggle) => {
				toggle.setValue(this.includeSubfolders).onChange((val) => {
					this.includeSubfolders = val;
					updatePreview();
				});
			});

		updatePreview();

		const actions = contentEl.createDiv({ cls: 'vrq-modal-actions' });
		const cancelBtn = actions.createEl('button', { text: 'Cancel' });
		cancelBtn.addEventListener('click', () => this.close());

		const runBtn = actions.createEl('button', { text: 'Add notes to queue', cls: 'mod-cta' });
		runBtn.addEventListener('click', () => {
			runBtn.disabled = true;
			void this.applyBatch().finally(() => {
				this.close();
			});
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private listFolders(): string[] {
		const out: string[] = [];
		for (const file of this.app.vault.getAllLoadedFiles()) {
			if (file instanceof TFolder && !file.isRoot()) {
				const normalized = normalizeBatchFolderPath(file.path);
				if (normalized) {
					out.push(normalized);
				}
			}
		}
		return out.sort((a, b) => a.localeCompare(b));
	}

	private getCandidateFiles(folderPath: string, recursive: boolean): TFile[] {
		const mdFiles = this.app.vault.getMarkdownFiles();
		const byPath = new Map<string, TFile>(mdFiles.map((f) => [f.path, f]));
		const paths = filterFolderCandidatePaths(
			mdFiles.map((f) => f.path),
			folderPath,
			recursive,
		);
		return paths.map((p) => byPath.get(p)).filter((f): f is TFile => f !== undefined);
	}

	private async applyBatch(): Promise<void> {
		if (!isPro()) {
			proNotice(this.app, 'Batch folder queuing with undo is a Pro feature.');
			return;
		}
		const files = this.getCandidateFiles(this.selectedFolderPath, this.includeSubfolders);
		const undoEntries: BatchUndoEntry[] = [];
		let skipped = 0;

		for (const file of files) {
			let entry: BatchUndoEntry | null = null;
			try {
				await this.app.vault.process(file, (data) => {
					const meta = extractQueueMetadata(data, this.plugin.settings.queueTag);
					if (meta.status !== null || meta.hasQueueTag) {
						entry = null;
						return data;
					}
					const updated = upsertReadingFrontmatter(data, { reading_status: 'to-read' });
					entry = { path: file.path, previousContent: data, afterContent: updated };
					return updated;
				});
			} catch {
				// Preserve undo entries for files already modified before any error
				continue;
			}
			if (entry) {
				this.plugin.invalidatePathCache(file.path);
				undoEntries.push(entry);
			} else {
				skipped++;
			}
		}

		if (undoEntries.length === 0) {
			new Notice(`No new notes added (${skipped} already in reading queue).`);
			return;
		}

		this.plugin.setLastBatchUndo({
			folderPath: this.selectedFolderPath || '/',
			entries: undoEntries,
			timestamp: Date.now(),
		});
		this.plugin.refreshViews();
		new Notice(
			`Added ${undoEntries.length} note(s) from "${this.selectedFolderPath || '/'}" to reading queue (${skipped} skipped). Use Undo to revert.`,
		);
	}
}
