import type { users } from '../generated/prisma/client.js';

export const USER_ROLES = ['USER', 'ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export interface User {
  uid: string;
  /** Always lower case. */
  email: string;
  password_hash: string;
  role: UserRole;
  /** Null until the owner entered the code we emailed. Such users cannot log in. */
  email_verified_at: Date | null;
  created_at: Date;
}

/** The database's CHECK constraint keeps role to USER_ROLES. */
export const toUser = (row: users): User => ({ ...row, role: row.role as UserRole });
