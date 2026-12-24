// Run the Worker queries against SQLite in tests, including atomic batches.
export function makeD1Shim(conn) {
  return {
    prepare(sql) {
      return {
        bind(...args) {
          const q = conn.prepare(sql)
          return {
            first: () => q.get(...args),
            run: () => q.run(...args),
            all: () => ({ results: q.all(...args) }),
          }
        },
      }
    },
    batch(list) {
      conn.exec('BEGIN')
      try {
        const results = list.map((q) => q.all())
        conn.exec('COMMIT')
        return results
      } catch (error) {
        conn.exec('ROLLBACK')
        throw error
      }
    },
  }
}
