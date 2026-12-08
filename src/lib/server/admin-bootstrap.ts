import * as v from 'valibot';
import { adminCreateUserSchema } from '#lib/server/auth-schemas.ts';
import { parseForm, type ParseResult } from '#lib/server/crm/form.ts';

export interface AdminBootstrapInput {
	name: string;
	email: string;
	username: string;
	password: string;
}

export function sqlLiteral(value: string): string {
	return `'${value.replaceAll("'", "''")}'`;
}

export function validateAdminBootstrapInput(
	input: AdminBootstrapInput
): ParseResult<v.InferOutput<typeof adminCreateUserSchema>> {
	const fd = new FormData();
	fd.set('name', input.name);
	fd.set('email', input.email);
	fd.set('username', input.username);
	fd.set('password', input.password);
	fd.set('role', 'admin');
	return parseForm(fd, adminCreateUserSchema, { redact: ['password'] });
}

export function buildCreateAdminSql({
	userId,
	accountId,
	name,
	email,
	username,
	passwordHash,
	nowMs
}: {
	userId: string;
	accountId: string;
	name: string;
	email: string;
	username: string;
	passwordHash: string;
	nowMs: number;
}): string {
	return [
		`INSERT INTO "user" (id, name, email, email_verified, username, role, banned, created_at, updated_at) VALUES (${sqlLiteral(userId)}, ${sqlLiteral(name)}, ${sqlLiteral(email)}, 1, ${sqlLiteral(username)}, 'admin', 0, ${nowMs}, ${nowMs});`,
		`INSERT INTO "account" (id, account_id, provider_id, user_id, password, created_at, updated_at) VALUES (${sqlLiteral(accountId)}, ${sqlLiteral(userId)}, 'credential', ${sqlLiteral(userId)}, ${sqlLiteral(passwordHash)}, ${nowMs}, ${nowMs});`
	].join('\n');
}

export function buildUpdateAdminSql({
	userId,
	accountId,
	name,
	username,
	passwordHash,
	hasCredentialAccount,
	nowMs
}: {
	userId: string;
	accountId: string;
	name: string;
	username: string;
	passwordHash: string;
	hasCredentialAccount: boolean;
	nowMs: number;
}): string {
	const accountSql = hasCredentialAccount
		? `UPDATE "account" SET password = ${sqlLiteral(passwordHash)}, updated_at = ${nowMs} WHERE user_id = ${sqlLiteral(userId)} AND provider_id = 'credential';`
		: `INSERT INTO "account" (id, account_id, provider_id, user_id, password, created_at, updated_at) VALUES (${sqlLiteral(accountId)}, ${sqlLiteral(userId)}, 'credential', ${sqlLiteral(userId)}, ${sqlLiteral(passwordHash)}, ${nowMs}, ${nowMs});`;

	return [
		`UPDATE "user" SET name = ${sqlLiteral(name)}, email_verified = 1, username = ${sqlLiteral(username)}, role = 'admin', banned = 0, ban_expires = NULL, updated_at = ${nowMs} WHERE id = ${sqlLiteral(userId)};`,
		`INSERT OR IGNORE INTO setting (owner_id) VALUES (${sqlLiteral(userId)});`,
		accountSql
	].join('\n');
}
