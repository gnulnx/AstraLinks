// Appearance only. Neither the stroke solver nor ranked replay takes a golfer ID.
export const roster = ['grant', 'maya', 'kai', 'liv']
export const defaultGolfer = roster[0]
export const isGolfer = (value) => roster.includes(value)
export const golferName = (id) => id[0].toUpperCase() + id.slice(1)
