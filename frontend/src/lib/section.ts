import type { IconName } from '../components/ui'
import { useSession } from './session'

/** The two areas of the app. Single-user build (no login): the owner picks
 * the area and can switch it any time. Menus, pages, Analyze cards and
 * Markets insights follow the chosen area. */
export type Section = 'trader' | 'investor'

export const SECTIONS: { id: Section; icon: IconName }[] = [
  { id: 'trader', icon: 'candles' },
  { id: 'investor', icon: 'portfolio' },
]

/** The owner's chosen area, or null until one is chosen. */
export function useSection(): Section | null {
  return useSession((s) => s.me?.area ?? null)
}

/** Whether something tagged for `only` shows in `section` (untagged = both areas). */
export function shows(section: Section | null, only?: Section): boolean {
  return !only || !section || only === section
}
