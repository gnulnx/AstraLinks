import { sqliteTable, integer, real, text, primaryKey, index } from 'drizzle-orm/sqlite-core'

export const players = sqliteTable('players', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  normalized: text('normalized').notNull().unique(),
  token: text('token').notNull().unique(),
  recovery: text('recovery').unique(),
  golfer: text('golfer'),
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

export const holeScores = sqliteTable(
  'hole_scores',
  {
    hole: text('hole').notNull(),
    player: integer('player').notNull().references(() => players.id, { onDelete: 'cascade' }),
    score: integer('score').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.hole, t.player] }),
    index('hole_best').on(t.hole, t.score),
    index('hole_player').on(t.player),
  ],
)

export const topShots = sqliteTable('top_shots', {
  hole: text('hole').primaryKey().notNull(),
  player: integer('player').notNull().references(() => players.id, { onDelete: 'cascade' }),
  quality: real('quality').notNull(),
  wind: text('wind').notNull(),
  shot: text('shot').notNull(),
})
