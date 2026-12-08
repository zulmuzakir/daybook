import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import {
	buildCreateAdminSql,
	buildUpdateAdminSql,
	sqlLiteral,
	validateAdminBootstrapInput
} from '../../src/lib/server/admin-bootstrap.ts';
import { hashPassword } from '../../src/lib/server/password.ts';

interface CliArgs {
	remote: boolean;
	updateExisting: boolean;
	help: boolean;
	config?: string;
	name?: string;
	email?: string;
	username?: string;
	password?: string;
}

interface ExistingUserRow {
	id: string;
	email: string;
	username: string | null;
	has_credential: number;
}

const USAGE = `Usage: pnpm admin:create [options]

Creates an admin user with a credential password in D1 (local by default).

Options:
  --remote              Target remote Cloudflare D1 instead of local D1
  -c, --config <path>   Wrangler config path (e.g. wrangler.local.jsonc)
  --name <name>         Display name
  --email <email>       Email address
  --username <username> Username (3-30 chars: letters, digits, _, .)
  --password <password> Password (min 8 chars; or set ADMIN_PASSWORD env var)
  --update-existing     Promote and set/reset password if the email already exists
  -h, --help            Show this help message`;

function parseArgs(argv: string[]): CliArgs {
	const parsed: CliArgs = { remote: false, updateExisting: false, help: false };
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		const next = () => {
			const val = argv[++i];
			if (val === undefined) throw new Error(`Missing value for ${arg}`);
			return val;
		};
		switch (arg) {
			case '--':
				break;
			case '--remote':
				parsed.remote = true;
				break;
			case '--update-existing':
				parsed.updateExisting = true;
				break;
			case '-h':
			case '--help':
				parsed.help = true;
				break;
			case '-c':
			case '--config':
				parsed.config = next();
				break;
			case '--name':
				parsed.name = next();
				break;
			case '--email':
				parsed.email = next();
				break;
			case '--username':
				parsed.username = next();
				break;
			case '--password':
				parsed.password = next();
				break;
			default:
				throw new Error(`Unknown option: ${arg}`);
		}
	}
	return parsed;
}

async function promptSecret(label: string): Promise<string> {
	if (!process.stdin.isTTY) {
		const rl = createInterface({ input: process.stdin, output: process.stdout });
		try {
			return await rl.question(label);
		} finally {
			rl.close();
		}
	}

	return await new Promise((resolve, reject) => {
		process.stdout.write(label);
		const stdin = process.stdin;
		const wasRaw = stdin.isRaw;
		stdin.setRawMode(true);
		stdin.resume();
		stdin.setEncoding('utf8');
		let value = '';

		const finish = (err?: Error) => {
			stdin.removeListener('data', onData);
			stdin.setRawMode(Boolean(wasRaw));
			stdin.pause();
			process.stdout.write('\n');
			if (err) reject(err);
			else resolve(value);
		};

		const onData = (chunk: string) => {
			for (const ch of chunk) {
				if (ch === '\r' || ch === '\n') return finish();
				if (ch === '\u0003') return finish(new Error('Aborted'));
				if (ch === '\u007f' || ch === '\b') {
					value = value.slice(0, -1);
				} else {
					value += ch;
				}
			}
		};
		stdin.on('data', onData);
	});
}

function wranglerBaseArgs(args: CliArgs): string[] {
	const base = ['exec', 'wrangler', 'd1', 'execute', 'daybook-db'];
	if (args.config) base.push('-c', args.config);
	if (args.remote) {
		base.push('--remote');
	} else {
		base.push('--local');
		const persistTo = process.env.D1_LOCAL_PERSIST_TO;
		if (persistTo) base.push('--persist-to', persistTo);
	}
	return base;
}

function queryExistingUsers(
	baseArgs: string[],
	email: string,
	username: string
): ExistingUserRow[] {
	const sql = `SELECT u.id, u.email, u.username, EXISTS(SELECT 1 FROM "account" a WHERE a.user_id = u.id AND a.provider_id = 'credential') AS has_credential FROM "user" u WHERE lower(u.email) = lower(${sqlLiteral(email)}) OR lower(u.username) = lower(${sqlLiteral(username)}) LIMIT 5`;
	const res = spawnSync(
		'pnpm',
		[...baseArgs, '--json', '--command', sql, ...(baseArgs.includes('--remote') ? ['--yes'] : [])],
		{
			encoding: 'utf8'
		}
	);
	if (res.error) throw res.error;
	if (res.status !== 0) {
		throw new Error(res.stderr.trim() || res.stdout.trim() || 'D1 user lookup failed');
	}
	let json: unknown;
	try {
		json = JSON.parse(res.stdout);
	} catch {
		throw new Error('Wrangler did not return JSON for the user lookup');
	}
	if (!Array.isArray(json) || json.length !== 1 || json[0]?.success !== true) {
		throw new Error('Unexpected Wrangler response for the user lookup');
	}
	return (json[0].results ?? []) as ExistingUserRow[];
}

async function run() {
	const args = parseArgs(process.argv.slice(2));
	if (args.help) {
		console.log(USAGE);
		return;
	}

	let name = args.name;
	let email = args.email;
	let username = args.username;
	let password = args.password ?? process.env.ADMIN_PASSWORD;

	if (!name || !email || !username) {
		const rl = createInterface({ input: process.stdin, output: process.stdout });
		try {
			name ??= (await rl.question('Name: ')).trim();
			email ??= (await rl.question('Email: ')).trim();
			username ??= (await rl.question('Username: ')).trim();
		} finally {
			rl.close();
		}
	}
	if (!password) {
		password = await promptSecret('Password (min 8 chars): ');
	}

	const validated = validateAdminBootstrapInput({ name, email, username, password });
	if (!validated.ok) {
		const summary = Object.entries(validated.errors)
			.map(([field, code]) => `${field}: ${code}`)
			.join(', ');
		throw new Error(`Invalid input (${summary})`);
	}

	const data = validated.data;
	const baseArgs = wranglerBaseArgs(args);
	const matches = queryExistingUsers(baseArgs, data.email, data.username);

	if (matches.length > 1) {
		throw new Error('Email and username belong to different existing users');
	}

	const nowMs = Date.now();
	const passwordHash = await hashPassword(data.password);
	let sql: string;
	let actionLabel: string;

	if (matches.length === 0) {
		sql = buildCreateAdminSql({
			userId: crypto.randomUUID(),
			accountId: crypto.randomUUID(),
			name: data.name,
			email: data.email,
			username: data.username,
			passwordHash,
			nowMs
		});
		actionLabel = 'created';
	} else {
		const existing = matches[0];
		if (existing.email.toLowerCase() !== data.email) {
			throw new Error(`Username @${data.username} is already used by another account`);
		}
		if (!args.updateExisting) {
			throw new Error(
				`Account ${data.email} already exists; re-run with --update-existing to promote and set its password`
			);
		}
		sql = buildUpdateAdminSql({
			userId: existing.id,
			accountId: crypto.randomUUID(),
			name: data.name,
			username: data.username,
			passwordHash,
			hasCredentialAccount: Boolean(existing.has_credential),
			nowMs
		});
		actionLabel = 'updated';
	}

	const dir = mkdtempSync(join(tmpdir(), 'daybook-admin-create-'));
	try {
		const file = join(dir, 'admin.sql');
		writeFileSync(file, sql);
		const exec = spawnSync(
			'pnpm',
			[...baseArgs, '--file', file, ...(args.remote ? ['--yes'] : [])],
			{
				stdio: 'inherit'
			}
		);
		if (exec.error) throw exec.error;
		if (exec.status !== 0) {
			throw new Error(`Wrangler D1 execute exited with status ${exec.status ?? 'unknown'}`);
		}
		console.log(`Admin user ${actionLabel}: @${data.username} (${data.email})`);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

run().catch((err) => {
	console.error(err instanceof Error ? err.message : err);
	process.exitCode = 1;
});
