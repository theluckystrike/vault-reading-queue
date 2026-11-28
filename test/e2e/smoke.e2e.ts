import { browser, expect } from '@wdio/globals';
import { obsidianPage } from 'wdio-obsidian-service';
import { pluginId, reloadPlugin } from './load';

describe(`${pluginId} e2e`, function () {
	it('is enabled and reloads with no console errors', async function () {
		const state = await reloadPlugin(pluginId);
		expect(state).toEqual({ enabled: true, reloaded: true, errors: [] });
	});

	it('renders the Pro value card and interactive What Pro adds demos in Settings', async function () {
		const result = await browser.executeObsidian(async ({ app }, id) => {
			interface SettingApi {
				open(): void;
				close(): void;
				openTabById(tabId: string): void;
			}
			const setting = (app as unknown as { setting: SettingApi }).setting;
			// Keep settings inside the main window so DOM queries see the tab on Obsidian 1.13.4+.
			(app.vault as unknown as { setConfig(k: string, v: unknown): void }).setConfig('settingsPopoutWindow', false);
			try {
				setting.open();
				setting.openTabById(id);
				await new Promise((r) => setTimeout(r, 500));
				const cta = document.querySelector<HTMLAnchorElement>('a.pf-pro-value-card-cta');
				const href = cta?.getAttribute('href') ?? '';

				const whatProBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
					(b) => b.textContent?.trim() === 'What Pro adds',
				);
				whatProBtn?.click();
				await new Promise((r) => setTimeout(r, 400));

				const tryBtn = document.querySelector<HTMLButtonElement>('.pf-whatpro-feature button');
				tryBtn?.click();
				await new Promise((r) => setTimeout(r, 250));

				const demoText = document.querySelector('.pf-whatpro-demo-text')?.textContent ?? '';
				document.querySelector<HTMLElement>('.pf-whatpro .modal-close-button')?.click();
				return { href, demoHasContent: demoText.length > 20 };
			} finally {
				setting.close();
			}
		}, pluginId);

		expect(result.href).toBe('https://notemods.com/pro/go?p=vault-reading-queue&s=settings');
		expect(result.demoHasContent).toBe(true);
	});

	it('scans reading queue notes, filters by status and search, and transitions done/reading preserving comments and CRLF', async function () {
		const crlfNote = [
			'---',
			'# Research queue comment',
			'title: Distributed Systems Primer',
			'reading_status: to-read',
			'reading_priority: high',
			'---',
			'',
			'Consensus protocols keep replicated state machines consistent across unreliable networks.',
			'',
			'```ts',
			'const ignored = "code words should not be counted";',
			'```',
		].join('\r\n');

		const tagNote = '# Field Notes on Caching\n\nShort summary note with #to-read tag for quick review.\n';

		await obsidianPage.write('Research/Distributed Systems Primer.md', crlfNote);
		await obsidianPage.write('Articles/Field Notes on Caching.md', tagNote);
		await obsidianPage.openFile('Articles/Field Notes on Caching.md');

		await browser.executeObsidianCommand(`${pluginId}:open-reading-queue`);

		await browser.waitUntil(
			async () =>
				browser.execute(() => {
					const cards = document.querySelectorAll('.vrq-card');
					return cards.length >= 2;
				}),
			{ timeout: 10000 },
		);

		const filterCheck = await browser.execute(() => {
			const search = document.querySelector<HTMLInputElement>('.vrq-search-input');
			if (search) {
				search.value = 'Caching';
				search.dispatchEvent(new Event('input', { bubbles: true }));
			}
			const filteredTitles = Array.from(document.querySelectorAll('.vrq-card-title')).map((el) =>
				el.textContent?.trim(),
			);
			if (search) {
				search.value = '';
				search.dispatchEvent(new Event('input', { bubbles: true }));
			}
			const allTitles = Array.from(document.querySelectorAll('.vrq-card-title')).map((el) =>
				el.textContent?.trim(),
			);
			const metaText = Array.from(document.querySelectorAll('.vrq-card-meta'))
				.map((el) => el.textContent ?? '')
				.join(' | ');
			return { filteredTitles, allTitles, metaText };
		});

		expect(filterCheck.filteredTitles).toEqual(['Field Notes on Caching']);
		expect(filterCheck.allTitles).toContain('Distributed Systems Primer');
		expect(filterCheck.allTitles).toContain('Field Notes on Caching');
		expect(filterCheck.metaText).toContain('words');
		expect(filterCheck.metaText).toContain('min');

		// Click "Mark done" on Distributed Systems Primer
		await browser.execute(() => {
			const card = document.querySelector('.vrq-card[data-path="Research/Distributed Systems Primer.md"]');
			const doneBtn = Array.from(card?.querySelectorAll('button') ?? []).find(
				(b) => b.textContent?.trim() === 'Mark done',
			) as HTMLButtonElement | undefined;
			doneBtn?.click();
		});

		await browser.waitUntil(
			async () =>
				browser.executeObsidian(async ({ app }) => {
					const file = app.vault.getAbstractFileByPath('Research/Distributed Systems Primer.md');
					if (!file || !('extension' in file)) return false;
					const content = await app.vault.read(file as never);
					return content.includes('reading_status: done') && content.includes('finished_date:');
				}),
			{ timeout: 10000 },
		);

		const doneContent = await browser.executeObsidian(async ({ app }) => {
			const file = app.vault.getAbstractFileByPath('Research/Distributed Systems Primer.md');
			return app.vault.read(file as never);
		});

		expect(doneContent).toContain('# Research queue comment');
		expect(doneContent).toContain('reading_status: done');
		expect(doneContent).toMatch(/finished_date: \d{4}-\d{2}-\d{2}/);
		expect(doneContent.includes('\r\n')).toBe(true);

		// Filter to Done tab and click "Mark reading" to verify finished_date is cleared and progress resets to 0
		await browser.execute(() => {
			const doneTab = document.querySelector<HTMLButtonElement>('.vrq-tab[data-status="done"]');
			doneTab?.click();
		});
		await browser.waitUntil(
			async () =>
				browser.execute(
					() => document.querySelectorAll('.vrq-card[data-path="Research/Distributed Systems Primer.md"]').length === 1,
				),
			{ timeout: 5000 },
		);
		await browser.execute(() => {
			const card = document.querySelector('.vrq-card[data-path="Research/Distributed Systems Primer.md"]');
			const readingBtn = Array.from(card?.querySelectorAll('button') ?? []).find(
				(b) => b.textContent?.trim() === 'Mark reading',
			) as HTMLButtonElement | undefined;
			readingBtn?.click();
		});

		await browser.waitUntil(
			async () =>
				browser.executeObsidian(async ({ app }) => {
					const file = app.vault.getAbstractFileByPath('Research/Distributed Systems Primer.md');
					if (!file || !('extension' in file)) return false;
					const content = await app.vault.read(file as never);
					return content.includes('reading_status: reading') && !content.includes('finished_date:');
				}),
			{ timeout: 10000 },
		);

		const resumedContent = await browser.executeObsidian(async ({ app }) => {
			const file = app.vault.getAbstractFileByPath('Research/Distributed Systems Primer.md');
			return app.vault.read(file as never);
		});
		expect(resumedContent).toContain('reading_progress: 0');
		expect(resumedContent).not.toContain('finished_date:');
		expect(resumedContent.includes('\r\n')).toBe(true);
	});
});
