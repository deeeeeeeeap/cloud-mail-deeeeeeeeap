import { describe, expect, it, vi } from 'vitest';

import codeService, { CODE_STALE_MINUTES } from '../src/service/code-service';
import emailSearchService from '../src/service/email-search-service';

function createDbRecorder(resultsList = []) {
	const statements = [];
	const queue = Array.isArray(resultsList[0]) ? [...resultsList] : [resultsList];
	return {
		statements,
		db: {
			prepare(sql) {
				const statement = {
					sql,
					bindings: [],
					bind(...args) {
						this.bindings = args;
						return this;
					},
					async all() {
						return { results: queue.length > 0 ? queue.shift() : [] };
					},
					async run() {
						return { success: true };
					}
				};
				statements.push(statement);
				return statement;
			}
		}
	};
}

describe('code service', () => {
	it('uses UTC reception time and hides codes at the exact display-window boundary', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-09-05T08:15:00Z'));
		try {
			const recorder = createDbRecorder([
				{ emailId: 3, code: '483920', createTime: '2026-09-05 08:00:01' },
				{ emailId: 2, code: '729104', createTime: '2026-09-05 08:00:00' },
				{ emailId: 1, code: '615802', createTime: 'invalid' }
			]);
			const result = await codeService.list({ env: { db: recorder.db } }, { stale: 'all' }, 1);
			expect(result.list[0]).toMatchObject({ code: '483920', isStale: false, expiresInSeconds: 1, expiresInMinutes: 1 });
			expect(result.list[1]).toMatchObject({ code: '', isStale: true, expiresInSeconds: 0, expiresInMinutes: 0 });
			expect(result.list[2]).toMatchObject({ code: '', isStale: true, expiresInSeconds: 0 });
		} finally {
			vi.useRealTimers();
		}
	});

	it('lists current user verification codes with bound filters and capped page size', async () => {
		const recorder = createDbRecorder([]);
		const c = { env: { db: recorder.db } };

		await codeService.list(c, {
			query: "123456' OR 1=1 --",
			stale: 'fresh',
			size: 500,
			emailId: 0,
			timeSort: 0
		}, 42);

		const statement = recorder.statements.find(item => item.sql.includes('e.code AS code'));
		expect(statement.sql).toContain('e.user_id = ?');
		expect(statement.sql).toContain('LOWER(e.code) LIKE ?');
		expect(statement.sql).toContain("datetime(e.create_time) > datetime('now', '-15 minutes')");
		expect(statement.sql).not.toContain("123456' OR 1=1 --");
		expect(statement.bindings).toContain(42);
		expect(statement.bindings).toContain("%123456' or 1=1 --%");
		expect(statement.bindings.at(-1)).toBe(51);
	});

	it('lists all verification codes without a user filter and returns user email', async () => {
		const recorder = createDbRecorder([{ emailId: 1, code: '888888', createTime: new Date().toISOString(), userEmail: 'u@example.com' }]);
		const c = { env: { db: recorder.db } };

		const result = await codeService.allList(c, { stale: 'all', size: 10, emailId: 0, timeSort: 1 });

		const statement = recorder.statements.find(item => item.sql.includes('e.code AS code'));
		expect(statement.sql).toContain('LEFT JOIN user u ON u.user_id = e.user_id');
		expect(statement.sql).toContain('u.email AS userEmail');
		expect(statement.sql).not.toContain('e.user_id = ?');
		expect(statement.sql).not.toContain("datetime(e.create_time) >");
		expect(result.list[0].userEmail).toBe('u@example.com');
		expect(result.list[0].isStale).toBe(false);
		expect(result.list[0].expiresInMinutes).toBe(CODE_STALE_MINUTES);
		expect(result.hasMore).toBe(false);
	});

	it('does not write to email rows from the read list path', async () => {
		const recorder = createDbRecorder([
			{ emailId: 772, code: '922951', createTime: new Date().toISOString() }
		]);
		const c = { env: { db: recorder.db } };
		const syncSpy = vi.spyOn(emailSearchService, 'syncEmailIds').mockResolvedValue();

		await codeService.list(c, { stale: 'fresh', size: 10, emailId: 0, timeSort: 0 }, 1);

		const updateStatement = recorder.statements.find(item => item.sql.includes('UPDATE email SET code'));
		expect(updateStatement).toBeUndefined();
		expect(syncSpy).not.toHaveBeenCalled();
		syncSpy.mockRestore();
	});

	it('defaults to fresh codes when stale filter is omitted', async () => {
		const recorder = createDbRecorder([]);
		const c = { env: { db: recorder.db } };

		await codeService.list(c, { size: 10, emailId: 0, timeSort: 0 }, 1);

		const statement = recorder.statements.find(item => item.sql.includes('e.code AS code'));
		expect(statement.sql).toContain("datetime(e.create_time) > datetime('now', '-15 minutes')");
	});

	it('hides expired code values in stale or all views', async () => {
		const oldTime = new Date(Date.now() - (CODE_STALE_MINUTES + 5) * 60 * 1000).toISOString();
		const recorder = createDbRecorder([
			{ emailId: 9, code: '123456', createTime: oldTime }
		]);
		const c = { env: { db: recorder.db } };

		const result = await codeService.allList(c, { stale: 'all', size: 10, emailId: 0, timeSort: 1 });

		expect(result.list[0]).toMatchObject({
			emailId: 9,
			code: '',
			codeHidden: true,
			isStale: true,
			expiresInMinutes: 0
		});
	});

	it('only exposes a code in its expiring field, not a card subject that stays visible', async () => {
		const oldTime = new Date(Date.now() - (CODE_STALE_MINUTES + 1) * 60 * 1000).toISOString();
		const recorder = createDbRecorder([{
			emailId: 12,
			code: '483920',
			subject: 'Your verification code is 483920',
			createTime: oldTime
		}, {
			emailId: 13,
			code: '483920',
			subject: 'New sign-in ４８３-９２０',
			createTime: new Date().toISOString()
		}]);
		const result = await codeService.list({ env: { db: recorder.db } }, { stale: 'all', size: 10 }, 1);

		expect(result.list[0].code).toBe('');
		expect(result.list[0].subject).toBe('Your verification code is ******');
		expect(result.list[1]).toMatchObject({ code: '483920', subject: 'New sign-in ******' });
	});

	it('supports an id-only list for low-cost background checks', async () => {
		const recorder = createDbRecorder([{ emailId: 21 }, { emailId: 20 }]);
		const result = await codeService.list({ env: { db: recorder.db } }, {
			stale: 'fresh', size: 10, idsOnly: '1'
		}, 1);

		expect(result.list).toEqual([{ emailId: 21 }, { emailId: 20 }]);
		const statement = recorder.statements[0];
		expect(statement.sql).toContain('SELECT e.email_id AS emailId');
		expect(statement.sql).toContain('e.user_id = ?');
		expect(statement.sql).toContain('a.is_del = ?');
		expect(statement.sql).not.toContain('e.code AS code');
	});
});
