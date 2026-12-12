import BizError from '../error/biz-error';
import verifyUtils from '../utils/verify-utils';
import emailUtils from '../utils/email-utils';
import userService from './user-service';
import emailService from './email-service';
import orm from '../entity/orm';
import account from '../entity/account';
import { and, asc, eq, gt, inArray, count, sql, ne, or, lt, desc } from 'drizzle-orm';
import {accountConst, isDel, settingConst} from '../const/entity-const';
import settingService from './setting-service';
import turnstileService, { TURNSTILE_ACTIONS } from './turnstile-service';
import roleService from './role-service';
import { t } from '../i18n/i18n';
import verifyRecordService from './verify-record-service';
import { chunkArray } from '../utils/sql-utils';
import { isConfiguredDomain } from '../utils/domain-utils';

const accountService = {

	async add(c, params, userId) {
		let { email, token } = params;
		if (emailUtils.isSameAddress(email, c.env.admin)) {
			throw new BizError('Administrator account must be created through the initialization flow', 403);
		}

		const { addEmailVerify , addEmail, manyEmail, addVerifyCount, minEmailPrefix, emailPrefixFilter } = await settingService.query(c);


		if (!(addEmail === settingConst.addEmail.OPEN && manyEmail === settingConst.manyEmail.OPEN)) {
			throw new BizError(t('addAccountDisabled'));
		}


		if (!email) {
			throw new BizError(t('emptyEmail'));
		}

		if (!verifyUtils.isEmail(email)) {
			throw new BizError(t('notEmail'));
		}

		if (!isConfiguredDomain(c.env.domain, emailUtils.getDomain(email))) {
			throw new BizError(t('notExistDomain'));
		}

		if (emailUtils.getName(email).length < minEmailPrefix) {
			throw new BizError(t('minEmailPrefix', { msg: minEmailPrefix } ));
		}

		if (emailPrefixFilter.some(content => emailUtils.getName(email).includes(content))) {
			throw new BizError(t('banEmailPrefix'));
		}

		let accountRow = await this.selectByEmailIncludeDel(c, email);

		if (accountRow && accountRow.isDel === isDel.DELETE) {
			throw new BizError(t('isDelAccount'));
		}

		if (accountRow) {
			throw new BizError(t('isRegAccount'));
		}

		const userRow = await userService.selectById(c, userId);
		const roleRow = await roleService.selectById(c, userRow.type);

		if (!emailUtils.isSameAddress(userRow.email, c.env.admin)) {

			if (roleRow.accountCount > 0) {
				const userAccountCount = await accountService.countUserAccount(c, userId)
				if(userAccountCount >= roleRow.accountCount) throw new BizError(t('accountLimit'), 403);
			}

			if(!roleService.hasAvailDomainPerm(roleRow.availDomain, email)) {
				throw new BizError(t('noDomainPermAdd'),403)
			}

		}

		let addVerifyOpen = false

		if (addEmailVerify === settingConst.addEmailVerify.OPEN) {
			addVerifyOpen = true
			await turnstileService.verify(c, token, TURNSTILE_ACTIONS.ADD_ACCOUNT);
		}

		if (addEmailVerify === settingConst.addEmailVerify.COUNT) {
			addVerifyOpen = await verifyRecordService.isOpenAddVerify(c, addVerifyCount);
			if (addVerifyOpen) {
				await turnstileService.verify(c, token, TURNSTILE_ACTIONS.ADD_ACCOUNT)
			}
		}


		accountRow = await orm(c).insert(account).values({ email: email, userId: userId, name: emailUtils.getName(email) }).returning().get();

		if (addEmailVerify === settingConst.addEmailVerify.COUNT && !addVerifyOpen) {
			const row = await verifyRecordService.increaseAddCount(c);
			addVerifyOpen = row.count >= addVerifyCount
		}

		accountRow.addVerifyOpen = addVerifyOpen
		return accountRow;
	},

	selectByEmailIncludeDel(c, email) {
		return orm(c).select().from(account).where(sql`${account.email} COLLATE NOCASE = ${email}`).get();
	},

	list(c, params, userId) {

		let { accountId, size, lastSort } = params;

		accountId = Number(accountId);
		size = Number(size);
		lastSort = Number(lastSort);

		if (size > 30) {
			size = 30;
		}

		if (!accountId) {
			accountId = 0;
		}

		if(Number.isNaN(lastSort)) {
			lastSort = 9999999999;
		}

		return orm(c).select().from(account).where(
			and(
				eq(account.userId, userId),
				eq(account.isDel, isDel.NORMAL),
					or(
						lt(account.sort, lastSort),
						and(
							eq(account.sort, lastSort),
							gt(account.accountId, accountId)
						)
					))
				)
			.orderBy(desc(account.sort), asc(account.accountId))
			.limit(size)
			.all();
	},

	async delete(c, params, userId) {

		let { accountId } = params;

		const user = await userService.selectById(c, userId);
		const accountRow = await this.selectById(c, accountId);

		if (emailUtils.isSameAddress(accountRow.email, user.email)) {
			throw new BizError(t('delMyAccount'));
		}

		if (accountRow.userId !== user.userId) {
			throw new BizError(t('noUserAccount'));
		}

		await orm(c).update(account).set({ isDel: isDel.DELETE }).where(
			and(eq(account.userId, userId),
				eq(account.accountId, accountId)))
			.run();
	},

	selectById(c, accountId) {
		return orm(c).select().from(account).where(
			and(eq(account.accountId, accountId),
				eq(account.isDel, isDel.NORMAL)))
			.get();
	},

	selectByIdIncludeDel(c, accountId) {
		return orm(c).select().from(account).where(eq(account.accountId, accountId)).get();
	},

	async insert(c, params) {
		await orm(c).insert(account).values({ ...params }).returning();
	},

	async insertList(c, list) {
		await orm(c).insert(account).values(list).run();
	},

	async physicsDeleteByUserIds(c, userIds) {
		await emailService.physicsDeleteUserIds(c, userIds);
		for (const chunk of chunkArray(userIds)) {
			await orm(c).delete(account).where(inArray(account.userId, chunk)).run();
		}
	},

	async selectUserAccountCountList(c, userIds, del = isDel.NORMAL) {
		const result = await orm(c)
			.select({
				userId: account.userId,
				count: count(account.accountId)
			})
			.from(account)
			.where(and(
				inArray(account.userId, userIds),
				eq(account.isDel, del)
			))
			.groupBy(account.userId)
		return result;
	},
	// 用户管理页统计：一条 GROUP BY 查询同时给出 正常/删除 两类邮箱计数（原 2 条查询合并为 1 条）
	async selectUserAccountStatList(c, userIds) {
		return orm(c)
			.select({
				userId: account.userId,
				isDel: account.isDel,
				count: count(account.accountId)
			})
			.from(account)
			.where(inArray(account.userId, userIds))
			.groupBy(account.userId, account.isDel);
	},

	async countUserAccount(c, userId) {
		const { num } = await orm(c).select({num: count()}).from(account).where(and(eq(account.userId, userId),eq(account.isDel, isDel.NORMAL))).get();
		return num;
	},

	async restoreByEmail(c, email) {
		// 与 idx_account_email_nocase 对齐；二进制 = 既走不了索引，大小写不一致时还会静默不更新
		await orm(c).update(account).set({isDel: isDel.NORMAL}).where(sql`${account.email} COLLATE NOCASE = ${email}`).run();
	},

	async restoreByUserId(c, userId) {
		await orm(c).update(account).set({isDel: isDel.NORMAL}).where(eq(account.userId, userId)).run();
	},

	async setName(c, params, userId) {
		const { name, accountId } = params
		if (name.length > 30) {
			throw new BizError(t('usernameLengthLimit'));
		}
		await orm(c).update(account).set({name}).where(and(eq(account.userId, userId),eq(account.accountId, accountId))).run();
	},

	async allAccount(c, params) {
		const userId = Number(params.userId);
		if (!Number.isSafeInteger(userId) || userId < 1) throw new BizError(t('notExistUser'), 400);
		const { size, offset } = userService.listPage(params, 10, 30);
		const db = orm(c);
		const where = and(
			eq(account.userId, userId),
			ne(sql`${account.email} COLLATE NOCASE`, sql`(SELECT email FROM user WHERE user_id = ${userId})`)
		);
		const [list, [{ total }]] = await db.batch([
			db.select().from(account).where(where).orderBy(asc(account.accountId)).limit(size).offset(offset),
			db.select({ total: count() }).from(account).where(where)
		]);
		return { list, total };
	},

	async physicsDelete(c, params) {
		const { accountId } = params
		const accountRow = await this.selectByIdIncludeDel(c, accountId);
		if (accountRow && emailUtils.isSameAddress(accountRow.email, c.env.admin)) {
			throw new BizError('The current administrator account cannot be deleted', 403);
		}
		await emailService.physicsDeleteByAccountId(c, accountId)
		await orm(c).delete(account).where(eq(account.accountId, accountId)).run();
	},

	async setAllReceive(c, params, userId) {
		const { accountId } = params;
		const accountRow = await this.selectById(c, accountId);
		if (!accountRow || accountRow.userId !== userId) {
			throw new BizError(t('noUserAccount'), 403);
		}
		const next = accountRow.allReceive ? accountConst.allReceive.CLOSE : accountConst.allReceive.OPEN;
		await orm(c).update(account).set({
			allReceive: sql`CASE WHEN ${account.accountId} = ${accountId} THEN ${next} ELSE 0 END`
		}).where(and(eq(account.userId, userId), or(eq(account.accountId, accountId), eq(account.allReceive, 1)))).run();
		return next;
	},

	async setAsTop(c, params, userId) {
		const { accountId } = params;
		const userRow = await userService.selectById(c, userId);
		const mainAccountRow = await accountService.selectByEmailIncludeDel(c, userRow.email);
		let mainSort = mainAccountRow.sort === 0 ? 2 : mainAccountRow.sort + 1;
		// 上一行用 selectByEmailIncludeDel（NOCASE）取到了行，这里若用二进制 = 会找不到同一行而静默失败
		await orm(c).update(account).set({ sort: mainSort }).where(sql`${account.email} COLLATE NOCASE = ${userRow.email}`).run();
		await orm(c).update(account).set({ sort: mainSort - 1 }).where(and(eq(account.accountId, accountId),eq(account.userId,userId))).run();
	}
};

export default accountService;
