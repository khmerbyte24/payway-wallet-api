import type { Prisma } from '../generated/prisma/client.js';

/** Money columns are numeric(14, 2): a JS number holds them exactly. */
export const toNumber = (value: Prisma.Decimal): number => value.toNumber();

export const toNumberOrNull = (value: Prisma.Decimal | null): number | null =>
  value === null ? null : value.toNumber();
