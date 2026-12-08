import type { Auth, AuthSession, AuthUser } from '#lib/server/auth.ts';
import type { Db } from '#lib/server/db/index.ts';
import type { CrmScope } from '#lib/server/crm/scope.ts';

declare global {
	namespace App {
		interface Locals {
			user?: AuthUser;
			session?: AuthSession;
			db: Db;
			crm?: CrmScope;
			auth: Auth;
		}
		interface PageState {
			/** Follow-up open in the phone's full-screen queue detail (shallow route `?item=`). */
			item?: string;
		}
	}
}

export {};
