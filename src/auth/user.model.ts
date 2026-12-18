import type { User as UserRow } from '../generated/prisma/client.js';

export const USER_ROLES = ['USER', 'ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export interface User {
  id: string;
  /** Always lower case. */
  email: string;
  passwordHash: string;
  role: UserRole;
  /** Null until the owner entered the code we emailed. Such users cannot log in. */
  emailVerifiedAt: Date | null;
  createdAt: Date;
}

/** The database's CHECK constraint keeps role to USER_ROLES. */
export const toUser = (row: UserRow): User => ({ ...row, role: row.role as UserRole });
