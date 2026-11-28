import { PluginSettingTab, type Setting, type SettingDefinitionItem } from 'obsidian';
import {
	proNoticeKind,
	renderProValueCard,
	sponsorsSettingItemsWithWhatPro,
} from './license/github-obsidian';
import { clampWpm, normalizeQueueTag, type SortMode } from './queue-core';
import { openWhatProModal, PLUGIN_ID, PRO_UI } from './pro';
import type VaultReadingQueuePlugin from './main';

export interface VaultReadingQueueSettings {
	wordsPerMinute: number;
	queueTag: string;
	defaultSort: SortMode;
	showStatsSummary: boolean;
	exportFolder: string;
}

export const DEFAULT_SETTINGS: VaultReadingQueueSettings = {
	wordsPerMinute: 220,
	queueTag: '#to-read',
	defaultSort: 'priority',
	showStatsSummary: true,
	exportFolder: 'Reading',
};

const VALID_SORTS: ReadonlySet<string> = new Set(['priority', 'shortest', 'longest', 'recent', 'title']);

/** Normalizes a vault folder path by trimming slashes, collapsing duplicate slashes, and trimming whitespace. */
export function normalizeFolderPath(raw: string): string {
	return raw
		.trim()
		.replace(/\\/g, '/')
		.replace(/\/+/g, '/')
		.replace(/^\/+|\/+$/g, '');
}

/** Fills missing fields and normalizes saved settings so hand-edited data.json never breaks the plugin. */
export function normalizeSettings(
	saved: Partial<VaultReadingQueueSettings> | null | undefined,
): VaultReadingQueueSettings {
	const s = saved ?? {};
	const wpm = typeof s.wordsPerMinute === 'number' ? clampWpm(s.wordsPerMinute) : DEFAULT_SETTINGS.wordsPerMinute;
	const tag =
		typeof s.queueTag === 'string' && s.queueTag.trim()
			? `#${normalizeQueueTag(s.queueTag)}`
			: DEFAULT_SETTINGS.queueTag;
	const sort: SortMode =
		typeof s.defaultSort === 'string' && VALID_SORTS.has(s.defaultSort)
			? s.defaultSort
			: DEFAULT_SETTINGS.defaultSort;
	const exportFolder =
		typeof s.exportFolder === 'string' ? normalizeFolderPath(s.exportFolder) : DEFAULT_SETTINGS.exportFolder;

	return {
		wordsPerMinute: wpm,
		queueTag: tag,
		defaultSort: sort,
		showStatsSummary:
			typeof s.showStatsSummary === 'boolean' ? s.showStatsSummary : DEFAULT_SETTINGS.showStatsSummary,
		exportFolder: exportFolder || DEFAULT_SETTINGS.exportFolder,
	};
}

export class VaultReadingQueueSettingTab extends PluginSettingTab {
	plugin: VaultReadingQueuePlugin;
	private wpmTimer: number | null = null;
	private tagTimer: number | null = null;
	private flushWpmPending: (() => void) | null = null;
	private flushTagPending: (() => void) | null = null;

	constructor(app: ConstructorParameters<typeof PluginSettingTab>[0], plugin: VaultReadingQueuePlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	hide(): void {
		let flushed = false;
		if (this.wpmTimer !== null) {
			window.clearTimeout(this.wpmTimer);
			this.wpmTimer = null;
		}
		if (this.flushWpmPending) {
			const fn = this.flushWpmPending;
			this.flushWpmPending = null;
			fn();
			flushed = true;
		}
		if (this.tagTimer !== null) {
			window.clearTimeout(this.tagTimer);
			this.tagTimer = null;
		}
		if (this.flushTagPending) {
			const fn = this.flushTagPending;
			this.flushTagPending = null;
			fn();
			flushed = true;
		}
		super.hide();
		if (!flushed) {
			this.plugin.refreshViews();
		}
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		const openWhatPro = (): void => openWhatProModal(this.app);

		return [
			{
				name: 'Words per minute',
				desc: 'Reading speed used to estimate reading time and remaining minutes (60 to 1200).',
				render: (setting: Setting) => {
					setting.addText((text) => {
						const commitWpm = (raw: string, syncInput: boolean): void => {
							const parsed = Number.parseInt(raw.trim(), 10);
							const next = Number.isFinite(parsed)
								? clampWpm(parsed)
								: this.plugin.settings.wordsPerMinute;
							if (syncInput) {
								text.setValue(String(next));
							}
							if (next !== this.plugin.settings.wordsPerMinute) {
								this.plugin.settings.wordsPerMinute = next;
								void this.plugin.saveSettings().then(() => this.plugin.refreshViews());
							}
						};

						text
							.setPlaceholder(String(DEFAULT_SETTINGS.wordsPerMinute))
							.setValue(String(this.plugin.settings.wordsPerMinute))
							.onChange((value) => {
								if (this.wpmTimer !== null) window.clearTimeout(this.wpmTimer);
								this.flushWpmPending = () => commitWpm(value, false);
								this.wpmTimer = window.setTimeout(() => {
									this.wpmTimer = null;
									const fn = this.flushWpmPending;
									this.flushWpmPending = null;
									fn?.();
								}, 350);
							});
						text.inputEl.addEventListener('blur', () => {
							if (this.wpmTimer !== null) {
								window.clearTimeout(this.wpmTimer);
								this.wpmTimer = null;
							}
							this.flushWpmPending = null;
							commitWpm(text.getValue(), true);
						});
					});
				},
			},
			{
				name: 'Queue tag',
				desc: 'Tag that automatically includes a note in the reading queue when reading_status is not set.',
				render: (setting: Setting) => {
					setting.addText((text) => {
						const commitTag = (raw: string, syncInput: boolean): void => {
							const normalized = `#${normalizeQueueTag(raw)}`;
							if (syncInput) {
								text.setValue(normalized);
							}
							if (normalized !== this.plugin.settings.queueTag) {
								this.plugin.settings.queueTag = normalized;
								void this.plugin.saveSettings().then(() => this.plugin.refreshViews());
							}
						};

						text
							.setPlaceholder(DEFAULT_SETTINGS.queueTag)
							.setValue(this.plugin.settings.queueTag)
							.onChange((value) => {
								if (this.tagTimer !== null) window.clearTimeout(this.tagTimer);
								this.flushTagPending = () => commitTag(value, false);
								this.tagTimer = window.setTimeout(() => {
									this.tagTimer = null;
									const fn = this.flushTagPending;
									this.flushTagPending = null;
									fn?.();
								}, 350);
							});
						text.inputEl.addEventListener('blur', () => {
							if (this.tagTimer !== null) {
								window.clearTimeout(this.tagTimer);
								this.tagTimer = null;
							}
							this.flushTagPending = null;
							commitTag(text.getValue(), true);
						});
					});
				},
			},
			{
				name: 'Default sort order',
				desc: 'Initial sort order when opening the reading queue view.',
				control: {
					type: 'dropdown',
					key: 'defaultSort',
					defaultValue: DEFAULT_SETTINGS.defaultSort,
					options: {
						priority: 'Priority',
						shortest: 'Shortest first',
						longest: 'Longest first',
						recent: 'Recently modified',
						title: 'Title (A to Z)',
					},
				},
			},
			{
				name: 'Show reading stats summary (Pro)',
				desc: 'Show weekly and monthly completion totals and daily reading streaks above the queue.',
				render: (setting: Setting) => {
					setting.addToggle((toggle) => {
						toggle.setValue(this.plugin.settings.showStatsSummary).onChange(async (value) => {
							this.plugin.settings.showStatsSummary = value;
							await this.plugin.saveSettings();
							this.plugin.refreshViews();
						});
					});
				},
			},
			{
				name: 'Export folder (Pro)',
				desc: 'Vault folder where Reading Queue.base and exported Markdown or CSV reading logs are saved.',
				control: {
					type: 'text',
					key: 'exportFolder',
					defaultValue: DEFAULT_SETTINGS.exportFolder,
					placeholder: 'Reading',
				},
			},
			{
				name: 'Pro catalog value',
				visible: () => !this.plugin.pro || proNoticeKind(this.plugin.pro) === 'pitch',
				render: (setting: Setting) => {
					setting.settingEl.empty();
					renderProValueCard(setting.settingEl, {
						pluginId: PLUGIN_ID,
						surface: 'settings',
						detail: PRO_UI.priceText,
					});
				},
			},
			...(this.plugin.pro ? sponsorsSettingItemsWithWhatPro(this.plugin.pro, PRO_UI, openWhatPro) : []),
		];
	}
}
