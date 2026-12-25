import { and, eq, inArray, sql } from 'drizzle-orm';
import { favoriteTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { chunks, type Transaction } from './visits';

type FavoriteRow = typeof favoriteTable.$inferSelect;

/** Marks a visit as a favorite of an account, or no longer. `false` without such a visit. */
export const setFavorite = (userId: string, visitId: number, favorite: boolean) =>
  useDrizzle().transaction(tx => {
    if (!tx.select({ id: visitTable.id }).from(visitTable).where(eq(visitTable.id, visitId)).get()) return false;
    if (favorite)
      tx.insert(favoriteTable).values({ userId, visitId, createdAt: new Date() }).onConflictDoNothing().run();
    else
      tx.delete(favoriteTable)
        .where(and(eq(favoriteTable.userId, userId), eq(favoriteTable.visitId, visitId)))
        .run();
    return true;
  });

/** Every account's favorites among these visits. */
export const favoritesOf = (tx: Transaction, visitIds: number[]) =>
  chunks(visitIds).flatMap(ids => tx.select().from(favoriteTable).where(inArray(favoriteTable.visitId, ids)).all());

/**
 * Makes a visit that takes birds from others a favorite of the accounts these were favorites of: once per account, at
 * its latest date.
 */
export const passFavorites = (tx: Transaction, favorites: FavoriteRow[], visitId: number) => {
  for (const { userId, createdAt } of favorites)
    tx.insert(favoriteTable)
      .values({ userId, visitId, createdAt })
      .onConflictDoUpdate({
        target: [favoriteTable.userId, favoriteTable.visitId],
        set: { createdAt: sql`max(${favoriteTable.createdAt}, excluded.created_at)` },
      })
      .run();
};
