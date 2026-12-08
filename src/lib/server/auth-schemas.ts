import * as v from 'valibot';
import { USERNAME_PATTERN } from '#lib/server/auth-constants.ts';
import { checkbox, str } from '#lib/server/crm/form.ts';

export const PASSWORD_REDACT_FIELDS = [
	'password',
	'currentPassword',
	'newPassword',
	'confirmPassword'
] as const;

export const USER_ROLES = ['user', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

const passwordField = v.pipe(v.string(), v.nonEmpty(), v.minLength(8), v.maxLength(128));
const confirmField = v.pipe(v.string(), v.nonEmpty(), v.maxLength(128));

const usernameField = v.pipe(
	v.string(),
	v.trim(),
	v.nonEmpty(),
	v.minLength(3),
	v.maxLength(30),
	v.regex(USERNAME_PATTERN),
	v.transform((s) => s.toLowerCase())
);

const optUsernameField = v.pipe(
	v.optional(v.string(), ''),
	v.trim(),
	v.maxLength(30),
	v.rawTransform(({ dataset, addIssue, NEVER }) => {
		const value = dataset.value;
		if (value === '') return null;
		if (value.length < 3) {
			addIssue({ type: 'min_length', requirement: 3, message: 'username too short' } as never);
			return NEVER;
		}
		if (!USERNAME_PATTERN.test(value)) {
			addIssue({ message: 'invalid username' });
			return NEVER;
		}
		return value.toLowerCase();
	})
);

const emailField = v.pipe(
	v.string(),
	v.trim(),
	v.nonEmpty(),
	v.maxLength(254),
	v.email(),
	v.transform((s) => s.toLowerCase())
);

export const loginSchema = v.object({
	identifier: str(254),
	password: v.pipe(v.string(), v.nonEmpty(), v.maxLength(128))
});

export const usernameSchema = v.object({
	username: usernameField
});

export const setPasswordSchema = v.pipe(
	v.object({
		newPassword: passwordField,
		confirmPassword: confirmField
	}),
	v.forward(
		v.partialCheck(
			[['newPassword'], ['confirmPassword']],
			(input) => input.newPassword === input.confirmPassword,
			'mismatch'
		),
		['confirmPassword']
	)
);

export const changePasswordSchema = v.pipe(
	v.object({
		currentPassword: confirmField,
		newPassword: passwordField,
		confirmPassword: confirmField,
		revokeOthers: checkbox
	}),
	v.forward(
		v.partialCheck(
			[['newPassword'], ['confirmPassword']],
			(input) => input.newPassword === input.confirmPassword,
			'mismatch'
		),
		['confirmPassword']
	)
);

export const adminCreateUserSchema = v.object({
	name: str(100),
	email: emailField,
	username: usernameField,
	password: passwordField,
	role: v.picklist(USER_ROLES)
});

export const adminUpdateUserSchema = v.object({
	userId: str(100),
	name: str(100),
	username: optUsernameField,
	role: v.picklist(USER_ROLES)
});

export const adminResetPasswordSchema = v.pipe(
	v.object({
		userId: str(100),
		newPassword: passwordField,
		confirmPassword: confirmField,
		revokeOthers: checkbox
	}),
	v.forward(
		v.partialCheck(
			[['newPassword'], ['confirmPassword']],
			(input) => input.newPassword === input.confirmPassword,
			'mismatch'
		),
		['confirmPassword']
	)
);

export const adminUserIdSchema = v.object({
	userId: str(100)
});

export const sessionIdSchema = v.object({
	sessionId: str(100)
});
