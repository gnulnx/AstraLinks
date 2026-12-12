import { sqliteTable, integer, text, primaryKey, index } from 'drizzle-orm/sqlite-core'

export const players = sqliteTable('players', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  normalized: text('normalized').notNull().unique(),
  token: text('token').notNull().unique(),
  recovery: text('recovery').unique(),
})

// The score and game share a row so a single conditional write settles a swing.
export const rounds = sqliteTable(
  'rounds',
  {
    board: text('board').notNull(),
    player: integer('player')
      .notNull()
      .references(() => players.id),
    revision: text('revision').notNull(),
    updated: integer('updated').notNull(),
    game: text('game').notNull(),
    score: integer('score'),
  },
  (t) => [primaryKey({ columns: [t.board, t.player] }), index('best').on(t.board, t.score)],
)
